# Task List

> 1인 기준 대략 6~7주. 각 작업은 테스트를 먼저 쓰고(RED) 구현한다(GREEN). "완료 기준"을 만족해야 체크한다.

## Phase 0 — 준비 (0.5주)

- [ ] **0.1 법률 검토 요청 (PRD R1)**: 분석 캐시(토큰·번역) 서버 저장과 사용자 간 공유가 허용되는지. 공개 출시만 막고 개발은 병행한다.
- [x] **0.2 NHK DOM 실측** *(사용자 작업 필요)*: 사용자가 이용 의향 확인을 직접 통과한 뒤 기사 1건의 URL 패턴, 본문 셀렉터, ruby 구조를 기록한다.
  - 완료 기준: [tech_doc.md](tech_doc.md) §2의 "실측 필요" 항목이 모두 확인됨. 합성 문장으로 fixture HTML 작성.
- [x] **0.3 모노레포 스캐폴딩**: pnpm workspace, `apps/extension`(WXT), `apps/web`(Next.js), `services/worker`(uv + FastAPI), `packages/contracts`.
  - 완료 기준: 세 앱이 각각 빌드·테스트 명령 하나로 돈다. CI에 lint, test, 커버리지 80% 게이트.
- [x] **0.4 DB와 마이그레이션**: dbmate 마이그레이션 + 스키마 제약 회귀 테스트(`infra/tests/schema_test.sql`), CI에서 Postgres 14·16 매트릭스.

## Phase 1 — 사전 데이터 (1주)

- [x] **1.1 JMdict XML 파서 → `dict_entry` 적재**
  - 테스트: 합성 샘플 XML로 파싱 규칙(엔티티 → 태그 코드, pos 상속, 비영어 gloss 제외, 빈도 순위), DB 통합 테스트로 upsert 시 번역 보존·초기화.
  - 결과: 218,909개 적재, [tech_doc.md](tech_doc.md) §3 JMdict 적재 파이프라인.
- [x] **1.2 Unihan `kHangul` → `hanja_reading` 적재**
  - 테스트: 합성 Unihan.zip으로 kHangul 파싱(표준 음 E 우선 정렬, 보충 평면 글자, 줄 번호 오류), 이형자 대체(区→구, 発→발, 우선순위, 읽기 충돌 시 건너뜀), DB 통합 테스트(upsert, 원본에 없는 글자 삭제, 빈 입력 거부, 롤백).
  - 결과: 11,934자, nf02 이내 표제어 한자 98.8% 커버. 미커버 10자는 후속 보정표(闘 등). [tech_doc.md](tech_doc.md) §3 Unihan.
- [x] **1.3 JMdict-ko 파일럿** *(사용자 검수 필요)*: 신문 빈도 상위 993항목(nf01~02)을 Sonnet 5.5와 Haiku 5.5로 번역해 비교한다. Opus 5.5는 제외(사용자 결정). `pnpm dict:pilot-ko` → `services/worker/data/pilot/<실행 시각>/review.html`(모델 이름을 가린 무작위 100개). sense마다 학습자 필요 여부를 먼저 판단해 불필요한 sense는 숨김 표시(규칙 + 모델, [tech_doc.md](tech_doc.md) §4.3).
  - 완료 기준: 사용자가 표본 100개를 검수하고, 프롬프트와 모델을 확정한다.
- [x] **1.4 전체 배치 번역**: Batches API, `custom_id` 매칭, sense 개수 검증, 실패분 재요청, 진행률 로그.
  - 구현 완료: `pnpm dict:ko-submit / ko-status / ko-collect` ([tech_doc.md](tech_doc.md) §4.5). 모델 Haiku 5.5, effort medium.
  - 1차 실행(2026-10-15): 212,805항목 제출, 번역 207,333, 실패 5,472(모든 sense 숨김 5,186, sense 개수 273, 뜻 형식 10, 누락 3), 비용 약 $9.07. 숨긴 sense 16,454개(전문용어 4,451, 규칙 arch 3,795, 규칙 rare 3,160, 고어 1,495, 중복 844, 약어 739, 규칙 obs 739, 기타 731, 고유명사 500).
  - 재제출: 5,472항목 중 번역 4,831, 실패 641(모든 sense 숨김 631), 약 $0.19. 결과 `done` 218,268 / 218,909 = **99.7%**, 합계 약 $9.26. 남은 641항목은 `pending`으로 두고 영어 뜻을 보여준다.
  - 완료 기준: `ko_status = done` 비율 99% 이상.
- [ ] **1.5 라이선스 고지**: EDRDG, Unicode, Sudachi 고지문. JMdict-ko 공개 방식(CC BY-SA 4.0) 결정.
  - 완료: [NOTICE.md](../NOTICE.md), Unicode 고지 전문(`licenses/`), 웹 `/credits` 페이지, JMdict-ko는 CC BY-SA 4.0으로 제공.
  - SudachiDict: Apache-2.0 확인(UniDic BSD-3·NEologd 고지는 NOTICE.md, `/credits`, `licenses/SudachiDict-LEGAL.txt`).
  - 남음: 확장 팝업 하단 출처 표시(3.5).

