# System Design

> 상위 문서: [architecture.md](architecture.md)

## 1. 기사 분석 흐름

```mermaid
sequenceDiagram
  participant CS as content script
  participant SW as service worker
  participant B as Next.js BFF
  participant W as worker
  participant DB as Postgres
  participant C as Claude API

  CS->>CS: 어댑터 매칭 → 본문 루트 → 텍스트·오프셋 맵 생성
  CS->>SW: analyze(source, externalId, url, text, hash)
  SW->>B: POST /api/analyze
  B->>B: 인증 · 입력 검증 · rate limit
  B->>W: POST /internal/analyze
  W->>DB: (source, externalId, hash) 캐시 조회
  alt 캐시 히트
    DB-->>W: tokens, sentences, gloss
  else 미스
    W->>W: Sudachi 토큰화 · 문장 분할
    W->>DB: 사전 · 한자음 조인
    W->>DB: analysis 저장 (gloss_status = pending)
    W->>DB: LLM 잡 등록
  end
  W-->>B: analysis (gloss 있을 수도 없을 수도)
  B-->>SW: 200
  SW-->>CS: tokens 표시 가능
  loop gloss_status = pending 동안 (2초 간격, 최대 60초)
    CS->>SW: poll(analysisId)
    SW->>B: GET /api/analyze/{id}
  end
  Note over W,C: 잡 워커가 Claude 호출 → gloss 저장 → status = ready
```

## 2. 텍스트·오프셋 모델

- **본문 텍스트**: 본문 루트 아래 텍스트 노드를 문서 순서대로 이어 붙인 문자열. `rt`, `rp`, `script`, `style` 아래 노드는 뺀다. 블록 요소(`p`, `div`, `br`) 경계에는 `\n`을 넣는다.
- **오프셋 단위**: **UTF-16 코드 유닛**(JS 문자열 인덱스). Python `str`은 코드 포인트 단위라서 워커가 응답 직전에 UTF-16 오프셋으로 변환한다. 이모지 같은 서로게이트 쌍이 있어도 어긋나지 않게 하기 위함이다.
- **오프셋 맵**: `[{node, start, end}]`. 전역 오프셋 ↔ (텍스트 노드, 로컬 오프셋)을 양방향으로 바꾼다.
- **해시**: 본문 텍스트의 SHA-256. 기사가 수정되면 새로 분석한다.

## 3. API 계약

타입의 원천은 워커의 `services/worker/src/yomuko_worker/contracts.py`(pydantic)다. `pnpm contracts:generate`가 JSON Schema(`packages/contracts/schema/contracts.schema.json`)와 TypeScript 타입(`packages/contracts/src/generated/contracts.ts`)을 만들고, 확장·웹은 `@yomuko/contracts`에서 가져다 쓴다. CI는 스키마와 생성 타입이 모델과 같은지 확인한다.

모든 응답은 공통 봉투를 쓴다.

```json
{ "success": true, "data": {}, "error": null, "meta": {} }
```

### POST /api/analyze

요청 (최대 본문 20,000자, `url`은 어댑터 허용 도메인만):

```json
{
  "source": "nhk-easy",
  "externalId": "20990101de00001",
  "url": "https://news.web.nhk/news/easy/20990101de00001/20990101de00001.html",
  "text": "ICCの裁判官などをした…",
  "contentHash": "sha256:…",
  "gloss": false
}
```

