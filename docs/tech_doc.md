# Tech Doc

> 상위 문서: [architecture.md](architecture.md) · [system_design.md](system_design.md)

## 1. nhkeasier 분석 결과 (2026-10-14, 커밋 `dce97df`)

소스가 공개돼 있어 바이너리 리버싱 없이 코드를 직접 읽었다. 저장소에 **LICENSE 파일이 없으므로 코드는 재사용하지 않고 기능 개념만 참고한다.**

| 기능 | nhkeasier 구현 | 이 프로젝트 |
|---|---|---|
| 수집 | Rust 루프가 1시간마다 `news.web.nhk/news/easy/news-list.json`을 받음. 401·403이면 `build_authorize`(해외 프로필, 도쿄 지역 파라미터)로 재인증 | 수집하지 않음. 사용자가 연 페이지만 분석 |
| 본문 추출 | `.article-body` 셀렉터 → `<a>`·`<span>` 제거 → `<ruby>` 포함본과 제거본을 둘 다 저장 | 어댑터가 같은 셀렉터로 본문 루트를 찾음(실측 필요). `rt`·`rp`를 뺀 텍스트만 전송 |
| 이미지·음성 | 이미지 다운로드 후 `mogrify`로 progressive 변환. 음성은 `mediatoken.web.nhk` 토큰으로 HLS(m3u8)를 받아 VLC로 mp3 변환 | 하지 않음. 페이지 자체 미디어 사용 |
| 후리가나 토글 | 3모드(항상/호버/숨김), `f` 키, localStorage | 같은 UX, `chrome.storage.sync` |
| 사전 | 서버가 기사 본문에 나오는 EDICT·ENAMDICT 항목만 추려 `<script type=edict>`로 페이지에 넣음. 브라우저 JS가 커서 위치 문자열을 rikaichan식 활용형 규칙으로 찾음 | Sudachi 서버 토큰화 + JMdict-ko + 한자음 + LLM 문맥 뜻 (ADR-2, ADR-6) |
| 기타 | 날짜별 아카이브, 이전/다음, 랜덤, RSS 2종, EPUB(월·년·전체), 다크모드, 문의 메일 | MVP 제외 |

## 2. NHK Easy 어댑터 메모

> 2026-10-22: 사이트 어댑터를 걷어냈다(ADR-10). 아래는 당시 기록이다. 지금은 NHK 페이지도 다른 페이지와 같은 범용 경로로 조회하고, 후리가나 「항상」은 페이지를 건드리지 않아 NHK 자체 버튼이 그대로 동작한다. 기사 픽스처는 hit-test·텍스트 맵 테스트 데이터로 `apps/extension/src/__fixtures__/`에 남겼다.

2026-10-14 실측(task 0.2). 사용자가 내장 브라우저에서 이용 의향 확인을 직접 통과한 뒤 기사 1건을 열어 DOM을 읽었다. 구조는 합성 fixture로 옮겼다: `apps/extension/src/__fixtures__/nhk-easy-article.html`(당시 `src/adapters/__fixtures__/`, 게이트 화면 fixture `nhk-easy-gate.html`은 ADR-10에서 지웠다).

| 항목 | 값 |
|---|---|
| 목록 페이지 | `https://news.web.nhk/news/easy/` |
| 기사 URL | `https://news.web.nhk/news/easy/{id}/{id}.html`. `link[rel=canonical]`도 같은 값 |
| 기사 ID | `20261014de59131` 형식(날짜 8자리 + 영문 + 숫자). nhkeasier 코드의 `ne…` 형식과 다르다. `body#news{YYYYMMDD}_{id}`에도 들어 있다 |
| 이용 의향 확인 게이트 | 첫 방문에 "ご利用意向の確認" 화면과 "確認しました" 버튼. 해외 접속 시 텍스트는 볼 수 있고 동영상은 제한될 수 있다는 안내. **사용자가 직접 통과해야 하며 확장이 누르지 않는다** |
| 렌더링 | 동의 후에는 서버가 본문을 HTML에 포함해 보낸다(SPA 아님) |
| 제목 | `article.easy-article > h1.article-title`, `<ruby>` 포함 |
| 본문 | `div#js-article-body.article-body` 안에 `<p>`만 나열, `<p>` 사이에 공백 텍스트 노드 |
| 후리가나 | `<ruby>漢字<rt>かんじ</rt></ruby>`. `rb`·`rp` 없음 |
| 색 표시 | 고유명사에 `<span class="colorN|colorL|colorC|…">`. 범례는 "人の名前", "国や県、町、場所などの名前". `color0~4`, `colorB`, `colorF`의 의미는 미확인 |
| NHK 자체 후리가나 토글 | `a.js-toggle-ruby`(PC·모바일 2개)가 `#easy-wrapper`에 `is-no-ruby`를 붙이고, CSS `#easy-wrapper.is-no-ruby rt { visibility: hidden; }`로 숨긴다. 상태를 저장하지 않는다 |
| NHK 색 토글 | `#js-toggle-color`가 `.article-body`에 `is-no-color`를 붙인다 |
| 음성 | 페이지 자체 플레이어 `a.js-open-audio` + `div#js-audio-wrapper.audio-player` |
| CSP | `<meta>` CSP 없음 (응답 헤더는 미확인) |

