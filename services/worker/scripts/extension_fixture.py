"""확장 테스트용 분석 응답 픽스처를 만든다 (`pnpm fixtures:extension`).

apps/extension/src/adapters/__fixtures__/nhk-easy-analysis.json의 "text"(확장 텍스트 맵이 만드는
본문)를 개발 DB의 사전으로 분석해 같은 파일에 다시 쓴다. DB에는 아무것도 남기지 않는다.
텍스트 맵 규칙이 바뀌어 본문이 달라지면 먼저 "text"를 새 본문으로 고친 뒤 실행한다
(확장 테스트가 실패하면서 새 본문을 보여준다).
"""

import json
import os
import sys
from pathlib import Path

import psycopg

from yomuko_worker.analysis.service import content_hash, get_or_create, to_response

FIXTURE = (
    Path(__file__).resolve().parents[3]
    / "apps/extension/src/adapters/__fixtures__/nhk-easy-analysis.json"
)
EXTERNAL_ID = "20990101de00001"
COMMENT = (
    "apps/extension/src/adapters/__fixtures__/nhk-easy-article.html 본문을 워커로 분석한 응답. "
    "다시 만들기: pnpm fixtures:extension (services/worker/scripts/extension_fixture.py). "
    "사전 뜻은 JMdict(EDRDG, CC BY-SA 4.0)와 JMdict-ko."
)


def main() -> None:
    text = json.loads(FIXTURE.read_text(encoding="utf-8"))["text"]
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
        record = get_or_create(
            conn,
            source="nhk-easy",
            external_id=EXTERNAL_ID,
            url=f"https://news.web.nhk/news/easy/{EXTERNAL_ID}/{EXTERNAL_ID}.html",
            text=text,
            content_hash=content_hash(text),
            want_gloss=False,
        )
        body = to_response(conn, record, want_gloss=False)
        conn.rollback()  # 픽스처만 만들고 DB에는 남기지 않는다
    body["analysisId"] = "an_" + "0" * 32
    fixture = {
        "$comment": COMMENT,
        "text": text,
        "contentHash": content_hash(text),
        "analysis": body,
    }
    FIXTURE.write_text(json.dumps(fixture, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    sys.stderr.write(f"{FIXTURE.name}: 토큰 {len(body['tokens'])}개, 사전 {len(body['dict'])}개\n")


if __name__ == "__main__":
    main()
