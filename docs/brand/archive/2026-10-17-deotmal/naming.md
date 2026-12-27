# 서비스 이름 검토 — 덧말(Deotmal) 추천, YomuKo 차점

> 작성일: 2026-10-17 · 상태: 제안 · 상위 문서: [task_list.md](../task_list.md) "사용자 결정이 필요한 항목 · 서비스 이름"(가칭 YomuKo), [PRD.md](../PRD.md) §3 사용자, [ios_release.md](../ios_release.md) §2.4(상표·메타데이터)
>
> **최종 선택은 사용자 몫이다.** 이 문서는 후보를 같은 기준으로 재고, 충돌 검사를 돌린 기록이다. 표기: **확인 필요**는 이번 조사에서 확정하지 못한 것, **(추론)**은 출처 없이 내린 판단.

## 0. 한 줄 결론

- **추천: 덧말 (Deotmal).** 한국어 화자가 바로 읽고 쓰는 두 글자이고, 뜻이 제품 그 자체("원문 위에 덧붙인 말" = 후리가나·루비·우리 팝업)다. App Store(한국·미국·일본)·Chrome Web Store·Google Play에 같은 이름의 앱이 없고, `deotmal.app` / `.dev` / `.kr`이 모두 비어 있다.
- **차점: YomuKo (요무코).** 충돌은 없고 도메인도 비어 있지만, App Store에 Yomu Yomu·Yomu·Yomii·Yomi·Yomiwa·Yomikiri·Yomitan·Yomoyo가 이미 줄지어 있어 "또 하나의 Yomu-"로 묻히고, 일본어 화자에게는 `〜子` 여성 이름처럼 들려 조용한 학습 도구라는 인상과 어긋난다.
- **탈락: 다독(Tadoku), 새김(Saegim).** 둘 다 뜻은 좋았지만 같은 범주 앱과 정면 충돌한다(§5).

## 1. 이름이 만나는 자리 — 대상 사용자 관점

대상은 한국어 화자 성인 일본어 학습자(JLPT N5~N2)다. iPhone·Mac Safari에서 NHK News Web Easy, 뉴스, 만화 사이트, 웹소설을 읽다가 단어를 탭한다. 귀여운 마스코트 앱이 아니라 **조용하고 믿을 만한 공부 도구**를 원한다(PRD §3 P1·P2). 이름은 다음 자리에서 이 사람들에게 읽힌다.

| 자리 | 조건 | 이름에 주는 요구 |
|---|---|---|
| App Store 검색 결과 | 10ten·Yomiwa·Yomikiri·Takoboto 같은 영어·일본어 이름 사이에 놓인다. 제목 30자 제한(ios_release §2.2) | 한눈에 "한국어 화자용"임이 보이고, 비슷한 이름에 묻히지 않을 것 |
| iPhone 홈 화면 라벨 | 60pt 타일 아래 한 줄. 대략 10자 안팎을 넘으면 "…"로 잘린다(기기·글자 크기에 따라 다름) | 라틴 2~8자 또는 한글 2~4자. `CFBundleDisplayName`을 ko/en으로 지역화할 수 있으므로 한글 라벨도 가능 |
| Safari 확장 메뉴·권한 안내 | "'○○'이(가) 이 웹사이트의 콘텐츠를 읽고 변경할 수 있습니다" 같은 시스템 문구에 이름이 들어간다 | 조사(이/가)와 어울리고, 도구처럼 읽힐 것 |
| Mac 메뉴 막대·툴바 | 16/32px 아이콘 + 짧은 이름 | 아이콘과 함께 기억될 짧은 이름 |
| 입소문 | "그 앱 이름이 뭐더라" | 한국어로 말하고 받아 적기 쉬울 것 |

## 2. 평가 기준

