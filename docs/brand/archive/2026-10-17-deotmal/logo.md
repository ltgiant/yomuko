# 덧말(Deotmal) 로고 — 콘셉트, 색, 격자, 크기별 변형, 재생성

> 작성일: 2026-10-17 · 상태: 제안(이름 결정 전) · 짝 문서: [naming.md](naming.md) · 미리보기: [preview.html](preview.html) · 원본: [logo/](logo/)
>
> 플랫폼 요구는 [ios_release.md](../ios_release.md) §3.4(1024, 불투명, iOS는 1024 한 장, macOS는 크기별 세트), [store_release.md](../store_release.md) §(아이콘: "128px 확대본" → "1024 원본(불투명) + macOS 세트"), Apple HIG App icons, Chrome Web Store 이미지 안내를 따랐다(§8 출처).

## 0. 요약

- **심벌**: 쪽빛 바탕 위에 종이색 블록 둘(원문 한자어 두 글자)과 그 위의 청자색 알약 하나(우리가 얹는 한국어 덧말). 도형 셋, 글자 없음, 마스코트 없음, 그라데이션 없음.
- **이야기**: "원문은 그대로 두고 덧말만 얹는다." 이름(덧말)과 설계 원칙(ADR-3 DOM 불변, ADR-9 본문을 서버로 보내지 않음)이 같은 그림이다.
- **파일**: `logo/deotmal-master.svg`(1024 마스터) · `deotmal-small.svg`(32px 이하) · `deotmal-glyph.svg`(툴바 단색) · `deotmal-master-dark.svg`·`-tinted.svg`(iOS 외형 변형) · `deotmal-wordmark.svg`(초안) · `logo/png/*`(렌더 결과 24장) · `logo/render.mjs`(재생성 스크립트).

## 1. 아이콘이 대상 사용자에게 할 일

| 자리 | 크기 | 요구 |
|---|---|---|
| iPhone 홈 화면 | 60pt(@3x 180px), 시스템이 모서리를 깎고 라벨 "덧말"을 붙임 | 다른 공부 앱 사이에서 한눈에 찾히되 소리치지 않을 것 |
| iOS Safari 확장 메뉴·권한 시트 | 약 29~40pt | 작은 크기에서 형태가 남을 것 |
| Mac 툴바(Safari·Chrome) | 16/32px, 밝은·어두운 툴바, Safari는 단색 템플릿 | 단색 글리프가 16px에서 읽힐 것 |
| App Store 검색 결과 | 약 60~120pt, 10ten·Yomiwa·Yomikiri 옆 | 경쟁 아이콘의 読·마스코트·검정/빨강과 구별될 것 |
| Dock·Finder(macOS) | 16~512pt | 큰 크기에서 성글지 않을 것 |

대상 사용자(한국어 화자 성인 학습자, 조용한 공부 도구를 원함)에게 맞는 톤: 차분한 색, 명확한 기하, 설명 가능한 의미. 귀여움·캐릭터·네온 그라데이션은 피한다.

## 2. 경쟁 아이콘 조사 (2026-10-17 스토어 아트워크를 직접 봄)

| 앱 | 아이콘(관찰) | 모티프 |
|---|---|---|
| 10ten Japanese Reader | 검은 정사각, 흰 "10", 오른쪽 위 빨간 "JA" 책갈피 탭, 아래 "READER" 글자 | 글자·검정+빨강 |
| Yomitan (Chrome) | 파랑→보라 그라데이션, 흰 가타카나형 글리프 | 가나·그라데이션 |
| Yomikiri | 주황 바탕, 흰 윤곽의 분홍 꽃 | 꽃 |
| Yomiwa | 흰 바탕, 「日本」 + 빨간 원 "go" + 돋보기 손잡이 | 돋보기 |
| Yomu Yomu | 산호색 그라데이션, 펼친 책 위 흰 「読」 | 読 |
| Yomu – Japanese Reader | 보라 그라데이션, 흰 「読」 | 読 |
| Yomoyo | 빨간 정사각, 흰 「読」 | 読 |
| Yomi: Japanese Reader & Manga | 검정 바탕, 흰 글줄 셋 + 점 | 글줄 |
| Takoboto | 흰 바탕, 빨간 문어 마스코트 | 마스코트 |
| Tadoku: Learn to Read Japanese | 노랑 바탕, 윙크하는 흰 덩어리 마스코트 | 마스코트 |
| Jisho | 초록 소문자 워드마크 | 워드마크 |