## Phase 2 — 분석 워커 (1주)

- [x] **2.1 토큰화**: Sudachi Mode C + Mode A `parts`, 히라가나 읽기, UTF-16 오프셋.
  - 완료: `analysis/tokenize.py`, 골든·속성 테스트(이모지, 𠮟, 정규화로 길어지는 문자, 제어 문자, 「」 안의 。), [system_design.md](system_design.md) §5.
  - 2.3으로 넘김: 전용 executor(2~4 스레드)와 시작 시 `warm_up()`, 해시 계산 전 짝 없는 서로게이트 처리, 분석 캐시에 사전 버전 기록 검토.
  - 테스트: 골든 텍스트 5종(이모지, 전각 기호, 숫자, 가타카나 외래어 포함).
- [x] **2.2 사전·한자음 조인**: 원형+읽기 → 원형 → 읽기 순, 최대 3개.
  - 완료: `analysis/lookup.py` (`lookup`, `analyze`). 품사·가나 표기 우선 정렬로 조사·조동사 오연결(の → 野, ます → 鱒)을 막음. 실데이터 2문장 약 27ms.
- [x] **2.3 `/internal/analyze` + 캐시**: 같은 (source, externalId, hash)에 동시 요청이 와도 분석은 1회만 한다.
  - 완료: `analysis/service.py`, `app.py`(`POST /internal/analyze`, `GET /internal/analyze/{id}`), 커넥션 풀·사전 미리 읽기·분석 스레드 한도, 공통 500 응답. 동시성 테스트(두 연결, 분석 1회) 포함.
  - 리뷰 반영: 키 분할 질의(2만 자 60초 이상 → 0.6초), 순위 개선(lookup-v2), 본문 256KB 제한, URL 엄격 검사, 비로그인 풀이 숨김, DB 타임아웃 → 503, 토큰 경계가 같으면 풀이 유지.
- [x] **2.4 LLM 풀이 잡**: Postgres 큐(`SKIP LOCKED`), structured outputs, 인덱스 범위 검증, refusal 처리, 지수 백오프.
  - 완료: `analysis/gloss.py`, `pnpm gloss:run [--once]` / `gloss:reclaim` ([system_design.md](system_design.md) §6). 모델 Haiku 5.5.
  - 테스트: 모의 클라이언트로 성공·형식/구조 오류·출력 항목 걸러내기·refusal·요청 오류·일시적 장애·인증 오류·잘림·큰 기사, 호출 중 재분석(경계 변경 → 폐기, 버전만 변경 → 유지), 회수 뒤 늦게 끝난 워커, SKIP LOCKED, 중단 시 잡 반납, 멈춘 잡 회수, 실패 분석 재큐잉 정책, CLI.
  - 리뷰 반영: 잡 소유권 확인(`started_at`), 루프 안 자동 회수, 실패 재큐잉 쿨다운·영구 실패(`gloss_job.finished_at` 마이그레이션), 일시적 장애는 시도를 쓰지 않음, 출력 검증 강화, 프롬프트 인젝션 대비, 잠금 순서 통일.
  - 스모크: 확장 픽스처 기사(3문장)를 Haiku 5.5로 풀이, 문맥 뜻 19~22개·문장 번역 3개·문법 4개, 약 $0.0012~0.0014.
- [x] **2.5 OpenAPI → `packages/contracts` TS 타입 생성**
  - 완료: pydantic 계약 모델(`contracts.py`) → JSON Schema → `json-schema-to-typescript`. 워커 API 요청 모델도 같은 모델을 쓴다. 실제 응답이 모델과 같은지 계약 테스트, CI에서 스키마·생성 타입 동기화 검사. LLM 풀이(`Gloss`) 구조도 여기서 정의(2.4가 사용).

## Phase 3 — 확장 (1.5주)

- [x] **3.1 어댑터 인터페이스 + `nhk-easy` 어댑터**: 게이트 감지, `MutationObserver` 대기, 기사 ID 추출.
  - 완료: `adapters/{types,nhk-easy,wait,index}.ts`. 본문 루트에 글자가 생겨야 기사로 본다. URL 규칙은 워커와 공유 케이스로 교차 검증.
- [x] **3.2 텍스트·오프셋 맵**: `rt`·`rp` 제외, 블록 경계 `\n`, 양방향 변환.
  - 완료: `text/text-map.ts`. 줄 안 공백 접기(CSS white-space: normal), 줄 앞뒤 공백 자르기, 짝 없는 서로게이트 → U+FFFD, 낡은 맵 감지(`isTextMapCurrent`). [system_design.md](system_design.md) §2.