| # | 기준 | 왜 중요한가(사용자 입장) | 확인 방법 |
|---|---|---|---|
| C1 | 한글로 바로 읽고 쓴다 | 표기가 하나로 고정돼야 검색·추천이 된다. 한국어 자판으로 입력하기 쉬워야 한다 | 한글 표기 후보가 1개인가, 자판 입력 획수 |
| C2 | 뜻이 학습자에게 읽힌다 | N5 수준 일본어 또는 한국어 상식으로 이해돼야 "나를 위한 앱"으로 느낀다 | 설명 없이 뜻을 맞힐 수 있는가 |
| C3 | 한·일·영에서 어색한 뜻·속어 없음 | 일본어 학습자는 일본어 뜻도 같이 본다 | 사전·검색 |
| C4 | 스토어 검색 구별성 | 같은 이름·비슷한 이름의 일본어 학습·사전 앱이 있으면 설치 전에 길을 잃는다 | iTunes Search API(kr·us·jp), Chrome Web Store, Google Play |
| C5 | 길이 | 홈 화면 라벨·툴바 | 라틴 2~8자, 한글 2~4자 |
| C6 | 도구처럼 읽힌다 | 마스코트·캐릭터 느낌은 대상 사용자가 바라는 톤과 어긋난다 | 이름의 어감(접미사, 의인화) |
| C7 | 도메인 | `.app`(HTTPS 강제, 앱과 짝), `.dev`, `.kr` | RDAP·whois |
| C8 | 확장성·상표 | NHK·뉴스에 묶이지 않고 다른 매체·스냅샷·번역으로 넓혀도 어울릴 것. 상표 등록 가능성 | 뜻의 범위, 보통명사 여부 |
| C9 | 심사 안전 | 타사 상표(NHK·Apple·Chrome 등)가 들어가면 2.3.7·5.2.1 위험(ios_release §2.4) | 이름에 타사 브랜드 없음 |

## 3. 후보 (16개)

계열: **J** 일본어 어근, **K** 한국어 어근, **S** 한·일 공통 한자어, **H** 혼성, **I** 조어.

| # | 이름 | 한글 | 일본어 | 계열 | 뜻·이야기 | 장점 | 단점 |
|---|---|---|---|---|---|---|---|
| 1 | **YomuKo** | 요무코 | 読む+Ko | H | 読む(읽다) + Korea | 현재 가칭이라 추가 비용 0. 短く 타자 쉬움. 読む는 N5 단어 | `-ko`가 여성 이름 접미사(優子·陽子)처럼 들림. "Ko = Korea"는 설명이 있어야 읽힘. App Store의 Yomu-/Yomi- 군에 묻힘(§5.2) |
| 2 | **Deotmal** | 덧말 | — | K | 덧(위에 덧붙인) + 말. 우리말샘: "본문 외에 따로 덧붙인 말"[던말]. 오피스 소프트웨어에서 루비(후리가나) 글자를 부르는 이름("덧말 문자") | 제품 그 자체(원문 위에 한국어를 얹는다, DOM은 손대지 않는다). 두 글자, 자판 6타. 충돌 0, 도메인 전부 비어 있음. 조용한 보통명사 어감 | 발음이 [던말]이라 라틴 표기(Deotmal)와 소리가 다름. 비한국어권에는 뜻이 안 보임. 보통명사라 상표 등록 시 기술적 표장으로 볼 여지(확인 필요) |
| 3 | Tadoku | 다독 | 多読 | S | 많이 읽기. 일본어 학습법 용어이자 한국어 단어 | 한자어가 그대로 대응한다는 제품 논지를 이름이 보여줌. 2글자 | 같은 범주 앱 "Tadoku: Learn to Read Japanese", 多読Log, tadoku.app(읽기 콘테스트), NPO多言語多読과 충돌. 한글 표기가 다독/타도쿠로 갈림 |
| 4 | Saegim | 새김 | — | K | 한자의 뜻풀이(訓)를 뜻하는 옛말, "마음에 새기다" | 음(한자음)과 새김(뜻)이라는 제품 구조와 맞음. 단어장·복습과도 어울림 | 한국 App Store에 '새김' 앱 5개 + 'Saegim' 1개, Chrome 확장 'Saegim Jamak'(어학). saegim.app·.kr 선점 |
| 5 | Dokkai | 독해 | 読解 | S | JLPT 독해 섹션 이름 | 학습자 전원이 아는 말 | 너무 일반적(JLPT 독해 앱 다수). 상표 불가에 가까움 |
| 6 | Hanon | 한음 | 漢音/韓音 | H | 한자음 | 핵심 차별점(한자음)을 이름에 담음 | 피아노 교본 '하논'과 Hanon Pro 등 앱 다수. 漢音은 일본어에서 다른 뜻(한자음의 한 계통) |
| 7 | Eumhun | 음훈 | 音訓 | S | 한자의 음과 훈 | 교과서 용어, 제품 구조와 일치 | 라틴 표기가 읽기 어려움(Eum-hun). 홈 화면에서 낯섦 |
| 8 | Yomite | 요미테 | 読み手 | J | 읽는 사람 | 사용자를 가리키는 따뜻한 말 | Yomi- 군. 読み手는 N3 이상 어휘 |
| 9 | Rubi | 루비 | ルビ | J | 후리가나 활자 이름 | 4자, 국제적 | 보석·Ruby 언어·화장품 등 충돌 과다. 구별성 없음 |
| 10 | Mokdok | 묵독 | 黙読 | S | 소리 내지 않고 읽기 | 웹 읽기의 실제 모습 | '묵'의 어감이 무거움. 라틴 표기 거침 |
| 11 | Hanjaro | 한자로 | — | K | 한자로 읽는 일본어 | 뜻이 바로 읽힘 | 전통문화연구회 '한자로' 서비스가 있음. 7자 |
| 12 | Yomuda | 요무다 | 読む+다 | H/I | 読む 어간 + 한국어 어미 '다' = "읽다" | YomuKo의 Ko보다 언어적으로 깔끔한 혼성. 충돌 0(kr·us) | Yomu- 군 문제는 그대로. 설명이 있어야 재미가 읽힘 |
| 13 | Galpi | 갈피 | — | K | 책갈피, "갈피를 잡다" | 읽기·이해의 은유, 발음·표기 일치 | '갈피' 독서 기록 앱이 8개(갈피·돌갈피·글갈피·꽃갈피…) |
| 14 | Furi | 후리 | ふり(がな) | J | 후리가나 | 짧음 | 뜻이 반쪽, 일반적 |
| 15 | Dokdok | 독독 | 讀讀 | K/I | 읽고 또 읽기, 똑똑 | 리듬감 | '독도'와 철자 유사 → 일본 스토어에서 불필요한 연상 |
| 16 | Kanon | 칸온 | 漢音 | J | 한자음(일본식 읽기) | 짧음 | 애니메이션·파헬벨 캐논 등 충돌 과다 |

