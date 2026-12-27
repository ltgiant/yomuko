# 2단계 이름 지형과 금지 어근 (YomuKo, 2라운드)

> 작성: 2026-10-18 15:32 KST · 스킬: app-naming-and-icon 2단계(references/naming.md §2) · 짝 문서: [name-brief.md](name-brief.md)
> 게이트: 스토어마다 경쟁 이름 25개 이상(KR 35, US 37, JP 33, CWS 54) ✓ · 금지 어근 목록 작성 ✓
> 이것은 스토어 데이터에서 센 것이다. 상표 검토(G1), 발음·회상 같은 사람 테스트는 **not run**.

## 1. 방법

**App Store (iTunes Search API, `store-search.py search`)**
- 2026-10-18 15:22~15:25 KST, `--entity software,macSoftware --limit 25 --cache WORK/store-cache`, 스토어별 한 번씩 실행(쿼리 간격 5초, 403 없음).
  - kr: 일본어 읽기 · 일본어 사전 · 후리가나 · 한자 읽기 · Japanese reader
  - us: Japanese reader · Japanese dictionary · furigana · Japanese Safari extension · kanji
  - jp: ふりがな · 漢字 読み方 · 日本語 辞書 · Japanese reader · Japanese dictionary
- 재사용(72시간 이내): kr software "일본어 사전"·"후리가나"(2026-10-18 15:06, verify2 캐시), "yomu" kr/us/jp(2026-10-17 17:33 조사 데이터를 복사한 것), "YomuKo" kr/us/jp(2026-10-18 13:58), "요무코" kr(2026-10-18 15:06).
- **캐시는 같은 시각에 돈 아이콘 진열대 단계와 공유된다.** 어근 집계(§4)는 그 단계의 쿼리(辞書, 韓国語 辞書, ルビ 振り, 漢字 辞書, 韓国語 学習, 일본어, 일본어 단어장, 일본어 독해, 외국어 학습, popup dictionary, safari dictionary extension, translate safari extension 등)까지 포함한 캐시 전체(쿼리 52개, 고유 앱 573개)로 셌다. 스토어별 목록(§3)은 위 15개 쿼리 결과만 쓴다.
- 결과: 고유 앱 kr 158, us 168, jp 174. 일본어 읽기·사전·학습과 관련된 것만 남기면(국어 퀴즈·성경·다른 외국어·NFC 리더 제외) kr 95, us 109, jp 85(`raw/titles.txt`). 원자료: `raw/search-{kr,us,jp}.txt`, `raw/landscape-all.tsv`, `raw/roots.txt`.
- 이전 조사 재사용: `research/benchmark.md`(2026-10-17, 아이콘 71개, CWS 사용자 수, 매출 선두).

**Chrome Web Store**
- 내장 브라우저(Claude_Browser)는 CWS를 열지 못했다("the Chrome Web Store only works in a full browser"). 그래서 `chromewebstore.google.com/search/<검색어>` 페이지를 WebFetch로 읽었다(첫 페이지 10개씩, 2026-10-18). 검색어: japanese dictionary, japanese reader, furigana, japanese popup dictionary, japanese learning, yomi, yomu, yomuko, 일본어 사전, 일본어 읽기, 후리가나. 보충: WebSearch `site:chromewebstore.google.com` 3회(Rikaitan 등).
- 한계: 평점만 보이고 사용자 수는 대부분 안 보인다. 사용자 수는 benchmark.md(2026-10-17)의 값만 인용한다.

**분류 표기**: D 기술적(descriptive) · J 일본어 단어·일본어 어근 조어(한글로 옮긴 것 포함) · K 한국어 어근 · S 한·일 공통 한자어 · E 영어 단어·구 · I 만든 말(invented) · (추정) 뜻을 확인하지 못한 분류.

## 2. 인접 시장 매출 선두 (benchmark.md, 2026-10-17)

| 앱 | 이름 유형 | 메모 |
|---|---|---|
| 말해보카 | K 말장난(말해 봐 + voca) | 한국 교육 앱 매출 1위(Sensor Tower 2024-05). 해외판 이름은 Epop |
| 스픽 (Speak) | E 동사 | 매출 2위 |
| 산타 | E/K | 토익 |
| 케이크 (Cake) | E 단어 | 영어 |
| 링글 (Ringle) | I | 영어 |
| 파파고 | I(에스페란토 앵무새) | 번역 |
| Duolingo | I(duo + lingo) | 세계 1위 |

관찰: 한국 시장 선두는 짧고 발음이 쉬운 **실제 단어나 한국어 말장난**이고, 기술적 이름은 없다.

## 3. Helvetica 목록 (같은 글꼴, 로고 없이)

### 3.1 KR 스토어 (35)