- 워커 경로는 `POST /internal/analyze`(서비스 토큰). BFF는 같은 본문에 `gloss`(로그인 사용자면 `true`)를 더해 넘긴다. `gloss: true`일 때만 LLM 풀이 잡을 분석당 하나 큐에 넣는다.
- 거부(422, `error.code`): `unknown_source`, `invalid_external_id`(`[A-Za-z0-9_-]{1,64}`), `invalid_url`(매체별 기사 URL 정규식, NHK Easy는 `https://news.web.nhk/news/easy/{externalId}/{파일}.html`, 2048자 이하), `invalid_text`(비었거나 2만 자 초과·짝 없는 서로게이트·분석기가 받지 못하는 본문), `content_hash_mismatch`(워커가 다시 계산한 해시와 다름), `invalid_input`(형식·모르는 필드·필드 길이 초과).
- 413 `payload_too_large`: 본문 256KB 초과(파싱 전에 거부). 503 `unavailable` + `Retry-After: 5`: DB 쿼리 10초·잠금 8초 초과, 풀 고갈, 연결 오류.
- 비로그인 요청(`gloss: false`)에는 이미 만든 풀이도 주지 않는다(`glossStatus: disabled`, `gloss: null`). 실패한 풀이는 `gloss: true` 요청이 오면 다시 큐에 넣는다.
- 캐시: (source, externalId, 워커 계산 해시)마다 분석 한 번. 캐시 적중은 잠금 없이 읽고, 없거나 분석기 버전(`sudachidict-core-<판>/lookup-v2`)이 다를 때만 advisory lock을 잡고 다시 확인한 뒤 분석한다(동시 요청도 분석 1회). 다시 분석해도 토큰 경계(i, start, end, surface)가 같으면 LLM 풀이를 유지하고, 다르면 버린다. 사전 뜻(`dict`)은 캐시하지 않고 응답할 때 읽으며, 사라지거나 모든 sense가 숨겨진 항목의 ID는 `dictIds`에서 뺀다.
- 2.4 주의: 풀이 잡은 결과를 쓰기 전에 분석 행의 `analyzer`와 토큰 경계가 잡을 시작할 때와 같은지 확인해야 한다(그사이 다시 분석될 수 있음).
- 실측(개발 DB, 2문장 47자): 첫 요청 약 86ms, 캐시 약 5ms.

응답 `data`:

```json
{
  "analysisId": "an_01J…",
  "tokens": [
    {
      "i": 3,
      "start": 12, "end": 14,
      "surface": "地区", "lemma": "地区", "reading": "ちく",
      "pos": ["名詞", "普通名詞", "一般"],
      "dictIds": [1423760],
      "hanja": [{ "char": "地", "ko": ["지"] }, { "char": "区", "ko": ["구"] }],
      "parts": []
    }
  ],
  "sentences": [{ "s": 0, "start": 0, "end": 31 }],
  "dict": {
    "1423760": { "headwords": ["地区"], "readings": ["ちく"], "senses": [{ "pos": ["n"], "ko": ["지구", "구역"] }] }
  },
  "gloss": null,
  "glossStatus": "pending"
}
```

### GET /api/analyze/{analysisId}

`glossStatus`가 `ready`면 `gloss`가 채워진다.

```json
{
  "gloss": {
    "tokens": [{ "i": 3, "meaningKo": "(행정·지리적) 지구, 지역", "note": null }],
    "sentences": [{ "s": 0, "translationKo": "ICC 재판관 등을 지낸 …" }],
    "grammar": [{ "s": 0, "pattern": "〜などをした", "explanationKo": "'~ 등을 한(지낸)'. 경력을 나열할 때 쓴다." }]
  },
  "glossStatus": "ready",
  "model": "claude-opus-5-5"
}
```

`glossStatus` 값: `pending | ready | failed | disabled`. `disabled`는 비로그인 요청자에게 LLM 풀이를 주지 않는 경우로, 요청자별 상태라서 DB에 저장하지 않고 응답 시점에 계산한다(저장 값은 `pending | ready | failed`).

### 단어장 / 복습

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/vocab?query=&cursor=` | 단어장 목록 (커서 페이지네이션) |
| POST | `/api/vocab` | `{lemma, reading, dictId?, meaningKo, example: {text, url, analysisId, sentenceIndex}}`. 같은 (lemma, reading)이면 예문만 추가 |
| DELETE | `/api/vocab/{id}` | 단어와 카드 삭제 |
| GET | `/api/review/due?limit=20` | 오늘 복습할 카드 |
| POST | `/api/review/{cardId}` | `{rating: 1-4, reviewedAt, clientReviewId}`. `clientReviewId`로 중복 평가 방지 |

### 확장 인증

| 메서드 | 경로 | 설명 |
|---|---|---|
| POST | `/api/extension/token` | 웹 세션이 필요. 확장 토큰 발급(원문은 한 번만 반환, DB에는 해시만 저장) |
| DELETE | `/api/extension/token` | 현재 토큰 폐기 |

토큰 전달 흐름 (Chrome·Safari 공통, `externally_connectable` 미사용 — ADR-8):

1. 확장이 1회용 nonce를 만들어 `storage.session`에 저장하고, `https://<웹 도메인>/extension/connect?nonce=…`를 새 탭으로 연다.
2. 연결 페이지는 로그인을 확인한 뒤 `POST /api/extension/token`으로 토큰을 받는다.
3. 페이지가 `window.postMessage({type: "yomuko:token", nonce, token}, location.origin)`을 보낸다.
4. 연결 페이지 URL에만 매칭되는 content script가 `event.source === window`, `event.origin`, nonce 일치를 확인한 뒤 service worker로 넘긴다. 확인에 실패하면 버린다.
5. service worker는 토큰을 `storage.local`에 저장하고 nonce를 지운다. 연결 페이지는 "연결됨"을 표시한다.