## 4. 쇼트리스트 4개

계열이 겹치지 않게 하나씩 골랐다.

| 이름 | 계열 | 고른 이유 |
|---|---|---|
| 덧말 Deotmal | K | 제품을 가장 정확히 말하는 한국어 단어 |
| YomuKo | H | 현재 가칭. 공정하게 같은 검사를 받아야 한다 |
| 다독 Tadoku | S | 한·일 공통 한자어라는 제품 논지와 맞는 대표 후보 |
| 새김 Saegim | K | 음·훈 구조를 담은 두 번째 한국어 후보 |

기준별 판정(○ 충족 · △ 조건부 · × 미충족). 근거는 §5.

| 기준 | 덧말 | YomuKo | 다독 | 새김 |
|---|---|---|---|---|
| C1 한글 표기·입력 | ○ 덧말 하나 | ○ 요무코 | △ 다독/타도쿠 | ○ 새김 |
| C2 뜻이 읽힘 | ○ 덧+말로 뜻이 보임 | △ 読む은 읽히나 Ko는 설명 필요 | ○ | △ '새김=訓'은 설명 필요, '새기다'는 읽힘 |
| C3 부정 의미 없음 | ○ | △ ja: 読む子·여성 이름 어감 | ○ | ○ |
| C4 스토어 구별성 | ○ 0건 | △ 동명 0건, 유사 군 9개 | × 동명 앱 존재 | × 동명 앱 6개 |
| C5 길이 | ○ 2자/7자 | ○ 3자/6자 | ○ | ○ |
| C6 도구 어감 | ○ | △ | ○ | ○ |
| C7 도메인 | ○ .app/.dev/.kr 모두 가능 | ○ 모두 가능 | × .app/.dev 선점 | × .app/.kr 선점 |
| C8 확장성·상표 | △ 보통명사(확인 필요) | ○ 조어 | × 일반 용어 | △ |
| C9 타사 상표 없음 | ○ | ○ | △ Tadoku 콘테스트 브랜드와 겹침 | ○ |

