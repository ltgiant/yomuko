# Chrome Web Store 등록 (task 5.4)

기본(로컬 사전) 빌드를 Chrome Web Store에 **비공개(unlisted)**로 올린다 ([architecture.md](../architecture.md) 배포 표, [task_list.md](../task_list.md) 5.4). 요구사항은 2026-10-23 Chrome for Developers 문서 기준.

## 1. 개발자 계정 (사용자가 직접)

1. https://chrome.google.com/webstore/devconsole 에 Google 계정으로 들어간다. **계정 이메일은 나중에 바꿀 수 없다.**
2. 개발자 약관에 동의하고 등록비를 낸다(1회, $5). 한국은 등록 가능 국가다.
3. 계정 설정: 게시자 이름(목록의 "제공:"에 보임), 연락 이메일 인증(필수). 실제 주소는 유료 기능이 있을 때만 필요하다.
4. 새 계정은 확장을 처음에 2개까지 올릴 수 있다.

## 2. 패키지

```bash
pnpm dict:pack   # 사전 팩이 없을 때만 (apps/extension/public/dict, git 제외)
YOMUKO_REQUIRE_DICT=1 pnpm --filter @yomuko/extension zip
node apps/extension/scripts/check-build.mjs local apps/extension/.output/chrome-mv3
```

- 결과: `apps/extension/.output/yomukoextension-<version>-chrome.zip` (1.0.0 기준 약 13.5MB, 한도 2GB)
- 권한: `storage`만. 콘텐츠 스크립트는 모든 `http/https` 페이지에서 돈다(ADR-10).
- 업데이트할 때는 `package.json`의 `version`을 올리고 다시 zip을 만든다. 같은 버전은 받지 않는다.

## 3. 스토어 등록정보 (Store listing)

| 항목 | 값 |
| --- | --- |
| 이름 | 까치 (manifest `name`, 라틴 표기 Kkachi. 2026-10-25 YomuKo에서 바꿈, [이름 결정](../brand/kkachi/decision.md)) |
| 요약 | manifest `description` 그대로 (132자 이하, `wxt.config.ts`) |
| 카테고리 | 교육 (Education) |
| 언어 | 한국어 |
| 아이콘 | zip 안의 `icon/128.png` (128×128, 96 그림 + 여백. 원본과 재생성은 [docs/brand/kkachi](../brand/kkachi/)) |
| 스크린샷 (1280×800) | [1](chrome/1-wikipedia-popup.png) 단어 팝업, [2](chrome/2-aozora-hover-furigana.png) 「누를 때」 후리가나 + 팝업, [3](chrome/3-settings-furigana-hidden.png) 「숨김」 + 설정 |
| 프로모 타일 (440×280), 마키 (1400×560) | 선택. 비공개 베타에는 생략 |
| 홈페이지·지원 URL | 선택. 공개 사이트가 생기면 넣는다 |

**제출 전에 다시 찍을 것**: 3번 스크린샷의 설정 패널 제목이 옛 이름 「YomuKo」다(2026-10-25 이름 변경 전 촬영). 1·2번도 새 아이콘이 보이는 화면이면 함께 바꾼다.

스크린샷은 실제 빌드를 올린 Chrome 155에서 위키백과(日本語 문서)와 아오조라 문고(夏目漱石『こころ』, 저작권 만료)를 찍었다. 3번의 설정 패널은 같은 빌드의 팝업 화면을 페이지 위에 겹친 것이다. 위키백과 캠페인 배너(다른 사람의 사진)는 숨겼다.

### 상세 설명

```text
까치는 일본어 웹페이지를 읽다가 모르는 단어를 바로 확인할 수 있게 돕는 확장 프로그램입니다.

■ 마우스를 올리면 뜻
일본어 단어에 마우스를 올리면 읽기, 한국 한자음(言語 → 언어), 한국어 뜻, 품사를 작은 팝업으로 보여 줍니다. 食べたかった처럼 활용된 말도 사전형(食べる)으로 찾아 줍니다.

■ 후리가나 표시 조절
후리가나(루비)가 달린 페이지에서 후리가나를 항상 보기 / 마우스를 올렸을 때만 보기 / 숨기기 중에 고를 수 있습니다. 툴바의 까치 버튼에서 바꾸면 열린 페이지에 바로 적용됩니다.

■ 기기 안에서만 동작
사전이 확장 프로그램 안에 들어 있어 서버를 쓰지 않습니다. 읽는 페이지의 내용이나 찾아본 단어를 어디에도 보내지 않고, 계정도 필요 없습니다.

■ 사전 출처
- JMdict: Electronic Dictionary Research and Development Group (EDRDG), CC BY-SA 4.0
- 한국어 뜻(JMdict-ko): JMdict를 바탕으로 만든 2차 저작물, CC BY-SA 4.0
- 한자음: Unicode Unihan Database (kHangul), Unicode License v3
```

## 4. 개인정보 (Privacy practices)

| 항목 | 답 |
| --- | --- |
| 단일 목적 | 일본어 웹페이지를 읽는 사용자에게 단어의 읽기·한자음·한국어 뜻을 보여 주고, 페이지의 후리가나 표시를 조절합니다. |
| `storage` 권한 | 후리가나 모드와 단어 팝업 켜기/끄기 설정을 저장하고 사용자의 Chrome 간에 동기화합니다. 그 밖의 데이터는 저장하지 않습니다. |
| 호스트 권한 (모든 http/https의 콘텐츠 스크립트) | 사용자가 읽는 어떤 일본어 페이지에서든 단어 위에 마우스를 올리면 뜻을 보여 주고 후리가나 표시를 조절해야 해서 모든 페이지에서 실행합니다. 페이지 글자는 확장 안의 사전으로만 조회하고 외부로 보내지 않습니다. |
| 원격 코드 | 아니요, 원격 코드를 사용하지 않습니다. (사전은 패키지 안의 JSON 데이터) |
| 수집하는 데이터 | 없음 (어느 항목도 체크하지 않는다) |
| 준수 확인 3개 | 모두 체크 (데이터 판매·목적 외 사용·신용 평가 용도 없음) |
| 개인정보처리방침 URL | 수집하는 데이터가 없으면 비워 둔다. 대시보드가 요구하면 공개 URL이 필요하다(저장소는 비공개) |

이 답은 기본(로컬) 빌드에만 맞다. 서버 분석 빌드(`WXT_ANALYSIS_SOURCE=server`)를 올리면 웹 앱 출처 권한과 데이터 전송이 생기므로 다시 써야 하고, 권한이 늘면 사용자에게 다시 승인을 받는다.

## 5. 배포 (Distribution)

- 결제: 무료
- 공개 범위: **비공개(Unlisted)**. 링크를 아는 사람만 설치한다. 지인 베타 5~10명(task 5.4)
- 지역: 모든 지역
- 테스트 안내: 필요 없음(로그인 없음). 적는다면 "아무 일본어 웹페이지(예: ja.wikipedia.org)에서 단어 위에 마우스를 올리세요."

## 6. 제출

1. 대시보드 → 새 항목 추가 → zip 업로드
2. 3~5의 탭을 채운다
3. 검토 제출. 자동 게시를 끄면 검토 통과 후 30일 안에 직접 게시한다
4. 검토 기간은 항목마다 다르다. 모든 사이트에서 도는 콘텐츠 스크립트는 더 오래 볼 수 있다