구현 규칙:

- 게이트 화면(`.article-body` 없음)에서는 아무것도 하지 않는다. 본문 루트에 글자가 생길 때까지 `MutationObserver`로 최대 10초 기다린다(당시 `apps/extension/src/adapters/wait.ts`, ADR-10에서 지움). 기사 URL이 아니면 기다리지 않는다.
- 본문 준비 판정은 실제로 보낼 텍스트(후리가나·숨김 제외)가 있는지로 한다. 제목은 선택이다. **실측 필요(3.4a)**: 실제 NHK 페이지에서 제목·본문이 나중에 채워지는지(그러면 같은 기사에 본문 해시가 둘 생긴다). 그렇다면 제목을 필수로 하거나 마지막 변경 뒤 짧게 안정을 기다린다.
- 기사 URL 규칙은 워커 요청 검증과 같아야 한다. 공유 케이스 `packages/contracts/fixtures/article-urls.json`을 확장(vitest)과 워커(pytest)가 함께 읽어 확인했다(ADR-10 뒤로는 워커만 읽는다).
- 분석 대상은 제목(`h1.article-title`)과 본문(`.article-body`) 두 블록이다. 제목을 첫 블록으로 둔다.
- 셀렉터는 어댑터 한 곳에만 두고, 위 fixture로 계약 테스트를 만든다.
- 고유명사 색 span(`colorN`·`colorL`·`colorC`)은 토큰 품사 보정 힌트로 쓸 수 있다(Post-MVP).
- 후리가나 모드(F1, task 3.3)와 NHK 자체 토글: **우리 모드가 우선한다.** `<html data-yomuko-furigana="always|hover|never">`와 `!important` 규칙으로 `is-no-ruby`보다 강하게 적용한다. 사용자가 NHK 버튼을 누르면(`#easy-wrapper`의 `is-no-ruby` 변화) 그것도 사용자의 선택으로 보고 우리 모드를 `never`/`always`로 바꿔 저장한다. 반대로 우리 툴바로 바꿀 때 NHK 상태는 건드리지 않는다(페이지 상태를 바꾸지 않음. NHK 버튼 문구가 실제 표시와 어긋날 수 있다).
- 후리가나는 `display`가 아닌 `visibility`로 숨긴다. 줄 높이가 그대로라 모드를 바꿔도 글자 위치(hit-test)가 흔들리지 않는다. 보일 때는 `visible`이 아닌 `inherit`이라 페이지가 숨겨 둔 영역 안의 후리가나는 같이 숨는다.
- 알려진 한계: NHK는 토글 상태를 저장하지 않아 매번 '보임'으로 시작한다. 저장한 모드가 `never`면 NHK 버튼이 '消す'인데 후리가나는 숨은 상태가 되고, 그 버튼의 첫 클릭은 변화가 없다(우리도 `never`). 페이지 상태를 바꾸지 않기 위해 감수한다.

## 3. 기술 스택과 라이선스

