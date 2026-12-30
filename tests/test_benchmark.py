"""Tests of the interface of the benchmark for a caller with its own session, reply and error classes."""
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

import pytest
from test_grid_game import solution

import grid_game
from grid_game import game

ROOT = Path(__file__).resolve().parents[1]


@dataclass
class OtherReply:
    text: str
    usage: dict


class OtherCallError(Exception):
    """The failed call of the session of a caller."""


class OtherSession:
    def __init__(self, replies):
        self.replies = iter(replies)

    def send(self, text: str) -> OtherReply:
        reply = next(self.replies)
        if isinstance(reply, BaseException):
            raise reply
        return OtherReply(reply, {"tokens": len(reply)})


def test_a_session_with_other_reply_and_error_classes_gives_the_record_of_the_level():
    level = game.generate_level("medium_hard", 4)
    item = {"id": "medium_hard/4", "mode": "medium_hard", "seed": 4}
    session = OtherSession(["hello", solution(level), OtherCallError("limit")])
    record = grid_game.run_item(item, session, call_error=OtherCallError)
    assert record["distances"] == [625, 0] and record["success"] is True
    assert record["usage"] == [{"tokens": 5}, {"tokens": len(solution(level))}]
    assert record["game_over_error"] == "limit" and "game_over_reply" not in record


def test_a_failed_trial_call_raises_the_error_of_the_session_and_another_error_after_the_last_trial_goes_on():
    item = {"id": "easy/0", "mode": "easy", "seed": 0}
    with pytest.raises(OtherCallError):
        grid_game.run_item(item, OtherSession(["hello", OtherCallError("limit")]), call_error=OtherCallError)
    with pytest.raises(OtherCallError):
        grid_game.run_item(item, OtherSession([solution(game.generate_level("easy", 0)), OtherCallError("x")]))


def test_the_6_entries_give_the_names_the_seeds_and_the_item_ids_of_each_mode():
    names = {mode: entry.name for mode, entry in grid_game.ENTRIES.items()}
    assert names == {"super_easy": "grid_game_super_easy", "easy": "grid_game", "medium": "grid_game_medium",
                     "medium_hard": "grid_game_medium_hard", "hard": "grid_game_hard", "harder": "grid_game_harder"}
    assert list(grid_game.ENTRIES) == list(game.MODES)[:1] + ["easy"] + list(game.MODES)[2:]
    assert [len(entry.load_items()) for entry in grid_game.ENTRIES.values()] == [30, 100, 100, 100, 100, 100]
    assert grid_game.ENTRIES["hard"].load_items()[7] == {"id": "hard/7", "mode": "hard", "seed": 7}


def test_the_package_runs_with_the_standard_library_only():
    code = (f"import sys; sys.path.insert(0, {str(ROOT)!r}); import grid_game, grid_game.cli, grid_game.env; "
            "print(len(grid_game.ENTRIES))")
    done = subprocess.run([sys.executable, "-I", "-S", "-c", code], capture_output=True, text=True)
    assert (done.returncode, done.stdout) == (0, "6\n"), done.stderr