- [x] **3.3 후리가나 3모드 (F1)**: 툴바, `f` 키, `storage.sync`(Safari는 기기별), 입력창 포커스 시 무시. NHK 자체 토글(`#easy-wrapper.is-no-ruby`)과의 우선순위를 정한다([tech_doc.md](tech_doc.md) §2).
  - 완료: `furigana/{mode,style,shortcut,toolbar,settings,controller}.ts`, content script 연결. 우리 모드가 우선하고 NHK 버튼을 누르면 그 선택을 따라 저장한다([tech_doc.md](tech_doc.md) §2). `f` 키는 입력창(Shadow DOM 포함)·수정키·IME 조합·키 반복을 무시한다. 다른 탭의 변경을 따라가고, 콘텐츠 스크립트가 무효화되면 페이지를 원래대로 되돌린다.
  - 리뷰 반영: 저장 디바운스(300ms)와 자기 저장의 변경 알림 무시(연타 때 되돌아감 방지), 한글·가나 입력 상태에서도 물리 키 F로 동작, 5초마다 컨텍스트 확인(WXT는 확인할 때만 무효화를 알아챈다), 보일 때 `visibility: inherit`(숨겨진 패널 안 후리가나가 튀어나오지 않게), 터치 기기에서 hover는 항상 보임, 툴바 접근성(`lang=ko`, 상태 알림, 고대비).
- [x] **3.4 커서 → 토큰 hit-test**: `caretPositionFromPoint` → `caretRangeFromPoint` 폴백, 이진 탐색, CSS Custom Highlight(기능 감지 후 오버레이 박스 폴백).
  - 완료: `hit-test/{tokens,hit,highlight,hover}.ts`. caret 뒤·앞 글자 중 좌표를 실제로 덮는 글자를 골라 줄 끝 빈 곳에서 단어가 잡히지 않게 했다. 후리가나(rt) 위에서는 그 읽기의 단어를 고른다. 마우스 이동은 프레임당 한 번, 우리 UI(툴바·팝업) 위에서는 지금 단어를 유지한다. 분석 응답 픽스처(`adapters/__fixtures__/nhk-easy-analysis.json`)로 테스트. content script 연결은 분석 요청(3.7)과 함께 한다.
  - 리뷰 반영(실제 Chrome 155에 확장을 올려 확인: isolated world에서 Highlight API 동작, CSP 페이지에서도 칠해짐, 1.5만 자 기사 hit-test p95 0.4ms): 창 밖으로 나갈 때 예약된 프레임 버림, 줄 간격 빈틈 허용(세로 여유 글자 높이 × 0.75), 토큰을 텍스트 조각별 범위로 칠해 후리가나 제외, 오버레이 원점 보정·리플로 시 다시 그리기, 스타일이 CSP로 막히면 오버레이로 전환, 다중 base ruby는 바로 앞 base, 팝업 위에서만 단어 유지, 터치 포인터 제외. 픽스처 재생성: `pnpm fixtures:extension`.
- [ ] **3.4a Safari 조기 점검** *(사용자 확인 필요)*: `build:safari` → `xcrun safari-web-extension-packager` → 맥 Safari에서 fixture 페이지와 실제 NHK 기사로 후리가나 토글·hit-test·하이라이트를 확인한다.
  - 완료 기준: Safari에서 3.3·3.4 동작이 Chrome과 같다. 차이가 있으면 3.5 전에 고친다.
  - 실측 항목(코드 리뷰에서 나온 것, happy-dom으로는 확인 불가):
    - 게이트 통과 후 실제 DOM이 `#easy-wrapper`·`js-toggle-ruby`·`is-no-ruby`·`ruby/rt` 가정과 맞는지, 제목·본문이 나중에 채워지지 않는지(본문 해시가 둘 생기는지).
    - `getComputedStyle(rt).visibility`가 세 모드에서 기대대로인지(NHK `is-no-ruby` 상태 포함), 모드를 바꿔도 글자 `getBoundingClientRect`가 같은지.
    - hover 모드에서 rt 위에 올렸을 때 `ruby:hover`가 걸리는지.
    - 한글 IME를 켠 상태에서 `f` 키, 닫힌 Shadow DOM 툴바의 클릭·포커스.
    - Safari에서 `typeof Highlight`, 하이라이트 설정 뒤 `CSS.highlights.size`, 실제로 칠해지는지(CSP 페이지 포함, 막히면 오버레이로 바뀌는지), `caretPositionFromPoint` 유무와 `caretRangeFromPoint` 결과, 줄 끝 빈 곳·줄 사이에서 단어가 깜박이지 않는지, 닫힌 Shadow DOM 툴바 위에서 `composedPath`.
    - 트랙패드·펜 hover, 확대/축소 뒤 하이라이트 위치.
    - 확장을 끄거나 업데이트했을 때 5초 안에 툴바·스타일이 사라지는지.