| 영역 | 선택 | 라이선스 | 비고 |
|---|---|---|---|
| 확장 프레임워크 | WXT (`wxt-dev/wxt`) | MIT | MV3, Vite 기반, Safari·Firefox 빌드 가능(Safari 앱 래퍼는 별도). ★10.6k, 2026-10 활동 |
| 웹 | Next.js (App Router) + TypeScript | MIT | BFF + UI |
| 인증 | Auth.js | ISC | 제공자 미정 (Google / Kakao) |
| 입력 검증 | zod / pydantic | MIT | |
| SRS | `ts-fsrs` | MIT | ★816, 2026-10 활동 |
| 워커 | Python 3.13, FastAPI, uv | MIT 등 | |
| 형태소 분석 | SudachiPy 0.7.0 (`sudachi.rs`) + SudachiDict core 20260723.1 | Apache-2.0 / Apache-2.0 (UniDic BSD-3, NEologd Apache-2.0 포함) | LEGAL 문서로 확인함(task 2.1). 사전 wheel 77MB(압축 해제 202MB). sudachidict-core는 `==`로 고정(릴리스마다 토큰화가 달라짐), sudachipy는 `<0.8` |
| LLM | Anthropic Python SDK | MIT | §4 |
| DB | Postgres 16 (로컬 개발은 14도 가능) + dbmate 마이그레이션 | PostgreSQL · MIT | CI는 postgres:16 |
| 테스트 | pytest, vitest, Playwright | MIT·Apache | |

### JMdict 적재 파이프라인 (task 1.1)

- 원본: EDRDG `JMdict_e.gz`(영어판). `pnpm dict:download` → `services/worker/data/raw/`(git 제외).
- 파서: `services/worker/src/yomuko_worker/dictionary/jmdict.py`. DTD 내부 부분집합은 파서에 넘기지 않고 엔티티 선언만 태그 설명으로 읽는다. 본문의 엔티티 참조(`&n;`)는 코드(`n`)로 바꿔 넣어 XML 엔티티 확장이 일어나지 않는다. 64KB 청크로 읽고(참조가 경계에서 잘리면 다음 청크로 넘김) `XMLPullParser`로 스트리밍하며 처리한 항목은 버린다.
- 엄격 모드: 선언되지 않은 엔티티, `ent_seq` 누락·비숫자·중복, CDATA, 닫히지 않은 참조, 루트 없는 파일은 조용히 넘기지 않고 오류로 중단한다. CLI는 버전 주석이 없는 파일도 거부한다. 중단 시 DB 변경은 모두 롤백된다.
- 규칙: `pos`가 없는 sense는 앞 sense의 `pos`를 따른다(영어 gloss가 없어 버린 sense도 상속 순서에 포함). 영어가 아닌 gloss와 영어 gloss가 없는 sense는 버린다. gloss 종류(`g_type`: expl, lit, fig, tm)는 `en_types`로 `en`과 나란히 보관한다. `ke_pri`·`re_pri`를 합쳐 `priority`로, 그중 가장 작은 `nfXX`를 `nf_rank`로 둔다(nf01 = 신문 빈도 상위 500단어).
- 적재: `pnpm dict:load-jmdict`. 임시 테이블에 COPY 후 upsert. 두 가지 해시를 쓴다.
  - `source_hash`(원문 전체): 같으면 그 행을 다시 쓰지 않는다. `source_ver`는 "마지막으로 바뀐 판"이 된다.
  - `en_hash`(영어 뜻·종류·용법 태그 misc/field/dial/stagk/stagr, `v2:` 접두사): 같으면 품사·참조 같은 메타데이터만 갱신하고 한국어 뜻을 sense 순서대로 이어 붙인다. 다르면 기존 번역을 `dict_entry_ko_history`에 보관하고 `ko`를 비운 뒤 `pending`으로 되돌린다. 검수본(`reviewed`) 초기화는 따로 센다.
  - 원본에서 사라진 항목은 지우지 않고 수만 센다. 적재마다 `dict_source_load`에 결과를 남긴다.
- 실측 (2026-10-14판): 항목 218,909개(가나 전용 41,267), 파싱 약 8초·메모리 약 30MB, 전체 적재 약 20~26초. 변경 없는 재적재는 "변경 0"이고 테이블이 커지지 않는다.
- 다른 선택지: `scriptin/jmdict-simplified`(JSON, CC BY-SA 4.0)는 파싱이 필요 없지만 빈도 태그가 "common" 여부 하나로 줄어든다. 파일럿 표본(nf01~02, 993개) 선정과 후보 정렬에 `nfXX`가 필요해서 원본 XML을 쓴다.
- 미처리: `re_restr`(읽기가 특정 표기에만 해당), `re_nokanji`, `lsource`, `ant`는 아직 저장하지 않는다. JMdict에서 사라진 항목은 지우지 않고 남는다.