| # | 브랜드 토큰 | 스토어 제목 | 장르 | 평가 수 | 유형 | 어근 |
|---|---|---|---|---|---|---|
| 1 | 요미네코 | 요미네코: 일본어 뉴스 읽기 듣기 | Education | 3 | J | yomi + neko |
| 2 | 틱재팬 | 틱재팬 - 일본어 AI 번역기, 원서 읽기 | Reference | 72 | E | japan |
| 3 | 이로이로 | 이로이로 일본어 공부 JLPT 단어장: 한자도 한 번에 | Education | 935 | J | iroiro |
| 4 | 헤이재팬 | 일본어 공부 - 헤이재팬 (HeyJapan) | Education | 947 | E | japan |
| 5 | MARU일본어 | MARU일본어 첫걸음 | Education | 4512 | J | maru |
| 6 | nemo | nemo 일본어 | Education | 7791 | I | nemo |
| 7 | 일본어 공부 | 일본어 공부: 히라가나, 가타가나, 한자, 카나 | Education | 11411 | D | 일본어 |
| 8 | JLPT Plus | JLPT Plus: 일본어 단어 공부 | Education | 948 | D | jlpt |
| 9 | 한 칸 | 한 칸: JLPT 한자 읽기와 표기 | Education | 1 | K (한/漢 + 칸/カン 말장난, 추정) | 칸 |
| 10 | 청독 AI | 청독 AI: 일본어 리더 (US: Seidoku AI) | Education | 1 | S (한·일 이중 읽기 한자어, 추정) | 독/読 |
| 11 | 오보에루JLPT | 오보에루JLPT | Education | 3 | J (覚える) | oboeru |
| 12 | 마나나 | 마나나 일본어 | Education | 14 | I (추정) | manana |
| 13 | JLPT 종각 | JLPT 종각 - 일본어 | Education | 41 | K (지명) + D | 종각 |
| 14 | 에미 일어 | 에미 일어 | Education | 2 | I | emi |
| 15 | Mazii | 일본어 사전 - 단어·한자·JLPT Mazii | Reference | 37 | I | mazii |
| 16 | Yomiwa | Yomiwa - 일본어 사전 | Reference | 66 | J | yomi |
| 17 | Yomi Browser | Yomi Browser - 후리가나를 붙이는 브라우저 | Productivity | 13 | J + E | yomi |
| 18 | dateyomi | dateyomi : 일본어 날짜 무의식 암기 위젯&알림 | Education | 31 | I (date + 読み) | yomi |
| 19 | Kanapow | Kanapow: 일본어 읽기 | Education | 0 | I | kana |
| 20 | 후리가나 확장 | 후리가나 확장 | Reference | 6 | D | furi |
| 21 | Simple Furigana | Simple Furigana | Utilities | 74 | D | furi |
| 22 | Todaii | Todaii Easy Japanese: 일본어 공부 | Education | 1496 | I | todai |
| 23 | 한자 카메라 | 한자 카메라 - 일본어 읽기 검색 | Reference | 0 | D | 한자 + camera |
| 24 | Langaku | Langaku(란가쿠)-일본 만화로 배우는 일본어 | Education | 7 | I (lang + 学) | lang |
| 25 | Jishokun | Jishokun 일본어 사전 | Reference | 2 | J (辞書 + 君) | jisho, -kun |
| 26 | 일본어 한자 | 일본어 한자 - 한자공부 일본어 배우기! | Education | 113 | D | 한자 |
| 27 | 10ten | 10ten Japanese Reader | Reference | 3 | I | 10ten |
| 28 | Tadoku | Tadoku: Learn to Read Japanese | Education | 10 | J (多読) | tadoku |
| 29 | Shinobi | Shinobi: Read & Learn Japanese | Education | 15 | J (忍び) | shinobi |
| 30 | Furioke | Furioke: 가라오케로 배우는 일본어 | Education | 0 | I (furi + karaoke) | furi |
| 31 | 가나 IQ | 가나 IQ: 히라가나 & 가타카나 배우기 | Education | 19 | D | kana |
| 32 | Yuki | Yuki: NHK Easy News | Education | 1 | J + 타사 상표(NHK) | yuki |
| 33 | Oyomi | Oyomi - AI Japanese Reader | Reference | 1 | J (お読み) | yomi |
| 34 | 일본어_사전 | 일본어_사전 | Reference | 28 | D | 사전 |
| 35 | Nihongo | Nihongo - Japanese Dictionary | Reference | 16 | J (日本語) | nihongo |

유형: J 12 · I 10 · D 8 · E 2 · K 2 · S 1.

### 3.2 US 스토어 (37)

