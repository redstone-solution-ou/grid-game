# Grid game: scores of Claude Opus 5.6

![Levels solved by Claude Opus 5.6 at effort low in each mode of the grid game, with the 95 % interval](scores.png)

| Mode | Solved | 95 % interval | Levels | Seeds | Date |
|---|---|---|---|---|---|
| Super easy | 100 % | 86.3 to 100.0 | 25 | 0 to 24 | 2026-12-28 |
| Easy | 61 % | 50.7 to 70.6 | 100 | 0 to 99 | 2026-12-26 |
| Medium | 49 % | 38.9 to 59.2 | 100 | 0 to 99 | 2026-12-26 |
| Medium hard | 56 % | 41.3 to 70.0 | 50 | 0 to 49 | 2026-12-28 |
| Hard | 32 % | 19.5 to 46.7 | 50 | 0 to 49 | 2026-12-28 |
| Harder | 30 % | 17.9 to 44.6 | 50 | 0 to 49 | 2026-12-28 |

The score of a mode is the fraction of its levels with a success.
A success is the target image in the maximum number of trials of the mode.
This maximum is 5 trials for Super easy and Easy, 8 trials for Medium, Medium hard and Hard, and 10 trials for Harder.

The model is `claude-opus-5-6`, with the effort `low`.
The harness is Claude Code, with one multi-turn session for each level.
The Date column gives the date (UTC) of the sessions of each mode.

The 95 % interval is the exact Clopper-Pearson interval.
The table and the figure give the 2 ends of the interval in %.

For Harder, the sessions gave 15 trials for each level.
The score counts a success only in the first 10 trials, the maximum number of trials of the mode.

## Make the figure

The script `plot_scores.py` makes `scores.png` from the scores in `scores.json`.
The package does not need matplotlib. Only the script needs it.
Run these commands in the root folder of the repository:

```
pip install matplotlib
python doc/plot_scores.py
```