## 5. 충돌 검사 기록 (2026-10-17)

**방법**
- App Store: iTunes Search API `https://itunes.apple.com/search?term=<이름>&country=<kr|us|jp>&entity=software&limit=12` — 스토어 검색과 같은 색인을 쓴다. 한국·미국·일본 스토어를 봤다.
- Chrome Web Store: `https://chromewebstore.google.com/search/<이름>` 결과 페이지.
- Google Play: `https://play.google.com/store/search?q=<이름>&c=apps&hl=ko`.
- 웹·상표·속어: WebSearch(standard).
- 도메인: `.kr`은 `whois <도메인>`(KRNIC). `.app`·`.dev`는 로컬 `whois`가 IANA 응답만 돌려줘 결론을 못 내렸고, Google 레지스트리 whois(`whois.nic.google`)는 이 환경에서 DNS가 풀리지 않아 **RDAP**(`https://rdap.org/domain/<도메인>`, 404 = 미등록, 200 = 등록)로 대신 확인했다.
- 상표(KIPRIS)는 조회하지 않았다 → 모든 후보 **확인 필요**.

### 5.1 덧말 Deotmal — 충돌 없음

| 항목 | 결과 | 출처 |
|---|---|---|
| App Store kr '덧말' | 0건 | iTunes Search API |
| App Store kr/us 'deotmal' | kr 0건. us 3건은 무관(Deglem, FarmnFresh, Thought_Box — 철자 유사 매칭) | iTunes Search API |
| Chrome Web Store 'deotmal' | "No search results" | https://chromewebstore.google.com/search/deotmal |
| Google Play '덧말' | 한컴독스·한글 학습 앱 등만 나옴, 이름 일치 없음 | https://play.google.com/store/search?q=%EB%8D%A7%EB%A7%90&c=apps&hl=ko |
| 웹 | 'Deotmal' 앱·회사 없음. '덧말'은 LibreOffice/Collabora 한국어 도움말에서 루비 글자 이름("덧말 문자"), 메뉴 이름은 "한글 윗주 달기" | https://help.libreoffice.org/latest/ko/text/shared/01/05060000.html , https://help.collaboraoffice.com/22.05/ko/text/shared/01/05060000.html |
| 사전 | 우리말샘 "덧-말 [던말] 본문 외에 따로 덧붙인 말." 표준국어대사전에는 표제어 없음(0건) | https://opendict.korean.go.kr/search/searchResult?query=%EB%8D%A7%EB%A7%90 , https://stdict.korean.go.kr/search/searchResult.do?pageSize=10&searchKeyword=%EB%8D%A7%EB%A7%90 |
| 한컴오피스 한글 '덧말 넣기' 메뉴 | 널리 알려져 있으나 이번 검색으로 공식 도움말을 찾지 못함 | **확인 필요** |
| 속어·부정 의미 | ko: '덧나다(상처가)'를 떠올릴 수 있으나 접두사 '덧-'은 덧셈·덧신·덧칠처럼 중립. ja·en: 뜻 없음 | (추론) |
| 도메인 | deotmal.app **미등록**(RDAP 404) · deotmal.dev **미등록**(RDAP 404) · deotmal.kr **미등록**(whois no match) | https://rdap.org/domain/deotmal.app 등 |
| 상표 | KIPRIS 미조회. 보통명사라 '후리가나·루비 표시 소프트웨어'를 지정상품으로 하면 기술적 표장(상표법 §33①3) 판단을 받을 수 있음 | **확인 필요**(변리사) |

### 5.2 YomuKo — 동명은 없음, 유사 군이 두터움

