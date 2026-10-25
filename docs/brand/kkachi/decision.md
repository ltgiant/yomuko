# 까치 (Kkachi): 이름과 아이콘 결정

> 결정일: 2026-10-25 · 결정자: 사용자 · 방법: `app-naming-and-icon` 스킬(이름 1~5단계, 아이콘 6~10단계)
> **검증 상태**: 사람이 해야 하는 검사(상표, 원어민 점검, 받아쓰기, 5초 테스트, 기억해서 그리기)는 모두 **not run**이다. 아래 점수와 비평은 에이전트와 모델 비평의 판단이지 사용자 데이터가 아니다.

## 1. 요약

| 항목 | 결정 |
|---|---|
| 이름 | **까치** / Kkachi / カチ (YomuKo에서 바꿈) |
| 이야기 | 칠석에 까치가 다리를 놓는 이야기는 한국(오작교)과 일본(鵲の橋)에 모두 있다. 이미 아는 한자음이 일본어로 건너가는 다리가 된다. 까치는 반가운 소식을 물어 오는 새다 |
| 아이콘 | 하늘색 바탕 위 통통한 까치가 노란 단어 막대 위에 앉아 있다. 몸은 먹색, 흰 배와 큰 눈, 꼬리 끝만 까치 꼬리의 청록 광택 |
| 톤 | 친근 (사용자가 차분형·친근형 세 방향 중 친근형을 고름) |
| 색과 이유 | 바탕 `#BFE0EF` 반가운 소식이 오는 아침 하늘 · 단어 `#F0B429` 형광펜처럼 밝힌 단어 · 꼬리 끝 `#1F7A70` 까치 꼬리의 실제 광택 · 몸 `#17181C` |

## 2. 이름

### 과정
1. 1라운드(2026-10-17) 덧말/Deotmal 반려. 사용자가 고른 이유: **"이름 뜻·소리가 별로"**(2026-10-25 체크포인트 0).
2. 2라운드(2026-10-18) 중단. 결과는 대화 기록에서 복구했다(`research/`).
3. 3라운드(2026-10-25): 사용자가 YomuKo 확정 대신 재검토를 고름. 한국어 단어와 라틴 조어를 함께, 차분형과 친근형을 함께 후보로.
   - 후보 201개 → 1차 필터 44개 → 스토어 조회 26개(+ 2라운드 실패 증거 14개).
   - 상위 3: 까치 44 · 호롱 42.5 · 징검 46.5 (에이전트 55점 만점). 사용자가 까치를 고름.

### 근거 (까치)

| 게이트 | 결과 | 출처 |
|---|---|---|
| G1 상표 | **not run** | KIPRIS·J-PlatPat·USPTO 질의 패킷: `research/name-decision.md` §4 |
| G2 스토어 충돌 | 통과. App Store kr·us·jp 라틴·한글·가타카나 같은 범주 0, Chrome Web Store 0 | `store-search.py`, 2026-10-25 |
| G3 언어 | **not run**(원어민). 플래그: 동요 느낌, カチ = 勝ち·価値, 라틴 kk가 낯섦 | `research/model-critic-names.md` |
| G4 유창성 | **not run** | 사람 키트: `research/name-decision.md` §3 |
| G5 길이 | 통과 (6자 / 2음절) | |

알려진 위험:
- **kkachi.net**: "Kkachi — Korean Vocabulary"(한글·영어·한자 단어 카드 웹, 도메인 2026-06-11 등록)가 같은 이름의 어학 도구다. 스토어 앱은 아니다.
- 도메인: kkachi.com·.app·.kr·.dev 모두 남의 것. 까치.app·까치.kr·kkachiapp.com은 RDAP no record(등록 대행사 재확인 필요).
- 라틴 표기 **Kkachi**. Kachi는 같은 장르(Productivity)에 같은 이름 앱이 있어 G2 실패, Ggachi는 일본어 속어 ガチ.
- 2라운드의 Yahoo! JAPAN "결과 0건"은 수집 오류였다(WebFetch로는 Yomitan도 0건). 3라운드는 브라우저로 다시 봤다.

YomuKo(현직 이름)는 20/55, G2 실패(같은 장르 yomu 어근 앱 11개), Yahoo! JAPAN이 YomiKo로 교정하고 만화 「ヤニねこ」 캐릭터 Yomuko Kaku가 1페이지를 차지했다.

## 3. 아이콘

### 과정
- 진열대 조사: 경쟁 32개(`sheets/0-competitor-shelf.png`, `research/icon-shelf.md`). 글자 주인공 44%, 마스코트 22%, 책 5, 돋보기 3, 새는 Satori Reader 하나(주황 바탕 흰 종이새).
- 콘셉트 15개, 썸네일 9 → 블라인드 비평으로 비행기처럼 읽힌 안, UI 버튼처럼 보인 안, 찡그린 얼굴로 읽힌 오작교 안을 탈락(`sheets/0-thumbnails.png`, `research/model-critic-thumbnails.md`).
- 세 방향: A 까치 한 마리(차분), B 물음표 까치(차분), C 동글 까치(친근). 각 방향 색 변형 13개(`sheets/1-three-directions.png`).
- 블라인드 비평 순위는 A > C > B였다(`research/model-critic-icons.md`). **사용자가 C를 골랐고**, C-기본의 단순함을 유지한 채 청록을 작게 넣은 변형 7개 중 **꼬리 끝**을 골랐다(`sheets/2-c-teal-accents.png`).

