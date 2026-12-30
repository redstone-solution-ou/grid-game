"""Tests of the command and of the API client, with a fake server of the OpenAI chat format."""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from test_grid_game import solution

import grid_game
from grid_game import api, cli, game


class FakeApi:
    """A fake chat-completions server. answer(messages) gives the reply text, or an HTTP status code."""

    def __init__(self, answer):
        self.answer, self.requests = answer, []
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                fake.requests.append({"path": self.path, "auth": self.headers.get("Authorization"), "body": body})
                reply = fake.answer(body["messages"])
                status, data = (reply, b"refused") if isinstance(reply, int) else (200, json.dumps({
                    "choices": [{"message": {"content": reply}}], "usage": {"completion_tokens": 2}}).encode())
                self.send_response(status)
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.server.server_port}/v1"

    def close(self):
        self.server.shutdown()


@pytest.fixture
def fake_api():
    servers = []

    def make(answer) -> FakeApi:
        servers.append(FakeApi(answer))
        return servers[-1]
    yield make
    for server in servers:
        server.close()


def solver(mode: str, seeds=range(3)):
    """The solution to the prompt of each level, and an empty reply to the feedback of the last trial."""
    prompts = {game.build_prompt(game.generate_level(mode, seed)): solution(game.generate_level(mode, seed))
               for seed in seeds}
    return lambda messages: prompts.get(messages[-1]["content"], "")


def command(fake: FakeApi, tmp_path, *flags) -> tuple[int, dict]:
    output = tmp_path / "result.json"
    code = cli.main(["--base-url", fake.url, "--model", "test-model", "--output", str(output), *flags])
    return code, json.loads(output.read_text(encoding="utf-8"))


def test_the_command_plays_each_level_in_one_session_and_writes_the_records_and_the_summary(fake_api, tmp_path,
                                                                                         monkeypatch):
    monkeypatch.setenv("GRID_KEY", "secret-key")
    fake = fake_api(solver("medium"))
    code, result = command(fake, tmp_path, "--mode", "medium", "--limit", "3", "--api-key-env", "GRID_KEY")
    assert code == 0 and result["model"] == "test-model" and result["benchmark"] == "grid_game_medium"
    assert result["counts"] == {"items": 3, "scored": 3, "errors": 0}
    assert result["summary"] == {"n": 3, "successes": 3, "success_by_trial": [1.0] * 8}
    assert [record["item_id"] for record in result["records"]] == ["medium/0", "medium/1", "medium/2"]
    level = game.generate_level("medium", 0)
    assert result["records"][0]["result"] == json.loads(json.dumps({
        "level": grid_game.benchmark.asdict(level), "distances": [0], "success": True, "replies": [solution(level)],
        "usage": [{"completion_tokens": 2}], "game_over_reply": "", "game_over_usage": {"completion_tokens": 2}}))
    assert {request["auth"] for request in fake.requests} == {"Bearer secret-key"}
    assert {request["path"] for request in fake.requests} == {"/v1/chat/completions"}
    assert [message["content"] for message in fake.requests[1]["body"]["messages"]] == [
        game.build_prompt(level), solution(level), "success"]
    assert fake.requests[1]["body"]["model"] == "test-model" and len(fake.requests) == 6


def test_a_failed_call_gives_an_error_record_the_next_levels_play_and_the_exit_code_is_1(fake_api, tmp_path,
                                                                                       monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    first = game.build_prompt(game.generate_level("easy", 1))
    solve = solver("easy")
    fake = fake_api(lambda messages: 400 if messages[0]["content"] == first else solve(messages))
    code, result = command(fake, tmp_path, "--limit", "3")
    assert code == 1 and result["counts"] == {"items": 3, "scored": 2, "errors": 1}
    assert result["records"][1] == {"item_id": "easy/1", "status": "error", "error": "HTTP 400: refused"}
    assert result["summary"]["successes"] == 2 and {request["auth"] for request in fake.requests} == {None}


def test_a_server_error_gets_2_new_tries_and_then_gives_an_error_record(fake_api, tmp_path, monkeypatch):
    monkeypatch.setattr(api, "RETRY_WAIT_S", 0)
    calls = []

    def answer(messages):
        calls.append(messages[-1]["content"])
        return 503 if len(calls) <= 2 or len(calls) >= 5 else solver("easy")(messages)
    code, result = command(fake_api(answer), tmp_path, "--limit", "2")
    assert [record["status"] for record in result["records"]] == ["scored", "error"] and code == 1
    assert result["records"][1]["error"] == "HTTP 503: refused" and len(calls) == 7


def test_a_failed_call_after_the_last_trial_keeps_the_score_of_the_trials_and_the_error_text(fake_api, tmp_path):
    solve = solver("harder", range(1))
    fake = fake_api(lambda messages: 400 if messages[-1]["content"] == "success" else solve(messages))
    code, result = command(fake, tmp_path, "--mode", "harder", "--limit", "1")
    record = result["records"][0]
    assert code == 0 and record["status"] == "scored" and record["result"]["distances"] == [0]
    assert record["result"]["game_over_error"] == "HTTP 400: refused" and "game_over_reply" not in record["result"]


def test_the_session_of_the_client_sends_the_system_prompt_first_and_keeps_each_turn(fake_api):
    fake = fake_api(lambda messages: f"reply {len(messages)}")
    session = api.ApiClient(fake.url, "m", "key").open_session("rules")
    assert session.send("a").text == "reply 2" and session.send("b").text == "reply 4"
    assert fake.requests[1]["body"]["messages"] == [
        {"role": "system", "content": "rules"}, {"role": "user", "content": "a"},
        {"role": "assistant", "content": "reply 2"}, {"role": "user", "content": "b"}]


def test_the_default_output_file_has_the_name_of_the_entry(fake_api, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    fake = fake_api(solver("super_easy", range(1)))
    assert cli.main(["--base-url", fake.url, "--model", "m", "--mode", "super_easy", "--limit", "1"]) == 0
    assert json.loads((tmp_path / "grid_game_super_easy.json").read_text())["counts"]["scored"] == 1
