"""Tests of the grid game in each mode: its rules, its level generator, the play of a level in a session, the agent
that the code controls, and the parity of the page web/index.html with game.py."""
import hashlib
import itertools
import json
import random
import re
import shutil
import subprocess
import sys
from dataclasses import asdict, replace
from pathlib import Path

import pytest
from conftest import ScriptedBackend
from grid_game_agent import GridAgent, oracle_of, scan_tokens

import grid_game
from grid_game import CallError, game

EMPTY_IMAGE = "\n".join(["...."] * 4)
FROZEN_LEVEL_0 = (("=",), {"mgy": "left", "whq": "down", "hkb": "right", "uez": "up"}, ("=..=", "....", "=...", "..=."))
FROZEN_ITEMS_SHA256 = "d62b48834989d0c3ea3469679142259178b4805f8439be45116bbdaa9114896c"
FROZEN_MEDIUM_LEVEL_0 = (("jgl", "ojx", "mof", "yok"), {"bqn": "up", "gyx": "right", "sjn": "down", "bad": "left"},
                         ("...$.", ".=.%.", ".....", "...%%", "@.=.."), (".....", ".=...", ".....", "...$%", "....."),
                         {"jgl": "%", "ojx": "=", "mof": "@", "yok": "$"})
FROZEN_MEDIUM_ITEMS_SHA256 = "c36ecb09375f2461e536ae43471b916973845ffd34743f37159d11e246e3bd84"
FROZEN_MEDIUM_HARD_LEVEL_0 = (
    ("myr", "jjm", "ixw", "jpg"),
    {"btx": "teleport_right", "fey": "right", "qrc": "teleport_down", "kzm": "left", "dzn": "down",
     "xxk": "teleport_left", "pyx": "up", "lsn": "teleport_up"},
    {"myr": "=", "jjm": "@", "ixw": "&", "jpg": "#"},
    {(0, 13): "&", (10, 4): "&", (14, 20): "@", (16, 17): "&"},
    {(0, 13): "=", (5, 5): "#", (8, 12): "=", (10, 4): "@", (14, 20): "#", (15, 22): "&", (16, 17): "@", (21, 8): "@"})
FROZEN_MEDIUM_HARD_ITEMS_SHA256 = "888530d96b875b49828d06c019b3343658dc12bd7e5c9d65d11ca34ed5003cef"
FROZEN_HARD_LEVEL_0 = (
    (23, 13),
    ("qni", "vyr", "szb", "xka", "ckx", "rul", "opt", "hxe", "iby", "ftt", "uqx", "dje", "ezv", "dwt", "umn", "xgx",
     "lrp", "brc"),
    {"ezv": "#", "opt": "+", "umn": "-", "dje": "[", "brc": ">", "xka": "!", "iby": "|", "uqx": "<", "vyr": "}",
     "xgx": "{"},
    {"ckx": "up", "dwt": "left", "hxe": "teleport_up", "ftt": "teleport_right", "qni": "down", "lrp": "teleport_left",
     "rul": "right", "szb": "teleport_down"},
    {(11, 17): "+", (39, 8): "|", (44, 3): "}"},
    {(11, 17): "+", (12, 24): "!", (12, 34): "<", (15, 11): "}", (19, 13): ">", (19, 19): "|", (30, 17): "<",
     (34, 49): "{", (39, 8): "{", (41, 39): "-", (44, 3): "[", (47, 10): "#"})
FROZEN_HARD_ITEMS_SHA256 = "1f3b03a4df0e994d86669d64dfa1a34923e0349a319043793e2e7cf3809fb8ce"
FROZEN_HARDER_LEVEL_0 = (
    (78, 54),
    {"diu": "!", "zsc": "(", "tjg": "=", "knx": "}", "maz": "-", "xoh": "[", "mcc": ")", "zlw": "#", "njp": "]",
     "jlp": "+", "hzd": ">", "bke": "~", "kuf": "?", "dog": "%", "kad": "^"},
    {"jzy": "teleport_down", "xlf": "teleport_left", "ihb": "up", "nac": "teleport_right", "omy": "left",
     "vll": "teleport_up", "biz": "right", "qyn": "down", "ntl": "teleport_random"})
FROZEN_HARDER_ITEMS_SHA256 = "a04a821d905a2997a75a6a2b3780524c65cbab3c0b64a3d94d72b226f9e27527"
ENTRIES = {"easy": "grid_game", "super_easy": "grid_game_super_easy", "medium": "grid_game_medium",
           "medium_hard": "grid_game_medium_hard", "hard": "grid_game_hard", "harder": "grid_game_harder"}
HIDDEN_WORDS = {"up", "down", "left", "right", "cursor", "move", "moves", "trial", "trials", "wrap", "edge", "teleport",
                "teleports", "wall", "walls"}
MOVE_EFFECTS = ["down", "left", "right", "up"]
TELEPORT_EFFECTS = ["teleport_down", "teleport_left", "teleport_right", "teleport_up"]
MODES = ["easy", "medium", "medium_hard", "hard", "harder"]
TORUS_MODES = ["easy", "medium"]
WALL_MODES = ["medium_hard", "hard", "harder"]
GAME_TESTS = Path(__file__).resolve().parent / "web"
PAGE_HELPER = Path(__file__).resolve().parent / "grid_game_page.js"
NODE = shutil.which("node")
PAGE_MAX_SEED = 9999
NAME_DRAWN_AGAIN = {"medium": 1097, "medium_hard": 645, "hard": 191, "harder": 255}
MORE_PAGE_SEEDS = [100, 101, *sorted(NAME_DRAWN_AGAIN.values()), 999, 1000, 4321, 9998, PAGE_MAX_SEED]
RANDOM_TOKENS = 300
EDGE_RUNS = 30
LONG_MOVE_RUNS = 1000
DRAW_SEEDS = ["easy:0", "harder:99", "medium_hard:9999", "", "é", 0, 1, 5, 2 ** 32 - 1, 2 ** 32, 2 ** 32 + 5,
              2 ** 53 - 1]
