r"""An agent that the code controls, for the tests of the grid game. It plays through the session interface.

It reads only the prompt and the images that the game sends back. With 4 action words, a trial can do 2
things:

- It prints a color name with an unknown character on the cell (0, 0). The image gives the character.
- It moves with an unknown action word, then prints a known color. The image gives the effect of the word.
  For this probe, the agent must know the start colors of the 4 cells adjacent to (0, 0). The known color must
  be on 1 of these cells or fewer. When the prompt says that the grid has colors at the start, the first image
  gives these start colors.

The last word and the last name get the effect and the character that are left. Then the agent makes the
target, row by row. It gets a success on each easy level at trial 4, and on each medium level in 7 trials or
fewer. An action word that is the name of its effect gets no probe. Thus the agent gets a success on each super
easy level at trial 1.

With 8 action words, the agent plays as TeleportPlayer says. In this mode, a move off the grid does nothing. It
gets a success on each medium hard level in 6 trials or fewer. The hard and harder levels are in the oracle of the
agent, and OraclePlayer gets a success on each of them at trial 1. After the success, the game sends "success",
and the agent replies with an empty text.

Run the levels of a mode with this agent through the loop of the command, with no model:

    python -m tests.grid_game_agent --mode medium --output <file>
"""
import argparse
import functools
import itertools
import sys
from pathlib import Path

from grid_game import ENTRIES, SEEDS, Reply
from grid_game.cli import run_benchmark, write_result
from grid_game.game import START_TEXT, SUCCESS, Level, build_prompt, generate_level

UP, LEFT, RIGHT, DOWN = (-1, 0), (0, -1), (0, 1), (1, 0)
NEIGHBORS = (UP, LEFT, RIGHT, DOWN)
SHIFTS = {"up": UP, "left": LEFT, "right": RIGHT, "down": DOWN}
EFFECTS = (*SHIFTS, "teleport_up", "teleport_left", "teleport_right", "teleport_down")
ORACLE_MODES = ("hard", "harder")


def scan_tokens(target: list[str], down: str, right: str, token_of: dict[str, str],
                back: tuple[str, ...] = ()) -> list[str]:
    """Print each color of the target, with `right` after each cell, then `back` and `down` after each row.
    `token_of` gives the color token of each character.

    In the easy and medium modes, the cursor is in the first column again after one move to the right for each
    column, thus `back` is empty. From medium hard, a move off the grid does nothing, thus `back` is the teleport to
    the left.
    """
    tokens = []
    for line in target:
        for cell in line:
            tokens += [right] if cell == "." else [token_of[cell], right]
        tokens += [*back, down]
    return tokens


def cell_at(image: list[str], move: tuple[int, int]) -> str:
    """The cell at one move from (0, 0)."""
    return image[move[0] % len(image)][move[1] % len(image)]


class GridAgentSession:
    """One level: the prompt, the image of each trial, then "success". The player of the moves plays a prompt with
    4 action words, and the player of the teleports plays a prompt with 8 action words."""

    def __init__(self, oracle: dict[str, Level]):
        self.player, self.closed, self.oracle = None, False, oracle

    def send(self, text: str) -> Reply:
        if text == SUCCESS:
            return Reply(text="")
        if self.player:
            self.player.read_image(text.splitlines())
        else:
            self.player = new_player(text, self.oracle)
        return Reply(text=" ".join(self.player.next_tokens()))

    def close(self) -> None:
        self.closed = True


def new_player(text: str, oracle: dict[str, Level]) -> "MovePlayer | OraclePlayer":
    """The oracle player for a prompt of the oracle, or else the player of the number of action words."""
    if text in oracle:
        return OraclePlayer(oracle[text])
    words = text.splitlines()[1].removeprefix("Actions: ").split()
    player = TeleportPlayer() if len(words) == 2 * len(NEIGHBORS) else MovePlayer()
    player.read_prompt(text.splitlines())
    return player


def oracle_of(modes: tuple[str, ...], seeds) -> dict[str, Level]:
    """The level of each seed in each mode, by its prompt."""
    levels = [generate_level(mode, seed) for mode in modes for seed in seeds]
    return {build_prompt(level): level for level in levels}


