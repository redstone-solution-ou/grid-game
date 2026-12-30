"""The benchmark of the grid game: the items of each mode, the play of one level, and the summary of the results.

One item is the level of one seed, thus each model gets the same levels. ENTRIES gives one entry for each mode,
with its name, its mode and its seeds. One level is one multi-turn session, with one turn for each trial and one
turn for the feedback of the last trial. A session has send(text), which gives an object with `text` and `usage`.
A failed call of a trial raises its error, thus the caller records an error and a new run plays the level again.
A failed call after the last trial keeps the record of the trials, with the error text. `call_error` gives the
exception of a failed call: CallError of api.py, or the error class of the session of the caller.
"""
from dataclasses import asdict, dataclass

from . import game
from .api import CallError, Reply

NAME = "grid_game"
MODE = "easy"
SEEDS = range(100)


@dataclass(frozen=True)
class Entry:
    """The levels of one mode: one item for each seed of `seeds`. The id of an item is "<mode>/<seed>"."""

    name: str
    mode: str
    seeds: range = SEEDS

    def load_items(self, data_dir=None) -> list[dict]:
        """One item for each seed of the entry."""
        return mode_items(self.mode, self.seeds)

    def fetch(self, data_dir=None) -> None:
        """There is nothing to download: the seeds give the levels."""
        print(f"[{self.name}] nothing to download: the seeds give the levels")


ENTRIES = {entry.mode: entry for entry in (
    Entry("grid_game_super_easy", "super_easy", range(30)), Entry(NAME, MODE), Entry("grid_game_medium", "medium"),
    Entry("grid_game_medium_hard", "medium_hard"), Entry("grid_game_hard", "hard"),
    Entry("grid_game_harder", "harder"))}


def fetch(data_dir=None) -> None:
    """There is nothing to download: the seeds give the levels."""
    ENTRIES[MODE].fetch(data_dir)


def load_items(data_dir=None) -> list[dict]:
    """One item for each seed of SEEDS, in the easy mode."""
    return mode_items(MODE)


def mode_items(mode: str, seeds: range = SEEDS) -> list[dict]:
    """The level of each seed in a mode, by default of each seed of SEEDS."""
    return [{"id": f"{mode}/{seed}", "mode": mode, "seed": seed} for seed in seeds]


def play_level(level: game.Level, session, call_error=CallError) -> tuple[list[int], list, list[Reply], object]:
    """Send the prompt, then the feedback of each trial, until the first success or the last trial. The feedback of
    the last trial also goes to the model, but the reply to it is not a trial.

    return: (the distance, the image and the reply of each trial, the reply to the last feedback or its error)
    """
    distances, images, replies, message = [], [], [], game.build_prompt(level)
    for _ in range(level.max_trials):
        replies.append(session.send(message))
        images.append(game.trial_image(level, replies[-1].text))
        gap, message = game.score_image(level, images[-1])
        distances.append(gap)
        if gap == 0:
            break
    return distances, images, replies, game_over_reply(session, message, call_error)


def game_over_reply(session, message: str, call_error=CallError):
    """The reply to the feedback of the last trial. A failed call gives its error, thus the record keeps the trials.
    An error that is not a `call_error` goes to the caller."""
    try:
        return session.send(message)
    except call_error as error:
        return error


def run_item(item: dict, session, call_error=CallError) -> dict:
    """Play one level in one multi-turn session, and give its record. The caller opens and closes the session. A
    trial with the random teleport is not deterministic, thus the record of a level with the random teleport also
    keeps the image of each trial."""
    level = game.generate_level(item["mode"], item["seed"])
    distances, images, replies, game_over = play_level(level, session, call_error)
    record = {"level": asdict(level), "distances": distances, "success": distances[-1] == 0,
              "replies": [reply.text for reply in replies], "usage": [reply.usage for reply in replies],
              **game_over_fields(game_over)}
    return {**record, "images": images} if game.TELEPORT_RANDOM in level.actions.values() else record


def game_over_fields(game_over) -> dict:
    """The text and the token use of the reply to the feedback of the last trial, or the error text of this call."""
    if isinstance(game_over, BaseException):
        return {"game_over_error": str(game_over)}
    return {"game_over_reply": game_over.text, "game_over_usage": game_over.usage}


def summarize(results: list[dict]) -> dict:
    """The levels with a success, and `success_by_trial`: for k from 1 to the maximum number of trials,
    the fraction of the levels with a success in k trials or less."""
    trials = max(result["level"]["max_trials"] for result in results)
    by_trial = [sum(0 in r["distances"][:count] for r in results) / len(results) for count in range(1, trials + 1)]
    return {"n": len(results), "successes": sum(r["success"] for r in results), "success_by_trial": by_trial}