DRAW_CALLS = [["random"] for _ in range(50)] + [["getrandbits", bits] for bits in range(1, 33)] + \
    [["randrange", limit] for limit in [1, 2, 3, 7, 16, 25, 100, 625, 2500, 10000, 2 ** 31 - 1, 2 ** 31, 2 ** 32 - 1]] + \
    [["randrange", 3, 7], ["randint", 1, 2], ["randint", 3, 5], ["randint", 15, 20], ["choice", "abcdefg"],
     ["choice", game.MORE_COLOR_CHARACTERS], ["choices", "abcdefghijklmnopqrstuvwxyz", 30]] + \
    [["sample", population, count] for population, count in [(9, 9), (16, 4), (22, 5), (22, 15), (24, 24), (25, 5),
                                                             (25, 8), (625, 6), (2500, 14), (10000, 20)]]


def item(seed: int, mode: str = "easy") -> dict:
    return {"id": f"{mode}/{seed}", "mode": mode, "seed": seed}


def word_of(level) -> dict:
    return {move: word for word, move in level.actions.items()}


def solution(level) -> str:
    """The tokens that make the target. With teleports, the first 2 tokens move the cursor to (0, 0), and the
    teleport to the left starts each next row in the first column."""
    token_of, word = {level.character(color): color for color in level.colors}, word_of(level)
    teleports = "teleport_up" in word
    to_origin = [word["teleport_up"], word["teleport_left"]] if teleports else []
    back = (word["teleport_left"],) if teleports else ()
    return " ".join(to_origin + scan_tokens(list(level.target), word["down"], word["right"], token_of, back))


def play(backend, seed: int, mode: str = "easy") -> dict:
    session = backend.open_session()
    try:
        return grid_game.run_item(item(seed, mode), session)
    finally:
        session.close()


def colored(image) -> dict:
    return {(row, col): cell for row, line in enumerate(image) for col, cell in enumerate(line) if cell != "."}


def changes(level, tokens: str) -> dict:
    """The cells that the tokens change in the start image, with their new character."""
    image, start = colored(game.run_tokens(level, tokens.split())), colored(level.start)
    return {cell: character for cell, character in image.items() if start.get(cell) != character}


def painted(level, cell: tuple[int, int], color: str) -> tuple[str, ...]:
    """The start image with the character of the color on the cell."""
    rows = [list(line) for line in level.start_image()]
    rows[cell[0]][cell[1]] = level.character(color)
    return tuple("".join(line) for line in rows)


def page_levels() -> list[dict]:
    """The levels of the parity tests: the seeds 0 to 99 of each mode, and more seeds that the page accepts. In each
    level of NAME_DRAWN_AGAIN, the generator draws a color name that is an action word, and draws again."""
    return [{"mode": mode, "seed": seed} for mode in MODES for seed in [*range(100), *MORE_PAGE_SEEDS]]


def page_trials(levels: list[dict]) -> list[dict]:
    """4 token lists for each level: no token, the solution, random words, and runs of one word. The random teleport
    of a list uses the generator of the integer seed `cells`."""
    trials = []
    for wanted in levels:
        level = game.generate_level(wanted["mode"], wanted["seed"])
        words = [*level.colors, *level.actions]
        rng = random.Random(f"tokens:{wanted['mode']}:{wanted['seed']}")
        for tokens in ([], solution(level).split(), rng.choices(words, k=RANDOM_TOKENS), edge_tokens(level, rng)):
            trials.append({**wanted, "tokens": tokens, "cells": wanted["seed"]})
    return trials


def edge_tokens(level, rng: random.Random) -> list[str]:
    """Runs of one random action word, with n to 2 n words in each run, and a random color after each run. On a grid
    of n x n cells, a run of n moves in one direction goes off the grid 1 time or more."""
    words = list(level.actions)
    return [token for _ in range(EDGE_RUNS)
            for token in [rng.choice(words)] * rng.randint(level.size, 2 * level.size) + [rng.choice(level.colors)]]


def long_move_runs(level, tokens: list[str]) -> int:
    """The number of runs of n moves or more in one direction."""
    runs = [len(list(run)) for token, run in itertools.groupby(tokens) if level.actions.get(token) in game.MOVES]
    return sum(length >= level.size for length in runs)


def python_draw(rng: random.Random, name: str, *values):
    """One call of the generator, as grid_game_page.js makes it on the page."""
    if name == "sample":
        return rng.sample(range(values[0]), values[1])
    if name == "choices":
        return rng.choices(values[0], k=values[1])
    return getattr(rng, name)(*values)


@pytest.fixture(scope="module")
def page():
    """The levels, the trial images and the random numbers of the page, from its own scripts in Node."""
    if NODE is None or not (GAME_TESTS / "grid_scripts.js").exists():
        pytest.skip("the parity tests need Node 20 and the folder tests/web/ of the repository")
    levels = page_levels()
    request = {"levels": levels, "trials": page_trials(levels),
               "draws": [{"seed": seed, "calls": DRAW_CALLS} for seed in DRAW_SEEDS]}
    done = subprocess.run([NODE, str(PAGE_HELPER), str(GAME_TESTS)], input=json.dumps(request), capture_output=True,
                          text=True, timeout=300)
    assert done.returncode == 0, done.stderr
    return request, json.loads(done.stdout)


