# 4단계 이름 점수 (3라운드, 2026-10-25)

> 스킬: app-naming-and-icon 4단계(naming.md §6~§8, evaluation.md A·B). 짝 문서: [screening.md](screening.md), [name-decision.md](name-decision.md), [model-critic-names.md](model-critic-names.md)
> 사람 열(발음·받아쓰기·연상·회상·신뢰, 50점)은 모두 **not run**이다. 아래는 에이전트 몫 55점이고, 측정값이 아니라 근거를 붙인 판단이다.

## 1. 에이전트 루브릭 (G2·G5를 통과했거나 판정 대기인 이름)

계산: `tools/score_r3.py` → `raw/scores-r3.tsv`. 가중치 차별성 3, 법적 유형 3, 이미지 2, 확장 1, 검색 1, 표면 0.5, 도메인 0.5.

| 이름 | 차별성 | 법적 | 이미지 | 확장 | 검색 | 표면 | 도메인 | 합계 | 근거 메모 |
|---|---|---|---|---|---|---|---|---|---|
| 개울 / Gaeul | 5 | 5 | 4 | 5 | 0 | 5 | 4 | 47.5 | Yahoo! JAPAN 1페이지 전부 IVE 가을(ガウル). 라틴 Gaeul = 가을 철자 |
| 징검 / Jinggeom | 5 | 4 | 5 | 5 | 0 | 5 | 4 | 46.5 | Yahoo! JAPAN이 "Jinbeom"으로 바꿔 검색(2026-10-25 브라우저 확인). .com·.app no record, .kr 2026-10-11 등록 |
| 여울 / Yeoul | 5 | 5 | 3 | 5 | 1 | 5 | 1 | 45 | .com·.app·.kr 등록(.app 2026-05). 한글 같은 이름 앱 1(Lifestyle, 2라운드) |
| **까치 / Kkachi** | **3** | 5 | 5 | 5 | 1 | 5 | 3 | **44** | 스토어 0건. 다만 **kkachi.net "Kkachi — Korean Vocabulary"**(한글·영어·한자 단어 카드 웹, 도메인 2026-06-11 등록)가 같은 이름의 어학 도구라 차별성 3. Yahoo! JAPAN 1페이지: kkachi.net, NIKE "Kkachi" 운동화, 유튜브 가족 채널. 도메인: .com·.app·.kr·.dev 등록, 까치.app·까치.kr·kkachiapp.com·getkkachi.com no record |
| 나들 / Nadeul | 5 | 4 | 3 | 5 | 1 | 5 | 3 | 43 | 잘린 말(나들이·나들목) |
| **호롱 / Horong** | 4 | 4 | 4 | 5 | 1 | 5 | 4 | **42.5** | 스토어 0건, CWS 0건. 빛 은유는 Tomoshi(灯)가 있어 차별성 4. Yahoo! JAPAN: 한지 조명 브랜드 HORONG(hanjilamp.com), 라그나로크 몬스터, 온글잎 "호롱포롱체" 폰트. .app no record, 호롱 IDN(.com·.app·.kr) no record(2라운드) |
| 피카 / Pica | 4 | 5 | 4 | 5 | 0 | 5 | 0 | 42.5 | 아래 §2에서 탈락 |
| 다람 / Daram | 4 | 5 | 3 | 5 | 1 | 5 | 2 | 42.5 | 비평: "다람쥐 쳇바퀴" 관용구가 학습 앱에 나쁨. DaramSack(Productivity) 포함 1 |
| 너머 / Neomeo | 5 | 4 | 3 | 5 | 1 | 5 | 0 | 41.5 | 비평: 경쟁 nemo와 라틴·가타카나가 가깝다 |
| 맑음 / Malgeum | 5 | 4 | 3 | 5 | 1 | 5 | 0 | 41.5 | 날씨 앱과 검색 겹침 |
| 음길 / Eumgil | 5 | 4 | 2 | 5 | 1 | 5 | 4 | 41.5 | 뜻이 잡히지 않는 조어 |
| 온음 / Oneum | 5 | 4 | 2 | 5 | 1 | 5 | 3 | 41 | 음악 용어로 먼저 읽힘 |
| 트임 / Teuim | 5 | 4 | 2 | 5 | 1 | 5 | 3 | 41 | 성형(앞트임) 검색 |
| 온미 / Onmi | 5 | 5 | 1 | 5 | 1 | 5 | 0 | 40.5 | Omni 오타처럼 보임 |
| 글눈 / Geulnun | 5 | 3 | 3 | 5 | 0 | 5 | 5 | 40 | 발음 [글룬], 라틴 읽기 불가 |
| 온빛 / Onbit | 5 | 4 | 2 | 5 | 1 | 5 | 1 | 40 | 온비드·업비트로 들림 |
| 토비 / Tobi | 4 | 4 | 3 | 5 | 1 | 5 | 0 | 38.5 | "Tobi application"(Education) 포함 |
| 오눔 / Onum | 4 | 5 | 1 | 5 | 0 | 5 | 0 | 36.5 | 아래 §2에서 탈락 |
| 음훈 / Eumhun | 5 | 1 | 1 | 3 | 0 | 5 | 5 | 28 | 일반명사(音訓), 기술적 |
| 요무코 / YomuKo (현직) | 0 | 3 | 1 | 5 | 0 | 5 | 3 | **20** | 금지 어근 yomu(G2 실패). Yahoo! JAPAN이 "YomiKo"로 교정, 1페이지는 만화 「ヤニねこ」 캐릭터 Yomuko Kaku(2026-09 팬아트·코스프레 다수). yomuko.com 타인 소유(2025-09-13) |