| 항목 | 결과 | 출처 |
|---|---|---|
| App Store kr/jp 'yomuko', kr '요무코' | 0건 | iTunes Search API |
| App Store us 'yomuko' | 7건 모두 무관(Yoshinoya, Yokai 게임 등 철자 유사) | iTunes Search API |
| 유사 이름 군(모두 일본어 읽기·사전) | Yomu Yomu: Read&Learn Japanese(Sinamon AB) · Yomu – Japanese Reader(Igor Kulman) · Yomu: Japanese Dictionary · Yomii: Read Japanese Stories · Yomi: Japanese Reader & Manga · Yomiwa · Yomikiri · Yomoyo: Japanese Reader · Yomitan(Chrome) | https://apps.apple.com/us/app/id1636640840 , https://apps.apple.com/us/app/id6756255670 , https://apps.apple.com/us/app/id6756866115 , https://apps.apple.com/us/app/id6769402504 , https://apps.apple.com/us/app/id6785191874 , https://apps.apple.com/us/app/id670931120 , https://apps.apple.com/us/app/id6479743831 , https://apps.apple.com/us/app/id6744860737 , https://github.com/yomidevs/yomitan |
| Chrome Web Store 'yomuko' | "No search results" | https://chromewebstore.google.com/search/yomuko |
| 웹 | 'Yomuko' 앱·회사 없음. 철자 유사: Yomoko(오토바이 커뮤니티 앱), Yomojo(호주 통신사) | https://alternativeto.net/software/yomoko-motorcycle-together/about , https://www.yomojo.com.au/how-to-download-the-yomojo-app |
| 일본어 어감 | 「読む子」(읽는 아이)로 들리고 `-ko`는 여성 이름 접미사. 부정 의미는 없음 | (추론) |
| 도메인 | yomuko.app **미등록** · yomuko.dev **미등록** · yomuko.kr **미등록** | RDAP·whois |
| 상표 | 조어라 등록 가능성 높음 | **확인 필요** |

### 5.3 다독 Tadoku — 탈락

| 항목 | 결과 | 출처 |
|---|---|---|
| App Store kr/us/jp 'tadoku' | **Tadoku: Learn to Read Japanese**(Quan Pham, Education) 세 스토어 모두. 多読Log(Machiko Osawa), Yomii, Todaii 함께 노출 | https://apps.apple.com/kr/app/tadoku-learn-to-read-japanese/id6754002097 , https://apps.apple.com/jp/app/%E5%A4%9A%E8%AA%ADlog/id6789413328 |
| App Store kr '다독' | 7건: 간편 육아기록-다독, 다독보카(편입·토익), 마음다독, 다독이 서재, DaBOOKs 등 | iTunes Search API |
| App Store jp '多読' | 12건(영어 다독 앱 다수) — 일반 용어 | iTunes Search API |
| Google Play | 'Tadoku: Learn Japanese Reading'(Better Learn Company, `com.brilliantcorp.japanesetube`) — 미러 사이트로만 확인, 공식 페이지는 본문이 잘려 확인 못 함 | https://apkmody.com/apps/tadoku-learn-japanese-reading (**확인 필요**) |
| 웹 | tadoku.app = 외국어 읽기 콘테스트·기록 플랫폼(2026년 6회 개최, GitHub org `tadoku`). tadoku.org = NPO多言語多読(Copyright NPO Tadoku Supporters) | https://tadoku.app , https://tadoku.org/ |
| Chrome Web Store 'tadoku' | 없음 | https://chromewebstore.google.com/search/tadoku |
| 도메인 | tadoku.app **등록됨**(2019-05-26) · tadoku.dev **등록됨**(2026-05-19) · tadoku.kr 미등록 | RDAP·whois |

### 5.4 새김 Saegim — 탈락

| 항목 | 결과 | 출처 |
|---|---|---|
| App Store kr '새김' | 7건 중 5건이 '새김'으로 시작: 새김 - AI PDF 요약·오답 노트·암기·복습(Education), 새김 - 매일 마음에 새기는 성경, 새김(Book), 새김 - 종이책 문장 기록, 새김 - 녹음을 암호학적 증거로 | https://apps.apple.com/kr/app/id6792296998 , https://apps.apple.com/kr/app/id6797465838 , https://apps.apple.com/kr/app/id6784272488 , https://apps.apple.com/kr/app/id6796660474 , https://apps.apple.com/kr/app/id6789758728 |
| App Store kr/us 'saegim' | **Saegim**(James Park, Education) kr·us, Saegim: Bible with Context | https://apps.apple.com/us/app/saegim/id6814287133 |
| Chrome Web Store 'saegim' | **Saegim Jamak**(유튜브 자막에 한국어 단어 뜻 표시) — 어학 인접 | https://chromewebstore.google.com/search/saegim |
| 도메인 | saegim.app **등록됨**(2026-07-16) · saegim.dev 미등록 · saegim.kr **등록됨**(2025-08-19, gabia whois privacy; 사이트는 gabia 인증서로 응답해 내용 확인 불가) | RDAP·whois |

