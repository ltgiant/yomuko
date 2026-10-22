# System Design

> 상위 문서: [architecture.md](architecture.md)

## 1. 기사 분석 흐름

> 2026-10-22: 확장 쪽 호출(어댑터 매칭·기사 분석 요청·풀이 폴링)은 ADR-10에서 걷어냈다. 아래는 서버 분석(웹 앱·워커)의 설계 기록이며, Phase 4에서 문단 단위 요청으로 다시 설계한다. 지금 확장은 가리킨 문단만 로컬 사전으로 분석한다(ADR-9).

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

코드: `apps/extension/src/text/text-map.ts` (`buildTextMap`, `toDomPosition`, `toTextOffset`, `isTextMapCurrent`).

- **본문 텍스트**: 어댑터가 준 블록(제목 → 본문) 아래 텍스트 노드를 문서 순서대로 이어 붙인 문자열. 본문 해시가 캐시 키이므로 규칙을 바꾸면 기존 분석이 모두 새로 만들어진다.
  - 빼는 것: 후리가나(`rt`, `rp`, `rtc`), `script`, `style`, `template`, `noscript`, 폼 컨트롤(`button`, `select`, `textarea` 등), 삽입 콘텐츠(`video`, `iframe`, `svg` 등), `hidden` 속성이나 인라인 `display: none` 요소, 우리 오버레이 요소(`data-yomuko`, 새로 추가하는 요소에만 붙인다), 주석.
  - 블록 요소(`p`, `div`, `h1`~`h6`, `li`, `table` 셀, `details` 등) 경계와 `br`은 줄바꿈 하나로 바꾼다. 빈 줄과 맨 앞뒤 줄바꿈은 만들지 않는다. 워커는 줄바꿈에서 문장을 나눈다(§5).
  - 공백: CSS `white-space: normal`처럼 줄 안의 ASCII 공백 연속을 공백 한 칸으로 접고(소스 서식의 줄바꿈이 문장을 쪼개지 않도록), 줄 앞뒤 공백(전각 공백 포함)은 자른다. `pre` 안은 그대로 둔다. 요소 이름만 보고 판단한다(계산된 스타일은 보지 않아 페이지를 열 때마다 같은 결과).
  - 짝 없는 서로게이트는 길이를 유지한 채 U+FFFD로 바꾼다(워커가 거부한다).
- **오프셋 단위**: **UTF-16 코드 유닛**(JS 문자열 인덱스). Python `str`은 코드 포인트 단위라서 워커가 응답 직전에 UTF-16 오프셋으로 변환한다. 이모지 같은 서로게이트 쌍이 있어도 어긋나지 않게 하기 위함이다.
- **오프셋 맵**: `{text, segments: [{node, start, end, nodeOffset}], roots}`. 한 노드에서 이어진 글자 구간마다 조각 하나이며(공백을 접거나 자른 곳에서 나뉜다), 조각 안에서는 본문 글자와 노드 글자가 1:1로 대응한다. 전역 오프셋 ↔ (텍스트 노드, 노드 안 오프셋)을 양방향으로 바꾼다. 범위 시작은 `'start'`, 범위 끝은 `'end'` 기준으로 바꾼다. caret API가 (요소, 자식 번호)를 주면 그 뒤로 처음 나오는 글자(없으면 앞의 마지막 글자 끝)로 맞추고, 기사 블록 밖의 요소면 null이다.
- **낡은 맵**: 맵은 만든 순간의 DOM을 가리킨다. 노드가 문서에서 빠졌거나 글자가 바뀐 조각의 위치 변환은 `null`을 돌려준다. 이때 호출하는 쪽이 맵을 다시 만든다(같은 텍스트면 분석은 캐시에서 온다).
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
- 캐시: (source, externalId, 워커 계산 해시)마다 분석 한 번. 캐시 적중은 잠금 없이 읽고, 없거나 분석기 버전(`sudachidict-core-<판>/lookup-v2`)이 다를 때만 advisory lock을 잡고 다시 확인한 뒤 분석한다(동시 요청도 분석 1회). 다시 분석해도 토큰 경계(i, start, end, surface)와 문장 경계(s, start, end)가 같으면 LLM 풀이를 유지하고, 다르면 버린다(이전 풀이 실패 이력도 지운다, §6). 사전 뜻(`dict`)은 캐시하지 않고 응답할 때 읽으며, 사라지거나 모든 sense가 숨겨진 항목의 ID는 `dictIds`에서 뺀다.
- 풀이 잡은 결과를 쓰기 전에 토큰 경계가 잡을 시작할 때와 같은지 확인한다(그사이 다시 분석될 수 있음, §6).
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
| POST | `/api/vocab` | `{clientRequestId, lemma, reading, dictId?, meaningKo, example: {text, url, analysisId, sentenceIndex}}`. 같은 (lemma, reading)이면 예문만 추가. `clientRequestId`(확장 오프라인 큐 항목 ID)가 같은 요청은 한 번만 반영한다(전송 뒤 저장 전에 서비스 워커가 끝나 다시 보내는 경우) |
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
- `running` 잡은 `started_at`, `done`·`failed` 잡은 `finished_at`이 반드시 있다. 끝난 잡 행은 지우지 않는다(실패 재큐잉 정책이 실패 이력을 본다, §6). 예외로 경계가 바뀌게 재분석되면 그 분석의 `failed` 잡을 지운다. `deferrals`는 일시적 장애로 미룬 횟수다.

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

