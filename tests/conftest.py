"""Shared helpers: a scripted model with its sessions. The repository root goes on sys.path, thus the tests run
with no install."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from grid_game import CallError, Reply  # noqa: E402


class ScriptedSession:
    """A session of ScriptedBackend: it answers with the reply function. An exception as reply is raised."""

    def __init__(self, owner):
        self.owner = owner

    def send(self, text: str) -> Reply:
        self.owner.prompts.append(text)
        reply = self.owner.reply(text)
        if isinstance(reply, BaseException):
            raise reply
        return Reply(text=reply, usage={"output_tokens": 1})

    def close(self) -> None:
        self.owner.closed += 1


class ScriptedBackend:
    """An in-process model for the tests: reply(prompt) gives the answer."""

    def __init__(self, reply):
        self.reply, self.prompts, self.closed = reply, [], 0

    def open_session(self, system_prompt: str = "") -> ScriptedSession:
        return ScriptedSession(self)


__all__ = ["CallError", "ScriptedBackend", "ScriptedSession"]
