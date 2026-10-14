from pydantic import Field, PostgresDsn, SecretStr, TypeAdapter, ValidationError, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_POSTGRES_DSN = TypeAdapter(PostgresDsn)


class Settings(BaseSettings):
    """필수 설정은 환경 변수로만 받고, 없거나 잘못되면 시작 시점에 실패한다.

    시크릿은 repr과 검증 오류 메시지에 원문이 찍히지 않게 한다.
    """

    model_config = SettingsConfigDict(hide_input_in_errors=True, extra="ignore")

    # 비밀번호가 들어갈 수 있어 SecretStr로 감싼다
    database_url: SecretStr
    # BFF → 워커 내부 호출 인증용 공유 토큰
    service_token: SecretStr = Field(min_length=32)
    # 컨테이너에서만 HOST=0.0.0.0으로 연다
    host: str = "127.0.0.1"
    port: int = Field(default=8001, ge=1, le=65535)

    @field_validator("database_url")
    @classmethod
    def _require_postgres_dsn(cls, value: SecretStr) -> SecretStr:
        try:
            _POSTGRES_DSN.validate_python(value.get_secret_value())
        except ValidationError:
            # 내부 오류를 그대로 올리면 input_value에 비밀번호가 찍히므로 일반 메시지로 바꾼다
            raise ValueError("postgres:// 또는 postgresql:// 형식이어야 합니다") from None
        return value