관찰: 「読」가 셋, 마스코트가 둘, 돋보기·꽃·가나·글줄이 하나씩. 색은 검정·빨강·보라·주황·노랑·초록. 그래서 우리는 **글자(読·あ·文)를 쓰지 않고**, **마스코트·돋보기·말풍선을 피하고**, 색은 아무도 쓰지 않는 **쪽빛+종이+청자**로 간다. 가장 가까운 것은 Yomi의 "검정 바탕 흰 글줄"인데, 우리는 글줄이 아니라 글자 블록이고, 바탕이 유채색이며, 위에 다른 색 알약이 있어 실루엣이 다르다.

## 3. 콘셉트 3안

### A. 덧말 자리 (선택)

원문 두 글자 위에 덧말이 놓인 자리를 그대로 도형으로. 블록 둘 + 알약 하나.

```
┌──────────────────┐
│                  │
│    ▄▄▄▄▄▄▄▄▄▄    │  ← 덧말 (청자)
│                  │
│   ████   ████    │  ← 원문 한자어 두 글자 (종이)
│   ████   ████    │
│                  │
└──────────────────┘   바탕: 쪽빛
```

### B. ㄷ 괄호

'덧말'의 첫 자음 ㄷ을 틀로 쓰고 그 안에 덧말과 원문을 넣는다. 한글 자모를 아이콘으로 쓰는 것은 경쟁군에 없다.

```
┌──────────────────┐
│   ▛▀▀▀▀▀▀▀▀▀▀    │
│   ▌  ▄▄▄▄▄▄      │  ← ㄷ 안의 덧말
│   ▌  ███  ███    │  ← ㄷ 안의 원문
│   ▙▄▄▄▄▄▄▄▄▄▄    │
└──────────────────┘
```

### C. 말풍선 팝업

글줄 속 하이라이트된 단어 위에 팝업 카드. 제품 동작(탭 → 팝업)을 그대로 보여 준다.

```
┌──────────────────┐
│   ╭──────────╮   │  ← 팝업 카드
│   │ ▀▀▀  ▀▀▀ │   │
│   ╰────▾─────╯   │
│  ──── ████ ────  │  ← 글줄 속 하이라이트 단어
└──────────────────┘
```

### 선택 이유 (대상 사용자 기준)

| 기준 | A 덧말 자리 | B ㄷ 괄호 | C 말풍선 |
|---|---|---|---|
| 16px에서 형태가 남는가 | ○ 도형 3개, 모두 채운 면 | △ ㄷ의 얇은 획이 "[" 나 "C"로 보임 | × 꼬리·테두리·글줄이 뭉개짐 |
| 이름과 한 몸인가 | ○ 덧말이 놓인 자리 그대로 | ○ 첫 자음 | △ 팝업은 수단이지 이름이 아님 |
| 경쟁군과 다른가 | ○ | ○ | × 번역·사전 앱의 말풍선 관습, Yomi의 글줄과 겹침 |
| 조용한 도구 톤 | ○ | ○ | △ 말풍선은 채팅·번역기 연상 |
| HIG(단순·채운 도형·글자 최소) | ○ | △ 글자(자모) 포함 | △ UI 복제에 가까움 |

A를 고른다. B는 워드마크·온보딩 일러스트에서 다시 쓸 수 있다.

## 4. 선택안 — 무엇을 그렸나