### 5.5 함께 확인한 것

- 갈피(Galpi): kr '갈피' 8건(갈피 독서기록, 돌갈피, 글갈피, 꽃갈피, 갈피록…), us 'Galpi' 3건 → 포화.
- Hanon: Hanon Pro·The Hanon Method 등 피아노 연습 앱 다수 → 탈락. https://apps.apple.com/ca/app/hanon-pro/id6473125727
- Yomuda: kr '요무다' 0건, us 'yomuda' 무관 3건 → 깨끗하지만 Yomu- 군 문제는 YomuKo와 같다.

## 6. 추천과 이유

### 6.1 추천: 덧말 (Deotmal)

대상 사용자에게 돌아가는 가치 순으로.

1. **읽는 순간 뜻이 선다(C2).** '덧-'(위에 덧붙인) + '말'. 사용자는 "일본어 위에 한국어 덧말을 달아 주는 앱"이라는 한 문장으로 제품을 이해하고, 같은 문장으로 남에게 설명한다. 후리가나·루비라는 외래어 대신 우리말로 같은 것을 가리키니, "한국어 화자를 위한 도구"라는 차별점이 이름에서부터 드러난다.
2. **원칙과 이어진다.** 원문 DOM은 손대지 않고 위에 겹친다(ADR-3), 본문을 서버로 보내지 않는다(ADR-9). "덧붙이기만 한다"는 이름이 이 약속과 같은 말이다.
3. **검색에서 혼자 선다(C4).** 세 스토어·두 확장 스토어에 같은 이름이 없다. 10ten·Yomiwa·Yomikiri 옆에 한글 두 글자가 놓이면 한국어 사용자는 그걸 먼저 본다.
4. **홈 화면과 툴바에 맞는 길이(C5).** 한글 2자(라벨 지역화 ko=덧말), 라틴 7자(en=Deotmal). 조사와도 자연스럽다("덧말이 이 웹사이트를…").
5. **도구의 어감(C6).** 보통명사라 캐릭터처럼 들리지 않는다. 메모·서랍 같은 이름의 결이다.
6. **도메인(C7).** `deotmal.app`·`.dev`·`.kr` 전부 비어 있다. 번들 ID는 `app.deotmal.Deotmal` / `app.deotmal.Deotmal.Extension`처럼 잡을 수 있다(ios_release §6-C "번들 ID 확정"은 아직 업로드 전이라 변경 가능).
7. **확장성(C8).** 뉴스·만화·소설, 스냅샷 모드, 나중의 문장 번역까지 모두 "덧말"이다. NHK나 일본어라는 단어에 묶이지 않는다.

**약점과 대응**

| 약점 | 대응 |
|---|---|
| 발음 [던말] ≠ 표기 Deotmal. 로마자 표기법(발음 기준)대로면 Deonmal | 브랜드 표기는 '덧'의 정체성을 남기는 **Deotmal**로 고정하고(브랜드는 표기법 예외가 관행), 영어 소개에 발음 안내("dut-mal")를 한 줄 둔다 |
| 비한국어권에는 뜻이 안 보임 | 대상 사용자가 한국어 화자다. 영어 스토어에서는 부제가 설명한다("Korean glosses over Japanese text") |
| '덧말'이 루비를 뜻한다는 걸 모르는 사용자 | 몰라도 '덧붙인 말'로 읽힌다. 온보딩 첫 화면에서 "후리가나처럼, 일본어 위에 한국어 덧말" 한 줄로 잇는다 |
| 보통명사라 상표가 약할 수 있음 | 심벌(로고)과 결합 상표로 출원하고, 변리사 확인(**확인 필요**). 식별력 취득 전까지는 도메인·스토어 선점이 실질 방어다 |

**표기 규칙 제안**