class OraclePlayer:
    """The player of a level of the oracle. It reads the hidden words and the start cell of the cursor from the
    level, thus it tests the play of a level and not the search. Its first trial moves the cursor from the start cell to
    (0, 0) with the moves up and left, then makes the target row by row."""

    def __init__(self, level: Level):
        self.level = level

    def read_image(self, image: list[str]) -> None:
        """The player reads nothing from an image."""

    def next_tokens(self) -> list[str]:
        word = {effect: name for name, effect in self.level.actions.items()}
        token_of = {character: name for name, character in self.level.characters.items()}
        (row, col), target, back = self.level.cursor, list(self.level.target), (word["teleport_left"],)
        to_origin = [word["up"]] * row + [word["left"]] * col
        return to_origin + scan_tokens(target, word["down"], word["right"], token_of, back)


class MovePlayer:
    """The player of a level with 4 action words, from the prompt to the solution."""

    def __init__(self):
        self.colors, self.words, self.target, self.start = [], [], [], None
        self.token_of, self.effects = {}, {}
        self.printed, self.probe = None, None

    def read_prompt(self, lines: list[str]) -> None:
        """A color that is a character of the target prints this character. An action word that is the name of its
        effect has this effect."""
        self.colors = lines[0].removeprefix("Colors: ").split()
        self.words = lines[1].removeprefix("Actions: ").split()
        self.effects = {word: SHIFTS[word] for word in self.words if word in SHIFTS}
        first = lines.index("Target image:") + 1
        self.target = lines[first:lines.index("", first)]
        self.token_of = {color: color for color in self.colors if color in "".join(self.target)}
        if START_TEXT not in lines:
            self.start = ["." * len(self.target)] * len(self.target)

    def read_image(self, image: list[str]) -> None:
        self.start = self.start or image
        if self.printed:
            self.token_of[image[0][0]] = self.printed
        if self.probe:
            word, character = self.probe
            self.effects[word] = self.probe_effect(image, character)

    def probe_effect(self, image: list[str], character: str) -> tuple[int, int]:
        """The move to the cell that changed, or else to the only cell with this character at the start."""
        changed = [move for move in NEIGHBORS if cell_at(image, move) != cell_at(self.start, move)]
        (effect,) = changed or [move for move in NEIGHBORS if cell_at(self.start, move) == character]
        return effect

    def next_tokens(self) -> list[str]:
        self.add_the_last_effect_and_character()
        names, words = self.unknown_names(), self.unknown_words()
        if not names and not words:
            return self.solution()
        self.printed, self.probe = (names[0] if names else None), self.next_probe(words)
        probe = [self.probe[0], self.token_of[self.probe[1]]] if self.probe else []
        return names[:1] + probe

    def unknown_names(self) -> list[str]:
        return [color for color in self.colors if color not in self.token_of.values()]

    def unknown_words(self) -> list[str]:
        return [word for word in self.words if word not in self.effects]

    def add_the_last_effect_and_character(self) -> None:
        words = self.unknown_words()
        if len(words) == 1:
            (self.effects[words[0]],) = set(NEIGHBORS) - set(self.effects.values())
        self.add_the_last_character()

    def add_the_last_character(self) -> None:
        names = self.unknown_names()
        if len(names) == 1:
            (character,) = set("".join(self.target)) - {"."} - set(self.token_of)
            self.token_of[character] = names[0]

    def next_probe(self, words: list[str]) -> tuple[str, str] | None:
        """The next unknown word, and the first known character on 1 cell adjacent to (0, 0) or fewer at the start."""
        if self.start is None:
            return None
        clear = [character for character in self.token_of
                 if sum(cell_at(self.start, move) == character for move in NEIGHBORS) <= 1]
        return (words[0], clear[0]) if words and clear else None

    def solution(self) -> list[str]:
        word = {effect: name for name, effect in self.effects.items()}
        return scan_tokens(self.target, word[DOWN], word[RIGHT], self.token_of)