- **종이색 블록 둘** = 원문 한자어. 한자어 대부분이 두 글자(地区·料理·政府)라서 둘이다. 우리는 이 블록을 건드리지 않는다(DOM 불변).
- **청자색 알약** = 덧말. 원문보다 작고, 원문 폭 안에 가운데 맞춤 — 실제 루비 조판 비율(본문 폭 안, 글자 크기 약 절반)을 따랐다.
- **쪽빛 바탕** = 읽기 바탕. 쪽(藍)은 한국과 일본이 함께 쓰는 염료 이름이라 "두 언어 사이"라는 뜻도 얹힌다.
- **글자 없음**: HIG는 "이름이 옆에 있으면 아이콘 안 글자는 중복"이라 하고, 글자는 지역화·접근성에 걸린다. 경쟁군의 読 관습도 피한다.

## 5. 색

| 역할 | 이름 | HEX | 대비(WCAG 2 상대 휘도 기준) | 비고 |
|---|---|---|---|---|
| 바탕 | 쪽빛 | `#223A5E` | 흰 배경과 11.44:1, 검정 배경과 1.83:1 | 순검정 바탕(다크 모드 배경화면)에서는 타일 가장자리 대비가 낮다 — 어두운 아이콘의 일반적 특성이며, 블록·알약이 형태를 잡아 준다 |
| 원문 블록 | 종이 | `#F6F1E7` | 바탕과 10.17:1 | 순백 대신 따뜻한 종이색으로 눈부심을 줄임 |
| 덧말 알약 | 청자 | `#9ED8C6` | 바탕과 7.13:1 · 블록과 1.42:1 | 블록과 인접하지 않으므로 둘 사이 대비는 요구되지 않음. 알약은 "우리가 얹은 층"이라 유채색 |
| 다크 변형 바탕 | 짙은 쪽빛 | `#1B3050` | 블록 `#E6E0D4`와 12.1:1, 알약 `#8ACDB8`과 8.3:1 | HIG: "다크 아이콘은 밝은 아이콘을 바탕으로 색을 가라앉히고, 색 바탕이 대비에 유리" |
| 틴트 변형(후보) | 회색조 | 바탕 `#1C1C1E`, 블록 `#EDEDED`, 알약 `#B4B4B4` | — | iOS 틴트 외형용 회색조 후보. 시스템이 밝기를 틴트 강도로 쓰는지 규격 **확인 필요** |
| 글리프 | 검정/흰색 | `#000000` / `#FFFFFF` | 밝은 툴바(`#F2F2F7`)와 18.8:1 · 어두운 툴바(`#1C1C1E`)와 17.0:1 | Safari는 알파만 쓰고 색을 다시 칠한다 |
| 워드마크 보조 | 진한 청자 | `#5FB7A1` | 흰색과 2.39:1 | 장식 도형 전용. 글자에는 쓰지 않는다 |

색은 세 개뿐이고 그라데이션이 없어 16px에서도 색이 죽지 않는다.

## 6. 기하와 격자

**마스터(1024×1024, `deotmal-master.svg`)**

```
x: 184 ─────────── 476   548 ─────────── 840      (블록 292 + 간격 72 + 블록 292 = 656, 좌우 여백 184 = 18%)
y: 282 ── 알약 ── 394                               (520×112, rx 56, 가운데 252~772)
y: 450 ── 블록 ── 742                               (292×292, rx 64 ≈ 블록의 22%)
세로 중심 (282+742)/2 = 512, 알약–블록 간격 56
```

- 내용은 캔버스 가운데 64%×45% 안에 있다. HIG의 "가운데에 두어 마스킹·모서리 조정에 잘리지 않게"를 따른다.
- 모서리 마스크·그림자·하이라이트는 넣지 않는다(iOS·macOS 모두 시스템이 깎는다. HIG: "provide square layers so the system can apply rounded corners").
- 알약과 블록은 겹치지 않는다(루비는 본문과 겹치지 않는다).

