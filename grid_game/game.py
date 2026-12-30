"""The rules of the grid game and its level generator. This file uses only the standard library.

The agent gets a target image on a grid of n x n cells, the colors and 4 action words. Each word
moves the cursor up, left, right or down, but the agent does not get this meaning. It must find the
effect of each word from its trials, then make the target. A super easy level is the easy level of the same seed,
but each action word is the name of its effect. In the super easy, easy and medium modes, a move across an edge
goes to the other side. In the medium mode, each color is also a hidden name, and the grid has colors at the start
that the prompt does not show. The medium hard mode has 4 more action words: the teleports. From this mode, a move
off the grid does nothing. In the hard mode, the cursor starts on a random cell, and the prompt mixes the color
names and the action words. The harder mode adds the random teleport. This file imports nothing from the other
files of the package, thus it also runs alone.
"""
import random
import string
from dataclasses import dataclass, replace

EMPTY = "."
COLOR_CHARACTERS = "#%@*+=&$~"
MORE_COLOR_CHARACTERS = COLOR_CHARACTERS + "!?^<>/|-()[]{}"
MOVES = {"up": (-1, 0), "left": (0, -1), "right": (0, 1), "down": (1, 0)}
TELEPORTS = ("teleport_up", "teleport_left", "teleport_right", "teleport_down")
TELEPORT_RANDOM = "teleport_random"
RANDOM_CELLS = random.Random()
SUCCESS = "success"
FAILURE = "failure"
START_TEXT = "The grid already has colors on some cells at the start."
OUTPUT_FORMAT = ("Output format: reply with tokens only, separated by spaces. Each token is a color or an action. "
                 "The goal is to make the target image. A reply with any other token is rejected.")


@dataclass(frozen=True)
class Mode:
    """The values of the levels of one mode. Each range gives its minimum and its maximum.

    In a mode with `start_cells`, each color has a hidden name, and the grid has colors on that number of cells at
    the start. `actions` gives the effects of the action words, and `palette` the characters of the colors. In a
    `mixed` mode, the cursor starts on a random cell, and the prompt gives the color names and the action words in
    one list. In a mode with `walls`, a move off the grid does nothing. In the other modes, a move across an edge goes
    to the other side. A mode with `plain_words_of` gives the level of the same seed in that mode, but each action word
    is the name of its effect.
    """

    size: int
    colors: tuple[int, int]
    colored_cells: tuple[int, int]
    max_trials: int
    word_length: int = 3
    start_cells: tuple[int, int] | None = None
    actions: tuple[str, ...] = tuple(MOVES)
    palette: str = COLOR_CHARACTERS
    mixed: bool = False
    walls: bool = False
    plain_words_of: str | None = None


EASY = Mode(size=4, colors=(1, 2), colored_cells=(2, 4), max_trials=5)
MODES = {"super_easy": replace(EASY, plain_words_of="easy"), "easy": EASY,
         "medium": Mode(size=5, colors=(3, 5), colored_cells=(5, 8), max_trials=8, start_cells=(2, 4)),
         "medium_hard": Mode(size=25, colors=(3, 5), colored_cells=(5, 8), max_trials=8, start_cells=(2, 4),
                             actions=(*MOVES, *TELEPORTS), walls=True),
         "hard": Mode(size=50, colors=(10, 10), colored_cells=(10, 14), max_trials=8, start_cells=(3, 5),
                      actions=(*MOVES, *TELEPORTS), palette=MORE_COLOR_CHARACTERS, mixed=True, walls=True),
         "harder": Mode(size=100, colors=(15, 15), colored_cells=(15, 20), max_trials=10, start_cells=(4, 6),
                        actions=(*MOVES, *TELEPORTS, TELEPORT_RANDOM), palette=MORE_COLOR_CHARACTERS, mixed=True,
                        walls=True)}