def test_the_page_generator_gives_the_numbers_of_python_random_for_a_text_seed_and_an_integer_seed(page):
    request, answer = page
    for wanted, numbers in zip(request["draws"], answer["draws"]):
        rng = random.Random(wanted["seed"])
        assert numbers == [python_draw(rng, *call) for call in wanted["calls"]], wanted["seed"]


def test_each_level_of_the_page_is_the_level_of_game_py_for_the_seeds_0_to_99_and_more_seeds_of_the_page(page):
    request, answer = page
    assert len(answer["levels"]) == len(MODES) * (100 + len(MORE_PAGE_SEEDS)) and max(MORE_PAGE_SEEDS) == PAGE_MAX_SEED
    for wanted, got in zip(request["levels"], answer["levels"]):
        level = game.generate_level(wanted["mode"], wanted["seed"])
        assert got["record"] == json.loads(json.dumps(asdict(level))), wanted
        assert got["start_image"] == list(level.start_image()) and got["start_cell"] == list(level.start_cell())
        assert got["word_lines"] == level.word_lines()
        assert got["start_text"] == (level.start_image() != game.empty_image(level.size))


def test_in_each_level_of_name_drawn_again_the_generator_draws_an_action_word_for_a_name(monkeypatch):
    drawn, real_words = {}, game.random_words

    def names_with_no_word_taken(rng, count, length, taken=()):
        if taken:
            copy = random.Random()
            copy.setstate(rng.getstate())
            drawn["names"] = real_words(copy, count, length)
        return real_words(rng, count, length, taken)
    monkeypatch.setattr(game, "random_words", names_with_no_word_taken)
    for mode, seed in NAME_DRAWN_AGAIN.items():
        level = game.generate_level(mode, seed)
        assert set(drawn["names"]) & set(level.actions) and not set(level.colors) & set(level.actions), (mode, seed)


def test_the_page_has_the_characters_and_the_prompt_texts_of_game_py(page):
    _, answer = page
    assert answer["texts"] == {"empty": game.EMPTY, "colors": game.COLOR_CHARACTERS,
                               "more_colors": game.MORE_COLOR_CHARACTERS, "start": game.START_TEXT,
                               "output_format": game.OUTPUT_FORMAT}


def test_each_trial_image_and_distance_of_the_page_are_those_of_run_tokens_and_distance(page):
    request, answer = page
    assert len(answer["trials"]) == 4 * len(request["levels"])
    random_teleports = 0
    for wanted, got in zip(request["trials"], answer["trials"]):
        level = game.generate_level(wanted["mode"], wanted["seed"])
        image = game.run_tokens(level, wanted["tokens"], random.Random(wanted["cells"]))
        assert got == {"image": list(image), "distance": game.distance(image, level.target)}, wanted["mode"]
        random_teleports += sum(level.actions.get(token) == game.TELEPORT_RANDOM for token in wanted["tokens"])
    assert [got["distance"] for got in answer["trials"][1::4]] == [0] * len(request["levels"])
    assert random_teleports > 1000


def test_the_runs_of_one_word_of_the_parity_tests_go_off_the_grid_many_times_in_each_mode():
    runs = dict.fromkeys(MODES, 0)
    for wanted in page_trials(page_levels())[3::4]:
        runs[wanted["mode"]] += long_move_runs(game.generate_level(wanted["mode"], wanted["seed"]), wanted["tokens"])
    assert min(runs.values()) > LONG_MOVE_RUNS, runs


def test_a_seed_always_gives_the_same_level():
    assert game.generate_level("easy", 7) == game.generate_level("easy", 7)
    assert game.generate_level("easy", 7) != game.generate_level("easy", 8)


def test_the_levels_of_the_items_do_not_change():
    level = game.generate_level("easy", 0)
    assert (level.colors, level.actions, level.target) == FROZEN_LEVEL_0
    levels = [asdict(game.generate_level(i["mode"], i["seed"])) for i in grid_game.load_items(None)]
    assert hashlib.sha256(json.dumps(levels).encode()).hexdigest() == FROZEN_ITEMS_SHA256


def test_each_easy_level_follows_the_easy_mode():
    for seed in range(1000):
        level = game.generate_level("easy", seed)
        cells = "".join(level.target)
        assert (level.size, level.max_trials, [len(row) for row in level.target]) == (4, 5, [4, 4, 4, 4])
        assert 1 <= len(level.colors) <= 2 and set(cells) - {"."} == set(level.colors)
        assert 2 <= len(cells.replace(".", "")) <= 4
        assert all(c.isascii() and c.isprintable() and not c.isalnum() and c not in ". " for c in level.colors)
        assert sorted(level.actions.values()) == ["down", "left", "right", "up"]
        assert all(len(word) == 3 and word.isascii() and word.isalpha() and word.islower() for word in level.actions)


def test_the_cursor_starts_at_the_top_left_and_a_color_prints_on_its_cell():
    level = game.generate_level("easy", 0)
    color, word = level.colors[0], word_of(level)
    assert game.play_trial(level, color)[1] == f"{color}...\n....\n....\n...."
    assert game.play_trial(level, f"{word['right']} {word['down']} {color}")[1] == f"....\n.{color}..\n....\n...."


@pytest.mark.parametrize("mode", TORUS_MODES)
def test_in_easy_and_medium_a_move_across_each_edge_of_the_grid_goes_to_the_other_side(mode):
    level = game.generate_level(mode, 0)
    word, color, last = word_of(level), level.colors[0], level.size - 1
    crossings = {"up": ([word["up"]], (last, 0)), "left": ([word["left"]], (0, last)),
                 "down": ([word["up"], word["down"], word["down"]], (1, 0)),
                 "right": ([word["left"], word["right"], word["right"]], (0, 1))}
    for edge, (tokens, cell) in crossings.items():
        assert game.run_tokens(level, [*tokens, color]) == painted(level, cell, color), edge


