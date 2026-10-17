# Architecture

> 상위 문서: [PRD.md](PRD.md) · 상세: [system_design.md](system_design.md)

## 1. 구성 요소

```mermaid
flowchart LR
  subgraph Browser["사용자 브라우저 (Safari / Chrome)"]
    NHK["NHK Easy 기사 페이지<br/>(원본 콘텐츠)"]
    EXT["확장 content script<br/>어댑터 · 후리가나 · 팝업 · 번역"]
    BG["확장 service worker<br/>로컬 사전 분석 · OCR 중계<br/>(서버 빌드) API 호출 · 토큰 보관"]
    NHK --- EXT
    EXT <--> BG
  end

  subgraph Web["Next.js (apps/web)"]
    UI["웹 UI<br/>로그인 · 단어장 · 복습"]
    BFF["API Routes (BFF)<br/>인증 · rate limit · 단어장 · SRS"]
  end

  subgraph Worker["Python 워커 (services/worker)"]
    AN["/analyze<br/>Sudachi 토큰화 · 사전 조인 · 한자음"]
    JOB["LLM 잡<br/>문맥 뜻 · 번역 · 문법"]
    BATCH["배치 스크립트<br/>JMdict-ko 생성 · Unihan 적재"]
  end

  DB[("Postgres")]
  CLAUDE["Claude API"]

  BG -->|HTTPS + 확장 토큰| BFF
  UI --> BFF
  BFF -->|내부 호출| AN
  AN --> DB
  AN -->|잡 등록| JOB
  JOB --> CLAUDE
  JOB --> DB
  BATCH --> CLAUDE
  BATCH --> DB
  BFF --> DB
```

| 구성 요소 | 책임 | 하지 않는 것 |
|---|---|---|
| 확장 content script | 매체 어댑터로 본문 인식, 텍스트·오프셋 맵 생성, 후리가나 CSS 토글, 커서 위치 → 토큰 조회, 팝업·번역 렌더링 | 형태소 분석, 사전 데이터 보관, 원문 DOM 수정 |
| 확장 service worker | 로컬 사전 분석(ADR-9), 이미지 OCR 중계(Safari). 서버 분석 빌드만: API 호출 중계, 확장 토큰 보관, 오프라인 큐(단어 저장) | UI |
| Next.js BFF | 인증(웹 세션 + 확장 토큰), 입력 검증, rate limit, 단어장·SRS CRUD, 워커 프록시 | NLP, LLM 호출 |
| Python 워커 | 토큰화, 사전·한자음 조인, LLM 풀이 잡, 분석 캐시, 사전 데이터 배치 | 사용자 인증(BFF만 호출 가능한 내부 서비스) |
| Postgres | 사전 데이터, 분석 캐시, 사용자·단어장·복습 | — |

## 2. 저장소 구조 (모노레포)

```
apps/
  extension/        # WXT + TypeScript, Chrome MV3
    src/adapters/   # 매체별 어댑터 (nhk-easy.ts …)
    src/overlay/    # 후리가나 · 팝업 · 번역 UI (Shadow DOM)
  web/              # Next.js App Router + TypeScript
services/
  worker/           # Python 3.13, FastAPI, SudachiPy, anthropic SDK (uv로 관리)
packages/
  contracts/        # API 스키마 (OpenAPI → TS 타입 생성, Python은 pydantic이 원천)
infra/
  migrations/       # SQL 마이그레이션 (dbmate, 단일 원천)
docs/
```

## 3. 아키텍처 결정 (ADR)

### ADR-1. 콘텐츠 재게시 대신 브라우저 확장

- **결정**: 원본 페이지 위에 덧입히는 확장으로 만든다.
- **이유**: nhkeasier는 NHK 기사·사진·음성을 복제해 자체 호스팅하고, 수집할 때 "해외 사용자" 프로필로 인증 흐름을 거친다(`update.rs`의 `BUILD_AUTHORIZE_URL`). 한국에서 공개 서비스로 똑같이 하면 저작권 리스크가 가장 크다. 확장 방식이면 콘텐츠가 NHK에 남고, NHK의 이용 의향 확인 게이트도 사용자가 직접 통과한다.
- **대가**: MVP는 데스크톱만, NHK DOM 의존, 스토어 심사(Chrome Web Store, Safari는 App Store). 서버의 분석 캐시는 여전히 법적 검토 대상이다(PRD R1).

### ADR-2. 형태소 분석은 서버(Sudachi), 클라이언트 활용형 규칙은 쓰지 않음 (사전 팝업은 ADR-9가 대체)