@dataclass(frozen=True)
class Level:
    """One level: the target image, the colors, and the hidden effect of each action word.

    Each trial starts from an empty grid, and each color prints its own character.
    """

    mode: str
    seed: int
    size: int
    colors: tuple[str, ...]
    actions: dict[str, str]
    target: tuple[str, ...]
    max_trials: int

    def start_image(self) -> tuple[str, ...]:
        """The image at the start of each trial."""
        return empty_image(self.size)

    def character(self, color: str) -> str:
        """The character that a color prints."""
        return color

    def start_cell(self) -> tuple[int, int]:
        """The cell of the cursor at the start of each trial."""
        return 0, 0

    def word_lines(self) -> list[str]:
        """The lines of the prompt that give the words of the tokens."""
        return [f"Colors: {' '.join(self.colors)}", f"Actions: {' '.join(self.actions)}"]


@dataclass(frozen=True)
class HiddenColorLevel(Level):
    """A level where each color is a hidden name, and where the grid has colors at the start.

    `start` is the start image, and `characters` gives the character that each name prints. The prompt does not
    give them.
    """

    start: tuple[str, ...]
    characters: dict[str, str]

    def start_image(self) -> tuple[str, ...]:
        return self.start

    def character(self, color: str) -> str:
        return self.characters[color]


@dataclass(frozen=True)
class MixedLevel(HiddenColorLevel):
    """A level where the cursor starts on the cell `cursor`, and where `words` gives the color names and the action
    words in one list, in a random sequence. The prompt gives this list, but not the cursor."""

    cursor: tuple[int, int]
    words: tuple[str, ...]

    def start_cell(self) -> tuple[int, int]:
        return self.cursor

    def word_lines(self) -> list[str]:
        return [f"Colors and actions: {' '.join(self.words)}"]


def generate_level(mode_name: str, seed: int) -> Level:
    """Make the level of a seed. The same mode and seed always give the same level."""
    mode = MODES[mode_name]
    if mode.plain_words_of:
        return with_plain_words(generate_level(mode.plain_words_of, seed), mode_name)
    rng = random.Random(f"{mode_name}:{seed}")
    colors = tuple(rng.sample(mode.palette, rng.randint(*mode.colors)))
    words = random_words(rng, len(mode.actions), mode.word_length)
    actions = dict(zip(words, rng.sample(mode.actions, len(mode.actions))))
    target = random_image(rng, mode.size, colors, rng.randint(*mode.colored_cells))
    if mode.start_cells is None:
        return Level(mode_name, seed, mode.size, colors, actions, target, mode.max_trials)
    names = random_words(rng, len(colors), mode.word_length, taken=tuple(actions))
    start = random_start(rng, target, colors, rng.randint(*mode.start_cells))
    level = HiddenColorLevel(mode_name, seed, mode.size, tuple(names), actions, target, mode.max_trials, start,
                             dict(zip(names, colors)))
    return mixed_level(rng, level) if mode.mixed else level


def with_plain_words(level: Level, mode_name: str) -> Level:
    """The level in the mode `mode_name`, with the name of its effect as each action word, in the same sequence."""
    return replace(level, mode=mode_name, actions={effect: effect for effect in level.actions.values()})


def mixed_level(rng: random.Random, level: HiddenColorLevel) -> MixedLevel:
    """The level with a random start cell of the cursor, and with its words in a random sequence."""
    cursor = (rng.randrange(level.size), rng.randrange(level.size))
    words = [*level.colors, *level.actions]
    return MixedLevel(**vars(level), cursor=cursor, words=tuple(rng.sample(words, len(words))))


def random_words(rng: random.Random, count: int, length: int, taken: tuple[str, ...] = ()) -> list[str]:
    """Different random words of lowercase letters, and none of them in `taken`."""
    words = []
    while len(words) < count:
        word = "".join(rng.choices(string.ascii_lowercase, k=length))
        if word not in words and word not in taken:
            words.append(word)
    return words


def random_image(rng: random.Random, size: int, colors: tuple[str, ...], count: int) -> tuple[str, ...]:
    """An image with a color on `count` cells. Each color is on one cell or more."""
    paint = list(colors) + rng.choices(colors, k=count - len(colors))
    cells = dict(zip(rng.sample(range(size * size), count), paint))
    return tuple("".join(cells.get(row * size + col, EMPTY) for col in range(size)) for row in range(size))