- [x] **3.5 팝업 (F2)**: Shadow DOM, 한자음·사전 뜻·문맥 뜻·구성 단어, 생성 중 상태, `Esc`. 하단에 JMdict 출처 표시(EDRDG 조건).
  - 완료: `popup/{model,position,popup,controller,mode,settings}.ts`. 닫힌 Shadow DOM 카드(단어·읽기·한자음·품사·원형·문맥 뜻·사전 뜻 최대 3항목×5뜻, 한국어가 없으면 영어 뜻을 기울여 표시·구성 단어·JMdict 출처와 `/credits` 링크). LLM·사전 문자열은 `textContent`로만 넣는다. 단어 아래(모자라면 위)에 화면 안으로 맞춰 띄우고, 단어와 카드 사이 빈틈을 지나는 동안 200ms 닫기를 미룬다. `Esc`로 닫은 단어는 다른 단어로 갈 때까지 다시 열지 않는다. 문맥 풀이가 도착하면 열린 카드를 다시 그린다.
  - 사전 모드: `d` 키와 툴바 '사전' 버튼으로 켜고 끈다(storage.sync, 기본 켬). 후리가나와 같은 설정 동기화(`settings/synced.ts`: 저장 디바운스·자기 저장 알림 무시·다른 탭 따라가기)를 쓴다. 단축키 판정은 `ui/shortcut.ts`로 옮겼다.
  - [단어장에 추가]는 로그인(4.1) 뒤에 붙인다. content script 연결은 분석 요청(3.7)과 함께 한다.
  - 리뷰 반영: 카드 위에서 `Esc`를 눌렀을 때 같은 단어가 막히던 문제, 스크롤·리사이즈 때 카드가 단어를 따라가고 화면 밖이면 닫기, 같은 내용이면 다시 그리지 않고 갱신 때 위치·스크롤 유지, 단어와 카드 사이 빈틈을 호스트의 투명 여백으로 덮기, 열기 80ms 지연(줄을 훑을 때 깜빡임 방지), 다크 모드 대비, `role=group`·`lang=ja`·한자음 본문 노출·고대비 테두리, CSP로 인라인 스타일이 막히면 `adoptedStyleSheets`(툴바도 같음).
  - 한자음 배지는 단어 첫 음절에 두음법칙을 적용한다(料理 → 요리, 女性 → 여성, 冷房 → 냉방). 글자별 줄은 사전형 그대로(料 료).
  - MVP 한계: 카드는 포커스를 옮기지 않는 떠 있는 카드라 키보드만으로 열 수 없고, 닫혀 있으면 `/credits` 링크에도 닿지 않는다. 줄바꿈된 단어는 여러 줄을 합친 사각형에 붙는다.
- [x] **3.6 번역 토글 (F3)**: 문단 뒤 블록 삽입·제거, 문장 하이라이트 연동.
  - 완료: `translation/{blocks,controller}.ts`. `t` 키와 툴바 '번역' 버튼(페이지 단위, 저장하지 않음). 문장 시작 위치가 든 블록(문단·제목)마다 접힌 번역 블록(`yomuko-translation`, 닫힌 Shadow DOM, `data-yomuko`라 텍스트 맵에서 빠짐)을 그 뒤에 넣고 원문 노드는 건드리지 않는다. 번역 문장에 포인터를 올리면 원문 문장을 단어 하이라이트와 다른 이름(`yomuko-sentence`)으로 칠한다. 생성 중이면 버튼에 `aria-busy`, 도착하면 자동 삽입(펼침 상태 유지, 같은 내용이면 다시 그리지 않음). 실패면 제목 뒤에 '번역을 불러오지 못함 · 재시도', 비로그인이면 로그인 안내. content script 연결과 재시도 요청은 3.7.
  - 리뷰 반영: 블록에 배경·글자색 짝(다크 모드에서 안 보이던 문제), 안내는 화면에 보이는 첫 문단 뒤에 띄우고 툴바 live region(`announce`)으로도 알림, CSS 스피너(움직임 줄이기 존중)와 상태가 바뀔 때만 갱신, 버튼 라벨 고정('문단 N 번역')과 `aria-expanded`, 호스트 인라인 `display:block !important`·`visibility: inherit`, 페이지가 블록을 지우면 다시 그림, 그룹은 기사 루트 안으로 제한하고 같은 블록끼리 합침, 재시도 연타 방지, 빈 번역 무시, 위쪽에 삽입될 때 읽던 위치 보정. 원문 `innerHTML`과 분석 본문(캐시 키)이 그대로인지 테스트.