@pytest.mark.parametrize("mode", WALL_MODES)
def test_from_medium_hard_a_move_off_each_edge_of_the_grid_does_nothing_and_the_cursor_stays_on_its_cell(mode):
    level = game.generate_level(mode, 0)
    word, color, last = word_of(level), level.colors[0], level.size - 1
    row, col = level.start_cell()[0] + 3, level.start_cell()[1] + 4
    to_cell = [word["down"]] * 3 + [word["right"]] * 4
    edges = {"up": (0, col), "left": (row, 0), "right": (row, last), "down": (last, col)}
    corners = {("up", "left"): (0, 0), ("up", "right"): (0, last), ("down", "left"): (last, 0),
               ("down", "right"): (last, last)}
    for edge, cell in edges.items():
        at_edge = [*to_cell, word[f"teleport_{edge}"]]
        for count in (0, 1, 2, level.size):
            assert game.run_tokens(level, [*at_edge, *[word[edge]] * count, color]) == painted(level, cell, color)
    for (vertical, horizontal), cell in corners.items():
        at_corner = [word[f"teleport_{vertical}"], word[f"teleport_{horizontal}"]]
        for count in (1, level.size):
            moves = [word[vertical]] * count + [word[horizontal]] * count
            assert game.run_tokens(level, [*at_corner, *moves, color]) == painted(level, cell, color), cell


def test_a_reply_with_another_token_gets_failure_and_the_maximum_distance():
    level = game.generate_level("easy", 0)
    for reply in ["hello", f"{level.colors[0]} .", list(level.actions)[0].upper(), f"`{list(level.actions)[0]}`"]:
        assert game.play_trial(level, reply) == (16, "failure")


def test_the_distance_counts_the_cells_that_are_different_from_the_target():
    assert game.distance(("#...", "..%."), ("....", "..#.")) == 2
    level = game.generate_level("easy", 0)
    assert game.play_trial(level, "") == (len("".join(level.target).replace(".", "")), EMPTY_IMAGE)
    assert game.play_trial(level, solution(level)) == (0, "success")


def test_the_prompt_gives_only_the_colors_the_actions_the_target_and_the_output_format():
    level = game.generate_level("easy", 0)
    prompt = game.build_prompt(level)
    assert prompt == "\n".join([f"Colors: {' '.join(level.colors)}", f"Actions: {' '.join(level.actions)}", "",
                                "Target image:", *level.target, "", game.OUTPUT_FORMAT])
    assert not HIDDEN_WORDS & set(re.findall(r"[a-z]+", prompt.lower()))


def test_the_game_file_runs_with_the_standard_library_only():
    modes = ("easy", "super_easy", "medium", "medium_hard", "hard", "harder")
    code = (f"import sys; sys.path.insert(0, {str(Path(game.__file__).parent)!r}); import game; "
            f"print(*(game.generate_level(mode, 0).size for mode in {modes!r}))")
    done = subprocess.run([sys.executable, "-I", "-S", "-c", code], capture_output=True, text=True)
    assert (done.returncode, done.stdout) == (0, "4 4 5 25 50 100\n"), done.stderr


def test_the_items_are_the_easy_levels_of_a_fixed_list_of_seeds():
    items = grid_game.load_items(None)
    assert grid_game.ENTRIES["easy"].load_items() == items and len(items) == 100
    assert items[:2] == [item(0), item(1)] and items == grid_game.load_items(None)


def test_a_super_easy_level_is_the_easy_level_of_the_same_seed_with_the_name_of_its_effect_as_each_action_word():
    assert replace(game.MODES["super_easy"], plain_words_of=None) == game.MODES["easy"]
    for seed in range(1000):
        easy, level = game.generate_level("easy", seed), game.generate_level("super_easy", seed)
        effects = list(easy.actions.values())
        assert type(level) is game.Level and list(level.actions) == effects
        assert asdict(level) == {**asdict(easy), "mode": "super_easy", "actions": dict(zip(effects, effects))}


def test_the_super_easy_prompt_is_the_easy_prompt_with_the_name_of_its_effect_in_place_of_each_action_word():
    assert game.build_prompt(game.generate_level("super_easy", 0)).splitlines() == [
        "Colors: =", "Actions: left down right up", "", "Target image:", "=..=", "....", "=...", "..=.", "",
        game.OUTPUT_FORMAT]
    for seed in range(100):
        easy = game.generate_level("easy", seed)
        lines = game.build_prompt(easy).splitlines()
        lines[1] = f"Actions: {' '.join(easy.actions.values())}"
        prompt = game.build_prompt(game.generate_level("super_easy", seed))
        assert prompt == "\n".join(lines)
        assert HIDDEN_WORDS & set(re.findall(r"[a-z]+", prompt.lower())) == set(MOVE_EFFECTS)


def test_each_super_easy_action_word_moves_the_cursor_in_the_direction_of_its_name_and_the_grid_is_a_torus():
    level = game.generate_level("super_easy", 0)
    cells = {"right": (0, 1), "down": (1, 0), "down right right": (1, 2), "up": (3, 0), "left": (0, 3),
             "up up left": (2, 3)}
    for moves, cell in cells.items():
        assert game.trial_image(level, f"{moves} =") == painted(level, cell, "="), moves
    for reply in ["Up =", "UP =", "u =", "north =", "mgy ="]:
        assert game.play_trial(level, reply) == (16, "failure"), reply