**소형(16단위 격자, `deotmal-small.svg`, 32px 이하)**

```
알약: x 4~12, y 4~6  (8×2, rx 1)
블록: x 2~7 · 9~14, y 8~13 (5×5, rx 1.25), 간격 2, 바깥 여백 2
```

정수 격자에 맞춰 16px에서 가장자리가 흐려지지 않는다(픽셀 검사: `logo/png/mac-icon-16@1x.png`).

**글리프(16단위 격자, `deotmal-glyph.svg`, 배경 없음, `fill="currentColor"`)**

```
알약: x 3~13, y 3~5 (10×2, rx 1)
블록: x 1~7 · 9~15, y 7~13 (6×6, rx 1.5)
```

배경이 없으니 블록을 키워 16px 툴바에서 무게를 맞췄다. 색은 호스트가 정한다(Safari 템플릿, CSS `color`).

## 7. 크기별로 무엇을 단순화했나

| 크기 | 원본 | 단순화 |
|---|---|---|
| 1024~64 | master | 없음 |
| 48 (확장) | small | 블록 5×5·알약 8×2 비율로 다시 그림, 둥근 모서리 22.37% + 투명 여백(Chrome은 마스크하지 않음) |
| 32·16 (macOS 세트, 확장) | small | 위와 같음. macOS 세트는 불투명 정사각(시스템이 깎음), 확장은 둥근 모서리+투명 |
| 128 (Chrome Web Store) | master | 96px 아트워크 + 16px 투명 여백(CWS 규격) |
| 툴바 16/32 | glyph | 배경 제거, 단색, 블록 확대 |

## 8. 파일 ↔ 플랫폼

| 용도 | 파일(`docs/brand/logo/png/`) | 규격 | 확인 |
|---|---|---|---|
| App Store 마케팅 아이콘 · iOS 에셋 `universal-icon-1024@1x.png` | `app-icon-1024.png` | 1024×1024, 불투명, 모서리 그대로 | `sips`: 1024×1024, hasAlpha **no** |
| iOS dark / tinted 외형(`apps/ios/.../AppIcon.appiconset/Contents.json`의 두 슬롯) | `app-icon-1024-dark.png` · `app-icon-1024-tinted.png` | 1024, 불투명 | tinted 규격 **확인 필요** |
| macOS `AppIcon.appiconset` (`apps/macos/.../Contents.json` 파일명 그대로) | `mac-icon-16@1x` 16 · `16@2x` 32 · `32@1x` 32 · `32@2x` 64 · `128@1x` 128 · `128@2x` 256 · `256@1x` 256 · `256@2x` 512 · `512@1x` 512 · `512@2x` 1024 | 불투명 정사각 | 모두 hasAlpha no. macOS 26 미만을 지원하려면 둥근 모서리와 투명 여백을 아트워크에 직접 넣은 세트가 따로 필요(**확인 필요**, 현재 배포 대상은 26.2) |
| 확장 `manifest.icons` / Chrome `action.default_icon` (`apps/extension/public/icon/{16,32,48,96,128}.png` 자리) | `ext-16` · `ext-32` · `ext-48` · `ext-96` · `ext-128` | 둥근 모서리, 투명 배경, 128은 96 아트워크+16 여백 | hasAlpha yes |
| Safari 툴바 템플릿 이미지(단색) | `glyph-16` · `glyph-32` · `glyph-48` · `glyph-96` · `glyph-128` (검정+알파) | Safari가 다시 칠함 | `glyph-32-white.png`는 어두운 툴바 미리보기용 |

앱 디렉터리에는 복사하지 않았다(이번 작업 범위 밖). 적용 시: `cp logo/png/mac-icon-*.png apps/macos/YomuKo/YomuKo/Assets.xcassets/AppIcon.appiconset/`, `cp logo/png/app-icon-1024.png apps/ios/YomuKo/YomuKo/Assets.xcassets/AppIcon.appiconset/universal-icon-1024@1x.png`, 확장은 `ext-*.png`를 `public/icon/<크기>.png`로. Safari 빌드에서 `action.default_icon`을 글리프로 바꾸는 WXT 설정 위치는 **확인 필요**.

