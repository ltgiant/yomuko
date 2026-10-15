"""확장·BFF·워커가 함께 쓰는 API 계약 (task 2.5, docs/system_design.md §3).

이 모델이 원천이다. JSON Schema를 `packages/contracts/schema/contracts.schema.json`으로 내보내고,
TypeScript 타입은 그 스키마에서 만든다(`pnpm contracts:generate`). 필드 이름은 JSON에서 camelCase다.

    uv run yomuko-contracts          # 스키마 파일을 다시 쓴다
    uv run yomuko-contracts --check  # 파일이 모델과 다르면 1로 끝난다 (CI)
"""

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from pydantic.json_schema import models_json_schema

SCHEMA_PATH = (
    Path(__file__).resolve().parents[4]
    / "packages"
    / "contracts"
    / "schema"
    / "contracts.schema.json"
)


class _Model(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="forbid", frozen=True
    )


# 요청 -----------------------------------------------------------------------


class AnalyzeRequest(_Model):
    """확장 → BFF 기사 분석 요청."""

    source: str = Field(max_length=32)
    external_id: str = Field(max_length=64)
    url: str = Field(max_length=2048)
    text: str = Field(max_length=20_000)
    content_hash: str = Field(max_length=71, description="sha256:<64자리 16진수>")


class WorkerAnalyzeRequest(AnalyzeRequest):
    """BFF → 워커. 로그인 사용자 요청일 때만 gloss를 true로 보낸다 (LLM 비용)."""

    gloss: bool = False


# 분석 응답 --------------------------------------------------------------------


class Part(_Model):
    start: int
    end: int
    surface: str
    lemma: str
    reading: str


class Hanja(_Model):
    char: str
    ko: list[str]


class Token(_Model):
    """오프셋은 UTF-16 코드 유닛(JS 문자열 인덱스)이고 끝은 포함하지 않는다."""

    i: int
    start: int
    end: int
    surface: str
    lemma: str
    reading: str
    pos: list[str]
    dict_ids: list[int]
    hanja: list[Hanja]
    parts: list[Part]


class Sentence(_Model):
    s: int
    start: int
    end: int


class DictSense(_Model):
    pos: list[str]
    en: list[str]
    ko: list[str] = Field(description="번역 전이면 비어 있다. 화면은 영어로 대신 보여준다")


class DictEntry(_Model):
    headwords: list[str]
    readings: list[str]
    senses: list[DictSense]


class GlossToken(_Model):
    i: int
    meaning_ko: str
    note: str | None = None


class GlossSentence(_Model):
    s: int
    translation_ko: str


class GlossGrammar(_Model):
    s: int
    pattern: str
    explanation_ko: str


class Gloss(_Model):
    """기사별 LLM 풀이 (task 2.4). 토큰·문장 번호는 같은 분석의 i·s를 가리킨다."""

    tokens: list[GlossToken]
    sentences: list[GlossSentence]
    grammar: list[GlossGrammar]


GlossStatus = Literal["pending", "ready", "failed", "disabled"]


class Analysis(_Model):
    analysis_id: str
    tokens: list[Token]
    sentences: list[Sentence]
    dictionary: dict[str, DictEntry] = Field(alias="dict", description="사전 항목 ID → 항목")
    gloss: Gloss | None
    gloss_status: GlossStatus


class ApiError(_Model):
    code: str
    message: str


_TOP_LEVEL: tuple[type[BaseModel], ...] = (
    AnalyzeRequest,
    WorkerAnalyzeRequest,
    Analysis,
    Gloss,
    ApiError,
)


def contracts_schema() -> dict[str, Any]:
    """모든 공유 타입을 $defs에 담은 하나의 JSON Schema."""
    _, schema = models_json_schema(
        [(model, "validation") for model in _TOP_LEVEL], ref_template="#/$defs/{model}"
    )
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "title": "YomuKoContracts",
        "type": "object",
        "additionalProperties": False,
        "properties": {
            model.__name__[0].lower() + model.__name__[1:]: {"$ref": f"#/$defs/{model.__name__}"}
            for model in _TOP_LEVEL
        },
        "$defs": {name: _without_field_titles(model) for name, model in schema["$defs"].items()},
    }


def _without_field_titles(model_schema: dict[str, Any]) -> dict[str, Any]:
    """필드마다 붙는 title은 TS 생성기가 쓸모없는 타입 별칭(Hanja1 등)을 만들게 하므로 뺀다."""
    properties = {
        name: {key: value for key, value in prop.items() if key != "title"}
        for name, prop in model_schema.get("properties", {}).items()
    }
    return model_schema | {"properties": properties} if properties else model_schema


def _render() -> str:
    return json.dumps(contracts_schema(), ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="yomuko-contracts", description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="파일이 모델과 다르면 실패")
    args = parser.parse_args(argv)
    rendered = _render()
    current = SCHEMA_PATH.read_text(encoding="utf-8") if SCHEMA_PATH.exists() else None
    if args.check:
        if current != rendered:
            print(
                f"{SCHEMA_PATH}가 모델과 다릅니다. pnpm contracts:generate 를 실행하세요",
                file=sys.stderr,
            )
            sys.exit(1)
        return
    SCHEMA_PATH.parent.mkdir(parents=True, exist_ok=True)
    SCHEMA_PATH.write_text(rendered, encoding="utf-8")