- **nhkeasier 방식**: 서버가 기사에 나오는 EDICT 항목만 추려 페이지에 넣고, 브라우저 JS가 rikaichan식 활용형 규칙(`deinflect.dat`)으로 커서 위치 문자열을 찾는다.
- **결정**: 워커에서 SudachiPy로 토큰화해 원형·읽기·품사·오프셋을 미리 계산한다.
- **이유**: 활용형 규칙은 긴 일치 휴리스틱이라 경계 오류가 잦다. 형태소 분석은 원형과 읽기를 정확히 주고, 후리가나가 없는 매체로 넓힐 때 후리가나 생성에도 그대로 쓸 수 있다. 클라이언트는 오프셋 이진 탐색만 하면 된다.
- **대가**: 첫 조회에 네트워크 왕복이 필요하다. 그래서 캐시로 보완한다.

### ADR-3. DOM을 바꾸지 않는 오버레이

- **결정**: 토큰을 `<span>`으로 감싸지 않는다. 커서 위치는 `document.caretPositionFromPoint`(없으면 `caretRangeFromPoint`)로 텍스트 노드와 오프셋을 얻고, 미리 만든 오프셋 맵으로 전역 오프셋을 구해 토큰을 찾는다. 하이라이트는 CSS Custom Highlight API(`CSS.highlights`)를 쓴다.
- **이유**: `<ruby>` 구조를 깨지 않고, NHK의 스크립트나 레이아웃과 충돌하지 않는다.
- **예외**: 번역 블록은 문단 뒤에 새 요소로 추가한다(원문 노드는 그대로).

### ADR-4. 분석 결과는 (매체, 기사 ID, 본문 해시) 단위로 캐시

- **결정**: 같은 기사를 여러 사용자가 열어도 토큰화와 LLM 풀이는 한 번만 한다.
- **이유**: 지연 시간과 LLM 비용을 줄인다.
- **보류 조건**: PRD R1 법률 검토에서 공유 캐시가 문제 되면 다음 순서로 후퇴한다.
  1. 번역은 저장하지 않고 단어 단위 풀이만 저장
  2. 사용자별 비공유 캐시

### ADR-5. Next.js는 BFF, Python 워커는 내부 서비스

- **결정**: 외부 요청은 모두 Next.js가 받는다. 워커는 사설 네트워크와 서비스 토큰으로만 접근할 수 있다.
- **이유**: 일본어 NLP 생태계(Sudachi, fugashi)는 Python이 가장 성숙하다. 인증·세션·UI는 TypeScript 하나로 모은다. 공격 표면을 하나로 줄인다.

### ADR-6. 한국어 뜻은 세 겹으로

| 층 | 원천 | 특징 |
|---|---|---|
| 한자음 | Unicode Unihan `kHangul` | 결정적, 무료. 한국어 화자에게 가장 빠른 단서 |
| 사전 뜻 | JMdict-ko: JMdict 표제어·읽기·영어 뜻을 Claude로 한국어화 | 기사 밖에서도 일관된 뜻. CC BY-SA 4.0 상속 |
| 문맥 뜻 | 기사별 Claude 풀이 | 그 문장에서의 뜻. 다의어 해소. 생성 비용 발생 |

### ADR-7. SRS는 FSRS (`ts-fsrs`)

- **결정**: SM-2 대신 FSRS를 쓴다. 웹앱(TypeScript)에서 `ts-fsrs`(MIT)로 계산한다.
- **이유**: 현재 Anki 기본 알고리즘이고 라이브러리가 유지되고 있다. 평가 로그를 남기면 나중에 사용자별 파라미터를 최적화할 수 있다.

### ADR-8. Chrome에서 개발하고 Safari를 주 사용 대상으로

- **결정**: 개발과 일상 테스트는 Chrome에서 한다(WXT 자동 새로고침 개발 모드가 Chrome/Firefox만 지원). 주 사용 브라우저는 Safari(macOS)다. 같은 WXT 소스로 `wxt build -b safari --mv3`를 빌드한다.
- **처음부터 지키는 규칙**
  1. 웹 → 확장 메시지에 `externally_connectable`을 쓰지 않는다. Safari는 15.4부터 지원하지만 `matches`만 지원하고, https와 사용자 허락이 필요하며, 메시지가 전달되지 않는다는 보고도 있다. 대신 우리 웹 도메인의 연결 페이지에만 content script를 심어 `window.postMessage`로 받는다(origin과 1회용 nonce 검증).
  2. `storage.sync`가 기기 간 동기화를 해준다고 가정하지 않는다. Safari는 저장만 하고 동기화하지 않는다.
  3. 브라우저 API는 `chrome.*` 대신 WXT의 `browser` 래퍼로 호출하고, 새 웹 API(`caretPositionFromPoint`, `CSS.highlights`)는 기능 감지 후 대체 경로를 둔다.
