"""The grid game as an environment for reinforcement learning (RL). One episode is one level, and one step is one
trial.

reset(seed) gives the first message: the prompt of the level. step(reply) plays the reply as one trial. It gives the
next message, the reward, the end flag and an info dict. The messages are the messages of the benchmark: the image
of the trial, "success" or "failure". The reward is 1.0 for a success, else 0.0. The episode ends at the first
success or after the last trial. The info dict gives the distance to the target, the success, the trial number, the
maximum number of trials and the image of the trial (None for a rejected reply).
"""
import random

from . import game


class GridGameEnv:
    """The levels of one mode. `rng` gives the cells of the random teleport, else game.RANDOM_CELLS does."""

    def __init__(self, mode: str = "easy", rng: random.Random | None = None):
        if mode not in game.MODES:
            raise ValueError(f"unknown mode {mode!r}: use one of {', '.join(game.MODES)}")
        self.mode, self.rng = mode, rng
        self.level, self.trial, self.done = None, 0, True

    def reset(self, seed: int) -> str:
        """Start the level of the seed, and give its prompt."""
        self.level, self.trial, self.done = game.generate_level(self.mode, seed), 0, False
        return game.build_prompt(self.level)

    def step(self, reply: str) -> tuple[str, float, bool, dict]:
        """Play one reply as one trial. return: (the next message, the reward, the end flag, the info dict)"""
        if self.done:
            raise RuntimeError("the level is not started or is over: call reset(seed)")
        image = game.trial_image(self.level, reply, self.rng)
        gap, message = game.score_image(self.level, image)
        self.trial += 1
        self.done = gap == 0 or self.trial == self.level.max_trials
        info = {"distance": gap, "success": gap == 0, "trial": self.trial, "max_trials": self.level.max_trials,
                "image": image}
        return message, float(gap == 0), self.done, info