| # | 브랜드 토큰 | 스토어 제목 | 장르 | 평가 수 | 유형 | 어근 |
|---|---|---|---|---|---|---|
| 1 | 10ten | 10ten Japanese Reader | Reference | 34 | I | 10ten |
| 2 | Yomiwa | Yomiwa - Japanese Dictionary | Reference | 1145 | J | yomi |
| 3 | Japanese Browser | Japanese Browser - by Yomiwa | Productivity | 73 | D | japanese |
| 4 | Yomu Yomu | Yomu Yomu: Read&Learn Japanese | Education | 189 | J | yomu |
| 5 | Yomu | Yomu – Japanese Reader | Education | 0 | J | yomu |
| 6 | Yomi | Yomi: Japanese Reader & Manga | Education | 0 | J | yomi |
| 7 | Yomii | Yomii: Read Japanese Stories | Education | 1 | J | yomi |
| 8 | Yomoyo | Yomoyo: Japanese Reader | Education | 5 | J | yomo |
| 9 | Oyomi | Oyomi - AI Japanese Reader | Reference | 120 | J | yomi |
| 10 | Yomaru | Read & Learn Japanese - Yomaru | Education | 5 | J | yomu |
| 11 | Satori Reader | Satori Reader | Education | 218 | J (悟り) | satori, reader |
| 12 | Shinobi | Shinobi: Read & Learn Japanese | Education | 839 | J | shinobi |
| 13 | Manabi Reader | Learn Japanese: Manabi Reader | Education | 232 | J (学び) | manabi, reader |
| 14 | Immersion Reader | Immersion Reader | Education | 27 | D | reader |
| 15 | Todaii | Todaii: Learn Japanese N5-N1 | Education | 1555 | I | todai |
| 16 | Mazii | Mazii: Japanese Dictionary | Reference | 356 | I | mazii |
| 17 | Shirabe Jisho | Shirabe Jisho | Reference | 8824 | J (調べ辞書) | jisho |
| 18 | Takoboto | Japanese Dictionary Takoboto | Education | 56 | J/I (tako) | tako |
| 19 | Nihongo | Nihongo - Japanese Dictionary | Reference | 1869 | J | nihongo |
| 20 | imiwa? | imiwa? | Reference | 261 | J (意味は?) | imi |
| 21 | MOJisho | MOJisho: Japanese Dictionary | Reference | 1439 | J (文字 + 辞書) | moji, jisho |
| 22 | Midori | Midori (Japanese Dictionary) | Reference | 214 | J (緑) | midori |
| 23 | Kotomora | Kotomora: Japanese Dictionary | Education | 9 | I (言葉?, 추정) | koto |
| 24 | Kanji Study | Kanji Study - Learn Japanese! | Education | 7238 | D | kanji |
| 25 | Kanji Lens | Kanji Lens - Japanese Scanner | Reference | 1 | D | kanji, lens |
| 26 | Simple Furigana | Simple Furigana | Utilities | 270 | D | furi |
| 27 | Furigana Extension | Furigana Extension | Reference | 11 | D | furi |
| 28 | FuriTsuke | FuriTsuke - Furigana Extension | Reference | 0 | J (振り付け 말장난) | furi |
| 29 | Furiganify! | Furiganify! | Utilities | 8 | D | furi |
| 30 | Seidoku AI | Seidoku AI: Japanese Reader | Education | 1 | S (KR 청독, 추정) | doku/読 |
| 31 | kotori | kotori - Read Japanese Novels | Book | 1 | J (小鳥) | koto |
| 32 | Mugi | Mugi - Japanese Immersion | Education | 2 | J (麦) | mugi |
| 33 | Safarikai | Safarikai (Mac) | Utilities | 0 | I (Safari + 理解, Apple 상표 포함) | rikai |
| 34 | Japanese!! | Japanese!! Learn Kana & Kanji | Education | 22468 | D | japanese |
| 35 | renshuu | renshuu - Japanese learning | Education | 1435 | J (練習) | renshuu |
| 36 | Bunpo | Bunpo: Language Learning | Education | 18121 | J (文法) | bunpo |
| 37 | DaKanji | DaKanji (Mac) | Education | 15 | I | kanji |

유형: J 22 · D 8 · I 6 · S 1.

### 3.3 JP 스토어 (33)

