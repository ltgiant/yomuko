import json
from pathlib import Path

import psycopg
import pytest
from psycopg.types.json import Jsonb
from pydantic import ValidationError

from yomuko_worker.analysis.service import content_hash, get_or_create, to_response
from yomuko_worker.contracts import (
    SCHEMA_PATH,
    Analysis,
    AnalyzeRequest,
    Gloss,
    WorkerAnalyzeRequest,
    contracts_schema,
)

REPO_SCHEMA = Path(__file__).resolve().parents[3] / "packages" / "contracts" / "schema"


def test_schema_file_in_the_repo_matches_the_models() -> None:
    committed = json.loads((REPO_SCHEMA / "contracts.schema.json").read_text(encoding="utf-8"))
    assert committed == contracts_schema(), "pnpm contracts:generate 로 다시 만드세요"
    assert SCHEMA_PATH == REPO_SCHEMA / "contracts.schema.json"


def test_schema_names_every_shared_type() -> None:
    names = set(contracts_schema()["$defs"])
    assert {
        "AnalyzeRequest",
        "WorkerAnalyzeRequest",
        "Analysis",
        "Token",
        "Gloss",
        "ApiError",
    } <= names


def test_requests_use_camel_case_and_reject_unknown_fields() -> None:
    request = AnalyzeRequest.model_validate(
        {
            "source": "nhk-easy",
            "externalId": "x1",
            "url": "https://news.web.nhk/news/easy/x1/x1.html",
            "text": "本",
            "contentHash": "sha256:" + "0" * 64,
        }
    )
    assert request.external_id == "x1"
    with pytest.raises(ValidationError):
        AnalyzeRequest.model_validate(request.model_dump(by_alias=True) | {"gloss": True})
    worker = WorkerAnalyzeRequest.model_validate(
        request.model_dump(by_alias=True) | {"gloss": True}
    )
    assert worker.gloss is True


def test_gloss_shape_from_the_design_doc() -> None:
    gloss = Gloss.model_validate(
        {
            "tokens": [{"i": 3, "meaningKo": "지구, 지역", "note": None}],
            "sentences": [{"s": 0, "translationKo": "…"}],
            "grammar": [{"s": 0, "pattern": "〜など", "explanationKo": "…"}],
        }
    )
    assert gloss.tokens[0].meaning_ko == "지구, 지역"


@pytest.mark.integration
def test_real_responses_satisfy_the_analysis_contract(conn: psycopg.Connection) -> None:
    conn.execute(
        """INSERT INTO dict_entry (id, headwords, readings, senses, source_ver, en_hash, nf_rank)
           VALUES (8000601, '{図書館}', '{としょかん}', %s, 'test', 'h', 1)""",
        (Jsonb([{"pos": ["n"], "en": ["library"], "ko": ["도서관"]}]),),
    )
    text = "図書館で一覧表を借りる。"
    record = get_or_create(
        conn,
        source="nhk-easy",
        external_id="test-contract",
        url="https://news.web.nhk/news/easy/test-contract/test-contract.html",
        text=text,
        content_hash=content_hash(text),
        want_gloss=True,
    )

    body = to_response(conn, record, want_gloss=True)

    parsed = Analysis.model_validate(body)
    assert parsed.model_dump(by_alias=True) == body  # 모델이 응답의 모든 필드를 그대로 담는다
    assert parsed.gloss_status == "pending"


def test_cli_writes_and_checks_the_schema_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from yomuko_worker import contracts

    target = tmp_path / "schema" / "contracts.schema.json"
    monkeypatch.setattr(contracts, "SCHEMA_PATH", target)

    with pytest.raises(SystemExit):
        contracts.main(["--check"])  # 아직 파일이 없다
    contracts.main([])
    contracts.main(["--check"])  # 방금 쓴 파일은 모델과 같다
    assert json.loads(target.read_text(encoding="utf-8")) == contracts_schema()

    target.write_text("{}", encoding="utf-8")
    with pytest.raises(SystemExit):
        contracts.main(["--check"])
