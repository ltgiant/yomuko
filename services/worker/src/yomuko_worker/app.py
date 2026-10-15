import json
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from typing import Annotated, Any

import anyio
import psycopg
import psycopg.errors
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Path, Request, Response
from fastapi.responses import JSONResponse
from psycopg_pool import ConnectionPool, PoolTimeout
from pydantic import BaseModel, ConfigDict, Field

from yomuko_worker.analysis.service import (
    MAX_URL_LENGTH,
    InvalidRequest,
    get_or_create,
    load,
    to_response,
    validate_request,
)
from yomuko_worker.analysis.tokenize import MAX_TEXT_LENGTH, warm_up
from yomuko_worker.auth import require_service_token
from yomuko_worker.config import Settings
from yomuko_worker.envelope import Envelope, fail, ok
from yomuko_worker.errors import register_error_handlers

# 본문 2만 자(UTF-8 최대 약 80KB)와 나머지 필드를 넉넉히 담는 크기. 넘으면 읽기 전에 거부한다
MAX_BODY_BYTES = 256 * 1024
RETRY_AFTER_SECONDS = 5

# 쿼리·잠금이 멈춰 분석 스레드와 풀을 붙잡지 않도록 서버 쪽 시간 제한을 둔다
_CONNECTION_OPTIONS = (
    "-c statement_timeout=10000 -c lock_timeout=8000 -c idle_in_transaction_session_timeout=60000"
)
_UNAVAILABLE = (PoolTimeout, psycopg.errors.QueryCanceled, psycopg.errors.LockNotAvailable,
                psycopg.OperationalError)  # fmt: skip


class AnalyzeBody(BaseModel):
    """BFF → 워커 분석 요청 (docs/system_design.md §3). 모르는 필드는 거부한다."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    source: str = Field(max_length=32)
    external_id: str = Field(alias="externalId", max_length=64)
    url: str = Field(max_length=MAX_URL_LENGTH)
    text: str = Field(max_length=MAX_TEXT_LENGTH)
    content_hash: str = Field(alias="contentHash", max_length=71)
    # 로그인 사용자 요청일 때만 BFF가 true로 보낸다 (LLM 비용)
    gloss: bool = False


class _BodyTooLarge(Exception):
    pass


class BodySizeLimit:
    """요청 본문이 한도를 넘으면 JSON을 읽기 전에 413으로 끊는다.

    FastAPI는 인증 의존성보다 본문 파싱을 먼저 하므로 미들웨어에서 막아야 한다.
    """

    def __init__(self, app: Callable[..., Awaitable[None]], max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        declared = dict(scope.get("headers") or ()).get(b"content-length")
        if declared is not None and declared.isdigit() and int(declared) > self.max_bytes:
            await _send_too_large(send)
            return
        received = 0

        async def limited_receive() -> dict[str, Any]:
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.max_bytes:
                    raise _BodyTooLarge
            return message

        try:
            await self.app(scope, limited_receive, send)
        except _BodyTooLarge:
            await _send_too_large(send)


async def _send_too_large(send: Any) -> None:
    body = json.dumps(fail("payload_too_large", "요청이 너무 큽니다").model_dump()).encode()
    await send(
        {
            "type": "http.response.start",
            "status": 413,
            "headers": [(b"content-type", b"application/json")],
        }
    )
    await send({"type": "http.response.body", "body": body})


def _json_response(data: dict[str, Any]) -> Response:
    """큰 응답(수 MB)을 이벤트 루프 밖에서 직렬화하려고 작업 스레드에서 부른다."""
    content = json.dumps(ok(data).model_dump(), ensure_ascii=False).encode()
    return Response(content=content, media_type="application/json")


def create_app(settings: Settings) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        pool = ConnectionPool(
            settings.database_url.get_secret_value(),
            min_size=1,
            max_size=settings.db_pool_size,
            timeout=RETRY_AFTER_SECONDS,
            check=ConnectionPool.check_connection,  # DB 재시작 뒤 끊긴 연결을 걸러낸다
            kwargs={"options": _CONNECTION_OPTIONS},
            open=False,
        )
        await anyio.to_thread.run_sync(lambda: pool.open(wait=True))
        await anyio.to_thread.run_sync(warm_up)  # 첫 요청에서 사전을 읽지 않도록
        app.state.pool = pool
        app.state.analysis_limiter = anyio.CapacityLimiter(settings.analysis_threads)
        try:
            yield
        finally:
            await anyio.to_thread.run_sync(pool.close)

    # 내부 서비스라 문서와 스키마를 노출하지 않는다
    app = FastAPI(
        title="YomuKo worker", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan
    )
    app.state.settings = settings
    app.add_middleware(BodySizeLimit, max_bytes=MAX_BODY_BYTES)
    register_error_handlers(app)

    @app.exception_handler(InvalidRequest)
    async def _invalid_request(_: Request, exc: InvalidRequest) -> JSONResponse:
        return JSONResponse(fail(exc.code, str(exc)).model_dump(), status_code=422)

    async def _unavailable(_: Request, __: Exception) -> JSONResponse:
        # DB가 느리거나 연결이 모자랄 때. 내부 사정은 알리지 않고 재시도를 권한다
        return JSONResponse(
            fail("unavailable", "잠시 후 다시 시도하세요").model_dump(),
            status_code=503,
            headers={"Retry-After": str(RETRY_AFTER_SECONDS)},
        )

    for unavailable in _UNAVAILABLE:
        app.add_exception_handler(unavailable, _unavailable)

    @app.get("/health")
    def health() -> Envelope[dict[str, str]]:
        return ok({"status": "ok", "service": "worker"})

    internal = APIRouter(prefix="/internal", dependencies=[Depends(require_service_token)])

    # BFF가 시작할 때 서비스 토큰·네트워크 설정을 확인하는 용도
    @internal.get("/ping")
    def ping() -> Envelope[dict[str, bool]]:
        return ok({"pong": True})

    @internal.post("/analyze", response_model=None)
    async def post_analyze(body: AnalyzeBody, request: Request) -> Response:
        computed_hash = validate_request(
            body.source, body.external_id, body.url, body.text, body.content_hash
        )

        def work() -> Response:
            with request.app.state.pool.connection() as conn:  # 끝나면 커밋
                record = get_or_create(
                    conn,
                    source=body.source,
                    external_id=body.external_id,
                    url=body.url,
                    text=body.text,
                    content_hash=computed_hash,
                    want_gloss=body.gloss,
                )
                data = to_response(conn, record, body.gloss)
            return _json_response(data)

        # 형태소 분석은 메모리를 쓰므로 전용 한도 안에서만 돈다
        return await anyio.to_thread.run_sync(work, limiter=request.app.state.analysis_limiter)

    @internal.get("/analyze/{analysis_id}", response_model=None)
    async def get_analyze(
        analysis_id: Annotated[str, Path(pattern=r"^an_[0-9a-f]{32}$")],
        request: Request,
        gloss: bool = False,
    ) -> Response:
        def work() -> Response | None:
            with request.app.state.pool.connection() as conn:
                record = load(conn, analysis_id)
                data = None if record is None else to_response(conn, record, gloss)
            return None if data is None else _json_response(data)

        response = await anyio.to_thread.run_sync(work)
        if response is None:
            raise HTTPException(status_code=404)
        return response

    app.include_router(internal)
    return app