| # | 브랜드 토큰 | 스토어 제목 | 장르 | 평가 수 | 유형 | 어근 |
|---|---|---|---|---|---|---|
| 1 | ふりがな | ふりがな (Simple Furigana) | Utilities | 4436 | D | furi |
| 2 | ふりがな拡張 | ふりがな拡張 | Reference | 37 | D | furi |
| 3 | ふりがなカメラ | ふりがなカメラ ～ 漢字読み方アプリ | Utilities | 57 | D | furi, camera |
| 4 | ふりがなAI | ふりがなAI：画像やカメラから文章を解析して読み方付きで表示 | Education | 16 | D | furi |
| 5 | Furigana Lens | Furigana Lens / 便利ふりがなレンズ | Education | 2 | D | furi, lens |
| 6 | FuriTsuke | FuriTsuke - Furigana Extension | Reference | 0 | J | furi |
| 7 | 読めるくん | 読めるくん｜漢字ふりがなOCR | Utilities | 1 | J (読める + くん) | 読, -kun |
| 8 | Yomi Browser | Yomi Browser - 漢字にふりがなをつけるブラウザ | Productivity | 107 | J | yomi |
| 9 | Yomiwa | Yomiwa JP Dictionary（多言語辞書） | Reference | 2326 | J | yomi |
| 10 | Oyomi | Oyomi - AI Japanese Reader | Reference | 111 | J | yomi |
| 11 | Yomu Yomu | Yomu Yomu: Read&Learn Japanese | Education | 43 | J | yomu |
| 12 | Yomii | Yomii: Read Japanese Stories | Education | 1 | J | yomi |
| 13 | Yomoyo | Yomoyo: Japanese Reader | Education | 0 | J | yomo |
| 14 | Yomaru | Read & Learn Japanese - Yomaru | Education | 9 | J | yomu |
| 15 | 10ten | 10ten Japanese Reader | Reference | 16 | I | 10ten |
| 16 | Satori Reader | Satori Reader | Education | 34 | J | satori |
| 17 | Shinobi | Shinobi: Read & Learn Japanese | Education | 2604 | J | shinobi |
| 18 | Tadoku | Tadoku: Learn to Read Japanese | Education | 282 | J | tadoku |
| 19 | Todaii | Todaii: Learn Japanese 日本語 | Education | 4795 | I | todai |
| 20 | Mazii | Mazii - 日本語辞書、語彙・文法検索、AI翻訳 | Reference | 8185 | I | mazii |
| 21 | MOJi辞書 | MOJi辞書: 日语专业学习词典 | Reference | 16156 | J | moji |
| 22 | 白檜辞書 | 白檜辞書 (Shirabe Jisho) | Reference | 10768 | J | jisho |
| 23 | Takoboto | Japanese Dictionary Takoboto | Education | 206 | J/I | tako |
| 24 | Nihongo | Nihongo - Japanese Dictionary | Reference | 2392 | J | nihongo |
| 25 | imiwa? | imiwa? | Reference | 327 | J | imi |
| 26 | 優しい日本語 | 優しい日本語 - Read & AI Talk | Education | 732 | D | nihongo |
| 27 | Manabi Reader | Learn Japanese: Manabi Reader | Education | 107 | J | manabi |
| 28 | Immersion Reader | Immersion Reader | Education | 9 | D | reader |
| 29 | るびポン | るびポン (Mac) | Utilities | 0 | J (ルビ + ポン) | ruby |
| 30 | Sensei | Sensei: Learn Japanese JLPT | Education | 266 | J (先生) | sensei |
| 31 | Moji | Moji: 漢字学習・日本語学習・JLPT | Education | 4 | J (文字) | moji |
| 32 | 漢字カメラ | 漢字カメラ - かざして読み方検索 | Reference | 31 | D | kanji, camera |
| 33 | コトリ | コトリ - モダン青空文庫リーダー | Book | 53 | J | koto |

유형: J 22 · D 8 · I 3.

### 3.4 Chrome Web Store (54, 2026-10-18)