### Unihan 적재 파이프라인 (task 1.2)

- 원본: Unicode `Unihan.zip`(약 8MB). `pnpm dict:download-unihan` → `services/worker/data/raw/`(git 제외), `pnpm dict:load-unihan`. 버전은 `Unicode 18.0.0 (2026-07-31)`처럼 `Unihan_Readings.txt` 머리말에서 읽는다.
- 파서(`dictionary/unihan.py`): zip을 줄 단위로 읽는다. kHangul 값은 `음절:출처코드` 목록이고 Unihan은 음절을 가나다순으로 나열해 표준 음이 뒤에 올 수 있다(北 = `배:0N 북:0E`). 출처 코드에 E가 든 음을 앞으로 안정 정렬해 `ko[0]`이 표준 음이 되게 한다(北 = 북, 不 = 불). 형식이 이상한 줄은 파일 이름과 줄 번호가 담긴 오류로 중단한다.
- 이형자 대체: 일본 신자체(区·発·駅·経)에는 kHangul이 없고 구자체(區·發·驛·經)에만 있다. 글자 자신에게 읽기가 없을 때만 `Unihan_Variants.txt`를 한 단계 따라 빌린다. 우선순위: kJapaneseOldVariant > kTraditionalVariant > kZVariant > kSemanticVariant. kTraditionalVariant·kSemanticVariant는 대상들의 읽기가 서로 다르면(예: 臈 → 석/납/랍) 그 필드를 건너뛴다.
- 적재(`load_hanja.py`): 파일 전체를 검사한 뒤 DB에 연결한다. 임시 테이블 COPY 후 읽기가 바뀐 행만 다시 쓰고(순서도 값의 일부), 이번 적재에 없는 글자는 같은 트랜잭션에서 지운다(표 전체가 Unihan 파생). 지운 수는 `dict_source_load.stale`. 빈 입력은 거부한다.
- 실측: 11,934자(직접 8,525 + 이형자 3,409). 신문 빈도 nf02 이내 표제어의 한자 823자 중 813자(98.8%) 커버(이형자 없이는 88.6%).
- 알려진 한계: 미커버 10자(丗働卌弎慥貮躰闘頬顏)는 수동 보정표가 필요하다. 闘의 구자체 鬭에는 읽기가 없고 鬪와 이형자 관계가 걸려 있지 않다.

### 데이터 라이선스와 고지 의무

