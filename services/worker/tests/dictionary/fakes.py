"""Anthropic API 테스트 대역. 실제 API를 호출하지 않는다."""

import json
import threading
from types import SimpleNamespace

import anthropic
import httpx2


def answer(*items: tuple[int, list[list[str]]]) -> str:
    """번호(n)를 1부터 매긴 정상 응답 JSON."""
    return json.dumps(
        {
            "entries": [
                {"id": i, "senses": [{"n": n, "ko": ko} for n, ko in enumerate(senses, 1)]}
                for i, senses in items
            ]
        },
        ensure_ascii=False,
    )


def fake_response(
    text: str,
    stop_reason: str = "end_turn",
    usage: tuple[int, int] = (1000, 500),
    model: str = "claude-haiku-5-5",
    with_text_block: bool = True,
) -> SimpleNamespace:
    content = [SimpleNamespace(type="thinking", thinking="")]
    if with_text_block:
        content.append(SimpleNamespace(type="text", text=text))
    return SimpleNamespace(
        content=content,
        stop_reason=stop_reason,
        usage=SimpleNamespace(input_tokens=usage[0], output_tokens=usage[1]),
        model=model,
        _request_id="req_test",
    )


def api_error(status: int) -> anthropic.APIStatusError:
    request = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
    response = httpx2.Response(status, request=request)
    error_cls = {
        400: anthropic.BadRequestError,
        401: anthropic.AuthenticationError,
        429: anthropic.RateLimitError,
        500: anthropic.InternalServerError,
    }[status]
    return error_cls(f"status {status}", response=response, body=None)


class FakeClient:
    """정해 둔 응답(또는 예외)을 순서대로 돌려준다. 여러 스레드에서 불러도 안전하다."""

    def __init__(self, *responses: object) -> None:
        self._responses = list(responses)
        self._lock = threading.Lock()
        self.calls: list[dict] = []
        self.messages = self

    def create(self, **kwargs: object) -> SimpleNamespace:
        with self._lock:
            self.calls.append(kwargs)
            response = self._responses.pop(0)
        if isinstance(response, BaseException):
            raise response
        return response  # type: ignore[return-value]


class EchoClient:
    """요청에 들어온 항목마다 sense 개수만큼 한글 뜻을 돌려준다."""

    def __init__(self, fail_models: frozenset[str] = frozenset()) -> None:
        self.messages = self
        self.models: list[str] = []
        self._fail_models = fail_models
        self._lock = threading.Lock()

    def create(self, **kwargs: object) -> SimpleNamespace:
        model = str(kwargs["model"])
        with self._lock:
            self.models.append(model)
        if model in self._fail_models:
            raise api_error(400)
        content = kwargs["messages"][0]["content"]  # type: ignore[index]
        items = [json.loads(line) for line in str(content).splitlines()[1:]]
        return fake_response(
            answer(*((item["id"], [["뜻"]] * len(item["senses"])) for item in items)),
            usage=(100, 10),
            model=model,
        )


class RaisingClient:
    def __init__(self, error: BaseException) -> None:
        self.messages = self
        self._error = error

    def create(self, **kwargs: object) -> SimpleNamespace:
        raise self._error
