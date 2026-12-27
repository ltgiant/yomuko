# 까치 (Kkachi)

[English](README.md) | **한국어**

> 2026-10-25에 이름을 YomuKo에서 까치로 바꿨다([결정 문서](docs/brand/kkachi/decision.md)). 번들 ID(`dev.yomuko.*`), Xcode 프로젝트·스킴, `@yomuko/*` 패키지, `YOMUKO_*` 환경 변수 같은 내부 식별자는 그대로 둔다.

한국어 화자를 위한 일본어 읽기 브라우저 확장. 어느 일본어 웹페이지에서든 단어를 가리키거나 탭하면 한국어 팝업(읽기 · 한자음 · 사전 뜻)을 보여 주고, 원문에 후리가나(ruby)가 있으면 항상 / 누를 때 / 숨김을 고를 수 있다. 사이트별 전용 기능은 두지 않는다([ADR-10](docs/architecture.md)). 문맥 뜻·번역·단어장·복습은 웹 앱과 함께 Phase 4에서 다시 설계한다.

[nhkeasier.com](https://nhkeasier.com)에서 출발했지만 콘텐츠를 재게시하지 않는다. 기사는 원래 사이트에 그대로 두고, 확장이 그 위에서 동작한다.

## 결정된 방향 (2026-10-14)

| 항목 | 결정 |
|---|---|
| 배포 형태 | 브라우저 확장(MV3, 개발은 Chrome · 주 사용은 Safari) + 웹앱(계정·단어장·복습) + 분석 API |
| 스택 | WXT · Next.js(TypeScript) · Python 워커(FastAPI, SudachiPy) · Postgres |
| 한국어 뜻 | 한자음(Unihan) + JMdict-ko(Claude로 한국어화) + 기사별 Claude 문맥 풀이 |
| MVP 기능 | 후리가나 토글, 단어 팝업, 한국어 번역 토글, 단어장, SRS 복습 |

## 개발 환경

필요: Node 24, pnpm 10, uv, Postgres(로컬 14 이상 또는 Docker의 16).

```bash
pnpm install
cp .env.example .env        # DATABASE_URL, SERVICE_TOKEN 채우기
pnpm db:up                  # 개발 DB 생성 + 마이그레이션
```

테스트 DB는 `.env.test`에 `DATABASE_URL`(dbmate용)과 `TEST_DATABASE_URL`(워커 통합 테스트용)을 같은 테스트 DB 주소(예: `…/yomuko_test?sslmode=disable`)로 넣은 뒤 `pnpm db:test:schema`로 마이그레이션과 스키마 제약 테스트를 함께 돌린다.

사전 데이터: `pnpm dict:download`(JMdict 약 10MB) → `pnpm dict:load-jmdict`(개발 DB에 약 22만 항목 적재).

| 명령 | 내용 |
|---|---|
| `pnpm lint` / `pnpm typecheck` | TypeScript 패키지 린트·타입 검사 |
| `pnpm test:coverage` | contracts · extension · web 테스트 (커버리지 80% 게이트) |
| `pnpm build` | 확장(`.output/chrome-mv3`)·웹 빌드 |
| `WXT_ANALYSIS_SOURCE=server pnpm --filter @yomuko/extension build` | 웹 앱·워커 분석(문맥 풀이 포함)을 쓰는 서버 분석 빌드. 이때만 웹 앱 출처(`WXT_WEB_ORIGIN`, 기본 `http://localhost:3000`) host 권한·`alarms`·API 클라이언트·단어 저장 큐가 들어간다. 기본(로컬) 빌드에는 API 클라이언트·큐·알람·웹 출처 권한이 없고 서버 메시지엔 `server_disabled`로 답한다(ADR-9, 스토어 심사의 휴면 기능 방지). CI가 `apps/extension/scripts/check-build.mjs`로 두 빌드를 검사한다 |
| `pnpm --filter @yomuko/extension build:safari` | Safari용 확장 빌드(`.output/safari-mv3`). 앱 래퍼는 [tech_doc §5](docs/tech_doc.md) 참고 |
| `pnpm --filter @yomuko/extension build:safari-app` | Safari 확장을 macOS 앱으로 묶어 로컬 실행용으로 빌드(Xcode 필요). 사용법은 [tech_doc §5](docs/tech_doc.md) |
| `sh apps/macos/test-native.sh` | Mac 앱 스냅샷 모드 네이티브 테스트(선택 좌표·단축키 규칙·이미지 입력·OCR). Xcode 필요, 앱을 실행하지 않고 권한도 쓰지 않는다 |
| `pnpm worker:test` / `pnpm worker:lint` | Python 워커 테스트 (커버리지 80% 게이트)·ruff 린트·포맷 검사 |
| `pnpm worker:dev` | 루트 `.env`로 워커 실행 (127.0.0.1:8001) |
| `pnpm dict:download` / `pnpm dict:load-jmdict` | JMdict 원본 다운로드 / 개발 DB 적재 |
| `pnpm dict:download-unihan` / `pnpm dict:load-unihan` | Unihan(한국 한자음) 다운로드 / 개발 DB 적재 |
| `pnpm dict:ko-submit [--limit N]` / `dict:ko-status` / `dict:ko-collect [--wait]` | JMdict-ko 전체 생성: Message Batch 제출·진행 확인·수거 (Haiku 5.5, 유료) |
| `pnpm fixtures:extension` | 확장 테스트용 분석 응답 픽스처 다시 만들기(개발 DB 사전 사용, DB에 남기지 않음) |
| `pnpm gloss:run [--once]` / `pnpm gloss:reclaim` | 기사 LLM 풀이 잡 처리(Haiku 5.5, 유료) / 멈춘 잡 되돌리기 |
| `pnpm dict:pilot-ko [--limit N]` | JMdict-ko 파일럿: Sonnet 5.5·Haiku 5.5 번역 비교와 검수 페이지 (`.env`에 `ANTHROPIC_API_KEY` 필요, 유료) |
| `pnpm db:test:schema` | 테스트 DB 마이그레이션 + 스키마 제약 테스트 |
| `pnpm --filter @yomuko/extension dev` | 확장 개발 모드 (Chrome 자동 실행). 기본은 로컬 분석. 서버 분석은 `WXT_ANALYSIS_SOURCE=server`(위 빌드 행 참고) |
| `pnpm --filter @yomuko/web dev` | 웹 개발 서버 (`/api/analyze`는 워커가 떠 있어야 한다: `pnpm worker:dev`) |
| `pnpm db:new <이름>` | 새 마이그레이션 파일 |
| `pnpm contracts:generate` | 워커 계약 모델 → JSON Schema → `@yomuko/contracts` TS 타입 |

## 구조

```
apps/extension     WXT 브라우저 확장 (MV3)
apps/web           Next.js 16 — 웹 UI + BFF API
services/worker    Python 3.13 FastAPI — 토큰화 · 사전 · LLM 풀이
packages/contracts 공통 API 타입 (응답 봉투 등)
infra/migrations   dbmate SQL 마이그레이션
```

## 라이선스·출처

사용하는 사전·문자 데이터와 고지 의무는 [NOTICE.md](NOTICE.md)에 있다. 요약: JMdict(EDRDG, CC BY-SA 4.0, 월 1회 갱신·화면별 출처 표시), JMdict-ko(파생 데이터, CC BY-SA 4.0), Unihan(Unicode License V3).

## 문서

- [PRD](docs/PRD.md): 목표, 사용자, 기능 명세(F1~F6), 리스크
- [Architecture](docs/architecture.md): 구성 요소, 저장소 구조, ADR
- [System Design](docs/system_design.md): 분석 흐름, 오프셋 모델, API 계약, DB 스키마
- [Tech Doc](docs/tech_doc.md): nhkeasier 분석 결과, NHK Easy DOM 메모, 스택·라이선스, LLM 비용, 테스트 전략
- [Task List](docs/task_list.md): 단계별 작업과 완료 기준