def random_start(rng: random.Random, target: tuple[str, ...], colors: tuple[str, ...], count: int) -> tuple[str, ...]:
    """The start image: a color on `count` of the cells with a color in the target. On 1 or more of these cells,
    the color is not the color of the target. No token clears a cell, thus each level has a solution."""
    cells = [(row, col) for row, line in enumerate(target) for col, cell in enumerate(line) if cell != EMPTY]
    chosen = rng.sample(cells, count)
    changed = chosen[:rng.randint(1, count)]
    start = [[EMPTY] * len(target) for _ in target]
    for row, col in chosen:
        goal = target[row][col]
        start[row][col] = rng.choice([color for color in colors if color != goal]) if (row, col) in changed else goal
    return tuple("".join(line) for line in start)


def empty_image(size: int) -> tuple[str, ...]:
    return (EMPTY * size,) * size


def build_prompt(level: Level) -> str:
    """The first message: the colors, the actions, the target image and the output format. A mixed level gives the
    colors and the actions in one list. When the grid has colors at the start, START_TEXT says so, but the message
    does not give the start image."""
    start = [START_TEXT, ""] if level.start_image() != empty_image(level.size) else []
    return "\n".join([*level.word_lines(), "", *start, "Target image:", *level.target, "", OUTPUT_FORMAT])


def parse_reply(level: Level, text: str) -> list[str] | None:
    """The tokens of a reply, or None when a token is not a color or an action."""
    tokens = text.split()
    return tokens if all(token in level.colors or token in level.actions for token in tokens) else None


def run_tokens(level: Level, tokens: list[str], rng: random.Random | None = None) -> tuple[str, ...]:
    """The image that the tokens make from the start image, with the cursor on the start cell of the level."""
    grid, (row, col) = [list(line) for line in level.start_image()], level.start_cell()
    walls = MODES[level.mode].walls
    for token in tokens:
        if token in level.actions:
            row, col = move_cursor(level.actions[token], row, col, level.size, rng, walls=walls)
        else:
            grid[row][col] = level.character(token)
    return tuple("".join(cells) for cells in grid)


def move_cursor(action: str, row: int, col: int, size: int, rng: random.Random | None = None,
                walls: bool = False) -> tuple[int, int]:
    """The cell of the cursor after one action. With `walls`, a move off the grid does nothing: the cursor stays on
    its cell. Else a move across an edge goes to the other side. A teleport goes to the edge of the grid in its
    direction. The random teleport goes to a random cell of `rng`, or else of RANDOM_CELLS. Thus its cell does not
    come from the seed of the level."""
    if action in MOVES:
        d_row, d_col = MOVES[action]
        if walls:
            inside = 0 <= row + d_row < size and 0 <= col + d_col < size
            return (row + d_row, col + d_col) if inside else (row, col)
        return (row + d_row) % size, (col + d_col) % size
    if action == TELEPORT_RANDOM:
        cells = rng or RANDOM_CELLS
        return cells.randrange(size), cells.randrange(size)
    edges = {"teleport_up": (0, col), "teleport_left": (row, 0), "teleport_right": (row, size - 1),
             "teleport_down": (size - 1, col)}
    return edges[action]


def distance(image: tuple[str, ...], target: tuple[str, ...]) -> int:
    """The number of cells that are different from the target."""
    return sum(cell != goal for line, goal_line in zip(image, target) for cell, goal in zip(line, goal_line))


def play_trial(level: Level, text: str, rng: random.Random | None = None) -> tuple[int, str]:
    """The distance of one reply, and the feedback text."""
    return score_image(level, trial_image(level, text, rng))


def trial_image(level: Level, text: str, rng: random.Random | None = None) -> tuple[str, ...] | None:
    """The image of one reply, or None for a rejected reply."""
    tokens = parse_reply(level, text)
    return None if tokens is None else run_tokens(level, tokens, rng)


def score_image(level: Level, image: tuple[str, ...] | None) -> tuple[int, str]:
    """The distance of the image of a trial, and the feedback text.

    The feedback is "success" for the target image, "failure" for a rejected reply, and else the image.
    A rejected reply gets the maximum distance, n x n.
    """
    if image is None:
        return level.size ** 2, FAILURE
    gap = distance(image, level.target)
    return gap, SUCCESS if gap == 0 else "\n".join(image)
