from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import anyio
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from psycopg_pool import ConnectionPool
from pydantic import BaseModel, ConfigDict, Field

from yomuko_worker.analysis.service import (
    InvalidRequest,
    get_or_create,
    load,
    to_response,
    validate_request,
)
from yomuko_worker.analysis.tokenize import warm_up
from yomuko_worker.auth import require_service_token
from yomuko_worker.config import Settings
from yomuko_worker.envelope import Envelope, fail, ok
from yomuko_worker.errors import register_error_handlers


class AnalyzeBody(BaseModel):
    """BFF → 워커 분석 요청 (docs/system_design.md §3). 모르는 필드는 거부한다."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    source: str
    external_id: str = Field(alias="externalId")
    url: str
    text: str
    content_hash: str = Field(alias="contentHash")
    # 로그인 사용자 요청일 때만 BFF가 true로 보낸다 (LLM 비용)
    gloss: bool = False


def create_app(settings: Settings) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        pool = ConnectionPool(
            settings.database_url.get_secret_value(),
            min_size=1,
            max_size=settings.db_pool_size,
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
    register_error_handlers(app)

    @app.get("/health")
    def health() -> Envelope[dict[str, str]]:
        return ok({"status": "ok", "service": "worker"})

    internal = APIRouter(prefix="/internal", dependencies=[Depends(require_service_token)])

    # BFF가 시작할 때 서비스 토큰·네트워크 설정을 확인하는 용도
    @internal.get("/ping")
    def ping() -> Envelope[dict[str, bool]]:
        return ok({"pong": True})

    @internal.post("/analyze", response_model=None)
    async def post_analyze(body: AnalyzeBody, request: Request) -> Any:
        try:
            computed_hash = validate_request(
                body.source, body.external_id, body.url, body.text, body.content_hash
            )
        except InvalidRequest as exc:
            return JSONResponse(fail(exc.code, str(exc)).model_dump(), status_code=422)

        def work() -> dict[str, Any]:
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
                return to_response(conn, record, body.gloss)

        # 형태소 분석은 메모리를 쓰므로 전용 한도 안에서만 돈다
        data = await anyio.to_thread.run_sync(work, limiter=request.app.state.analysis_limiter)
        return ok(data)

    @internal.get("/analyze/{analysis_id}", response_model=None)
    async def get_analyze(analysis_id: str, request: Request, gloss: bool = False) -> Any:
        def work() -> dict[str, Any] | None:
            with request.app.state.pool.connection() as conn:
                record = load(conn, analysis_id)
                return None if record is None else to_response(conn, record, gloss)

        data = await anyio.to_thread.run_sync(work)
        if data is None:
            raise HTTPException(status_code=404)
        return ok(data)

    app.include_router(internal)
    return app
