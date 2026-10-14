from typing import Any

from pydantic import BaseModel, Field


class ApiError(BaseModel):
    code: str
    message: str


class Envelope[T](BaseModel):
    """웹 BFF·확장과 같은 공통 응답 봉투 (packages/contracts의 ApiEnvelope와 동일한 모양)."""

    success: bool
    data: T | None
    error: ApiError | None
    meta: dict[str, Any] = Field(default_factory=dict)


def ok[T](data: T, meta: dict[str, Any] | None = None) -> Envelope[T]:
    return Envelope[T](success=True, data=data, error=None, meta=dict(meta or {}))


def fail(code: str, message: str, meta: dict[str, Any] | None = None) -> Envelope[None]:
    return Envelope[None](
        success=False,
        data=None,
        error=ApiError(code=code, message=message),
        meta=dict(meta or {}),
    )
