from fastapi import APIRouter, Depends, FastAPI

from yomuko_worker.auth import require_service_token
from yomuko_worker.config import Settings
from yomuko_worker.envelope import Envelope, ok
from yomuko_worker.errors import register_error_handlers


def create_app(settings: Settings) -> FastAPI:
    # 내부 서비스라 문서와 스키마를 노출하지 않는다
    app = FastAPI(title="YomuKo worker", docs_url=None, redoc_url=None, openapi_url=None)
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

    app.include_router(internal)
    return app