## 4. 데이터 모델

스키마의 단일 원천은 [`infra/migrations/`](../infra/migrations/)다. 제약 회귀 테스트는 [`infra/tests/schema_test.sql`](../infra/tests/schema_test.sql)(`pnpm db:test:schema`, CI에서도 실행).

| 영역 | 테이블 | 비고 |
|---|---|---|
| 사전 | `dict_entry`, `hanja_reading` | 재적재 대상. 로더는 `INSERT … ON CONFLICT (id) DO UPDATE` (TRUNCATE 금지) |
| 분석 캐시 | `article_analysis`, `gloss_job` | (source, external_id, content_hash) 유일 |
| 사용자 | `app_user`, `extension_token` | 이메일은 대소문자 무시 유일 |
| 단어장·복습 | `vocab_item`, `vocab_example`, `review_card`, `review_log` | |

데이터 생명주기 규칙:

- 사전 항목이 지워지면 `vocab_item.dict_id`만 비운다(단어장은 유지).
- 분석 캐시가 지워지면 `vocab_example.analysis_id`만 비운다(예문 텍스트는 사용자 소유로 유지).
- 단어를 지우면 예문과 카드는 지우고, **평가 로그는 남긴다**(`vocab_id`만 비움, `lemma`·`reading`은 로그에 복사). FSRS 파라미터 최적화용(ADR-7).
- 사용자를 지우면 그 사용자의 모든 데이터(토큰, 단어, 카드, 로그)를 지운다.
- `review_card.user_id`는 단어 소유자와 복합 FK로 묶여 항상 일치한다. `GET /api/review/due`는 `(user_id, due)` 인덱스를 쓴다.
- `client_review_id`는 사용자별로 유일하다.
- 같은 분석에 대기·실행 중인 `gloss_job`은 하나만 존재한다.

## 5. 토큰화 규칙 (워커)

코드: `services/worker/src/yomuko_worker/analysis/tokenize.py` (`tokenize`, `split_sentences`, `utf16_offsets`, `warm_up`).