| 검색어 | 결과(순서대로, 평점) |
|---|---|
| japanese dictionary | Japanese Dictionary JP (5.0) · Mazii: Japanese Dictionary & Translate (3.8) · rikaikun (4.6) · RubyDict: Japanese Dictionary · Naruhodo — Furigana & Japanese Dictionary for Reading (4.8) · Tomoshi Japanese Dictionary - Popup Lookup · KanjiDraw — Japanese dictionary & vocabulary · Kanji Highlighter - Japanese Dictionary & Pitch Accent (5.0) · Japanese dictionary Lookup · 10ten Japanese Reader (Rikaichamp) (4.6) |
| japanese reader | 10ten Japanese Reader (Rikaichamp) · Mooon: Japanese Webpage & Subtitle Reading Assistant (5.0) · rikaikun · Naruhodo · Shiritai — Furigana Reader for Japanese (4.8) · Japanese Reader · Iyaku Japanese Reader (5.0) · Kō — Japanese Reading Companion · Konnichiwapp Reader — Japanese Reading & Furigana (5.0) · YOMI — Japanese Reader |
| japanese popup dictionary | **Yomitan Popup Dictionary (4.7)** · rikaikun · Tomoshi · 10ten · KanjiDraw · Lingaku: Learn Japanese & Chinese with Videos & Web Browsing (5.0) · **Okpyeon: Korean Hanja Popup Dictionary (5.0)** · immit: Japanese Dictionary + Flashcards · WhichKanji - Japanese Text Capture (5.0) · ManabiDojo - Learn Japanese on the Web (4.4) |
| furigana | Furigana Maker (4.6) · Auto Furigana (4.5) · Furiganator (4.4) · Furigana (3.8) · Japanese Furigana Extension (3.5) · Furigana Reader (4.0) · Furigana Tsukeru (4.8) · Yomikata Furigana (5.0) · Yomikata - Furigana for Japanese · Furigana Toggle (3.9) |
| japanese learning | Iago - Learn Japanese through TV (4.5) · ManabiDojo - Learn Japanese with Anime (4.7) · Mazii · HayaiLearn (3.9) · ManabiDojo - on the Web · LangBuddy AI - Japanese (5.0) · NHK Easy Study Mode for Japanese learning (5.0, 타사 상표) · 無理App - Japanese Learning Extension (5.0) · Japanese System (5.0) · Mimora — Japanese Learning Layer (5.0) |
| 일본어 사전 (ko) | Mazii: 일본어 사전 & 번역 · RubyDict: 일본어 사전 · Kotatsu - 일본어 단어 사전 · 일본어 드래그 번역 · Cool Tooltip Dictionary 14 (4.7) · 일본어학습 번역도우미 (5.0) · **옥편: 한자 팝업 사전 (5.0)** · Saladict - 팝업 사전과 페이지 번역기 (4.2) · NihonGo! - 넷플릭스 일본어 자막 (5.0) · 영어 사전 |
| 일본어 읽기 (ko) | 일본어 발음/번역/입력기 · NihonGo! · 일본어 AI 발음 트레이너 · 일본어 이미지 번역기 (3.5) · 넷플릭스 유튜브 일본어 자막 - 후리가나 · 이중 자막 · 쉐도잉 \| 틱재팬 (3.0) · **일본어 후리가나 + 한글 (Furigana & Hangul) (5.0)** · 일본어 드래그 번역 · 만화 번역기 (4.7) · 옥편: 한자 팝업 사전 · 만화 번역기 - IsManga (3.3) |
| 후리가나 (ko) | 일본어 후리가나 + 한글 · 틱재팬 · 후리가나 리더 · 후리가나 메이커 (5.0) · Utau - YouTube로 언어 배우기 (4.8) · Furigana Reader · 일본어 AI 발음 트레이너 · NihonGo! · 드래그 단어장 (5.0) · Jeditor |
| yomi | YOMI — Japanese Reader · Yomi – Read Aloud · Yomi — Latest in Tech on Every New Tab · Yomi · Daf Yomi Navigator · (그 외 무관) |
| yomu | Yomu - Web Translator · Yomu Vision ×2 · **YOMU: 유튜브 뮤직에서 일본어 가사 번역과 한글 발음 (5.0)** · atode yomu client · **よむ (5.0)** · Yomu New Tab (5.0) · (그 외 무관) |
| yomuko | 결과 없음 |
| 보충(WebSearch) | Rikaitan Popup Dictionary · Jisho Sidebar · BokuraJisho · Japanese IO · Furigana Maker · Furiganator · Toktogi(한영) · Language Reactor · Immersive Translate (benchmark.md: 사용자 Yomitan 20만, 10ten 3만, rikaikun 20만, Language Reactor 200만, Immersive Translate 300만, 2026-10-17) |

한국어 화자용으로 가장 가까운 CWS 확장 두 개(이름이 아니라 기능이 가까움):
- **옥편: 한자 팝업 사전** (enjmfjcemaiabocebnfokcmglfmnfjhl): "한자·한자(간체)·일본어 한자를 드래그하면 한국어 음훈과 뜻" — 글자 단위, Chrome.
- **일본어 후리가나 + 한글** (lbckmpkmlmeipmggfmlfbhdlhhfmkajm): "한자 위에 가타카나 후리가나와 한글 발음", 오프라인 — 발음이지 한자음·뜻은 아님, Chrome.

### 3.5 Mac App Store에서 따로 보인 것

macSoftware 결과에는 맥 전용 후리가나·루비 무리가 있다: Furigator: Kanji Reader, RubyEyes, Yomikata Furigana, るびポン, Kanji Furigana - 漢字ふりがな, Safarikai, Furiganify!, FuriTsuke, ふりがな拡張, Oyomi, 10ten, Manabi Reader, JPWeb - 日语网站浏览助手.

## 4. 어근 집계와 금지 어근

규칙: 같은 범주(장르 Education·Reference·Utilities·Productivity의 일본어 관련 앱 + CWS 같은 용도 확장) **3곳 이상이 쓰는 어근은 금지**(G2). 2곳은 "주의". 집계: 캐시 전체(573개 앱) + CWS 표(§3.4). 앱 수는 같은 앱의 스토어별 중복을 뺀 값.

### 4.1 금지 어근 (브랜드 토큰에 쓰지 않는다. 부제·설명어에는 써도 된다)

