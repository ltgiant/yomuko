from collections.abc import Iterator

import psycopg
import pytest
from fastapi.testclient import TestClient

from yomuko_worker.analysis.service import content_hash
from yomuko_worker.app import create_app
from yomuko_worker.config import Settings

pytestmark = pytest.mark.integration

TOKEN = "t" * 40
AUTH = {"Authorization": f"Bearer {TOKEN}"}
TEXT = "図書館で本を借りる。"


def body(external_id: str, article: str = TEXT, **overrides: object) -> dict:
    payload = {
        "source": "nhk-easy",
        "externalId": external_id,
        "url": f"https://news.web.nhk/news/easy/{external_id}/{external_id}.html",
        "text": article,
        "contentHash": content_hash(article),
        "gloss": False,
    }
    return payload | overrides


@pytest.fixture
def client(db_url: str) -> Iterator[TestClient]:
    settings = Settings(database_url=db_url, service_token=TOKEN, analysis_threads=2)
    # lifespan: 풀 열기, 사전 미리 읽기. 500 처리를 보려고 서버 예외를 다시 던지지 않게 한다
    with TestClient(create_app(settings), raise_server_exceptions=False) as test_client:
        yield test_client
    with psycopg.connect(db_url) as cleanup:
        cleanup.execute("DELETE FROM article_analysis WHERE external_id LIKE 'test-api-%'")


def test_requires_service_token(client: TestClient) -> None:
    assert client.post("/internal/analyze", json=body("test-api-1")).status_code == 401


def test_analyzes_once_and_returns_the_contract(client: TestClient) -> None:
    first = client.post("/internal/analyze", json=body("test-api-1"), headers=AUTH)
    second = client.post("/internal/analyze", json=body("test-api-1"), headers=AUTH)

    assert first.status_code == 200
    data = first.json()["data"]
    assert data["analysisId"].startswith("an_")
    assert data["tokens"][0]["surface"] == "図書館"
    assert data["sentences"] == [{"s": 0, "start": 0, "end": 10}]
    assert data["glossStatus"] == "disabled" and data["gloss"] is None
    assert second.json()["data"]["analysisId"] == data["analysisId"]


def test_gloss_request_queues_a_job(client: TestClient, db_url: str) -> None:
    response = client.post("/internal/analyze", json=body("test-api-2", gloss=True), headers=AUTH)

    data = response.json()["data"]
    assert data["glossStatus"] == "pending"
    with psycopg.connect(db_url) as check:
        assert check.execute(
            "SELECT count(*) FROM gloss_job WHERE analysis_id = %s", (data["analysisId"],)
        ).fetchone() == (1,)


@pytest.mark.parametrize(
    ("overrides", "code"),
    [
        ({"contentHash": "sha256:" + "0" * 64}, "content_hash_mismatch"),
        ({"source": "asahi"}, "unknown_source"),
        ({"url": "https://evil.example/x"}, "invalid_url"),
        ({"unexpected": 1}, "invalid_input"),
        ({"text": 123}, "invalid_input"),
    ],
)
def test_rejects_bad_requests_with_a_code(client: TestClient, overrides: dict, code: str) -> None:
    response = client.post("/internal/analyze", json=body("test-api-3", **overrides), headers=AUTH)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == code
    assert "sha256" not in response.json()["error"]["message"]  # 입력을 되돌려 주지 않는다


def test_get_returns_saved_analysis_or_404(client: TestClient) -> None:
    created = client.post("/internal/analyze", json=body("test-api-4"), headers=AUTH).json()["data"]

    found = client.get(f"/internal/analyze/{created['analysisId']}?gloss=true", headers=AUTH)
    missing = client.get("/internal/analyze/an_" + "0" * 32, headers=AUTH)

    assert found.status_code == 200
    assert found.json()["data"]["analysisId"] == created["analysisId"]
    assert found.json()["data"]["glossStatus"] == "pending"
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "not_found"


def test_unexpected_errors_use_the_envelope_without_details(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from yomuko_worker import app as app_module

    def boom(*args: object, **kwargs: object) -> None:
        raise RuntimeError("secret detail")

    monkeypatch.setattr(app_module, "get_or_create", boom)
    response = client.post("/internal/analyze", json=body("test-api-5"), headers=AUTH)

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "internal_error"
    assert "secret" not in response.text


def test_get_requires_token_and_a_valid_id(client: TestClient) -> None:
    assert client.get("/internal/analyze/an_missing").status_code == 401
    bad = client.get("/internal/analyze/not-an-id", headers=AUTH)
    assert bad.status_code == 422


def test_oversized_bodies_are_rejected_before_parsing(client: TestClient) -> None:
    huge = b'{"text": "' + b"a" * 300_000 + b'"}'
    response = client.post(
        "/internal/analyze", content=huge, headers=AUTH | {"Content-Type": "application/json"}
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "payload_too_large"


def test_field_lengths_are_limited(client: TestClient) -> None:
    response = client.post(
        "/internal/analyze", json=body("test-api-6", externalId="x" * 65), headers=AUTH
    )
    assert response.status_code == 422


def test_database_timeouts_become_503_with_retry_after(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    import psycopg.errors

    from yomuko_worker import app as app_module

    def slow(*args: object, **kwargs: object) -> None:
        raise psycopg.errors.QueryCanceled("canceling statement due to statement timeout")

    monkeypatch.setattr(app_module, "get_or_create", slow)
    response = client.post("/internal/analyze", json=body("test-api-7"), headers=AUTH)

    assert response.status_code == 503
    assert response.headers["retry-after"] == "5"
    assert response.json()["error"]["code"] == "unavailable"