- **조기 점검**: 오버레이 핵심(커서 → 토큰 hit-test, 하이라이트, task 3.4)이 끝나면 Safari 빌드를 Xcode로 패키징해 맥 Safari에서 한 번 돌려본다(task 3.4a). Safari 차이가 가장 크게 드러날 곳이라 일찍 확인한다.
- **대가**: Safari 확장은 macOS/iOS 앱 래퍼가 필요한데 WXT가 만들어 주지 않는다. `xcrun safari-web-extension-packager`로 감싸야 한다. 서명 없이 로컬에서 쓰면 Safari를 다시 켤 때마다 "서명되지 않은 확장 허용"을 켜야 하고, 배포나 iOS 지원에는 Apple Developer Program(연 $99)이 필요하다.

### ADR-9. 로컬 우선 분석, iPhone Safari, LLM 기능은 뒤로 (2026-10-16 사용자 결정)

- **결정**: 단어 사전 팝업·한자음·하이라이트는 서버 없이 확장 안에서 처리한다. 사전(JMdict-ko, 숨긴 뜻 제외)과 한자음은 확장에 넣어 브라우저 저장소에 두고, 가리킨(탭한) 위치에서 사전의 가장 긴 표제어를 찾는다. 첫 휴대폰 대상은 iPhone Safari 확장이다. LLM 기능(문맥 뜻·문장 번역·문법)은 후순위로 미루고, 나중에 사용자가 요청할 때만 해당 문장을 서버로 보낸다.
- **이유**
  1. 개인정보: 본문을 서버로 보내지 않는다. 모든 일본어 페이지(메일·사내 문서 포함)로 넓히려면 필수다.
  2. 휴대폰: 휴대폰 Chrome은 확장을 지원하지 않는다(2026-10 확인). iPhone은 Safari 확장, Android는 Firefox가 길이다.
  3. 저작권(R1): 기사 본문을 서버에 저장하지 않게 된다.
- **ADR-2를 대체한다**(팝업 사전 조회에 한해). 서버 Sudachi 사전은 202MB라 휴대폰에 넣을 수 없다. 대신 사전만으로 찾는 방식(가장 긴 일치 + 활용형 되돌리기)을 기본으로 하고, 브라우저용 형태소 분석기(kuromoji.js·lindera 등)는 측정 후 필요할 때만 더한다.
- **측정값 (2026-10-16, 개발 DB)**: JMdict-ko 21.9만 항목, 숨긴 뜻을 빼고 한국어(없으면 영어)만 남기면 JSON 21.7MB, gzip 6.8MB. 한자음 11,934자.
- **빌드 (2026-10-17)**: 기본 빌드에는 로컬 분석만 들어간다. 웹 앱 연동(API 클라이언트·단어 큐·알람·토큰 보호·웹 출처 host 권한)은 `WXT_ANALYSIS_SOURCE=server`로 빌드할 때만 번들·manifest에 들어가고, 로컬 빌드의 서비스 워커는 서버 메시지에 `server_disabled`로 답한다(스토어 심사의 휴면 기능 지적을 피한다). CI의 `check-build.mjs`가 두 빌드를 검사한다.
- **대가**: 문맥에 맞는 뜻 고르기는 LLM 없이는 순위(빈도·품사 맞음)에 의존한다. 페이지 전체 후리가나는 원문 ruby가 있는 매체(NHK)에서만 우선 지원한다. 활용형 되돌리기 규칙은 직접 작성한다(Yomitan 등 GPL 데이터는 가져오지 않는다).

## 4. 배포 (초안)

| 대상 | 후보 | 비고 |
|---|---|---|
| web | Vercel | Next.js 기본 |
| worker | Fly.io 또는 Railway | Sudachi 사전 포함 이미지 약 300MB, 상시 1대 |
| DB | Neon 또는 Supabase Postgres | |
| 확장 (Chrome) | Chrome Web Store | 초기에는 비공개(unlisted) 배포 |
| 확장 (Safari) | 개인 사용: 로컬 Xcode 빌드. 배포·iOS: App Store | Apple Developer Program 가입 여부는 MVP가 맥 Safari에서 동작한 뒤 결정 |

미정: 잡 큐. 초기에는 Postgres 테이블 기반 큐(`SELECT … FOR UPDATE SKIP LOCKED`)로 충분하다고 본다.
