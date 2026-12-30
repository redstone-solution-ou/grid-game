"""A client of an API of the OpenAI chat format, for example vLLM, llama.cpp or OpenRouter.

A session keeps its messages, and each call sends all of them. The reply text is the content of the answer. A lost
connection or a server error (429, 5xx) gives a new try, RETRIES times at most. A timeout gives no new try, because
the server can still work on the call. A failed call raises CallError.
"""
import json
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field

RETRIES = 2
RETRY_WAIT_S = 10
RETRY_STATUS = {429, 500, 502, 503, 504}


class CallError(Exception):
    """A model call failed (timeout, server error, refused request). The level gets an error record, not a score."""


class RetryableError(Exception):
    """A failed request that a new try can fix."""


@dataclass
class Reply:
    """The text of one model answer and its token use."""

    text: str
    usage: dict = field(default_factory=dict)


class ApiSession:
    """One conversation: its messages, all sent again with each user turn."""

    def __init__(self, client: "ApiClient", system_prompt: str = ""):
        self.client = client
        self.messages = [{"role": "system", "content": system_prompt}] if system_prompt else []

    def send(self, text: str) -> Reply:
        self.messages.append({"role": "user", "content": text})
        answer = self.client.complete(self.messages)
        content = (answer["choices"][0].get("message") or {}).get("content") or ""
        self.messages.append({"role": "assistant", "content": content})
        return Reply(text=content, usage=answer.get("usage") or {})

    def close(self) -> None:
        self.messages = []


class ApiClient:
    """A model behind a chat-completions API. An empty `api_key` sends no Authorization header."""

    def __init__(self, base_url: str, model: str, api_key: str = "", timeout: float = 1800):
        self.base_url, self.model, self.api_key, self.timeout = base_url.rstrip("/"), model, api_key, timeout

    def open_session(self, system_prompt: str = "") -> ApiSession:
        return ApiSession(self, system_prompt)

    def complete(self, messages: list) -> dict:
        body = {"model": self.model, "messages": messages}
        for attempt in range(RETRIES + 1):
            try:
                return self.post(body)
            except RetryableError as error:
                if attempt == RETRIES:
                    raise CallError(str(error)) from None
                time.sleep(RETRY_WAIT_S)

    def post(self, body: dict) -> dict:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        request = urllib.request.Request(f"{self.base_url}/chat/completions", data=json.dumps(body).encode(),
                                         headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                return json.loads(response.read())
        except json.JSONDecodeError as error:
            raise CallError(f"the answer of {self.base_url} is not JSON: {error}") from None
        except urllib.error.HTTPError as error:
            text = f"HTTP {error.code}: {error.read().decode('utf-8', 'replace')[:1000]}"
            raise (RetryableError if error.code in RETRY_STATUS else CallError)(text) from None
        except TimeoutError:
            raise CallError(f"timeout after {self.timeout} s") from None
        except (urllib.error.URLError, ConnectionError) as error:
            raise RetryableError(f"no answer from {self.base_url}: {error}") from None
