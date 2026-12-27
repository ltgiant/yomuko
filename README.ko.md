# 까치 (Kkachi)

[English](README.md) | **한국어**

까치는 한국어 화자를 위한 일본어 읽기 도구다. 일본어 웹페이지에서 단어를 가리키면 읽기, 한국 한자음, 한국어 뜻을 보여 준다. 단어 조회는 모두 기기 안에서 끝난다.

![일본어 위키백과에서 言語를 가리키면 읽기, 한자음, 한국어 뜻이 담긴 카드가 열린다](docs/store/chrome/1-wikipedia-popup.png)

## 왜 만들었나

일본어 팝업 사전은 대부분 뜻을 영어로 알려 준다. 하지만 한국어 화자에게는 더 빠른 길이 있다. 많은 일본어 단어가 한국어 단어와 한자를 함께 쓰기 때문에, 言語가 '언어'라는 것만 보여도 뜻이 바로 들어온다. 까치는 이 연결을 가장 먼저 보여 준다.

이름은 칠석 이야기에서 다리를 놓는 새, 까치에서 왔다([결정 문서](docs/brand/kkachi/decision.md)).

> 2026년 10월에 이름을 YomuKo에서 까치로 바꿨다. 번들 ID(`dev.yomuko.*`), Xcode 프로젝트·스킴, `@yomuko/*` 패키지, `YOMUKO_*` 환경 변수 같은 내부 식별자는 그대로 둔다.

## 기능

- **모든 페이지에서 단어 조회.** 데스크톱에서는 마우스를 올리고 iPhone에서는 탭한다. 食べたかった처럼 활용된 말도 사전형 食べる로 찾는다.
- **단어 단위 한자음.** 두음법칙을 적용해 料理를 '료리'가 아니라 '요리'로 보여 준다.
- **후리가나 조절.** 원문에 후리가나가 있는 페이지에서 항상 보기, 올렸을 때만 보기, 숨기기를 고른다.
- **이미지 속 글자(Safari).** 이미지 안의 일본어를 Apple Vision으로 기기 안에서 읽는다.
- **스냅샷 모드(iOS·macOS).** 다른 앱의 스크린샷에서도 단어를 찾는다. Mac에서는 단축키로 화면의 한 부분을 골라 읽는다.
- **개인정보 보호.** 사전이 확장 안에 들어 있어 페이지 내용이나 찾은 단어를 어디에도 보내지 않는다. 계정도 없다.

![나쓰메 소세키의 소설에서 가리킨 단어에만 후리가나가 보인다](docs/store/chrome/2-aozora-hover-furigana.png)

## 동작 방식

```mermaid
flowchart LR
  subgraph build["빌드할 때"]
    J[JMdict] --> P[(Postgres)]
    U[Unihan] --> P
    C[Claude Batch API<br/>한국어 뜻] --> P
    P --> D[조각으로 나눈 사전 팩]
  end
  subgraph device["기기 안"]
    T[가리킨 글자] --> M[문단 텍스트 맵]
    M --> L[단어 나누기와<br/>활용형 되돌리기]
    D --> L
    L --> K[하이라이트와 단어 카드]
  end
```

주요 설계 결정:

- **원문의 글자를 고치지 않는다.** 커서 위치로 단어를 찾고 CSS Custom Highlight API로 칠한다(안 되는 곳은 오버레이). 그래서 `<ruby>` 구조와 페이지 스크립트가 그대로 동작한다.
- **사전을 조각으로 나눈다.** 약 21만 9천 항목은 압축하지 않으면 36MB쯤 된다. 전체를 메모리에 올리지 않고 조회에 필요한 조각만 읽는다.
- **사전만으로 단어를 나눈다.** 서버 형태소 분석기의 사전은 202MB라 휴대폰에 넣기에 너무 크다. 대신 내장 사전과 직접 만든 활용형 규칙으로 비용이 가장 작은 분할을 고른다.
- **Python과 TypeScript가 계약 하나를 함께 쓴다.** pydantic 모델에서 JSON Schema와 TypeScript 타입을 만들고, 둘이 어긋나면 CI가 실패한다.

결정한 이유와 나중에 뒤집은 결정은 [docs/architecture.md](docs/architecture.md)에 있다.

## 저장소 구조

