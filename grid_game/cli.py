"""Test a model on the levels of one mode, through an API of the OpenAI chat format.

Each level is one new session. The command writes a JSON file after each level: the counts, the summary and the
record of each level. A failed call gives an error record for its level. The exit code is 0 when each level has a
score, else 1.
"""
import argparse
import json
import os
from pathlib import Path

from .api import ApiClient, CallError
from .benchmark import ENTRIES, Entry, run_item, summarize


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m grid_game", description=__doc__)
    parser.add_argument("--base-url", default="http://localhost:8000/v1", help="root of the API (default: %(default)s)")
    parser.add_argument("--model", required=True, help="model id of the API")
    parser.add_argument("--mode", choices=list(ENTRIES), default="easy", help="mode of the levels (default: %(default)s)")
    parser.add_argument("--limit", type=int, help="play only the first N levels of the mode")
    parser.add_argument("--api-key-env", default="OPENAI_API_KEY",
                        help="environment variable with the API key (default: %(default)s)")
    parser.add_argument("--timeout", type=float, default=1800, help="seconds for each model call (default: %(default)s)")
    parser.add_argument("--output", type=Path, help="JSON result file (default: <entry name>.json)")
    return parser


def run_benchmark(entry: Entry, open_session, limit: int | None = None, call_error=CallError, on_update=None) -> dict:
    """Play the first `limit` levels of the entry, each in a new session of `open_session()`. Give the result:
    the counts, the summary of the scored levels and the record of each level."""
    result = {"benchmark": entry.name, "mode": entry.mode, "counts": {}, "summary": {}, "records": []}
    for item in entry.load_items()[:limit]:
        result["records"].append(play_item(item, open_session, call_error))
        scored = [record["result"] for record in result["records"] if record["status"] == "scored"]
        result["counts"] = {"items": len(result["records"]), "scored": len(scored),
                            "errors": len(result["records"]) - len(scored)}
        result["summary"] = summarize(scored) if scored else {}
        if on_update:
            on_update(result)
    return result


def play_item(item: dict, open_session, call_error=CallError) -> dict:
    """The record of one level: its score, or the error text of a failed call."""
    session = open_session()
    try:
        return {"item_id": item["id"], "status": "scored", "result": run_item(item, session, call_error)}
    except call_error as error:
        return {"item_id": item["id"], "status": "error", "error": str(error)}
    finally:
        session.close()


def write_result(path: Path, result: dict) -> None:
    """Replace the result file in one step."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(json.dumps(result, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(temporary, path)


def main(argv=None) -> int:
    args = build_parser().parse_args(argv)
    entry = ENTRIES[args.mode]
    output = args.output or Path(f"{entry.name}.json")
    client = ApiClient(args.base_url, args.model, os.environ.get(args.api_key_env, ""), args.timeout)
    result = run_benchmark(entry, client.open_session, args.limit,
                           on_update=lambda update: write_result(output, {"model": args.model, **update}))
    print(json.dumps({"output": str(output), "counts": result["counts"], "summary": result["summary"]}))
    return 1 if result["counts"].get("errors") else 0