| 자리 | 표기 |
|---|---|
| 한국어 UI·스토어(ko) | 덧말 |
| 라틴·번들·도메인 | Deotmal (첫 글자만 대문자), `deotmal.app` |
| App Store 제목(30자) | 덧말 — 일본어 읽기 사전 |
| 부제 | 탭하면 한자음·뜻, 후리가나 |
| 확장 표시 이름 | 덧말 (Safari 확장 타깃도 "덧말"로, 현재 "YomuKo Extension" 자리) |
| 영어 스토어 | Deotmal — Korean glosses for Japanese |

### 6.2 차점: YomuKo (요무코)

- **언제 고르는가**: 이름 바꾸는 비용(아래 §7)을 지금 치르고 싶지 않고, 일본어 어근(読む)이 이름에 보이길 바랄 때.
- **지금 상태로의 장점**: 동명 앱 0건, 도메인 3개 모두 비어 있음, 조어라 상표 등록 가능성 높음, N5 학습자도 読む을 안다.
- **고른다면 손볼 것**: 표기를 `Yomuko`(k 소문자)로 통일해 "Ko"가 이름 끝 접미사처럼 두드러지는 걸 줄이고, 부제에서 "한국어 화자용"을 분명히 한다. 혼성 어감을 바꾸고 싶으면 `Yomuda`(読む+다, 충돌 0)가 대안이다.
- **남는 약점**: App Store의 Yomu-/Yomi- 군(§5.2) 사이에서 기억되기 어렵고, 일본어 화자에게 여성 이름처럼 들린다.

## 7. 이름을 바꿀 때의 영향 범위 (참고, 이번 작업에서는 손대지 않음)

`yomuko` 문자열이 든 파일 148개(node_modules·빌드 산출물 제외): apps/extension 68, services/worker 38, apps/web 9, apps/ios 9, apps/macos 7, packages/contracts 4, 문서 4, 루트 package.json·pnpm-lock. 바꿔야 하는 것과 그대로 둬도 되는 것을 나누면:

- **바꿔야 함(사용자에게 보임)**: 확장 manifest `name`·`action.default_title`, iOS·macOS Xcode 프로젝트 표시 이름·번들 ID(업로드 전), App Store 메타데이터, 온보딩 문구, `yomuko://` URL 스킴(L7 스냅샷 모드) → `deotmal://`.
- **그대로 둬도 됨(내부)**: `@yomuko/*` 패키지 이름, DB 이름, 저장소 디렉터리. 바꾸면 깔끔하지만 사용자 가치는 없다.

## 8. 출처

모두 2026-10-17 접근.

- iTunes Search API — https://performance-partners.apple.com/search-api (호출 예: `https://itunes.apple.com/search?term=%EB%8D%A7%EB%A7%90&country=kr&entity=software`)
- Chrome Web Store 검색 — https://chromewebstore.google.com/search/deotmal · /saegim · /tadoku · /yomuko
- Google Play 검색 — https://play.google.com/store/search?q=%EB%8D%A7%EB%A7%90&c=apps&hl=ko
- RDAP — https://rdap.org/domain/deotmal.app (및 saegim/tadoku/yomuko의 .app·.dev)
- 우리말샘 '덧말' — https://opendict.korean.go.kr/search/searchResult?query=%EB%8D%A7%EB%A7%90
- 표준국어대사전 '덧말' 0건 — https://stdict.korean.go.kr/search/searchResult.do?pageSize=10&searchKeyword=%EB%8D%A7%EB%A7%90
- LibreOffice 한국어 도움말(덧말 문자) — https://help.libreoffice.org/latest/ko/text/shared/01/05060000.html
- Tadoku 콘테스트 — https://tadoku.app · NPO多言語多読 — https://tadoku.org/
- Tadoku: Learn to Read Japanese — https://apps.apple.com/kr/app/tadoku-learn-to-read-japanese/id6754002097
- Saegim(James Park) — https://apps.apple.com/us/app/saegim/id6814287133
- Hanon Pro — https://apps.apple.com/ca/app/hanon-pro/id6473125727
- Yomu Yomu — https://apps.apple.com/us/app/yomu-yomu-read-learn-japanese/id1636640840 · Yomoyo — https://apps.apple.com/app/id6744860737 · Yomiwa — https://apps.apple.com/app/id670931120 · Yomikiri — https://apps.apple.com/app/id6479743831 · Yomitan — https://github.com/yomidevs/yomitan