검색 점수는 Yahoo! JAPAN(내장 브라우저)과 미국 엔진 WebSearch로 매겼다. **Naver는 not run**(에이전트 브라우저와 WebFetch 모두 차단). 핸들도 not run.

## 2. 점수와 별개로 탈락시킨 것 (게이트·언어 플래그)

| 이름 | 이유 | 근거 |
|---|---|---|
| 포롱 / Porong | 뽀로로 원제 「뽀롱뽀롱 뽀로로」, 영화 「Porong Porong Rescue Mission」. 남의 유아 캐릭터 브랜드와 소리가 같다 | Yahoo! JAPAN 1페이지(ICONIX KIDS 영상), WebSearch, 비평 |
| 통통 / Tongtong | **G2 실패**: 「tongtong - 중국어 배우기」(Education, 2026-06-05). 뽀로로 캐릭터 「통통」, 통통 암호화 메신저 | store-search.py, Yahoo! JAPAN |
| 반가 / Banga | **G2 실패**: 「Banga - Kelime Öğreniyorum」(Education), 「Banga - išmok DI」(Education) | store-search.py |
| 사삭 / Sasak | 인도네시아 사삭어(언어 이름). 어학 범주에서 언어명과 헷갈린다(Dari를 뺀 것과 같은 규칙). Google Play에 사삭어 학습 앱 | Yahoo! JAPAN, 비평 |
| 피카 / Pica | 포켓몬(피카츄), 의학 용어 pica(이식증), 브라질 포르투갈어 비속어, 일본어 ピカドン(원폭) 연상. PICA 사진 앱 둘·PICA 리조트가 검색 차지, 도메인 넷 모두 등록 | store-search.py, Yahoo! JAPAN, 비평 |
| 오눔 / Onum | CrowdStrike가 인수한 데이터 플랫폼 Onum이 소프트웨어(9류 성격)로 검색 1페이지를 차지. 온음과 가타카나 같음 | Yahoo! JAPAN |
| Kachi (까치의 다른 라틴 표기) | **G2 실패**: 「Kachi」(Productivity, 2025-12-10) 정확 일치, 「Kachi \| 일본 가격 비교」(Shopping), 「Kachi 같이」(Travel) 등 18건 | store-search.py |

## 3. 모델 비평 (model critic, not user data)

전문: [model-critic-names.md](model-critic-names.md). 이야기 없이 이름과 경쟁 목록만 받은 하위 에이전트의 판단이다.
- 가장 강한 3개: **호롱**(A4 D4 S4), **까치**(A3 D4 S3), 사삭(A3 D4 S3, 위 §2에서 탈락).
- 가장 약한 3개: 피카, 요무코, 맑음.
- Helvetica 목록에서 튀는 것: 까치, 호롱, 사삭. 묻히는 것: 요무코, 토비, 통통.
- 까치 라틴 표기로 Kachi를 권했다. 하지만 Kachi는 스토어 G2에서 실패했다(§2). 그래서 **Kkachi**를 쓴다.

## 4. 에이전트 테스트 (naming.md §8, 상위 3 + 현직)

| 테스트 | 까치 | 호롱 | 징검 | YomuKo |
|---|---|---|---|---|
| 대체 가능성 (경쟁 앱이 그대로 쓸 수 있나) | 아니오: 한·일 공통 칠석 다리 이야기에 묶임 | 경계: "읽기를 밝히는 등"은 어떤 읽기 앱도 쓸 수 있음. 한국 등잔이라는 점이 묶어 줌 | 경계: 디딤돌 은유는 교육 일반에 흔함 | **예**: 読む + Ko, 같은 어근 앱 다수 |
| "We're called ___ because…" | 까치가 한·일 전설 모두에서 다리를 놓는 새라서 (이야기) | 호롱불 아래서 글을 읽던 등처럼, 모르는 단어 하나를 밝혀 줘서 (이야기) | 아는 한자음이 일본어를 건너는 징검돌이라서 (이야기) | 일본어로 "읽다"라서 (설명) |
| 슬럴(slurl) | kkachi: 우연한 단어 없음 | horong: 영어 hor-(약함) | jinggeom: jingo가 보임(비평) | yomuko |
| 설명 비용 | 2 (라틴 kk, 이야기 한 줄) | 1 (이야기 한 줄) | 3 (잘린 말, 라틴 철자, 이야기) | 3 |
| 스토어 목업 | 모든 문자열 한도 안 (2라운드 표 + `raw/mock-counts-r3.tsv`) | 모든 문자열 한도 안 (`raw/mock-counts-r3.tsv`) | 2라운드 표, 한도 안 | 한도 안 |