## 9. 재생성

사용한 도구: 저장소 `apps/web`에 이미 설치된 `sharp 0.35.5`(libvips 8.15.3 + librsvg 2.58.93). `rsvg-convert`·ImageMagick은 이 기기에 없어 쓰지 않았다. 전역 설치 없음.

```bash
# 저장소 루트에서. SVG → PNG 24장(App Store 1024, iOS dark/tinted, macOS 세트 10, 확장 5, 글리프 6)
node docs/brand/logo/render.mjs

# 치수·알파 확인 (1024 마케팅 아이콘과 macOS 세트는 hasAlpha: no 여야 한다)
for f in docs/brand/logo/png/*.png; do
  printf '%s: ' "$(basename "$f")"; sips -g pixelWidth -g pixelHeight -g hasAlpha "$f" | tail -3 | awk '{printf "%s ", $2}'; echo
done
```

스크립트가 하는 일: SVG 고유 크기(1024 또는 16)에 맞춰 `density`를 올려 벡터로 직접 래스터화(비트맵 확대 없음) → 불투명 세트는 `flatten + removeAlpha` → 확장 세트는 둥근 사각 마스크(`dest-in`)와 투명 여백 → 글리프는 `currentColor`를 검정/흰색으로 치환.

`sharp`가 없을 때의 대체 명령(같은 결과를 내려면 위 마스크·여백 단계를 따로 해야 한다):

```bash
rsvg-convert -w 1024 -h 1024 docs/brand/logo/deotmal-master.svg -o app-icon-1024.png   # librsvg가 있을 때
qlmanage -t -s 1024 -o . docs/brand/logo/deotmal-master.svg && mv deotmal-master.svg.png app-icon-1024.png  # macOS 기본, 알파가 남으므로 sips로 확인
```

## 10. 하지 않은 것 · 확인 필요

- Icon Composer `.icon` 레이어 파일은 만들지 않았다(HIG는 권장, 필수 아님). 만들 때는 바탕(쪽빛) 1장 + 전경(블록·알약) 1장으로 나누면 된다.
- iOS tinted 외형의 회색조 규격(배경을 어떻게 다루는지)은 공식 문서로 확인하지 못했다. `app-icon-1024-tinted.png`는 후보다.
- macOS 26 미만에서 정사각 불투명 아이콘이 그대로 쓰이는지, 둥근 모서리를 아트워크에 넣어야 하는지 확인하지 못했다.
- 워드마크(`deotmal-wordmark.svg`)는 시스템 글꼴에 의존한다. 로고로 배포하려면 글자를 패스로 변환해야 한다.
- 실기기 홈 화면·Safari 툴바에서의 확인은 하지 않았다(미리보기는 `preview.html`).
- 차점(YomuKo)용 변형 세트는 만들지 않았다. 이름이 YomuKo로 결정되면 같은 심벌을 그대로 쓸 수 있다(심벌에 글자가 없어 이름에 묶이지 않는다).

## 11. 출처

- Apple HIG, App icons — https://developer.apple.com/design/human-interface-guidelines/app-icons (2026-10-17, 데이터 엔드포인트 `…/tutorials/data/design/human-interface-guidelines/app-icons.json`으로 본문 확인)
- Apple, Configuring your app icon — https://developer.apple.com/documentation/xcode/configuring-your-app-icon
- Chrome Web Store, Images — https://developer.chrome.com/docs/webstore/images (128px 아이콘, 96px 아트워크 + 16px 투명 여백)
- 경쟁 아이콘: App Store 아트워크(iTunes Search API `artworkUrl`), https://github.com/yomidevs/yomitan `ext/images/icon128.png`, https://play.google.com/store/apps/details?id=jp.takoboto , https://jisho.org