- [x] **3.7 service worker**: API 클라이언트, gloss 폴링(2초, 최대 60초), 단어 저장 오프라인 큐. *(아래는 서버 분석 빌드 `WXT_ANALYSIS_SOURCE=server`에만 해당한다. 기본 로컬 빌드는 L8 참고)*
  - 완료: 서비스 워커가 웹 앱 API를 호출한다(`api/client.ts`: 공통 봉투, 오류 분류·`Retry-After`·15초 타임아웃, 쿠키 없이 확장 토큰만, 분석 ID 형식 검사). content script와는 `yomuko:analyze`·`getAnalysis`·`saveVocab` 메시지로만 주고받고(`api/messages.ts`, 우리 확장 출처만 받음), 단어 저장은 `storage.local` 큐(`api/vocab-queue.ts`: 순서대로, 일시 실패·로그아웃이면 남기고 거부되면 버림, 500개 상한, 5분 알람·시작 때 재전송).
  - content 쪽 `analysis/session.ts`: 본문 해시(워커와 같은 `sha256:` 형식)를 붙여 분석 요청, `pending`이면 2초마다 최대 60초 폴링(바뀔 때만 알림, 일시 실패는 계속, 시간 초과는 '문맥 풀이가 늦어지고 있습니다 · 재시도'). `analysis/overlay.ts`가 첫 분석으로 사전 모드·번역을 시작하고 이후 갱신을 넘긴다. 툴바에 분석 상태(분석 중·오류+재시도).
  - 웹 출처는 빌드 때 `WXT_WEB_ORIGIN`(기본 `http://localhost:3000`). manifest `host_permissions`와 `/credits` 링크가 이 값을 쓴다.
  - 남음: 실제 BFF(`/api/analyze`, 4.2)와 확장 토큰(4.3). 그 전에는 분석 요청이 '서버에 연결하지 못했습니다'로 끝나고 후리가나만 동작한다.
  - 리뷰 반영: Chrome에서도 응답이 오도록 `onMessage`는 `sendResponse` + `return true`(`createMessageListener`), 우리 메시지가 아니면 답하지 않음, 분석 요청은 다섯 필드만 다시 조립(`gloss`는 BFF가 정함), 단어 필드 형식·길이 검증, 처리기 전체 예외 처리. 단어 큐는 서버가 명시적으로 거부한 요청(봉투가 있는 400·413·422)만 버리고 리다이렉트(로그인 페이지)·HTML·404는 남김, 같은 단어가 5번 잇달아 실패하면 뒤로 돌림, 멱등 키 `clientRequestId`, 저장 즉시 응답. 폴링은 `Retry-After`(최대 30초)를 지키고 401·404를 상태로 알림. 웹 출처는 `.env` 로드 뒤 manifest에서 읽고 http는 localhost만 허용(토큰 평문 전송 방지). Safari 사이트 접근 권한이 없으면 요청하지 않고 안내. 알람은 없을 때만 만들고, `storage.local`은 `TRUSTED_CONTEXTS`로 좁힌다(content script는 `sync:`만 쓴다).
  - 4.2에 넘길 것: `GET /api/analyze/{id}`는 부분 응답이 아닌 전체 `Analysis`를 줘야 한다(확장이 모양을 검사한다). 계약 테스트로 고정한다.

## Phase L — 로컬 우선 + iPhone (2026-10-16 사용자 결정, ADR-9)

LLM 기능(문맥 뜻·번역·문법, 로그인 4.1)은 이 단계 뒤로 미룬다.

- [x] **L0 스파이크**: 사전 팩(JMdict-ko 슬림 + 한자음) 크기·로딩 시간, 가장 긴 일치 + 활용형 되돌리기 조회 속도, 메모리를 데스크톱 Chrome·iOS Safari(시뮬레이터 → 실기기)에서 잰다. 형태소 분석기가 필요한지 판단한다.
  - 2026-10-16: 항목을 키마다 복제하면 54.7MB라 색인(키 → id·플래그 숫자)과 본문을 나눴다. 팩 35.6MB(색인 15.1 + 본문 20.5, 앱 번들 비압축). NHK 기사 108자 로컬 분석: Node 첫 실행 59~118ms(조각 111~120개, 3M자 읽음), 다시 2ms. 형태소 분석기 없이 가장 긴 일치로 충분한 품질(조사·本·人 순위 규칙 보강). 실기기 메모리는 L5에서 잰다.
- [x] **L1 사전 팩 생성** (`pnpm dict:pack`, git 제외): 개발 DB → 확장에 넣을 압축 사전(표제어·읽기 색인, 뜻, 품사, 우선순위, 한자음). 생성 스크립트와 버전, CC BY-SA·EDRDG 출처 포함.
- [x] **L2 로컬 조회 엔진** (`apps/extension/src/dictionary/`): 가리킨 위치에서 가장 긴 표제어 찾기, 활용형 되돌리기 규칙(직접 작성), 후보 순위(서버 lookup-v2 규칙을 옮김).
- [x] **L3 로컬 팝업**: 서버 분석 없이 하이라이트·팝업(읽기·한자음·사전 뜻·품사). 기존 텍스트 맵·하이라이트·카드 재사용.
  - 본문을 왼쪽부터 가장 긴 사전 말로 잘라 서버와 같은 `Analysis`를 만든다(서비스 워커). 기본 `WXT_ANALYSIS_SOURCE=local`, `server`면 기존 웹 앱·워커 분석. iPhone 17 Pro 시뮬레이터에서 서버 없이 팝업·활용형(やめました → やめる) 확인.
