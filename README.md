# The grid game

## The game

![The web page of the grid game after 1 of 8 trials: the target image with 5 colors, the color words and the action words, and the image of the last trial with its wrong cells](doc/game.png)

You get a target image on a grid, the colors and some action words. Each action word has a hidden effect on a cursor. You write a list of words, and the game shows the image that they make. Find the effect of each word from your trials, then make the target image before the last trial.

**Play it: [web/index.html](web/index.html)**. Download this file, then open it in a web browser.

A language model plays the same game in text. Thus the repository is also an environment to test and train language models.

The repository holds:

- `grid_game/`: a Python package. It uses only the standard library of Python 3.10 or newer.
- `web/index.html`: the web page of the game, for a person. It is one file and it opens with no server.
- `tests/`: the tests of the package and of the page.
- `doc/scores.md`: the scores of one model in each mode ([Scores](doc/scores.md)).

## The rules

- A level gives a target image on a grid of n × n cells, 1 or more colors and 4 action words. The dot `.` is an empty cell.
- Each action word moves the cursor up, left, right or down. The prompt does not give this meaning.
- The cursor starts at the top-left cell. A color prints its character on the cell of the cursor.
- A trial is one reply: a list of tokens, with a space between 2 tokens. Each token is a color or an action word.
- The game runs the tokens from the start image, then it sends back the image of the trial. A reply with a token that is not a color or an action word gets "failure". The target image gets "success".
- The level stops at the first success, or after the last trial. The model also gets the feedback of the last trial, but its reply to it is not a trial.
- The distance of a trial is the number of cells that are different from the target. A rejected reply gets the maximum distance, n × n. A distance of 0 is a success.

The 6 modes, from the easiest to the hardest:

| Mode | Grid | Trials | Levels (seeds) | Differences from the mode before |
|---|---|---|---|---|
| `super_easy` | 4 × 4 | 5 | 30 (0 to 29) | The easy level of the same seed, but each action word is the name of its effect |
| `easy` | 4 × 4 | 5 | 100 (0 to 99) | 1 or 2 colors on 2 to 4 cells. A move across an edge goes to the other side |
| `medium` | 5 × 5 | 8 | 100 (0 to 99) | 3 to 5 colors with hidden names. The grid has colors at the start, and the prompt does not show them |
| `medium_hard` | 25 × 25 | 8 | 100 (0 to 99) | 4 more action words: the teleports to an edge. A move off the grid does nothing |
| `hard` | 50 × 50 | 8 | 100 (0 to 99) | 10 colors. The cursor starts on a hidden cell. The prompt gives the colors and the actions in one list |
| `harder` | 100 × 100 | 10 | 100 (0 to 99) | 15 colors and a 9th action word: a teleport to a random cell |

A mode and a seed always give the same level. `grid_game/game.py` gives the rules, the level generator and the values of each mode (`MODES`).

## Install

```bash
pip install git+https://github.com/redstone-solution-ou/grid-game
```

From a copy of the repository, `pip install .` also installs the package. With no install, the package works when the repository root is on `sys.path`.

## Play the page

Open `web/index.html` in a web browser. The page has the modes easy to harder, and the seeds 0 to 9999. A mode and a seed give the level of the package. The page uses no network and writes no data in the browser.

The page shows the prompt of the model: the words, the target image and, from medium, the start text. After each trial, it shows the image of the trial, its distance and the different cells. It never shows the hidden effects, the start image or the start cell.

## Test a model

The command plays the levels of one mode with a model behind an API of the OpenAI chat format, for example vLLM, llama.cpp or OpenRouter. Each level is one multi-turn session.

```bash
export OPENAI_API_KEY=<key>
python -m grid_game --base-url http://localhost:8000/v1 --model <model> --mode medium --limit 10 --output medium.json
```

