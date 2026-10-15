import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from yomuko_worker.envelope import fail

logger = logging.getLogger("yomuko_worker")

_CODES = {
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    422: "invalid_input",
}
_DEFAULT_MESSAGES = {404: "찾을 수 없습니다", 405: "허용되지 않는 메서드입니다"}


def register_error_handlers(app: FastAPI) -> None:
    """모든 오류 응답을 공통 봉투로 감싼다."""

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = _CODES.get(exc.status_code, "http_error")
        message = _DEFAULT_MESSAGES.get(exc.status_code, str(exc.detail))
        return JSONResponse(fail(code, message).model_dump(), status_code=exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, __: RequestValidationError) -> JSONResponse:
        # 입력값을 되돌려 주지 않는다
        return JSONResponse(
            fail("invalid_input", "요청 형식이 올바르지 않습니다").model_dump(), status_code=422
        )

    @app.exception_handler(Exception)
    async def _unexpected(_: Request, exc: Exception) -> JSONResponse:
        # 내부 사정은 로그에만 남기고 응답에는 넣지 않는다
        logger.error("처리하지 못한 오류", exc_info=exc)
        return JSONResponse(
            fail("internal_error", "서버 오류가 발생했습니다").model_dump(), status_code=500
        )
