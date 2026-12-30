"""The grid game: an agent finds the effect of hidden action words from its trials, then makes a target image.

- game: the rules and the level generator. This file uses only the standard library.
- benchmark: the items of each of the 6 modes, the play of one level in a session, and the summary.
- env: GridGameEnv, the interface for reinforcement learning (reset and step).
- api: a client of an API of the OpenAI chat format.
- cli: the command `python -m grid_game`, which tests a model through such an API.
"""
from . import game
from .api import ApiClient, CallError, Reply
from .benchmark import (ENTRIES, MODE, NAME, SEEDS, Entry, fetch, game_over_fields, game_over_reply, load_items,
                        mode_items, play_level, run_item, summarize)
from .env import GridGameEnv

__all__ = ["ENTRIES", "MODE", "NAME", "SEEDS", "ApiClient", "CallError", "Entry", "GridGameEnv", "Reply", "fetch",
           "game", "game_over_fields", "game_over_reply", "load_items", "mode_items", "play_level", "run_item",
           "summarize"]