| Flag | Value |
|---|---|
| `--base-url` | The root of the API. The default is `http://localhost:8000/v1`. |
| `--model` | The model id of the API. |
| `--mode` | One of the 6 modes. The default is `easy`. |
| `--limit` | Play only the first N levels of the mode. |
| `--api-key-env` | The environment variable with the API key. The default is `OPENAI_API_KEY`. With no key, the request has no `Authorization` header. |
| `--timeout` | The seconds for each model call. The default is 1800. |
| `--output` | The JSON result file. The default is `<entry name>.json`, for example `grid_game_medium.json`. |

The command writes the result file after each level. The file gives the counts, the summary and the record of each level. A failed call gives an `error` record for its level, and then the exit code is 1. A server error or a lost connection gets 2 new tries.

The summary gives `successes`, the number of levels with a success. It also gives `success_by_trial`: for k from 1 to the maximum number of trials, the fraction of the levels with a success in k trials or less.

The record of a level holds these fields:

- `level`: the mode, the seed, the size, the colors, the target, the maximum number of trials and `actions`, the hidden effect of each action word. From medium, it also holds `start`, the start image, and `characters`, the character of each color name. From hard, it also holds `cursor`, the start cell, and `words`, the word list of the prompt.
- `distances`: the distance of each trial. `success` is `true` when the last distance is 0.
- `replies` and `usage`: the text and the token use of the reply of each trial.
- `game_over_reply` and `game_over_usage`: the reply to the feedback of the last trial. After a failed call, `game_over_error` gives the error text.
- `images`: only in harder, the image of each trial, because the random teleport makes a trial that is not deterministic.

### Use your own session

`grid_game.run_item(item, session, call_error)` plays one level in your session and gives its record. The session must have `send(text)`, which gives an object with `text` and `usage`. `call_error` is the exception class of a failed call of your session. After the last trial, such an error goes into the record. During a trial, it goes to the caller.

```python
import grid_game

entry = grid_game.ENTRIES["medium"]
records = [grid_game.run_item(item, my_session(), call_error=MyCallError) for item in entry.load_items()]
print(grid_game.summarize(records))
```

## Train a model

`GridGameEnv` is the interface for reinforcement learning (RL). One episode is one level, and one step is one trial.

```python
from grid_game import GridGameEnv

env = GridGameEnv("easy")
message = env.reset(1000)
done = False
while not done:
    reply = "..."  # the reply of the model to the message
    message, reward, done, info = env.step(reply)
```

- `reset(seed)` gives the prompt of the level.
- `step(reply)` gives the next message, the reward, the end flag and the info dict. The messages are the messages of the benchmark.
- The reward is 1.0 for a success, else 0.0. The episode ends at the first success or after the last trial.
- `info` gives `distance`, `success`, `trial`, `max_trials` and `image`. Use the distance to make a reward that changes more gradually.
- `GridGameEnv(mode, rng)` takes a `random.Random` for the random teleport of harder. With no `rng`, the cells are not deterministic.

Train on seeds that the benchmark does not use, for example from 1000. The benchmark uses the seeds 0 to 99.

## Run the tests

The Python tests need pytest. The parity tests also need Node 20: they run the scripts of the page in Node and compare its levels and images with `game.py`. They skip when `node` is missing.

```bash
pip install pytest
python -m pytest
node --test tests/web/*.test.js
```

`tests/grid_game_agent.py` is an agent that the code controls. It plays through the session interface and gets a success on each level of each mode. In hard and harder, it reads the hidden words from the level, thus it tests the play and not a search. To play the levels of a mode with this agent, with no model:

```bash
python -m tests.grid_game_agent --mode medium --output medium.json
```

The end-to-end test of the page plays one level of each mode in Chromium, on a desktop screen and on a phone screen. It checks that the page shows no hidden data, and it measures the layout at many widths. It needs Playwright and its Chromium:

```bash
NODE_PATH=<folder of node_modules with playwright> node tests/web/grid_e2e.js <screenshot folder>
```

When you change the rules or the levels in `game.py`, make the same change in `web/index.html`. The parity tests find a difference.

## License

[LICENSE](LICENSE) gives the terms of use. [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES) gives the origin and the license of the algorithms that the page copies from CPython.