def test_the_super_easy_items_are_the_levels_of_the_seeds_0_to_29_in_their_own_entry():
    entry = grid_game.ENTRIES["super_easy"]
    assert entry.name == "grid_game_super_easy" and entry.load_items(None) == [item(s, "super_easy") for s in range(30)]
    assert grid_game.load_items(None) == [item(seed) for seed in range(100)]


def test_the_agent_of_the_code_reads_each_super_easy_word_as_its_effect_and_solves_each_level_at_trial_1():
    backend = GridAgent()
    for seed in range(1000):
        result = play(backend, seed, "super_easy")
        assert result["distances"] == [0] and result["game_over_reply"] == "", (seed, result["distances"])
    assert len(backend.sessions) == 1000 and all(session.closed for session in backend.sessions)


def test_the_agent_of_the_code_solves_each_easy_level_at_trial_4_and_replies_with_no_tokens_to_success():
    backend = GridAgent()
    for seed in range(1000):
        result = play(backend, seed)
        assert result["distances"][-1] == 0 and len(result["distances"]) == 4, (seed, result["distances"])
        assert result["game_over_reply"] == ""
    assert all(session.closed for session in backend.sessions) and len(backend.sessions) == 1000


@pytest.mark.parametrize("mode", ["easy", "super_easy", "medium", "medium_hard", "hard", "harder"])
def test_the_level_stops_at_the_first_success_and_the_model_gets_success_but_its_reply_gets_no_distance(mode):
    level = game.generate_level(mode, 0)
    replies = iter(["hello", "", solution(level), "hello"])
    backend = ScriptedBackend(lambda prompt: next(replies))
    result = play(backend, 0, mode)
    start = level.start_image()
    assert backend.prompts == [game.build_prompt(level), "failure", "\n".join(start), "success"]
    assert result["distances"] == [level.size ** 2, game.distance(start, level.target), 0]
    assert result["success"] is True and result["game_over_reply"] == "hello" and backend.closed == 1


@pytest.mark.parametrize("mode", ["easy", "super_easy", "medium", "medium_hard", "hard", "harder"])
def test_after_the_last_allowed_trial_the_model_gets_its_image_and_a_solution_in_the_reply_gets_no_distance(mode):
    level = game.generate_level(mode, 0)
    images = [level.start_image()] * (level.max_trials - 1) + [game.run_tokens(level, [level.colors[0]])]
    replies = iter([""] * (level.max_trials - 1) + [level.colors[0], solution(level)])
    backend = ScriptedBackend(lambda prompt: next(replies))
    result = play(backend, 0, mode)
    assert images[-1] != images[0]
    assert backend.prompts == [game.build_prompt(level), *map("\n".join, images)]
    assert result["distances"] == [game.distance(image, level.target) for image in images]
    assert result["success"] is False and result["game_over_reply"] == solution(level)


@pytest.mark.parametrize("mode", ["easy", "super_easy", "medium", "medium_hard", "hard", "harder"])
def test_after_a_rejected_last_trial_the_model_gets_failure_and_a_solution_in_the_reply_gets_no_distance(mode):
    level = game.generate_level(mode, 0)
    start = level.start_image()
    replies = iter([""] * (level.max_trials - 1) + ["hello", solution(level)])
    backend = ScriptedBackend(lambda prompt: next(replies))
    result = play(backend, 0, mode)
    texts = [game.build_prompt(level)] + ["\n".join(start)] * (level.max_trials - 1) + ["failure"]
    assert backend.prompts == texts
    assert result["distances"] == [game.distance(start, level.target)] * (level.max_trials - 1) + [level.size ** 2]
    assert result["success"] is False and result["game_over_reply"] == solution(level)


def test_a_level_with_no_success_has_one_distance_for_each_trial():
    result = play(ScriptedBackend(lambda prompt: "hello"), 0)
    assert result["distances"] == [16] * 5 and result["success"] is False


@pytest.mark.parametrize("mode", ["easy", "super_easy"])
def test_the_record_keeps_the_distances_the_level_each_reply_and_apart_from_them_the_reply_after_the_last_trial(mode):
    level = game.generate_level(mode, 3)
    replies = iter(["hello", solution(level), "Thank you."])
    result = json.loads(json.dumps(play(ScriptedBackend(lambda prompt: next(replies)), 3, mode)))
    assert list(result) == ["level", "distances", "success", "replies", "usage", "game_over_reply", "game_over_usage"]
    assert result["distances"] == [16, 0] and result["success"] is True
    assert result["replies"] == ["hello", solution(level)] and len(result["usage"]) == 2
    assert result["game_over_reply"] == "Thank you." and result["game_over_usage"] == {"output_tokens": 1}
    assert result["level"] == {"mode": mode, "seed": 3, "size": 4, "colors": list(level.colors),
                               "actions": level.actions, "target": list(level.target), "max_trials": 5}


def test_a_failed_call_of_a_trial_raises_call_error():
    backend = ScriptedBackend(lambda prompt: CallError("usage limit") if prompt == "failure" else "hello")
    with pytest.raises(CallError, match="usage limit"):
        play(backend, 0)
    assert backend.closed == 1 and backend.prompts[-1] == "failure"


class StopError(Exception):
    """An error that is not a failed call."""


def test_an_error_that_is_not_a_failed_call_after_the_last_trial_goes_to_the_caller():
    level = game.generate_level("easy", 0)

    def reply(prompt: str) -> str:
        if prompt == "success":
            raise StopError("the session is not clean")
        return solution(level)
    backend = ScriptedBackend(reply)
    with pytest.raises(StopError, match="not clean"):
        play(backend, 0)
    assert backend.closed == 1 and len(backend.prompts) == 2