| 데이터 | 라이선스 | 의무 |
|---|---|---|
| JMdict (EDRDG) | CC BY-SA 4.0 + [EDRDG Licence](https://www.edrdg.org/edrdg/licence.html) | 사전 데이터를 보여주는 화면마다 짧은 출처 표시(확장 팝업 하단, 웹 단어장), 메뉴에서 들어가는 출처 화면(웹 `/credits`). **사전 서버는 최소 월 1회 최신판으로 갱신.** JMdict-ko(파생 데이터)는 CC BY-SA 4.0으로 제공 |
| Unihan `kHangul` | Unicode License V3 | 저작권·허가 고지 전문 포함 ([licenses/UNICODE-LICENSE-V3.txt](../licenses/UNICODE-LICENSE-V3.txt)), Unicode 이름을 홍보에 쓰지 않음 |
| SudachiDict 20260723.1 | Apache-2.0 (UniDic 부분 BSD-3-Clause, NEologd 부분 Apache-2.0) | NOTICE.md·`/credits` 고지, 워커 이미지 배포 시 LEGAL 원문 동봉 ([licenses/SudachiDict-LEGAL.txt](../licenses/SudachiDict-LEGAL.txt)) |

고지 모음: 저장소 루트 [NOTICE.md](../NOTICE.md), 웹 [/credits](../apps/web/src/app/credits/page.tsx).

참고만 하고 코드를 가져오지 않는 것:

- nhkeasier: 라이선스 없음
- Yomitan: GPL-3.0. 가져오면 확장 전체가 GPL이 됨

## 4. LLM 사용

### 4.1 용도별 설정

2026-10-14 사용자 결정: **Opus 5.5는 쓰지 않는다. JMdict-ko는 Haiku 5.5로 만든다** (파일럿 결과, 아래 §4.4).

### 4.5 JMdict-ko 전체 생성 파이프라인 (task 1.4)

코드: `services/worker/src/yomuko_worker/dictionary/jmdict_ko.py`, 명령: `pnpm dict:ko-submit [--limit N]` → `pnpm dict:ko-status` → `pnpm dict:ko-collect [--wait]`.

- 상태: `dict_entry.ko_status`가 `pending → queued → done`(검수 후 `reviewed`). 실패하면 `pending`으로 돌아가 다음 제출에 다시 들어간다.
- 제출: `pending` 항목을 신문 빈도순으로 골라, 모든 sense가 규칙 숨김인 항목은 API 없이 `done`. 나머지는 50항목씩 요청 하나로 묶어 Message Batch 하나로 제출한다(최대 10만 요청). 제출 전에 항목 1개로 동기 사전 점검을 한다.
- 기록: `dict_translation_batch`에 배치 ID, 모델·effort·프롬프트 해시, `custom_id → [[entry_id, en_hash], …]`, 사용량, 배치 할인(50%)을 반영한 비용을 남긴다. 중간에 끊겨도 `ko-collect`로 이어서 수거한다(결과는 29일 보관).
- 수거: 파일럿과 같은 검증(`parse_translations`). 통과한 항목은 sense마다 `ko` 또는 `hidden`(사유)을 쓰고 `done`. 제출 뒤 JMdict 재적재로 `en_hash`가 바뀐 항목은 쓰지 않는다.
- 사전 재적재와의 관계: 로더는 `source_hash`나 `en_hash`가 바뀐 행만 갱신하고, `en_hash`가 바뀐 `done`·`reviewed` 행은 번역을 `dict_entry_ko_history`에 보관한 뒤 `pending`으로 되돌린다. 해시 방식이 바뀌면(v1 → v2) 원문이 같아도 갱신한다.

### 4.4 JMdict-ko 파일럿 결과 (2026-10-14, 실행 `20261014T132815Z`)

신문 빈도 상위 993항목(1,840 sense), sense별 학습자 필요 여부 판단 + 번역, effort `medium`.

| | Sonnet 5.5 | Haiku 5.5 |
|---|---|---|
| 성공 | 990/993 (단어 규칙 위반 3) | 993/993 |
| 남긴 sense / 숨긴 sense | 1,610 / 230 | 1,602 / 238 |
| 비용 | $1.06 | $0.10 |

- 숨김 판단은 두 모델이 95% 일치(1,809 sense 중 90개 불일치). 규칙 숨김 27개(arch 21, obs 6), 모델 숨김 사유는 전문용어 약 108, 고어·역사 29~39, 중복 20~25, 기타 약 25, 약어 5~15, 고유명사 3~10.
- 사용자 블라인드 검수(무작위 100행, 번역과 숨김 판단 함께): **Haiku 우세 23, Sonnet 우세 5, 비슷 72, 둘 다 틀림 0.**
- 결정: Haiku 5.5. 품질이 같거나 낫고 비용이 약 1/10이다. 프롬프트와 검증 규칙은 그대로 1.4에 쓴다.

| 용도 | 호출 방식 | 모델 | 설정 |
|---|---|---|---|
| JMdict-ko 파일럿 (빈도 상위 993항목) | 일반 Messages API, 요청당 50항목, 4개 병렬 | `claude-sonnet-5-5`, `claude-haiku-5-5` 비교 | structured outputs, adaptive thinking, effort `medium` |
| JMdict-ko 전체 생성 (약 21.9만 항목, task 1.4) | Message Batches API(50% 할인) | `claude-haiku-5-5` | 파일럿과 같은 프롬프트·검증 |
| 기사 문맥 풀이·번역 (task 2.4) | 일반 Messages API, 잡 워커 | `claude-haiku-5-5` | structured outputs, adaptive thinking, effort `medium`, `max_tokens` 16,000. 시스템 프롬프트가 캐시 최소 길이보다 짧아 프롬프트 캐시는 쓰지 않는다 |

구현 메모 (Claude API 현행 규칙, 코드: `services/worker/src/yomuko_worker/dictionary/translate.py`):

- JSON은 `output_config.format`(structured outputs)으로 받는다. assistant prefill과 `tool_choice` 강제(`any`/`tool`)는 400이다.
- `thinking: {type: "adaptive"}`를 명시하고 깊이는 `output_config.effort`로 조절한다. `temperature` 등 샘플링 값은 보내지 않는다.
- **서버 측 refusal fallback은 쓰지 않는다.** 거절된 요청이 다른 모델(Opus 등)로 넘어가 사용자가 고른 모델 밖으로 나가고 모델 비교도 오염되기 때문이다. 거절은 `refusal` 사유로 기록하고 해당 항목만 다시 요청한다.
- 응답 검증: 항목 ID, sense 번호(`n`)와 개수, 뜻 단어 1~4개, 한글 포함, 가나·한자 없음. 맞지 않는 항목은 1개씩 한 번 더 요청하고, 그래도 실패하면 사유(`missing`, `sense_count`, `sense_order`, `words`, `refusal`, `max_tokens`, `error`)를 남긴다.
- API 오류(429·5xx·400)는 그 묶음만 실패로 처리하고 실행을 이어 간다. SDK 재시도는 5회. 인증 오류만 즉시 멈춘다.
- 본 실행 전에 모델마다 항목 1개로 사전 점검한다. 결과는 묶음이 끝날 때마다 바로 파일에 쓴다.
- Batch API를 쓸 때(task 1.4)는 결과 순서가 보장되지 않으므로 `custom_id`로 매칭한다.

### 4.2 비용

스모크 테스트 실측 (5항목, 요청 1번): Sonnet 5.5 입력 1,371·출력 248토큰(약 $0.005), Haiku 5.5 입력 1,371·출력 761토큰(약 $0.0005). Haiku가 thinking에 출력 토큰을 더 쓴다.

추정 (정가, 항목당 입력 약 60토큰·출력 약 40토큰 + thinking, 요청당 시스템 프롬프트 약 600토큰):

| 작업 | Sonnet 5.5 | Haiku 5.5 |
|---|---|---|
| JMdict-ko 파일럿 (993항목) | 약 $1 | 약 $0.1 |
| JMdict-ko 전체 생성 (배치, 약 21.9만 항목) | 약 $110 | 약 $11 (파일럿 실측 항목당 약 $0.0001 기준, 상한 추정) |
| 기사 1건 풀이 | 약 $0.05 | 약 $0.003 (실측: 3문장·51토큰 기사 $0.0012) |
| 기사 풀이 월간 (150건, 공유 캐시) | 약 $7 | 약 $0.5 |

- 사용자별 비공유 캐시로 후퇴하면(ADR-4) 기사 풀이 비용은 사용자 수에 비례해 늘어난다.

### 4.3 JMdict-ko 프롬프트 원칙

- **번역 전에 sense마다 학습자에게 필요한지 판단한다** (2026-10-14 결정). JMdict에는 학습자에게 이상하게 보이는 sense가 섞여 있다(예: 愛 = Ireland, 愛蘭의 약자). 파일럿 1,840 sense 중 용법 태그 125(약어 56, 고어 21, 역사 18), 분야 태그 104, 표기 제한 43.
  - 규칙: `misc`가 arch·obs·obsc·rare인 sense는 모델에 보내지 않고 바로 숨긴다(`rule:arch` 등).
  - 모델: 나머지는 태그(`misc`, `field`, `dial`, `stagk`, `stagr`, `info`)와 함께 보내 `keep`과 숨김 사유(abbreviation, archaic, specialized, proper_noun, duplicate, other)를 받는다. 애매하면 남기고, 항목마다 최소 1개는 남긴다(전부 숨기면 실패로 보고 재요청). 뉴스·일상에 나오는 전문용어는 남긴다.
  - 숨긴 sense는 지우지 않는다. 학습 화면에서만 감추고, 기준을 바꾸면 되살릴 수 있다. 숨긴 sense는 번역하지 않는다.
- 영어 뜻만 번역하지 않는다. 표제어, 읽기, 품사, 영어 뜻(과 종류 `en_types`)을 함께 주고 "일본어 단어의 한국어 뜻"을 쓰게 한다(이중 번역 손실 방지).
- 한국어가 같은 한자로 쓰는 한자어가 자연스러우면 먼저 쓴다(図書館 → 도서관). 한국어가 쓰지 않는 한자어는 지어내지 않는다(郵便局 → 우체국, 우편국 아님).
- 한글만 쓴다(한자·가나·로마자·괄호 주석 없음). 용언은 "-다" 형태로 쓴다.
- sense마다 번호(`n`)를 붙여 보내고 같은 번호·순서·개수로 받는다.

## 5. Safari 대응

ADR-8 참고. 2026-10-14 기준으로 확인한 내용이다.

- **iOS 앱 (2026-10-16)**: iOS 앱은 저장소에 고정한 Xcode 프로젝트(`apps/ios/YomuKo`)로 빌드한다. 확장 파일은 `apps/extension/.output/safari-mv3`를 상대 경로로 참조하고, Swift 코드(스냅샷 모드: OCR·App Intent·첫 화면)는 이 프로젝트에 있다. `pnpm --filter @yomuko/extension build:safari-ios`가 확장을 빌드한 뒤 시뮬레이터용으로 빌드한다(서명 없음, 사전 팩 필수). 출력 루트에 새 파일이 생기면 프로젝트에 직접 추가해야 한다(폴더는 자동). 다시 설치하면 Safari가 확장을 끄고 사이트 권한을 되돌리는 일이 있어 설정 → 앱 → Safari → 확장 프로그램에서 다시 켠다. 사전 팩(`pnpm dict:pack`)이 먼저 있어야 한다.
- **ruby 하이라이트**: WebKit은 `<ruby>` 본문 글자에 `::highlight`를 그리지 않는다(대신 rt가 칠해지기도 함). ruby에 걸친 범위는 오버레이 박스로 그린다(`hit-test/highlight.ts`).

| 항목 | 내용 |
|---|---|
| 빌드 | `pnpm --filter @yomuko/extension build:safari` → `.output/safari-mv3` (현재 스캐폴드로 빌드 확인) |
| 패키징 | `xcrun safari-web-extension-packager .output/safari-mv3` → Xcode 프로젝트(macOS·iOS 앱 래퍼). 소스 폴더가 아니라 빌드 결과물을 넘긴다 |
| 로컬 앱 한 번에 | `pnpm --filter @yomuko/extension build:safari-app` → `.output/safari-build/Build/Products/Debug/YomuKo.app` (Xcode 26.2 확인, 서명 없이 로컬 실행용). 번들 ID는 `dev.yomuko.YomuKo`로 준다. 다른 값을 주면 패키저가 앱과 확장 번들 ID를 어긋나게 만들어 빌드가 실패한다("Embedded binary's bundle identifier is not prefixed…"). 프로젝트는 빌드 결과물을 참조하므로 확장을 다시 빌드하면 앱만 다시 빌드하면 된다. 빌드한 앱은 `~/Applications/YomuKo.app`으로 복사하고 거기서 연다(`open ~/Applications/YomuKo.app`). **숨김 폴더(`.output`) 안의 앱은 pluginkit에는 등록돼도 Safari 확장 목록에 나오지 않았다**(macOS 26.6.2, Safari 26.6.2, 2026-10-16 확인) |
| Mac 스냅샷 모드 (L9) | 앱이 메뉴 막대에 남아 Carbon `RegisterEventHotKey` 전역 단축키(권한 불필요, 기본 ⌥⇧⌘4)를 받는다. 캡처 전에 `CGPreflightScreenCaptureAccess`로 확인만 하고(묻지 않음) 켜져 있을 때만 `SCScreenshotManager.captureImage`(macOS 14 API)로 화면마다 한 번 찍는다. 권한 요청은 홈 창 버튼에서만 하고, 켠 뒤 앱을 다시 열어야 한다. ad-hoc 서명(로컬 빌드·install.sh)은 다시 설치할 때마다 화면 기록 허용이 풀리므로 시스템 설정에서 다시 켠다. App Intent는 Mac 최소 버전 14 때문에 `supportedTypeIdentifiers`를 쓰는 Mac 전용 파일을 따로 둔다(공유 파일에 `#if`를 두면 iOS App Intents 메타데이터 추출이 실패한다). **`xcodebuild build`만 해도 빌드한 appex가 pluginkit에 등록된다**: 빌드·실행할 때마다 `pluginkit -r "<app>/Contents/PlugIns/YomuKo Extension.appex"`·`lsregister -u "<app>"`로 푼다. 자기 점검은 `YOMUKO_BUNDLE_ID=dev.yomuko.YomuKo.selftest`로 따로 빌드해 `<app>/Contents/MacOS/YomuKo -YomuKoSelfTest snapshot`(결과는 표준 출력 한 줄, 앱 컨테이너를 읽지 않는다) |
| 웹 앱 접근 | **서버 분석 빌드(`WXT_ANALYSIS_SOURCE=server`)만.** 기본(로컬) 빌드는 웹 앱 출처 권한·API 코드가 없다(2026-10-17). 서버 빌드의 확장은 백그라운드에서 `localhost:3000`(웹 앱)에 요청하므로 Safari가 자동으로 묻지 않는다. Safari에서 웹 앱 주소를 한 번 열고 확장 아이콘에서 "이 웹사이트에서 항상 허용"을 고른다. 허용하지 않으면 툴바에 "웹 앱 접근을 허용해 주세요"가 뜬다 |
| Xcode 없이 패키징 | App Store Connect 웹 패키저가 생겼지만, 업로드 메뉴가 보이지 않는다는 개발자 보고가 있다. 기본 경로로 삼지 않는다 |
| 개인 사용 | 로컬 빌드를 무료로 실행할 수 있다. 서명 없는 확장은 Safari 재시작 때마다 개발자 설정에서 "서명되지 않은 확장 허용"을 다시 켜야 한다 |
| 배포·iOS | Apple Developer Program(연 $99) + App Store 심사. 무료 계정으로 iPhone에 설치한 개발 빌드는 7일 뒤 만료된다 |

| API | Safari 상황 | 이 프로젝트의 대응 |
|---|---|---|
| `externally_connectable` | 15.4+, `matches`만 지원, https·사용자 허락 필요, 전달 실패 보고 있음 | 쓰지 않음. 연결 페이지 content script + `postMessage` ([system_design.md](system_design.md) §3) |
| `storage.sync` | 저장은 되지만 동기화 안 됨 | 기기별 설정으로 취급 |
| `caretPositionFromPoint` | 지원 버전 확인 필요 | `caretRangeFromPoint`(WebKit) 대체 경로 |
| CSS Custom Highlight API | 17.2+로 알고 있음(확인 필요) | 기능 감지 후 오버레이 박스 대체 경로 |
| 호버 | iOS에는 없음 | iOS 지원 시 탭 UX 추가 (Post-MVP) |

## 6. 테스트 전략

목표 커버리지 80% 이상, TDD(테스트 먼저 실패 → 구현 → 리팩터).

| 계층 | 도구 | 핵심 케이스 |
|---|---|---|
| 워커 단위 | pytest | 토큰 UTF-16 오프셋(이모지·서로게이트 포함), 히라가나 변환, 사전 조인 우선순위, 문장 분할(괄호 내 `。`), LLM 응답 스키마·인덱스 범위 검증(모의 클라이언트) |
| 워커 통합 | pytest + 테스트 Postgres | 캐시 히트·미스, 같은 해시 중복 요청 시 분석 1회, 잡 재시도·실패 전이 |
| 스키마 | `infra/tests/schema_test.sql` (psql, 트랜잭션 후 ROLLBACK) | 유일성·CHECK·FK 삭제 동작(사전 재적재, 단어 삭제 시 로그 보존 등) |
| 웹 단위 | vitest | SRS 상태 전이, `clientReviewId` 중복 방지, 단어 중복 병합, 토큰 해시·만료 |
| 웹 통합 | vitest + 테스트 Postgres | API 봉투 형식, 401·403·429, 입력 검증 거부 |
| 확장 단위 | vitest + happy-dom | 오프셋 맵(ruby 포함 fixture), 문단 조회, 후리가나 모드 적용 |
| E2E | Playwright (unpacked 확장 로드) | fixture 페이지에서 호버 → 팝업, 번역 토글, 단어 저장 → 복습 화면 반영 (API는 모의 서버) |
| Mac 네이티브 | swiftc CLI (`apps/macos/test-native.sh`) + DEBUG 자기 점검 | 선택 영역 픽셀 좌표(Retina·1x·배율 해상도·보조 모니터)·작은 선택 넓히기, 단축키 규칙, 권한 상태 전이, 붙여넣기 순서(Finder의 파일 아이콘 무시)·크기 제한, 일본어 OCR. 자기 점검은 권한 없이 선택 → OCR → 팝업 → esc 닫기 → 페이지·웹 뷰 해제, 찍기 실패 안내 경로를 확인. 팝업은 웹 쪽 PointerEvent로 띄운다(합성 NSEvent 마우스 이동은 실제 커서가 창 안에 있을 때만 웹 화면에 닿는다): 진짜 마우스 hover는 손으로 확인 |

CI에서 NHK에 실제로 접속하지 않는다.
