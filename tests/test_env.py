"""Tests of GridGameEnv, the interface for reinforcement learning."""
import random

import pytest
from conftest import ScriptedBackend
from grid_game_agent import GridAgent
from test_grid_game import play, solution

from grid_game import GridGameEnv, game


def test_reset_gives_the_prompt_and_each_step_gives_the_feedback_and_the_distance_of_the_benchmark():
    for mode in game.MODES:
        level = game.generate_level(mode, 2)
        replies = ["hello", "", level.colors[0], solution(level)]
        backend = ScriptedBackend(lambda prompt, scripted=iter(replies + ["thanks"]): next(scripted))
        record = play(backend, 2, mode)
        env = GridGameEnv(mode, random.Random(0))
        assert env.reset(2) == backend.prompts[0] == game.build_prompt(level)
        steps = [env.step(reply) for reply in replies[:len(record["distances"])]]
        assert [message for message, _, _, _ in steps] == backend.prompts[1:]
        assert [info["distance"] for _, _, _, info in steps] == record["distances"]
        assert [reward for _, reward, _, _ in steps] == [0.0] * (len(steps) - 1) + [1.0]
        assert [done for _, _, done, _ in steps] == [False] * (len(steps) - 1) + [True]


def test_the_episode_ends_after_the_last_trial_and_a_step_after_the_end_or_before_reset_is_refused():
    env = GridGameEnv("medium")
    with pytest.raises(RuntimeError, match="reset"):
        env.step("")
    env.reset(0)
    steps = [env.step("hello") for _ in range(8)]
    assert [done for _, _, done, _ in steps] == [False] * 7 + [True]
    assert steps[-1] == ("failure", 0.0, True, {"distance": 25, "success": False, "trial": 8, "max_trials": 8,
                                                "image": None})
    with pytest.raises(RuntimeError, match="reset"):
        env.step("")
    assert env.reset(1) == game.build_prompt(game.generate_level("medium", 1)) and env.trial == 0


def test_the_agent_of_the_code_solves_each_easy_level_at_trial_4_through_the_env():
    env, agent = GridGameEnv("easy"), GridAgent()
    for seed in range(100):
        session, message, done = agent.open_session(), env.reset(seed), False
        while not done:
            message, reward, done, info = env.step(session.send(message).text)
        assert (reward, info["trial"], message) == (1.0, 4, "success"), seed


def test_the_generator_of_the_env_gives_the_cells_of_the_random_teleport():
    level = game.generate_level("harder", 0)
    teleport = next(word for word, effect in level.actions.items() if effect == game.TELEPORT_RANDOM)
    reply = " ".join([teleport, level.colors[0]] * 3)
    env = GridGameEnv("harder", random.Random(5))
    env.reset(0)
    assert env.step(reply)[3]["image"] == game.trial_image(level, reply, random.Random(5))


def test_an_unknown_mode_is_refused():
    with pytest.raises(ValueError, match="unknown mode"):
        GridGameEnv("impossible")
