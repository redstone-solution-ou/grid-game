"""The table of doc/scores.md has the numbers of doc/scores.json."""
import json
from pathlib import Path

DOC = Path(__file__).resolve().parents[1] / "doc"


def test_the_table_has_the_numbers_of_the_scores_file():
    scores = json.loads((DOC / "scores.json").read_text(encoding="utf-8"))
    levels = [level for panel in scores["panels"] for level in panel["levels"]]
    lines = (DOC / "scores.md").read_text(encoding="utf-8").splitlines()
    rows = [[cell.strip() for cell in line.strip("|").split("|")] for line in lines if line.startswith("|")][2:]
    assert len(rows) == len(levels)
    for (mode, solved, interval, items, *_), level in zip(rows, levels):
        assert mode == level["level"]
        assert float(solved.removesuffix(" %")) == level["score"]
        assert [float(end) for end in interval.split(" to ")] == level["interval_95"]
        assert int(items) == level["items"]
