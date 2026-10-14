import pytest
from pydantic import ValidationError

from yomuko_worker.config import DatabaseSettings, Settings, load_or_exit

VALID_TOKEN = "x" * 32
DSN_WITH_PASSWORD = "postgresql://app:S3cretPw@db.internal:5432/yomuko"


def test_loads_required_settings_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost:5432/yomuko_dev")
    monkeypatch.setenv("SERVICE_TOKEN", VALID_TOKEN)

    settings = Settings()

    assert settings.database_url.get_secret_value() == "postgresql://localhost:5432/yomuko_dev"
    assert settings.service_token.get_secret_value() == VALID_TOKEN


def test_defaults_bind_to_localhost_only() -> None:
    settings = Settings(database_url="postgresql://localhost/yomuko_dev", service_token=VALID_TOKEN)
    assert settings.host == "127.0.0.1"
    assert settings.port == 8001


def test_fails_fast_when_service_token_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost:5432/yomuko_dev")
    monkeypatch.delenv("SERVICE_TOKEN", raising=False)

    with pytest.raises(ValidationError):
        Settings()


def test_rejects_short_service_token() -> None:
    with pytest.raises(ValidationError):
        Settings(database_url="postgresql://localhost/yomuko_dev", service_token="short")


def test_rejects_non_postgres_database_url() -> None:
    with pytest.raises(ValidationError):
        Settings(database_url="mysql://localhost/yomuko", service_token=VALID_TOKEN)


def test_repr_masks_token_and_database_password() -> None:
    settings = Settings(database_url=DSN_WITH_PASSWORD, service_token=VALID_TOKEN)
    text = repr(settings)
    assert VALID_TOKEN not in text
    assert "S3cretPw" not in text


def test_validation_errors_do_not_echo_secret_input() -> None:
    near_miss_token = "y" * 31
    with pytest.raises(ValidationError) as exc:
        Settings(database_url="mysql://app:S3cretPw@db/yomuko", service_token=near_miss_token)
    message = str(exc.value)
    assert near_miss_token not in message
    assert "S3cretPw" not in message


def test_load_or_exit_returns_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/yomuko_dev")
    assert load_or_exit(DatabaseSettings).database_url.get_secret_value().endswith("/yomuko_dev")


def test_load_or_exit_logs_fields_without_values_and_exits(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("DATABASE_URL", "mysql://app:S3cretPw@db/yomuko")

    with pytest.raises(SystemExit) as exc:
        load_or_exit(DatabaseSettings)

    assert exc.value.code == 1
    assert "database_url" in caplog.text
    assert "S3cretPw" not in caplog.text