코드: `services/worker/src/yomuko_worker/analysis/gloss.py`, 명령: `pnpm gloss:run [--once]`, `pnpm gloss:reclaim`.

- 꺼내기: `queued`이고 `run_after`가 지난 잡 하나를 `FOR UPDATE SKIP LOCKED`로 골라 `running`, `started_at = now()`, `attempts + 1`로 바꾸는 것까지 한 문장으로 커밋한다. `started_at`이 소유권 표시다. 이후 잡을 바꾸는 모든 UPDATE는 `status = 'running' AND started_at = <꺼낸 값>`일 때만 적용되고, 아니면 결과를 버린다(`lost`). 너무 오래 걸려 회수된 워커가 늦게 끝나도 다른 워커의 잡을 덮어쓰지 않는다.
- 입력: `<article>` 태그 안에 문장(토큰 표층형을 이어 붙인 텍스트, 번호 `s`)과 내용어(번호 `i`, 표층형, 원형, 읽기, 품사, 문장 번호, 사전 힌트)를 JSON 한 줄씩 넣는다. 본문의 `<`, `>`는 JSON 이스케이프한다. 기호·공백·조사·조동사는 보내지 않는다(쓰임은 문장 번역과 문법 항목에서 다룬다). 힌트는 첫 사전 후보의 첫 sense 한국어 뜻(번역 전이면 영어 2개)이다. 시스템 프롬프트는 `<article>` 안의 내용을 지시가 아닌 데이터로 다루라고 명시한다.
- 출력: structured outputs(JSON Schema)로 `tokens[]{i, meaningKo, note}`, `sentences[]{s, translationKo}`, `grammar[]{s, pattern, explanationKo}`를 받는다.
- 검증(구조 오류는 실패 처리): 계약 모델 `Gloss`, 보낸 내용어 번호만 허용, 없는 문장 번호, 번호 중복, 내용어가 있는 문장의 번역 누락. 화면에 못 보일 항목은 빼고 저장한다: 빈 문자열(`note` 제외), 길이 상한 초과, 제어·제로폭·양방향 서식 문자, 기사에 없는 URL, 한글 없음. 문법은 5개까지. 빈 `note`는 `null`.
- 쓰기: LLM 호출은 트랜잭션 밖에서 한다. 쓰기 전에 분석 행을 `FOR UPDATE`로 잠그고 토큰·문장 경계(`service.gloss_anchors`)가 잡을 시작할 때와 같은지 본다. 다르면 결과를 버리고 시도 하나로 세어 바로 다시 큐에 넣는다(`stale`). 분석기 버전만 바뀌고 경계가 같으면 그대로 쓴다(§3 분석 캐시 규칙과 같다). 이미 `ready`인 분석의 잡은 모델을 부르지 않고 끝낸다.
- 실패와 재시도:
  - 형식 오류, 구조 오류, `refusal`, 요청 오류(400 등), 타임아웃, 내부 오류, `stale`: 시도 1회. `2^attempts`분 뒤 다시, 3회째에 잡과 분석을 `failed`.
  - 다시 해도 같을 실패(`max_tokens` 잘림, 내용어 400개 초과 기사): 바로 `failed`.
  - 일시적 API 장애(429, 5xx, 과부하, 연결 오류. SDK가 먼저 2회 재시도): 시도를 쓰지 않고 1분 뒤로 미룬다(`deferred`, `gloss_job.deferrals` + 1). 워커는 60초 쉬고, 5번 이어지면 멈춘다. 한 잡이 10번 미뤄진 뒤에는 시도로 센다(특정 입력만 계속 실패할 때 무한 반복 방지). 타임아웃은 입력 탓일 수 있고 끊긴 요청도 과금될 수 있어 미루지 않고 시도로 센다.
  - 요청 오류가 3번 이어지면 모델·요청 설정 문제로 보고 워커를 멈춘다.
  - 인증 오류(키 없음 포함), Ctrl+C, SIGTERM: 시도를 쓰지 않고 잡을 돌려놓고 멈춘다. DB 오류는 잡을 `running`으로 둔 채 멈추고 회수에 맡긴다.