1. SudachiPy `SplitMode.C`로 토큰화한다. 2자 이상이 모두 한자인 복합어에는 `SplitMode.A`가 둘 이상으로 나눈 경우에 한해 하위 단위를 `parts`로 붙인다(`start`·`end`·`surface`·`lemma`·`reading`, 오프셋은 본문 전체 기준).
2. `reading`은 Sudachi `reading_form()`(가타카나)을 히라가나로 바꾼다. 표층형이 가타카나인 외래어는 그대로 둔다. 기호(補助記号)와 숫자로만 된 수사의 `reading`은 표층형 그대로다.
3. 사전 조인 (`analysis/lookup.py`): 기사 하나의 원형·읽기(히라가나·가타카나 양쪽)를 모아 200개씩 나눠 질의한다(키가 약 400개를 넘으면 플래너가 순차 탐색으로 바뀌어 수십 초가 걸렸음). 읽기는 히라가나로 맞춰 비교하고, 활용하는 말은 오쿠리가나를 뗀 어간으로 비교한다(上った のぼっ ↔ 上る のぼる). ASCII 원형은 전각 표제어와도 맞춘다(AI ↔ ＡＩ). 같은 단계 정렬에 흔한 가나 동사의 대표 항목(いる → 居る, なる → 成る)과 우선순위 태그(ichi1·news1·spec1·gai1)를 더했다. 2만 자 기사 약 0.6초. 후보는 (원형+읽기 일치) 다음 (원형만 일치)로 최대 3개를 채운다(동형이의어 市場 いちば/しじょう의 대안). 읽기만 일치는 원형 일치가 하나도 없을 때만 쓴다. 가나 원형(する, の)은 JMdict 읽기와도 원형 일치로 본다. 같은 단계 안에서는 품사가 맞는 항목(助詞 → prt, 助動詞 → aux 등) > 가나로 쓴 토큰이면 보통 가나로 쓰는 항목(표제어 없음·uk) > 신문 빈도 순. 기호·공백 토큰은 찾지 않고, 숨긴 sense는 빼며, 모든 sense가 숨겨진 항목은 후보에서 뺀다. 번역 전(pending) 항목은 영어 뜻을 대신 보여준다.
4. 한자음: 토큰 표층형의 각 CJK 한자에 대해 `hanja_reading` 조회.
5. 문장 분할: `。！？ !?`와 줄바꿈 기준. 괄호(`「」『』（）()`) 안의 종결 기호는 나누지 않고, 줄바꿈은 괄호 깊이를 초기화한다. 연달아 오는 종결 기호와 바로 뒤의 닫는 기호·이체자 선택자는 같은 문장에 둔다. 토큰이 속한 문장은 `start`가 들어 있는 문장이다(Sudachi가 기호를 합쳐 경계를 걸치는 드문 경우가 있다).
6. Sudachi 입력 한도(원문 49,149바이트, 정규화 후 65,535바이트) 때문에 긴 본문은 줄바꿈·문장 끝에서 나눠 분석한다. 조각 크기는 원문과 정규화본 중 큰 쪽으로 재고, 그래도 실패하면 조각을 더 잘게 나누며, 끝내 실패하면 `ValueError`를 낸다.
7. 제어 문자, U+2028/2029, 보이지 않는 서식 문자(ZWSP 등)는 길이를 유지한 채 공백으로 바꿔 분석하고 토큰에서 뺀다. 짝 없는 서로게이트는 U+FFFD로 바꾼다. 워커의 SHA-256 계산(§7)은 이런 텍스트를 먼저 거부하거나 정리해야 한다.
8. 실행: Dictionary는 프로세스에 하나, Tokenizer는 스레드마다 만든다(Sudachi Tokenizer는 동시 사용 불가). 큰 입력을 본 Tokenizer는 약 9MB를 쥐므로 2.3에서는 2~4개 스레드의 전용 executor에서 호출하고, 시작 시 `warm_up()`을 부른다. 345자 기사 약 1.1ms, 2만 자 약 70ms.

## 6. LLM 풀이 잡

- 입력: 문장 목록과 각 문장의 토큰(인덱스, 표층형, 원형, 읽기, 품사, 사전 뜻 후보).
- 출력: structured outputs(JSON Schema)로 `tokens[].meaningKo`, `sentences[].translationKo`, `grammar[]`를 받는다. 조사·기호 토큰은 `meaningKo`를 생략할 수 있다.
- 검증: 응답의 토큰·문장 인덱스가 입력 범위 안인지 확인하고, 실패하면 1회 재시도한 뒤 `failed`로 처리한다.
- 재시도: 429·5xx는 지수 백오프로 최대 3회.
- 잡 회수: `running`으로 바꿀 때 `started_at`을 기록한다. `started_at`이 10분 넘게 지난 `running` 잡은 `queued`로 되돌리고 `attempts`를 올린다. 3회를 넘기면 `failed`.
- 모델과 비용: [tech_doc.md](tech_doc.md) §4.

## 7. 보안·제한

- 확장 → BFF: `Authorization: Bearer <확장 토큰>`. 비로그인 요청은 IP 단위 rate limit을 적용하고 LLM 풀이는 주지 않는다(`glossStatus: disabled`, 미정 사항).
- BFF → 워커: 사설 네트워크 + 서비스 토큰. 워커는 외부에 노출하지 않는다.
- 입력 검증: zod(BFF), pydantic(워커). 본문 20,000자 초과, 허용 도메인 밖 URL, 알 수 없는 `source`는 거부한다.
- 원문 HTML은 저장하지 않는다. 텍스트는 토큰 형태로만 남는다(R1 검토 대상).
- `contentHash`는 클라이언트 값을 믿지 않는다. 워커가 `text`로 SHA-256을 다시 계산하고, 다르면 거부한다. 공유 캐시 오염 방지용.
- 워커는 기본으로 `127.0.0.1`에만 바인딩하고, `/internal/*`는 Bearer 서비스 토큰을 상수 시간 비교로 검증한다. `/openapi.json`과 문서 경로는 노출하지 않는다. 설정 검증 오류와 `repr`에는 시크릿 원문이 찍히지 않는다.
- 시크릿(`ANTHROPIC_API_KEY`, DB URL, 서비스 토큰)은 환경 변수로만 주입하고 시작 시 존재를 검증한다.