- [x] **L4 터치 UX**: 탭하면 팝업, 바깥을 탭하면 닫기, 길게 누르기와 충돌 확인.
  - 10px·500ms 안의 터치만 탭. WebKit은 ruby 본문 글자에 CSS 하이라이트를 그리지 않아 그 범위만 오버레이 박스로 그린다.
- [ ] **L5 iPhone 설치**: Safari 확장에 iOS 앱 대상 추가, Xcode로 실기기 설치(무료 Apple ID는 7일마다 다시 설치). *(사용자 확인 필요)*
- [x] **L7 스냅샷 모드 (다른 앱·시스템 화면)**: 백탭·동작 버튼 → 단축어(「스크린샷 찍기」 → 「YomuKo에서 보기」 App Intent) → 기기 안 Vision OCR(ja-JP) → 앱의 WKWebView가 확장 번들의 `snapshot.html`을 `yomuko://` 주소로 열어 같은 로컬 분석·탭 팝업을 쓴다. 앱 첫 화면에 「사진에서 열기」와 설정 안내. 후리가나 OCR 줄은 뺀다. 시뮬레이터에서 사진 열기로 확인(2026-10-16). 단축어 경로는 실기기에서 확인 필요.
- [x] **L6 모든 일본어 페이지**: 사전 팝업을 모든 사이트에 적용(사이트 권한 안내), 후리가나는 원문 ruby가 있는 매체만.
  - 2026-10-16: 기사가 아닌 페이지는 미리 분석하지 않고, 탭(터치)하거나 마우스를 잠시 올린 문단만 그때 로컬 사전으로 분석해 문단별로 기억한다(긴 문단은 주변 1,200자). 링크 안의 일본어는 첫 탭에 뜻, 같은 링크를 다시 탭하면 이동. 버튼·입력란은 페이지 동작 그대로. 일본어 위키백과에서 확인. 사이트 접근은 Safari가 사이트마다 묻는다.
- [x] **L8 로컬 빌드 런타임 정리** (2026-10-17, 스토어 출시 준비): 기본(로컬) 빌드의 manifest에서 웹 앱 출처 host 권한(`localhost`)과 `alarms`를 빼고(`manifest-permissions.ts`), 서비스 워커의 API 클라이언트·단어 저장 큐·5분 재전송 알람·토큰 접근 수준 설정은 `WXT_ANALYSIS_SOURCE=server` 빌드에서만 만든다(`api/server-runtime.ts`, 빌드 상수로 접혀 로컬 번들에서 빠짐). 로컬 빌드의 서비스 워커는 서버 메시지에 `server_disabled`로 답한다(App Store 심사 지침의 숨은·휴면 기능 조항, 2026-10-16 개정판 2.5.19 — store_release.md 참고). CI가 `apps/extension/scripts/check-build.mjs`로 로컬·서버 빌드의 manifest·번들을 검사한다. 확장 버전 `1.0.0`(Xcode `MARKETING_VERSION 1.0`과 맞춤). Safari 로컬 빌드 권한: `storage`·`nativeMessaging`, 모든 사이트(OCR).
  - 2026-10-22 Chrome 155.0.8059.85 실기 확인(임시 프로필에 압축 해제 로드, 권한 `storage`뿐·check-build 통과): 일본어 위키백과 호버 팝업(읽기·한자음·뜻, 説明しています 같은 활용형), 툴바 팝업(후리가나 3모드·사전 토글이 열린 페이지에 바로 반영·storage.sync 저장, 「사전 판: JMdict 2026-10-14」, 이미지 토글 없음), NHK Easy 후리가나 항상·누를 때·숨김과 `f` 키, 이미지 위 무반응(서비스 워커 외부 요청 없음), 서비스 워커 콘솔 `[YomuKo]` 오류 없음. 고침: 루비 글자 오버레이 박스가 `all:initial`로 컨테이너의 `pointer-events:none`을 잃어 포인터를 받았고, 그래서 NHK 기사 루비 단어 팝업이 마우스를 1px만 움직여도 닫혔다(`hit-test/highlight.ts`). 툴바 아이콘 직접 클릭은 `chrome.action.openPopup()`으로 대신했다.