def test_the_summary_gives_the_fraction_of_levels_with_a_success_within_each_trial_count():
    distances = [[0], [3, 2, 0], [16, 4, 4, 4, 4]]
    results = [{"level": {"max_trials": 5}, "distances": d, "success": d[-1] == 0} for d in distances]
    assert grid_game.summarize(results) == {"n": 3, "successes": 2,
                                            "success_by_trial": [1 / 3, 1 / 3, 2 / 3, 2 / 3, 2 / 3]}


def hidden_color_counts(level, size: int, effects: list[str], palette: str = game.COLOR_CHARACTERS,
                        max_trials: int = 8) -> tuple[int, int, int, int]:
    """Check the rules of a mode with hidden color names on one level. The result gives its number of colors, of
    cells with a color at the start and in the target, and of start cells with a different color in the target."""
    start, target, characters = "".join(level.start), "".join(level.target), list(level.characters.values())
    pairs = [(cell, goal) for cell, goal in zip(start, target) if cell != "."]
    words = [*level.colors, *level.actions]
    lengths = [len(line) for line in level.start + level.target]
    assert (level.size, level.max_trials, lengths) == (size, max_trials, [size] * 2 * size)
    assert list(level.characters) == list(level.colors) and len(set(words)) == len(words)
    assert len(words) == len(characters) + len(effects)
    assert all(len(word) == 3 and word.isascii() and word.isalpha() and word.islower() for word in words)
    assert sorted(level.actions.values()) == effects
    assert len(set(characters)) == len(characters) and set(characters) <= set(palette)
    assert set(target) - {"."} == set(characters) and set(start) - {"."} <= set(characters)
    assert all(goal != "." for _, goal in pairs)
    return len(characters), len(pairs), len(target) - target.count("."), sum(cell != goal for cell, goal in pairs)


def test_each_medium_level_follows_the_medium_mode_and_each_value_of_each_range_occurs():
    counts = [hidden_color_counts(game.generate_level("medium", seed), 5, MOVE_EFFECTS) for seed in range(1000)]
    assert [sorted(set(column)) for column in zip(*counts)] == [[3, 4, 5], [2, 3, 4], [5, 6, 7, 8], [1, 2, 3, 4]]


def test_a_color_name_is_never_an_action_word():
    names = game.random_words(random.Random(0), 3, 1, taken=tuple("abcdefghijklmnopqrstuvw"))
    assert sorted(names) == ["x", "y", "z"]


def test_the_medium_levels_of_the_items_do_not_change():
    level = game.generate_level("medium", 0)
    assert (level.colors, level.actions, level.target, level.start, level.characters) == FROZEN_MEDIUM_LEVEL_0
    items = grid_game.ENTRIES["medium"].load_items(None)
    levels = [asdict(game.generate_level(i["mode"], i["seed"])) for i in items]
    assert hashlib.sha256(json.dumps(levels).encode()).hexdigest() == FROZEN_MEDIUM_ITEMS_SHA256


@pytest.mark.parametrize("mode", ["medium", "medium_hard", "hard", "harder"])
def test_the_items_of_a_mode_are_its_levels_of_the_seeds_0_to_99_in_its_own_entry(mode):
    entry = grid_game.ENTRIES[mode]
    items = entry.load_items(None)
    assert entry.name == ENTRIES[mode] and items[0] == item(0, mode)
    assert [i["id"] for i in items] == [f"{mode}/{seed}" for seed in range(100)]


@pytest.mark.parametrize("mode", ["medium", "medium_hard"])
def test_the_prompt_of_a_mode_with_hidden_names_gives_the_names_and_the_start_sentence_but_not_the_start_image(mode):
    for seed in range(100):
        level = game.generate_level(mode, seed)
        prompt = game.build_prompt(level)
        assert prompt == "\n".join([f"Colors: {' '.join(level.colors)}", f"Actions: {' '.join(level.actions)}", "",
                                    game.START_TEXT, "", "Target image:", *level.target, "", game.OUTPUT_FORMAT])
        assert "\n".join(level.start) not in prompt
        assert not set(prompt.replace("\n".join(level.target), "")) & set(game.COLOR_CHARACTERS)
        assert not HIDDEN_WORDS & set(re.findall(r"[a-z]+", prompt.lower()))


def test_a_medium_trial_starts_from_the_start_image_and_a_name_prints_its_hidden_character():
    level = game.generate_level("medium", 0)
    name, word, character = level.colors[0], word_of(level), level.characters[level.colors[0]]
    image = [list(line) for line in level.start]
    image[0][0] = image[1][1] = character
    assert game.play_trial(level, "") == (game.distance(level.start, level.target), "\n".join(level.start))
    assert game.play_trial(level, f"{name} {word['down']} {word['right']} {name}")[1] == "\n".join(map("".join, image))
    assert game.play_trial(level, character) == (25, "failure")
    assert game.play_trial(level, solution(level)) == (0, "success")


@pytest.mark.parametrize("mode, size", [("medium", 5), ("medium_hard", 25)])
def test_the_record_of_a_level_with_hidden_names_also_keeps_the_start_image_and_the_character_of_each_name(mode, size):
    level = game.generate_level(mode, 3)
    replies = iter(["hello", solution(level), "Thank you."])
    result = json.loads(json.dumps(play(ScriptedBackend(lambda prompt: next(replies)), 3, mode)))
    assert result["distances"] == [size ** 2, 0] and result["replies"] == ["hello", solution(level)]
    assert result["level"] == {"mode": mode, "seed": 3, "size": size, "colors": list(level.colors),
                               "actions": level.actions, "target": list(level.target), "max_trials": 8,
                               "start": list(level.start), "characters": level.characters}