| # | 어근(모든 표기) | App Store 같은 범주 | CWS | 예 |
|---|---|---|---|---|
| 1 | **yomi / yomu / yomo / oyomi / よむ / よみ / ヨム / 요미 / 요무 / 読(む)** | 32 (브랜드 토큰만 약 18) | 7 | Yomiwa, Yomi Browser, Yomu Yomu, Yomu – Japanese Reader, Yomu: Japanese Dictionary, YomuJP, YomuNews, Yomi: Japanese Reader & Manga, Yomii, Yomoyo, Oyomi, Yomaru, dateyomi, katayomi, 요미네코, Yomikata Furigana, 読めるくん; CWS Yomitan, YOMI, Yomikata ×2, よむ, Yomu - Web Translator, YOMU(유튜브 뮤직); benchmark: Yomikiri, Firefox よむ. **현직 YomuKo가 여기 걸린다** |
| 2 | **furi / furigana / ふりがな / フリガナ / 후리** | 28 | 12 | Simple Furigana, ふりがな拡張, FuriTsuke, Furiganify!, Furigana Lens, Furigator, FuriRead, Furioke; CWS Furigana Maker, Furiganator … |
| 3 | **ruby / rubi / ルビ / るび / 루비** | 6 | 1 | Japanese Ruby, るびポン, RubyEyes, ルビ振りカメラ, RubiMask, ウェブページにふりがなを追加 - ルビを追加; CWS RubyDict |
| 4 | **kanji / 漢字 / 한자** | 73 | 4 | Kanji Study, Kanji Lens, DaKanji, KanjiN, 한자 카메라; CWS Kanji Highlighter, KanjiDraw, WhichKanji |
| 5 | **kana / かな / カナ / 가나** | 14 | 0 | Kanapow, 가나 IQ, Kana Pal, Hourly Kana, かんじかな |
| 6 | **jisho / 辞書 / 辞典 / 사전 / dict(ionary)** | 109 | 6+ | Shirabe Jisho, MOJisho, Jishokun, Pocket Jisho; CWS RubyDict, Saladict, BokuraJisho |
| 7 | **nihongo / 日本語 / 일본어 / japanese / japan / 재팬 / 니혼고** | 135 + japan 4 | 다수 | Nihongo, Nihongo Ride, 틱재팬, 헤이재팬, Potto Japan; CWS NihonGo! |
| 8 | **read / reader / 리더 / 읽기 / リーダー** | 30 | 다수 | Satori Reader, Manabi Reader, Immersion Reader, ReadFurigana, FuriRead, Readle |
| 9 | **lens / cam / camera / カメラ / 카메라** | 10 | 0 | Furigana Lens, Kanji Lens, Furigana Cam, 漢字カメラ, 한자 카메라 |
| 10 | **jlpt** | 23 | 1 | JLPT Plus, 오보에루JLPT, JLPT 종각 |
| 11 | **rikai / 理解** | 1 (Safarikai) | 3 | rikaikun, Rikaitan, 10ten (Rikaichamp) |
| 12 | **manabi** | 2 (같은 개발자) | 2 | Manabi Reader, Japanese Flashcards – Manabi, ManabiDojo ×2 (개발자 2곳이라 경계선, 보수적으로 금지) |
| 13 | **sensei / 센세** | 3 | 0 | Learn Japanese: Sensei, Sensei: Learn Japanese JLPT, 네코센세 : JLPT 일본어 학습 |
| 14 | **koto / kotoba / 코토바** | 2 (+ kotori, Book) | 1 | Kotomora, OpenKoto, CWS 코토바 노트(chromeboard 미러로만 확인) |
| 15 | **lingo / lingu / lang** | 3 일본어 + 범용 다수 | 2 | Langaku, Langmate, LingQ, LingoDeer, Duolingo; CWS Lingaku, LangBuddy |
| 16 | **easy / 優しい** | 4 | 0 | Easy Japanese(蔷薇 沙), Easy Japanese - Read & AI Talk(JP 제목 優しい日本語, 같은 앱), Japanese Dictionary - Easy, Todaii Easy Japanese |
| 17 | 접미사 **-kun / くん / 君** | 2 | 1 | Jishokun(JP 제목 じしょ君, 같은 앱), 読めるくん; CWS rikaikun |

### 4.2 주의 (2곳, 이웃 거리 검사에서 다시 본다)

| 어근 | 사용처 | 메모 |
|---|---|---|
| neko / 猫 / 네코 | 요미네코, 네코센세 | 아이콘 쪽에서는 고양이 마스코트가 이미 붐빔(benchmark) |
| -tan | Yomitan, Rikaitan (CWS) | 모에 의인화 접미사 |
| moji / 文字 | MOJisho(MOJi辞書), Moji: 漢字学習 | |
| tadoku / 多読 / 다독 | Tadoku, 多読Log(1라운드 기록) + tadoku.app 콘테스트 | 1라운드에서 탈락 |
| pocket | Pocket Jisho, 포켓 한자사전 | |
| -doku / 독 / 読 (한자어 끝) | 청독 AI / Seidoku AI, Tadoku | 한자어 "-독(読)"은 이미 두 곳 |
| tomoshi / 灯 (빛·등불) | Tomoshi Japanese Dictionary (CWS), Hoshi Reader(星, benchmark) | 빛 은유는 완전히 비어 있지 않다 |

### 4.3 한 번씩 쓰인 고유 이름 (같은 이름·한 글자·한 음절 차이 금지, G2 이웃 목록)