- [x] **L10 사이트 어댑터 걷어내기** (2026-10-22 사용자 결정, [ADR-10](architecture.md)): NHK Easy 어댑터와 기사 경로를 지우고 모든 페이지를 L6 문단 조회로 처리한다. 지운 것: 3.1 어댑터, 3.3의 페이지 툴바·`f` 키·NHK 토글 동기화, 3.5의 `d` 키, 3.6 번역 블록, 3.7의 기사 분석 세션(콘텐츠 쪽). 후리가나 모드는 원문 ruby가 있는 모든 페이지에 적용하고(`furigana/controller.ts`), 「항상」(기본)은 페이지를 건드리지 않아 사이트 자체 후리가나 버튼이 그대로 동작한다. 서버 분석 빌드도 콘텐츠 스크립트는 서버를 부르지 않는다(`check-build.mjs`가 두 빌드 모두 확인, 서비스 워커의 서버 런타임은 Phase 4 재설계까지 남김). 기사 픽스처는 테스트 데이터로 `src/__fixtures__/`에 옮겼다. Chrome 콘텐츠 스크립트 55.9KB → 36.1KB.
- [x] **L9 Mac 스냅샷 모드 (다른 앱 화면)**: 메뉴 막대에 남는 Mac 앱에서 단축키(기본 ⌥⇧⌘4, 앱에서 바꿈)나 메뉴 막대 「화면에서 읽기」를 누르면 모든 화면을 ScreenCaptureKit으로 한 번 찍어 멈춘 화면 위에서 ⇧⌘4처럼 영역을 고른다(esc·오른쪽 클릭·단축키 다시 누르기로 취소, YomuKo 창은 찍지 않음). 고른 자리에 스냅샷 창이 열리고 iOS와 같은 `snapshot.html`·Vision OCR로 마우스를 올린 단어의 뜻·읽기·한자음을 보여 준다(창보다 작은 선택은 검게 넓혀 1:1로 연다, Return·Space는 화면 전체, 다른 앱으로 넘어가거나 Space를 옮기면 취소, VoiceOver 안내). 창이 키 창이 되지 못하면 「창을 한 번 누르면 단어 뜻이 보입니다」를 띄운다. 화면 기록 권한은 홈 창의 버튼을 누를 때만 묻고, 권한이 없으면 단축키가 안내 창을 연다(권한은 켜졌는데 찍지 못하면 「YomuKo 다시 열기」 안내). 권한 없이 쓰는 길: ⌃⇧⌘4 → ⌘V, 이미지 열기(⌘O)·끌어다 놓기, 단축어 「스크린샷 찍기」 → 「YomuKo에서 보기」(키보드 단축키). 스냅샷은 메모리에만 두고 창(⌘W·esc)을 닫으면 지운다. 로그인 시 열기는 선택. 스냅샷 코드(SnapshotStore·SnapshotPage·BundleSchemeHandler)는 `apps/apple/Shared`로 옮겨 iOS와 함께 쓴다(iOS 동작 그대로). 네이티브 테스트 `sh apps/macos/test-native.sh`, DEBUG 자기 점검 `-YomuKoSelfTest snapshot|permission`(실행 인자로만 켬, 2026-10-19 통과). 실제 화면 캡처·마우스 hover(자기 점검은 웹 PointerEvent로 확인)·여러 모니터·전체 화면 앱·단축어 경로·⌥⇧⌘4가 macOS ⇧⌘4를 함께 띄우지 않는지는 사용자 확인 필요.

## Phase 4 — 웹앱 (1.5주)

- [ ] **4.1 로그인 (F6)**: Auth.js, 제공자 결정(Google / Kakao).
- [ ] **4.2 `/api/analyze` 프록시**: zod 검증, 허용 도메인, 사용자·IP rate limit, 비로그인 `glossStatus: disabled`.
  - 진행(비로그인 부분, 2026-10-15): `POST /api/analyze`, `GET /api/analyze/{id}` (`apps/web/src/app/api/analyze/`). zod 엄격 검증(모르는 필드 거부: `gloss`는 BFF가 정한다), 본문 256KB 상한(선언·실제 모두), 클라이언트별 rate limit(분석 20/분, 폴링 120/분, 프로세스 메모리 고정 창 — 여러 인스턴스면 공유 저장소로 바꿔야 함, `TRUST_PROXY=true`일 때만 X-Forwarded-For), 워커 호출은 서비스 토큰·20초 타임아웃, 워커의 성공·거부(200·404·413·422 봉투)만 그대로 넘기고 나머지는 503 + `Retry-After: 5`. 모두 비로그인이라 `gloss: false`(`glossStatus: disabled`).
  - 실측(로컬 워커+웹): 픽스처 기사 첫 분석 약 260ms(라우트 컴파일 포함), 캐시 15ms. 거부 경로(모르는 필드·해시 불일치·허용 밖 URL·없는 분석) 확인.
  - 루트 `.env`는 `src/instrumentation.ts`의 `register()`에서 읽는다(next.config의 loadEnvConfig는 요청 처리 환경까지 오지 않았다).
  - 보안 리뷰 반영: rate limit 키는 신뢰 프록시 한 단 뒤의 X-Forwarded-For 맨 오른쪽(형식 검증, IPv6는 /64), 프로덕션은 디스크 `.env`를 읽지 않고 설정을 시작 때 확인(서비스 토큰·워커 주소 오류, `TRUST_PROXY` 미설정 경고), 워커 호출 `redirect: 'error'`·12초 타임아웃·클라이언트가 끊으면 함께 끊음, 모든 응답 `Cache-Control: no-store`, 비로그인 응답에 풀이가 섞이면 503, JSON이 아닌 본문 415(단순 교차 사이트 전송 차단), 짝 없는 서로게이트는 앞단에서 422.
  - 남음: 로그인 사용자의 `gloss: true`와 사용자별 한도·LLM 일일 쿼터(4.1·4.3 뒤), 허용 도메인은 지금은 워커 검증에 맡긴다. 비로그인 요청도 분석 행을 만들 수 있어(해시만 맞으면 어떤 본문이든) 배포 전에 새 분석 생성의 전역 일일 상한과 오래된 분석의 보존 기간(TTL) 정리가 필요하다.