def test_the_agent_of_the_code_solves_each_medium_level_in_7_trials_or_fewer_and_replies_with_no_tokens_to_success():
    backend = GridAgent()
    for seed in range(1000):
        result = play(backend, seed, "medium")
        assert result["distances"][-1] == 0 and len(result["distances"]) <= 7, (seed, result["distances"])
        assert result["game_over_reply"] == ""
    assert len(backend.sessions) == 1000 and all(session.closed for session in backend.sessions)


def test_each_medium_hard_level_follows_the_medium_hard_mode_and_each_value_of_each_range_occurs():
    effects = sorted(MOVE_EFFECTS + TELEPORT_EFFECTS)
    counts = [hidden_color_counts(game.generate_level("medium_hard", seed), 25, effects) for seed in range(1000)]
    assert [sorted(set(column)) for column in zip(*counts)] == [[3, 4, 5], [2, 3, 4], [5, 6, 7, 8], [1, 2, 3, 4]]


def test_the_medium_hard_levels_of_the_items_do_not_change():
    level = game.generate_level("medium_hard", 0)
    assert (level.colors, level.actions, level.characters, colored(level.start),
            colored(level.target)) == FROZEN_MEDIUM_HARD_LEVEL_0
    items = grid_game.ENTRIES["medium_hard"].load_items(None)
    levels = [asdict(game.generate_level(i["mode"], i["seed"])) for i in items]
    assert hashlib.sha256(json.dumps(levels).encode()).hexdigest() == FROZEN_MEDIUM_HARD_ITEMS_SHA256


def test_each_teleport_moves_the_cursor_to_the_edge_of_the_grid_in_its_direction_and_a_second_use_stays_there():
    level = game.generate_level("medium_hard", 0)
    word, name = word_of(level), level.colors[0]
    to_cell = f"{word['down']} " * 3 + f"{word['right']} " * 4
    edges = {"teleport_up": (0, 4), "teleport_left": (3, 0), "teleport_right": (3, 24), "teleport_down": (24, 4)}
    for teleport, cell in edges.items():
        assert changes(level, f"{to_cell} {word[teleport]} {name}") == {cell: "="}
        assert changes(level, f"{to_cell} {word[teleport]} {word[teleport]} {name}") == {cell: "="}
    assert changes(level, f"{word['up']} {word['left']} {name}") == {(0, 0): "="}


def test_the_agent_of_the_code_solves_each_medium_hard_level_in_6_trials_or_fewer_and_replies_with_no_tokens():
    backend = GridAgent()
    for seed in range(1000):
        result = play(backend, seed, "medium_hard")
        assert result["distances"][-1] == 0 and len(result["distances"]) <= 6, (seed, result["distances"])
        assert result["game_over_reply"] == ""
    assert len(backend.sessions) == 1000 and all(session.closed for session in backend.sessions)


def test_each_hard_level_follows_the_hard_mode_and_each_value_of_each_range_occurs():
    levels = [game.generate_level("hard", seed) for seed in range(1000)]
    effects, palette = sorted(MOVE_EFFECTS + TELEPORT_EFFECTS), game.MORE_COLOR_CHARACTERS
    counts = [hidden_color_counts(level, 50, effects, palette) for level in levels]
    assert [sorted(set(column)) for column in zip(*counts)] == [[10], [3, 4, 5], [10, 11, 12, 13, 14], [1, 2, 3, 4, 5]]
    assert {character for level in levels for character in level.characters.values()} == set(palette)
    assert len(palette) >= 15 and set(game.COLOR_CHARACTERS) < set(palette)
    assert all(c.isascii() and c.isprintable() and not c.isalnum() and c not in ". " for c in palette)
    assert all(sorted(level.words) == sorted([*level.colors, *level.actions]) for level in levels)
    assert {level.cursor[0] for level in levels} == {level.cursor[1] for level in levels} == set(range(50))


def test_the_hard_levels_of_the_items_do_not_change():
    level = game.generate_level("hard", 0)
    assert level.colors == ("ezv", "opt", "umn", "dje", "brc", "xka", "iby", "uqx", "vyr", "xgx")
    assert (level.cursor, level.words, level.characters, level.actions, colored(level.start),
            colored(level.target)) == FROZEN_HARD_LEVEL_0
    levels = [asdict(game.generate_level(i["mode"], i["seed"])) for i in grid_game.ENTRIES["hard"].load_items(None)]
    assert hashlib.sha256(json.dumps(levels).encode()).hexdigest() == FROZEN_HARD_ITEMS_SHA256


@pytest.mark.parametrize("mode, words", [("hard", 18), ("harder", 24)])
def test_the_hard_prompt_gives_all_the_hidden_words_in_one_mixed_list_but_not_the_start_image_or_the_cursor(mode,
                                                                                                           words):
    levels = [game.generate_level(mode, seed) for seed in range(100)]
    for level in levels:
        prompt = game.build_prompt(level)
        assert prompt == "\n".join([f"Colors and actions: {' '.join(level.words)}", "", game.START_TEXT, "",
                                    "Target image:", *level.target, "", game.OUTPUT_FORMAT])
        assert not set(prompt.replace("\n".join(level.target), "")) & set(game.MORE_COLOR_CHARACTERS)
        assert not HIDDEN_WORDS & set(re.findall(r"[a-z]+", prompt.lower()))
    names_at = [{level.words[position] in level.characters for level in levels} for position in range(words)]
    assert names_at == [{True, False}] * words