@functools.cache
def moved(effect: str, cell: tuple[int, int], size: int, count: int = 1) -> tuple[int, int]:
    """The cell after `count` uses of one action word. A move off the grid does nothing, thus a run of moves stops at
    the edge of the grid. A teleport goes to the edge of the grid in its direction."""
    (row, col), last = cell, size - 1
    if effect in SHIFTS:
        d_row, d_col = SHIFTS[effect]
        return min(max(row + count * d_row, 0), last), min(max(col + count * d_col, 0), last)
    return {"teleport_up": (0, col), "teleport_left": (row, 0), "teleport_right": (row, last),
            "teleport_down": (last, col)}[effect]


def runs_of(tokens: list[str]) -> list[tuple[str, int]]:
    """Each run of one token in the sequence, with its number of tokens."""
    return [(token, len(list(run))) for token, run in itertools.groupby(tokens)]


def cells_of(image: list[str], character: str) -> frozenset[tuple[int, int]]:
    return frozenset((row, col) for row, line in enumerate(image) for col, cell in enumerate(line) if cell == character)


def power_probe(words: list[str], printer: str) -> list[str]:
    """Word k, 2 k times, then the printer, for k from 1. After word k, each word j before it again, 2 j - 1 times,
    then the printer, from word k - 1 to word 1. A move off the grid does nothing, thus a word can do nothing in the
    corner (0, 0). The next words move the cursor, and the next tests of the word start from other cells."""
    tokens = []
    for k, word in enumerate(words, 1):
        tokens += [word] * 2 * k + [printer]
        for j in range(k - 1, 0, -1):
            tokens += [words[j - 1]] * (2 * j - 1) + [printer]
    return tokens