- 다시 요청될 때(§3 `_queue_gloss`): `failed` 분석은 로그인 사용자가 다시 요청하면 `pending`으로 돌아가 새 잡이 생긴다. 단, 영구 실패(`too_large`, `max_tokens`)가 있거나, 마지막 실패가 60분 안이거나, 실패 잡이 3개 이상이면 다시 넣지 않는다(요청마다 LLM 비용이 반복되지 않도록). 경계가 바뀌게 재분석되면 분석이 `pending`으로 돌아가고 예전 토큰 기준의 실패 잡을 지우므로 새로 시작한다.
- 잡 회수: `run` 루프가 시작할 때와 60초마다 `started_at`이 15분 넘게 지난 `running` 잡을 `queued`로 되돌린다. 응답 하나의 최악 시간(3 × 180초 = 9분)보다 길게 잡아 살아 있는 워커의 잡은 회수하지 않는다. 이미 3회를 쓴 잡은 워커를 계속 죽이는 잡일 수 있으므로 `failed`(`worker_lost`).
- 잠금 순서: 분석 → 잡. 워커와 `service.py` 모두 지킨다(교착 방지).
- 신뢰 경계: 기사 본문은 신뢰할 수 없는 입력이다. 출력은 위 검증을 거쳐도 문자열일 뿐이므로, 확장은 풀이 문자열을 HTML로 해석하지 말고 텍스트로만 넣는다(3.5). 분석 캐시는 본문 해시 단위라 한 기사의 오염이 다른 기사로 번지지 않는다. 본문을 바꿔 가며 잡을 만드는 남용은 BFF의 사용자별 쿼터로 막는다(4.2).
- 모델과 비용: [tech_doc.md](tech_doc.md) §4.

## 7. 보안·제한

- 확장 → BFF: `Authorization: Bearer <확장 토큰>`. 비로그인 요청은 IP 단위 rate limit을 적용하고 LLM 풀이는 주지 않는다(`glossStatus: disabled`, 미정 사항).
- BFF → 워커: 사설 네트워크 + 서비스 토큰. 워커는 외부에 노출하지 않는다.
- 입력 검증: zod(BFF), pydantic(워커). 본문 20,000자 초과, 허용 도메인 밖 URL, 알 수 없는 `source`는 거부한다.
- 원문 HTML은 저장하지 않는다. 텍스트는 토큰 형태로만 남는다(R1 검토 대상).
- `contentHash`는 클라이언트 값을 믿지 않는다. 워커가 `text`로 SHA-256을 다시 계산하고, 다르면 거부한다. 공유 캐시 오염 방지용.
- 워커는 기본으로 `127.0.0.1`에만 바인딩하고, `/internal/*`는 Bearer 서비스 토큰을 상수 시간 비교로 검증한다. `/openapi.json`과 문서 경로는 노출하지 않는다. 설정 검증 오류와 `repr`에는 시크릿 원문이 찍히지 않는다.
- 시크릿(`ANTHROPIC_API_KEY`, DB URL, 서비스 토큰)은 환경 변수로만 주입하고 시작 시 존재를 검증한다.