- [ ] **4.3 확장 토큰**: 발급·폐기·만료, 연결 페이지 + content script `postMessage` 핸드오프(origin·nonce 검증, [system_design.md](system_design.md) §3).
- [ ] **4.4 단어장 (F4)**: API, 중복 병합, 목록·검색·삭제 화면.
- [ ] **4.5 복습 (F5)**: `ts-fsrs`, `clientReviewId` 중복 방지, 카드 화면, 단축키, 완료 요약.

## Phase 5 — 품질·출시 (1주)

- [ ] **5.1 E2E**: Playwright로 unpacked 확장을 fixture 페이지에 로드하고 모의 API로 F1~F5 시나리오를 검증.
- [ ] **5.2 보안 리뷰**: security-reviewer 에이전트로 인증, 토큰, 입력 검증, 시크릿 처리를 점검.
- [ ] **5.3 LLM 풀이 품질 평가**: 기사 20건 표본 수동 평가(오역률, 다의어 해소). 기준 미달이면 프롬프트를 수정.
- [ ] **5.4 비공개 배포**: Chrome Web Store unlisted, 지인 베타 5~10명. Safari는 로컬 Xcode 빌드로 본인 사용.
  - 2026-10-23 Chrome 제출물 준비: 스토어 요약용 manifest `description`, zip(1.0.0, 13.5MB, `storage`만), 스크린샷 3장, 등록정보·개인정보 답변 → [store/chrome-web-store.md](store/chrome-web-store.md). 남은 것: 개발자 계정 등록($5), 업로드·검토 제출.
- [ ] **5.6 사전 월간 갱신 자동화**: EDRDG 조건(사전 서버는 최소 월 1회 최신판). 매월 `dict:download` → `dict:load-jmdict` → 영어 뜻이 바뀐 항목만 재번역. 스케줄러는 배포 환경 확정 후 정함.
- [ ] **5.5 공개 결정**: 0.1 법률 검토 결과에 따라 ADR-4 캐시 정책을 확정하고 공개 여부를 결정.

## 사용자 결정이 필요한 항목

| 항목 | 시점 | 기본 제안 |
|---|---|---|
| 서비스 이름 | Phase 0 | 가칭 YomuKo |
| 소셜 로그인 제공자 | 4.1 전 | Google 먼저, Kakao 다음 |
| 비로그인 사용자 LLM 제공 여부 | 4.2 전 | 사전 뜻만 제공 |
| JMdict-ko 모델 | ✅ 결정 | Haiku 5.5 (파일럿 블라인드 검수 Haiku 23 : Sonnet 5 : 비슷 72, 비용 약 1/10) |
| 기사 풀이 모델 | Phase 2.4 전 | Haiku 5.5 우선 검토 (Opus 제외, 2026-10-14 사용자 결정) |
| 호스팅 | Phase 0 | Vercel + Fly.io + Neon |
| Apple Developer Program 가입·iOS 지원 | MVP가 맥 Safari에서 동작한 뒤 | 보류. iOS는 스냅샷 모드 먼저, Safari 지원 다음 ([PRD.md](PRD.md) §8, 2026-10-15 사용자 결정) |
| rate limit 저장소 | 첫 배포 전 | 지금은 프로세스 메모리(인스턴스 하나에서만 정확). 서버리스·다중 인스턴스면 Upstash Redis 등 공유 저장소 |
| 분석 보존 기간·비로그인 일일 상한 | 첫 배포 전 | 비로그인 새 분석 생성 일일 상한, 오래된 `article_analysis` 정리(예: 마지막 사용 90일) |
| 배포 DB 역할 분리 | 첫 배포 전 | 마이그레이션 소유자 / 웹 / 워커(사전·분석·잡 테이블만) 역할 분리. Supabase를 고르면 모든 테이블에 RLS 활성화 |
