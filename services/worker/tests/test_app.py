from fastapi.testclient import TestClient

from yomuko_worker.app import create_app
from yomuko_worker.config import Settings

TOKEN = "t" * 40


def make_client() -> TestClient:
    settings = Settings(database_url="postgresql://localhost/yomuko_test", service_token=TOKEN)
    return TestClient(create_app(settings))


def test_health_returns_envelope_without_auth() -> None:
    res = make_client().get("/health")

    assert res.status_code == 200
    assert res.json() == {
        "success": True,
        "data": {"status": "ok", "service": "worker"},
        "error": None,
        "meta": {},
    }


def test_internal_routes_reject_missing_token() -> None:
    res = make_client().get("/internal/ping")

    assert res.status_code == 401
    assert res.json() == {
        "success": False,
        "data": None,
        "error": {"code": "unauthorized", "message": "서비스 토큰이 필요합니다"},
        "meta": {},
    }


def test_internal_routes_reject_wrong_token() -> None:
    res = make_client().get("/internal/ping", headers={"Authorization": "Bearer " + "w" * 40})
    assert res.status_code == 401


def test_internal_routes_reject_non_bearer_scheme() -> None:
    res = make_client().get("/internal/ping", headers={"Authorization": f"Basic {TOKEN}"})
    assert res.status_code == 401


def test_internal_routes_accept_service_token() -> None:
    res = make_client().get("/internal/ping", headers={"Authorization": f"Bearer {TOKEN}"})

    assert res.status_code == 200
    assert res.json()["data"] == {"pong": True}


def test_openapi_schema_is_not_exposed() -> None:
    assert make_client().get("/openapi.json").status_code == 404


def test_unknown_route_uses_envelope() -> None:
    res = make_client().get("/nope")

    assert res.status_code == 404
    assert res.json()["success"] is False
    assert res.json()["error"]["code"] == "not_found"
