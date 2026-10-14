"""Anthropic API 테스트 대역. 실제 API를 호출하지 않는다."""

import json
import threading
from types import SimpleNamespace

import anthropic
import httpx2


def answer(*items: tuple[int, list[list[str]]], numbers: dict[int, list[int]] | None = None) -> str:
    """모든 sense를 남기고 번역한 정상 응답 JSON. 번호는 1부터, 또는 numbers[id]를 쓴다."""
    entries = []
    for entry_id, senses in items:
        ns = (numbers or {}).get(entry_id) or list(range(1, len(senses) + 1))
        entries.append(
            {
                "id": entry_id,
                "senses": [
                    {"n": n, "keep": True, "reason": "", "ko": ko}
                    for n, ko in zip(ns, senses, strict=True)
                ],
            }
        )
    return json.dumps({"entries": entries}, ensure_ascii=False)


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
            answer(
                *((item["id"], [["뜻"]] * len(item["senses"])) for item in items),
                numbers={item["id"]: [sense["n"] for sense in item["senses"]] for item in items},
            ),
            usage=(100, 10),
            model=model,
        )


class RaisingClient:
    def __init__(self, error: BaseException) -> None:
        self.messages = self
        self._error = error

    def create(self, **kwargs: object) -> SimpleNamespace:
        raise self._error


class FakeBatchClient:
    """Message Batches API 대역. 제출된 요청마다 responder가 결과를 만든다.

    responder(custom_id, items) → ("succeeded", 응답) | ("errored", None) | ("expired", None)
    items는 요청 본문의 항목 JSON 목록이다.
    """

    def __init__(self, responder, sync_response: SimpleNamespace | None = None) -> None:
        self._responder = responder
        self._sync_response = sync_response
        self.created: list[list[dict]] = []
        self.status = "in_progress"
        self.messages = SimpleNamespace(create=self._create, batches=self)

    def _create(self, **kwargs: object) -> SimpleNamespace:  # 사전 점검용 동기 호출
        content = kwargs["messages"][0]["content"]  # type: ignore[index]
        items = [json.loads(line) for line in str(content).splitlines()[1:]]
        kind, response = self._responder("preflight", items)
        return response if kind == "succeeded" else self._sync_response

    def create(self, requests: list[dict]) -> SimpleNamespace:
        self.created.append(requests)
        return SimpleNamespace(id=f"msgbatch_{len(self.created)}", processing_status="in_progress")

    def retrieve(self, batch_id: str) -> SimpleNamespace:
        total = sum(len(r) for r in self.created)
        return SimpleNamespace(
            id=batch_id,
            processing_status=self.status,
            request_counts=SimpleNamespace(
                processing=0 if self.status == "ended" else total,
                succeeded=total if self.status == "ended" else 0,
                errored=0,
                canceled=0,
                expired=0,
            ),
        )

    def results(self, batch_id: str):
        index = int(batch_id.removeprefix("msgbatch_")) - 1
        for request in self.created[index]:
            content = request["params"]["messages"][0]["content"]
            items = [json.loads(line) for line in content.splitlines()[1:]]
            kind, response = self._responder(request["custom_id"], items)
            result = SimpleNamespace(
                type=kind, message=response, error=SimpleNamespace(type="api_error")
            )
            yield SimpleNamespace(custom_id=request["custom_id"], result=result)


def echo_answer(items: list[dict]) -> SimpleNamespace:
    """요청 항목의 sense마다 '뜻'으로 남기는 정상 응답."""
    return fake_response(
        answer(
            *((item["id"], [["뜻"]] * len(item["senses"])) for item in items),
            numbers={item["id"]: [sense["n"] for sense in item["senses"]] for item in items},
        ),
        usage=(1000, 100),
    )