### 최종안
- 40 px 묘사: 하늘색 타일 위 통통한 검은 새, 흰 배와 큰 눈, 꼬리 끝 청록, 노란 막대 위.
- 지표(`render-icons.mjs`): sd16 66.9(경쟁 32개 중앙값 약 42), 대비 중앙값 12.8:1.
- 16 px까지 새로 읽힌다. 가장 약한 크기는 16 px(검은 덩어리)(`sheets/3-final-contact-sheet.png`).
- iOS·macOS 6개 외형에서 같은 특징이 유지된다(`sheets/4-final-appearances.png`, Icon Composer ictool).
- 비평에서 나온 위험: 앵그리버드의 검고 둥근 새, 구 트위터 새와 닮을 수 있다(모델 비평).

### 플랫폼 결정
| 표면 | 결정 |
|---|---|
| 확장 아이콘 (Chrome·Safari 공용) | `apps/extension/public/icon/{16,32,48,96,128}.png`. 128 = 96 그림 + 16 px 여백(Chrome 규격). 32 px 이하는 `art/small.svg` |
| 툴바 | 아이콘 타일을 그대로 쓴다(Chrome·Safari 모두 16 px에서 새로 읽힘). 흑백 템플릿 글리프 `art/glyph.svg`(눈 구멍 포함)는 만들어 두었지만 manifest에 연결하지 않았다 |
| iOS | 에셋 카탈로그 1024 한 장(알파 없음). 다크·틴트 칸은 지웠다. 이전 Contents.json은 두 칸이 같은 밝은 PNG를 가리켰다. 까치 몸이 검어서 투명 바탕 다크 변형에서는 몸이 사라지므로 직접 그리지 않고 시스템이 만들게 했다 |
| macOS | 에셋 카탈로그 16~512 @1x·@2x, macOS 15 이하 템플릿(824 둥근 사각, 여백, 그림자). 2026-10-25 macOS 26.6.2에서 Debug 빌드 앱의 아이콘을 `NSWorkspace.icon(forFile:)`로 뽑아 보니 회색 타일 없이 둥근 사각으로 나왔다(Dock은 기기에서 확인 not run). 다크·틴트·유리 층까지 쓰려면 `art/AppIcon.icon`을 Xcode 프로젝트에 연결한다(후속 작업, 선택) |
| 앱 안 128 이미지 | iOS `LargeIcon.imageset/128.png`, iOS·macOS `Resources/Icon.png` = Chrome 128 |

## 4. 바뀐 이름 문자열과 그대로 둔 것

바꿈: manifest `name`, 확장 팝업·스냅샷 제목, 웹 앱 권한 안내, iOS·macOS `CFBundleDisplayName`(앱과 확장 모두 "까치"), iOS 홈 화면 안내와 단축어 동작 「까치에서 보기」, iOS·macOS 안내 HTML·Script.js(영어 "Kkachi’s extension"), macOS 메뉴·창 제목, 웹 앱 탭 제목·홈 제목·출처 페이지, `apps/macos/install.sh` 완료 안내, `docs/store/chrome-web-store.md`, README 제목.

그대로 둠(내부 식별자): 번들 ID `dev.yomuko.*`, Xcode 프로젝트·타깃·스킴 `YomuKo`, 폴더 이름, `@yomuko/*` 패키지, `YOMUKO_*` 환경 변수, 네이티브 메시징 ID, `YomuKo.app`·`YomuKo Extension.appex` 제품 경로, 콘솔 로그 접두어 `[YomuKo]`, zip 파일 이름.

## 5. 남은 일 (not run)

- 상표: KIPRIS(9·41류: 까치, KKACHI, 가치, 카치 + 새 도형), J-PlatPat(カチ), USPTO(KKACHI).
- 원어민 점검(한국어·일본어·영어 각 2명 이상)과 대상 사용자 5~10명 사람 테스트(받아쓰기, 연상, 5초 아이콘 테스트, 기억해서 그리기).
- 기기 확인: iPhone 홈 화면(밝게·어둡게·틴트), Mac Dock(macOS 26), Safari·Chrome 툴바.
- Chrome Web Store 스크린샷 3번을 새 이름으로 다시 찍기(`docs/store/chrome-web-store.md`).
- App Store Connect의 앱 이름·부제(사용자가 직접): 목업은 `research/name-decision.md`.
- (선택) iOS·macOS에 `.icon` 연결: iOS 26·macOS 26의 다크·틴트·유리 외형을 직접 정한다.

## 6. 파일

| 경로 | 내용 |
|---|---|
| `source/kkachi_icons.py` | 세 방향의 매개변수 생성기(1024 캔버스, 곡선은 Catmull-Rom → 3차 베지어) |
| `source/build_final.py` | 최종안: 레이어 4개, master, small, glyph, colours.json |
| `export.sh` | `art/` 재생성 → `.icon`·PNG 렌더 → 앱 경로로 복사. `app-naming-and-icon` 스킬의 `icon-bundle.mjs`·`render-icons.mjs`가 필요하다(`APP_ICON_SKILL`) |
| `art/` | 최종 SVG(레이어, master, small, glyph)와 Icon Composer 번들 `AppIcon.icon` |
| `sheets/` | 진열대, 썸네일, 세 방향 보드, 청록 포인트 비교, 최종 연락 시트, 외형 미리보기 |
| `research/` | 인테이크, 이름 브리프, 지형, 스크리닝, 점수, 이름 결정 패키지, 모델 비평 원문, 아이콘 진열대·콘셉트·비평. 본문에 나오는 `raw/`·`store-cache/` 원자료와 작업 폴더 경로는 커밋하지 않았다 |
| `../archive/2026-10-17-deotmal/` | 반려된 1라운드(덧말 이름, 두 사각형·알약 로고). 반려 이유: 사용자 "그다지 마음에 들지 않네", 2026-10-25 "이름 뜻·소리가 별로" |