10ten, Mazii, Todaii, Takoboto, Satori, Shinobi, Shirabe, Midori, Mugi, imiwa, renshuu, Bunpo, Kotomora, Kaku, Origa, Tsugi, Hanamaru, Naruhodo, Shiritai, Tomoshi, Iyaku, Kō, Konnichiwapp, Mooon, Mimora, immit, Iago, HayaiLearn, Utau, Kotatsu, Saladict, Okpyeon/옥편, 요미네코, 틱재팬, 이로이로, 헤이재팬, 한 칸, 청독, 오보에루, 마나나, 종각, 에미, nemo, MARU, Yuki, Ember(Mac, Read & Learn Languages), Readle.

### 4.4 현직 이름 YomuKo의 지형 결과 (같은 기준 적용)

- 정확 일치: kr "YomuKo" 0, jp 0, kr "요무코" 0, us 15건 모두 무관한 퍼지 결과(게임·Japanese Browser by Yomiwa 등). CWS "yomuko" 결과 없음(2026-10-18).
- 어근 yomu는 §4.1 #1 금지 어근(App Store 같은 범주 약 18개 브랜드 + CWS 7개). 규칙대로면 **G2 실패**다. JP 스토어의 Yomu-co(ヨムコ, Business, 2026-07-14)는 같은 소리·다른 범주(worked example, 이번에 다시 조회하지 않음).
- 처리 제안: 사용자가 한 번 고른 이름이므로 조용히 빼지 않고, 3단계 shortlist에 **비교 기준 행**으로 넣어 G2 실패와 근거를 그대로 보여 준다(name-brief.md Q3).

## 5. 붐비는 이름 영역과 열린 이름 영역

### 5.1 붐빔 (crowded)

1. **일본어 동사 '읽다'(読む/読み) 어근** — yomi/yomu/yomo/oyomi/よむ. 범주에서 가장 붐빈다(App Store 18 + CWS 7, 2026년 출시만 여럿).
2. **후리가나·루비라는 기능 이름** — furigana/ふりがな/ruby/るび, 거의 모두 기술적 이름.
3. **"Japanese + Dictionary/Reader/Kanji" 기술적 제목** — 세 목록 105개 중 D가 24(23%), 디스크립터로는 거의 전부.
4. **일본어 보통명사를 그대로 브랜드로** — Satori, Shinobi, Tadoku, Manabi, Midori, Mugi, kotori, renshuu, Bunpo, Nihongo, Sensei, Shirabe. 세 App Store 목록의 J 유형 56/105(53%), CWS도 비슷.
5. **의인화 접미사** — -kun(Jishokun, じしょ君, 読めるくん, rikaikun), -tan(Yomitan, Rikaitan).
6. **카메라·렌즈·OCR 이름** — Lens, Cam, カメラ, Vision, Snap.
7. **시험 이름** — JLPT(특히 KR), N5-N1.
8. **언어 범용 어근** — lingo/lang/koto, Easy.
9. **한국 앱의 영어 'Japan' 차용** — 틱재팬, 헤이재팬.
10. 판촉어 "AI" — 청독 AI, Furigana AI, Oyomi - AI, Seidoku AI, LangBuddy AI (name-brief 금지어).

### 5.2 열림 (open, 의미가 먼저고 비어 있음은 그다음)

1. **한국어 고유어를 암시적·임의적으로 쓴 이름** — 세 App Store 목록 105개 중 K는 2(한 칸, 종각)뿐이고, 웹 읽기·단어 조회 도구는 하나도 없다. 한국 시장 매출 선두(말해보카·스픽·케이크)는 짧은 실제 단어·말장난이다.
2. **한자음(한국 한자음)이라는 다리** — 이름에 한자음·음(音)·음훈을 쓴 앱은 App Store 0, CWS는 옥편 하나(이름이 아니라 기능). 제품의 유일함(name-brief §2)과 바로 이어진다.
3. **한·일 이중 읽기 한자어** — 한 단어가 한국어 음과 일본어 음으로 둘 다 읽히는 이름. 청독 AI/Seidoku AI(2026-07-01, 평가 1) 하나만 있다. 거의 비어 있지만 "-독/-doku" 끝은 피한다.
4. **실제 영어 단어를 임의적으로** — Ember(Mac), Readle, Saladict, Iago 정도. 단 "Reader/Lens/Easy"류는 금지.
5. **읽은 뒤의 경험·은유 영역** — 빛·등불(Tomoshi, Hoshi가 있어 일부 사용), 길·다리·창·문·열쇠·이웃·곁(목록에서 보지 못함, 3단계에서 확인).
6. **세 표기(한글·라틴·가타카나)에서 모두 자연스러운 가벼운 조어** — 2~3음절, 열린 끝음절, yomi/furi/kana/kanji 어근을 쓰지 않는 것.

## 6. `--genres` 인자