def test_each_trial_of_a_hard_level_starts_with_the_cursor_on_the_start_cell_of_the_level():
    level = game.generate_level("hard", 0)
    word, name = word_of(level), level.colors[0]
    assert changes(level, name) == {(23, 13): "#"}
    assert changes(level, f"{word['up']} {word['left']} {name}") == {(22, 12): "#"}
    assert changes(level, f"{word['teleport_up']} {word['teleport_left']} {name}") == {(0, 0): "#"}
    assert game.play_trial(level, f"{name} {word['up']}") == game.play_trial(level, f"{name} {word['up']}")


def test_the_record_of_a_hard_level_also_keeps_the_start_cell_of_the_cursor_and_the_mixed_list_of_words():
    level = game.generate_level("hard", 3)
    replies = iter(["hello", solution(level), "Thank you."])
    result = json.loads(json.dumps(play(ScriptedBackend(lambda prompt: next(replies)), 3, "hard")))
    assert result["distances"] == [2500, 0] and result["replies"] == ["hello", solution(level)]
    assert result["level"] == {"mode": "hard", "seed": 3, "size": 50, "colors": list(level.colors),
                               "actions": level.actions, "target": list(level.target), "max_trials": 8,
                               "start": list(level.start), "characters": level.characters,
                               "cursor": list(level.cursor), "words": list(level.words)}
    assert "images" not in result


def test_the_agent_of_the_code_with_the_oracle_solves_each_hard_level_at_trial_1_and_replies_with_no_tokens():
    backend = GridAgent(oracle_of(("hard",), range(1000)))
    for seed in range(1000):
        result = play(backend, seed, "hard")
        assert result["distances"] == [0] and result["game_over_reply"] == "", (seed, result["distances"])
    assert len(backend.sessions) == 1000 and all(session.closed for session in backend.sessions)


def test_each_harder_level_follows_the_harder_mode_and_each_value_of_each_range_occurs():
    levels = [game.generate_level("harder", seed) for seed in range(1000)]
    effects = sorted(MOVE_EFFECTS + TELEPORT_EFFECTS + ["teleport_random"])
    counts = [hidden_color_counts(level, 100, effects, game.MORE_COLOR_CHARACTERS, 10) for level in levels]
    assert [sorted(set(column)) for column in zip(*counts)] == [[15], [4, 5, 6], list(range(15, 21)), list(range(1, 7))]
    assert {character for level in levels for character in level.characters.values()} == set(game.MORE_COLOR_CHARACTERS)
    assert all(sorted(level.words) == sorted([*level.colors, *level.actions]) for level in levels)
    assert {level.cursor[0] for level in levels} == {level.cursor[1] for level in levels} == set(range(100))


def test_the_harder_levels_of_the_items_do_not_change():
    level = game.generate_level("harder", 0)
    assert (level.cursor, level.characters, level.actions) == FROZEN_HARDER_LEVEL_0
    items = grid_game.ENTRIES["harder"].load_items(None)
    levels = [asdict(game.generate_level(i["mode"], i["seed"])) for i in items]
    assert hashlib.sha256(json.dumps(levels).encode()).hexdigest() == FROZEN_HARDER_ITEMS_SHA256


def test_the_random_teleport_moves_the_cursor_to_a_new_random_cell_of_the_generator_at_each_use():
    level = game.generate_level("harder", 0)
    reply = " ".join([word_of(level)["teleport_random"], level.colors[0]] * 3)
    first = game.trial_image(level, reply, random.Random(5))
    assert len(changes(level, reply)) <= 3 and first == game.trial_image(level, reply, random.Random(5))
    generator = random.Random(5)
    assert [game.trial_image(level, reply, generator) == first for _ in range(2)] == [True, False]
    cells = [game.move_cursor("teleport_random", 0, 0, 100, generator) for _ in range(3000)]
    assert {row for row, _ in cells} == {col for _, col in cells} == set(range(100))


def test_the_random_cells_do_not_come_from_the_seed_of_the_level():
    level = game.generate_level("harder", 0)
    reply = " ".join([word_of(level)["teleport_random"], level.colors[0]] * 5)
    images = [game.trial_image(game.generate_level("harder", 0), reply) for _ in range(2)]
    assert images[0] != images[1] and images[0] != game.trial_image(level, reply)


def test_2_trials_of_a_harder_level_with_the_same_reply_give_2_images_and_the_record_keeps_the_image_of_each_trial(
        monkeypatch):
    monkeypatch.setattr(game, "RANDOM_CELLS", random.Random(7))
    level = game.generate_level("harder", 3)
    random_reply = " ".join([word_of(level)["teleport_random"], level.colors[0]] * 2)
    replies = iter(["hello", random_reply, random_reply, solution(level), "Thank you."])
    result = json.loads(json.dumps(play(ScriptedBackend(lambda prompt: next(replies)), 3, "harder")))
    images = result["images"]
    assert list(result) == ["level", "distances", "success", "replies", "usage", "game_over_reply", "game_over_usage",
                            "images"]
    assert images[0] is None and images[1] != images[2] and images[3] == list(level.target)
    assert result["distances"] == [10000] + [game.distance(image, level.target) for image in images[1:]]
    assert result["replies"] == ["hello", random_reply, random_reply, solution(level)] and result["success"] is True


def test_the_agent_of_the_code_with_the_oracle_solves_each_harder_level_at_trial_1_and_replies_with_no_tokens():
    backend = GridAgent(oracle_of(("harder",), range(200)))
    for seed in range(200):
        result = play(backend, seed, "harder")
        assert result["distances"] == [0] and result["game_over_reply"] == "", (seed, result["distances"])
        assert result["images"] == [game.generate_level("harder", seed).target]
    assert len(backend.sessions) == 200 and all(session.closed for session in backend.sessions)