class TeleportPlayer(MovePlayer):
    """The player of a level with 8 action words: the 4 moves and the 4 teleports.

    The first trial prints the first color name, the printer, on (0, 0), and its image gives the start image. Each
    next trial prints an other name on (0, 0), then a probe of the words with the printer. When no print of the
    probe is on (0, 0), the image gives the character of that name. The player keeps each assignment of the 8
    effects to the words that gives the cells of the printer in each image.

    The first probe is the power probe of all the words. It starts from a corner of the grid, thus some assignments
    give the same image. Each next probe gives the most different images for the assignments that are left. When
    the words of the moves down and right are known, a probe can also start from the middle of the grid. There, the 8
    effects of a word go to 8 different cells. When one assignment is left, a trial prints the unknown names on known
    cells, and the next trial makes the target.
    """

    def __init__(self):
        super().__init__()
        self.printer, self.assignments, self.sent, self.named = None, None, [], {}

    def read_image(self, image: list[str]) -> None:
        if self.start is None:
            self.start, self.printer, self.token_of[image[0][0]] = image, image[0][0], self.colors[0]
        elif self.named:
            self.token_of.update({image[row][col]: name for name, (row, col) in self.named.items()})
            self.named = {}
        else:
            self.read_probe(image)

    def read_probe(self, image: list[str]) -> None:
        """A cell (0, 0) without the printer gives the character of the name on it."""
        if image[0][0] != self.printer:
            self.token_of[image[0][0]] = self.sent[0]
        observed, runs = cells_of(image, self.printer), runs_of(self.sent)
        if self.assignments is None:
            self.assignments = self.matching(runs, observed, {})
        else:
            self.assignments = [effects for effects in self.assignments if self.matching(runs, observed, effects)]

    def matching(self, runs: list[tuple[str, int]], observed: frozenset, effects: dict, start: int = 0,
                 cell: tuple[int, int] = (0, 0), printed: frozenset = frozenset()) -> list[dict]:
        """Each assignment that contains `effects`, and with which the runs of tokens from `start` print the printer
        on the observed cells only. With the start image, these prints must give each observed cell."""
        for index in range(start, len(runs)):
            token, count = runs[index]
            if token in self.words and token not in effects:
                return self.branches(runs, observed, effects, index, cell, printed)
            if token in effects:
                cell = moved(effects[token], cell, len(self.target), count)
            elif token == self.colors[0]:
                if cell not in observed:
                    return []
                printed |= {cell}
        return [effects] if observed <= printed | self.start_cells() else []

    def branches(self, runs: list[tuple[str, int]], observed: frozenset, effects: dict, index: int,
                 cell: tuple[int, int], printed: frozenset) -> list[dict]:
        """The assignments of `matching` for each effect that the word of the run at `index` can have."""
        free, word = [effect for effect in EFFECTS if effect not in effects.values()], runs[index][0]
        return [found for effect in free
                for found in self.matching(runs, observed, {**effects, word: effect}, index, cell, printed)]

    def start_cells(self) -> frozenset[tuple[int, int]]:
        return cells_of(self.start, self.printer) - {(0, 0)}

    def next_tokens(self) -> list[str]:
        if self.start is None:
            return [self.colors[0]]
        self.add_the_last_character()
        if self.assignments is None or len(self.assignments) > 1:
            self.sent = [self.marker(), *self.next_probe()]
            return self.sent
        names = self.unknown_names()
        return self.name_trial(names) if names else self.solution()

    def marker(self) -> str:
        """The first unknown name after the printer, or else the second name."""
        others = self.colors[1:]
        return ([name for name in others if name in self.unknown_names()] or others)[0]

    def next_probe(self) -> list[str]:
        if self.assignments is None:
            return power_probe(self.words, self.colors[0])
        return max(self.probes(), key=lambda tokens: len({self.prints(tokens, a) for a in self.assignments}))

    def probes(self) -> list[list[str]]:
        """The power probe of the words that are not known, in each rotation of their sequence and in the opposite
        sequence, after each start of `starts`."""
        words = [word for word in self.words if word not in self.word_of().values()]
        rotations = [words[k:] + words[:k] for k in range(len(words))]
        orders = rotations + [rotation[::-1] for rotation in rotations]
        return [start + power_probe(order, self.colors[0]) for start in self.starts() for order in orders]

    def starts(self) -> list[list[str]]:
        """No token, and the moves to the middle of the grid when the assignments agree on the words of the moves
        down and right."""
        known = self.word_of()
        if not {"down", "right"} <= set(known):
            return [[]]
        half = len(self.target) // 2
        return [[], [known["down"]] * half + [known["right"]] * half]

    def word_of(self) -> dict[str, str]:
        """The word of each effect on which all the assignments agree."""
        known = {}
        for word in self.words:
            effects = {assignment[word] for assignment in self.assignments}
            if len(effects) == 1:
                known[effects.pop()] = word
        return known

    def prints(self, tokens: list[str], effects: dict) -> frozenset[tuple[int, int]]:
        cell, printed = (0, 0), set(self.start_cells())
        for token in tokens:
            if token in effects:
                cell = moved(effects[token], cell, len(self.target))
            elif token == self.colors[0]:
                printed.add(cell)
        return frozenset(printed)

    def name_trial(self, names: list[str]) -> list[str]:
        """Each unknown name on the row 1, on a column of 2 more than the name before it."""
        down, right = self.word_of()["down"], self.word_of()["right"]
        self.named = {name: (1, 1 + 2 * k) for k, name in enumerate(names)}
        return [down, right] + [token for name in names for token in [name, right, right]]

    def solution(self) -> list[str]:
        word = self.word_of()
        return scan_tokens(self.target, word["down"], word["right"], self.token_of, (word["teleport_left"],))


class GridAgent:
    """The model side of the agent. It keeps each session. The oracle gives the level of each prompt that the
    oracle player plays."""

    def __init__(self, oracle: dict[str, Level] | None = None):
        self.sessions, self.oracle = [], oracle or {}

    def open_session(self, system_prompt: str = "") -> GridAgentSession:
        session = GridAgentSession(self.oracle)
        self.sessions.append(session)
        return session


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=list(ENTRIES), default="easy")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args(argv)
    agent = GridAgent(oracle_of(ORACLE_MODES, SEEDS))
    result = run_benchmark(ENTRIES[args.mode], agent.open_session, args.limit)
    write_result(args.output, result)
    return 1 if result["counts"]["errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