```
--genres Education,Reference,Utilities,Productivity
```

근거(직접 경쟁의 주 장르): Reference — 10ten Japanese Reader, Yomiwa, Mazii, Oyomi, ふりがな拡張(Furigana Extension), FuriTsuke, Shirabe Jisho, Nihongo; Education — Yomu Yomu, Yomu, Yomi, Satori Reader, Shinobi, Takoboto, Tadoku, 요미네코; Utilities — Simple Furigana, Furiganify!, Safarikai, ふりがなカメラ; Productivity — Japanese Browser by Yomiwa(Yomi Browser), Furigana Reader. Book(kotori, Bunko, 名作小説)은 넣지 않았다: 넣으면 만화·전자책 뷰어가 섞인다. Utilities·Productivity는 Safari 확장 일반(다크 모드 등)도 섞이므로 `names` 결과의 examples를 읽어야 한다.

## 7. 스토어 제목 패턴

| 스토어 | 관련 앱 | "브랜드 + 구분자(: - – — \| · ( ) + 설명어" | 평가 100+ 중 | 브랜드 토큰 중앙값 길이 |
|---|---|---|---|---|
| KR | 95 | 63 (66%) | 10/13 (77%) | 8자 |
| US | 109 | 60 (55%) | 21/35 (60%) | 11자(구분자 없는 기술적 제목이 길이를 늘림) |
| JP | 85 | 41 (48%) | 15/24 (63%) | 8자 |

(집계: `raw/titles.txt`. 이 샘플에서의 값이며 샘플에 따라 달라진다. naming.md §2의 2026-10-17 집계 43~74%와 같은 범위.)

관찰:
- KR은 "브랜드: 일본어 ○○ ○○"(요미네코: 일본어 뉴스 읽기 듣기)와 "일본어 ○○ - 브랜드"(일본어 공부 - 헤이재팬, 일본어 사전 - … Mazii) 두 형이 섞인다. 라틴 브랜드도 설명어는 한글로 쓴다.
- US/JP는 "Brand: Japanese Reader" / "Brand - Japanese Dictionary" / "Brand: Read & Learn Japanese"가 주류다. **"Japanese Reader" 설명어만 7개 제목이 같이 쓴다**(10ten, Yomu, Yomi, Yomoyo, Oyomi, Seidoku AI, Japanese Reader JP). 설명어로 남과 구별되려면 한국어 화자·한자음이라는 각도가 설명어나 부제에 들어가야 한다.
- JP 스토어 일본어 원어민용 제목은 기능 설명형(ふりがな拡張, 漢字カメラ)이 많다.
- 4단계 목업 출발점(각 30자 이내, 글자 수는 그때 센다): KR "브랜드: 일본어 웹 읽기·한자음", US/JP "Brand – Japanese Reader"류 + 부제에 Korean 각도, Chrome `name` "Brand – Japanese reader for Korean speakers"류(75자 이내), 홈 화면 라벨·`short_name`은 브랜드만.
- 타사 상표가 든 제목 사례: Yuki: NHK Easy News, NHK Easy Study Mode(CWS), Safarikai(Safari 포함) — 따라 하지 않는다.

## 8. 다음 단계로 넘기는 것

- 3단계 생성은 §5.2 열린 영역에서 시작하고, §4.1 금지 어근을 Tier 1 로컬 필터로 쓴다.
- G2 검사: `store-search.py names --csv WORK/shortlist.csv --country kr,us,jp --entity software,macSoftware --genres Education,Reference,Utilities,Productivity --cache WORK/store-cache`.
- CWS는 상위 10개 이름만 `chromewebstore.google.com/search/<이름>`으로 보고(WebFetch로 읽힘), 나머지는 URL만 넘긴다.
- 사람 테스트(발음·받아쓰기·회상·원어민 점검)와 상표(KIPRIS·J-PlatPat·USPTO)는 **not run**.

## 9. 3라운드 갱신 (2026-10-25)

- `store-search.py search "일본어 사전" "일본어 읽기" "Japanese reader" "furigana" "日本語 読み" --country kr,us,jp --entity software,macSoftware` (2026-10-25 16:2x KST, 고유 앱 277개, `landscape-raw.txt`).
- 2라운드 목록에 없던 같은 범주 이름(G2 이웃 목록에 추가): Niho(진짜 일본어 읽기, 2026-09-22), Moraro(2026-10-12), Leafy リーフィ(2026-10-02), Nolege(2026-09-21), legato_read, Sumiyomi(어근 yomi, 금지 어근 #1에 하나 더), MaruReader(maru), Kaizen: Furigana & Voice, 잇쇼니 일본어, aeiouJP, Bubblegum, DOKKAI, 書堂, 코타츠 Kotatsu, Furigana Reader·Furigana Notepad·Furigator(어근 furi에 더해짐).
- 금지 어근 목록(§4.1)은 바뀌지 않는다. yomi·furi는 더 붐볐다.
