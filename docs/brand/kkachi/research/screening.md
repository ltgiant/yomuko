# 3단계 생성·필터·스크리닝 (3라운드, 2026-10-25)

> 2라운드 screening.md(prev-round2/)를 이어 쓴다. 근거 원자료: `raw/g2-*.txt`, `raw/domain-r3*.txt`.

## Tier 1: 201개 → 44개 (+ 표기 비교 2, 현직 1)
- `tools/gen_candidates_r3.py` → `candidates.csv`. 2라운드 165개(영역 9 + 위장 브리프 4) + 3라운드 36개(라틴 조어 N2, 친근한 의성·의태 P, 마스코트 동물 M, 위장 브리프 X5 "단어를 물어다 주는 새", X6 "반딧불 독서등").
- 로컬 필터: 금지 어근, 경쟁 고유 이름 한 글자 차이(3라운드 신규 이웃 Niho·Moraro·Leafy 등 추가), G5 길이, 손으로 자른 것(이유는 `tier1_reason`).

## Tier 2: 쇼트리스트
- 새로 조회: 26개(`shortlist.csv`). 2라운드 G2 실패 14개(마중, 술술, 실마리, 나비 등)는 같은 범주 정확 일치 앱이 있었으므로 그 증거(2026-10-18)를 유지하고 다시 조회하지 않았다.
- 2라운드 Tier 2에서 뺀 6개(Ishi, Dol, Sai, Hashi, Hotaru, Mieru)와 이번에 뺀 Sae(1음절·흔한 말)는 조회하지 않았다.

## Tier 3: G2
| 방법 | 내용 |
|---|---|
| 라틴 | `store-search.py names --csv shortlist.csv --country kr,us,jp --entity software,macSoftware --genres Education,Reference,Utilities,Productivity --cache store-cache`, 3회(상한 70), 403 없음 |
| 한글 (kr) | 결선 후보만: 까치, 호롱, 징검, 개울, 여울, 요무코 |
| 가타카나 (jp) | 결선 후보만: カチ, ホロン, ジンゴム, ヨムコ |
| CWS | WebFetch로 13개 검색어 (name-decision.md §5) |

결과(라틴): 정확 일치 0인 이름 — Kkachi, Ggachi, Jinggeom, Gaeul, Onum, Horong, Oneum, Onbit, Yeoul, Nadeul, Teuim, Geulnun, Eumhun, Malgeum, Neomeo, Onmi, Eumgil, Porong, Daram, Sasak, Tobi(포함: Tobi application, Education).
**G2 실패**: Tongtong(tongtong - 중국어 배우기, Education), Banga(Banga - Kelime Öğreniyorum·Banga - išmok DI, Education), Kachi(Kachi, Productivity), YomuKo(어근 yomu 같은 장르 11).
Pica는 정확 일치 3개가 모두 다른 장르(Photo & Video, Lifestyle)라 G2는 통과, 언어 플래그로 탈락(name-scores.md §2).
한글: 까치 정확 0(포함 2, Lifestyle), 호롱 0, 징검 0, 개울 0(게임 1), 여울 정확 1(Lifestyle), 요무코 0.