| 경로 | 내용 |
|---|---|
| `apps/extension` | Chrome·Safari 확장 (TypeScript, WXT, Manifest V3) |
| `apps/ios`, `apps/macos` | Safari 확장과 스냅샷 모드를 담은 네이티브 앱 (Swift) |
| `apps/apple` | iOS·macOS 앱이 함께 쓰는 Swift 코드 |
| `apps/web` | 웹 앱과 API 프록시 (Next.js) |
| `services/worker` | 사전 파이프라인과 텍스트 분석 서비스 (Python, FastAPI, SudachiPy) |
| `packages/contracts` | 확장·웹·워커가 함께 쓰는 타입 |
| `infra/migrations` | Postgres 스키마 (dbmate) |

## 시작하기

Node 24, pnpm 10, [uv](https://docs.astral.sh/uv/), Postgres 14 이상이 필요하다. Safari·iOS·macOS 빌드에는 Xcode도 필요하다.

사전은 저장소에 없으므로 확장을 빌드하기 전에 한 번 만든다.

```bash
pnpm install
cp .env.example .env         # DATABASE_URL을 로컬 Postgres 주소로 채우기
pnpm db:up                   # 개발 DB 생성 + 마이그레이션

pnpm dict:download           # JMdict
pnpm dict:load-jmdict
pnpm dict:download-unihan    # 한국 한자음
pnpm dict:load-unihan
pnpm dict:pack               # 확장에 넣을 사전 팩 만들기

pnpm --filter @yomuko/extension build
```

Chrome에서 `chrome://extensions`를 열고 개발자 모드를 켠 뒤, **압축해제된 확장 프로그램을 로드합니다**를 눌러 `apps/extension/.output/chrome-mv3`를 고른다.

여기까지 하면 뜻이 영어로 나온다. 한국어 뜻은 Claude API(유료)로 따로 만든다. 방법은 [tech_doc §4.5](docs/tech_doc.md)에 있다.

Safari 확장이 든 Mac 앱은 이렇게 설치한다.

```bash
pnpm --filter @yomuko/extension build:safari-app
```

웹 앱과 워커까지 실행하려면 `.env`의 `SERVICE_TOKEN`도 채운다. DB 테스트에는 `.env.test`가 필요하다. `DATABASE_URL`(dbmate용)과 `TEST_DATABASE_URL`(워커 통합 테스트용)에 같은 테스트 DB 주소(예: `…/yomuko_test?sslmode=disable`)를 넣는다.

## 명령어

### 확장과 앱

| 명령 | 내용 |
|---|---|
| `pnpm --filter @yomuko/extension dev` | 확장 개발 모드 (Chrome 자동 실행). 기본은 로컬 분석. 서버 분석은 `WXT_ANALYSIS_SOURCE=server`(아래 서버 분석 빌드 행 참고) |
| `pnpm --filter @yomuko/extension build:safari` | Safari용 확장 빌드(`.output/safari-mv3`). 앱 래퍼는 [tech_doc §5](docs/tech_doc.md) 참고 |
| `pnpm --filter @yomuko/extension build:safari-app` | Safari 확장을 macOS 앱으로 묶어 로컬 실행용으로 빌드(Xcode 필요). 사용법은 [tech_doc §5](docs/tech_doc.md) |
| `WXT_ANALYSIS_SOURCE=server pnpm --filter @yomuko/extension build` | 서버 분석 빌드. Phase 4 재설계 전까지는 단어 조회 없이 후리가나 조절만 동작한다([ADR-10](docs/architecture.md)). 이때만 웹 앱 출처(`WXT_WEB_ORIGIN`, 기본 `http://localhost:3000`) host 권한·`alarms`·API 클라이언트·단어 저장 큐가 들어간다. 기본(로컬) 빌드에는 API 클라이언트·큐·알람·웹 출처 권한이 없고 서버 메시지엔 `server_disabled`로 답한다(ADR-9, 스토어 심사의 휴면 기능 방지). CI가 `apps/extension/scripts/check-build.mjs`로 두 빌드를 검사한다 |
| `sh apps/macos/test-native.sh` | Mac 앱 스냅샷 모드 네이티브 테스트(선택 좌표·단축키 규칙·이미지 입력·OCR). Xcode 필요, 앱을 실행하지 않고 권한도 쓰지 않는다 |

### 검사와 테스트

| 명령 | 내용 |
|---|---|
| `pnpm lint` / `pnpm typecheck` | TypeScript 패키지 린트·타입 검사 |
| `pnpm test:coverage` | contracts · extension · web 테스트 (커버리지 80% 게이트) |
| `pnpm build` | 확장(`.output/chrome-mv3`)·웹 빌드 |
| `pnpm worker:test` / `pnpm worker:lint` | Python 워커 테스트 (커버리지 80% 게이트)·ruff 린트·포맷 검사 |
| `pnpm db:test:schema` | 테스트 DB 마이그레이션 + 스키마 제약 테스트 |

CI는 TypeScript와 Python 검사를 커버리지 80% 기준으로 돌리고, Postgres 14와 16에서 마이그레이션을 시험한다. 기본 확장 빌드에 서버 코드나 불필요한 권한이 없는지도 확인한다. Mac·iOS 앱은 CI에서 빌드하지 않으므로 직접 확인한다.

### 사전

| 명령 | 내용 |
|---|---|
| `pnpm dict:download` / `pnpm dict:load-jmdict` | JMdict 원본 다운로드 / 개발 DB 적재 |
| `pnpm dict:download-unihan` / `pnpm dict:load-unihan` | Unihan(한국 한자음) 다운로드 / 개발 DB 적재 |
| `pnpm dict:pilot-ko [--limit N]` | JMdict-ko 파일럿: Sonnet 5.5·Haiku 5.5 번역 비교와 검수 페이지 (`.env`에 `ANTHROPIC_API_KEY` 필요, 유료) |
| `pnpm dict:ko-submit [--limit N]` / `dict:ko-status` / `dict:ko-collect [--wait]` | JMdict-ko 전체 생성: Message Batch 제출·진행 확인·수거 (Haiku 5.5, 유료) |
| `pnpm dict:pack` | 개발 DB로 확장에 넣을 사전 팩 만들기(`apps/extension/public/dict`, git 제외) |

### 웹 앱과 워커

| 명령 | 내용 |
|---|---|
| `pnpm --filter @yomuko/web dev` | 웹 개발 서버 (`/api/analyze`는 워커가 떠 있어야 한다: `pnpm worker:dev`) |
| `pnpm worker:dev` | 루트 `.env`로 워커 실행 (127.0.0.1:8001) |
| `pnpm gloss:run [--once]` / `pnpm gloss:reclaim` | 기사 LLM 풀이 잡 처리(Haiku 5.5, 유료) / 멈춘 잡 되돌리기 |
| `pnpm db:new <이름>` | 새 마이그레이션 파일 |
| `pnpm contracts:generate` | 워커 계약 모델 → JSON Schema → `@yomuko/contracts` TS 타입 |
| `pnpm fixtures:extension` | 확장 테스트용 분석 응답 픽스처 다시 만들기(개발 DB 사전 사용, DB에 남기지 않음) |

## 현재 상태와 계획

단어 조회, 후리가나 조절, 스냅샷 모드가 동작하고, 확장은 소스에서 빌드해 쓴다. 웹 앱과 분석 서비스는 코드가 있지만 지금 확장과는 연결되어 있지 않다.

다음 계획:

- 활용형을 한국어로 설명하기 (예: やめました는 やめる의 정중한 과거형)
- 이름, 숫자, 일본 연호 찾기
- 단어장과 간격 반복 복습
- 문맥에 맞는 뜻과 번역. 사용자가 요청한 문장만 보낸다

자세한 진행 상황은 [Task List](docs/task_list.md)에 있다.

## 문서

- [PRD](docs/PRD.md): 목표, 사용자, 기능 명세, 리스크
- [Architecture](docs/architecture.md): 구성 요소, 저장소 구조, ADR
- [System Design](docs/system_design.md): 분석 흐름, 오프셋 모델, API 계약, DB 스키마
- [Tech Doc](docs/tech_doc.md): 스택, 라이선스, 사전 파이프라인, LLM 비용, 테스트 전략
- [Task List](docs/task_list.md): 단계별 작업과 완료 기준

## 데이터 출처와 라이선스

- **JMdict**: Electronic Dictionary Research and Development Group(EDRDG), CC BY-SA 4.0
- **한국어 뜻(JMdict-ko)**: JMdict를 바탕으로 Claude로 만들고 일부를 사람이 검수한 파생 데이터, CC BY-SA 4.0
- **한국 한자음**: Unicode Unihan Database, Unicode License v3

고지 전문과 지켜야 할 조건은 [NOTICE.md](NOTICE.md)에 있다. 소스 코드에는 아직 오픈소스 라이선스가 없다.
