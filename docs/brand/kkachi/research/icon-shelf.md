# 6단계 아이콘 진열대 조사 (2026-10-25)

- 대상: 직접 경쟁 32개 앱의 App Store 512 px 아트워크(`store-search.py artwork --country kr`, `shelf/`, 목록 `shelf-ids.txt`).
- 지표: `render-icons.mjs --metrics` → `shelf-metrics.txt`. 그림: `sheets/shelf-grid.png`(8×4, 순서 `shelf-order.txt`).

## 모티프 × 색 (32개, 직접 봄)

| 모티프 | 수 | 예 | 판정 |
|---|---|---|---|
| 글자가 주인공(読·字·あ·丸·墨·改·振仮名·日本語·よ) | 14 (44%) | 字(Kanji Study), 読(Yomu Yomu·Yomaru·Yomikata), 墨(Sumiyomi), 改(Kaizen) | **붐빔** |
| 워드마크 | 6 (19%) | Todaii, 10ten, Readle, imiwa, がっこう(한 칸), Mazii | 붐빔에 가까움 |
| 마스코트(얼굴) | 7 (22%) | MARU 빨간 덩어리, 로봇, 시바견, 닌자, 노란 덩어리, 고양이(요미네코), 소녀(Niho) | **붐빔** |
| 책 | 5 | Oyomi, Readle, Jishokun, MaruReader, Yomikata(책장 넘김) | **붐빔** |
| 돋보기 | 3 | Yomi Browser, Yomiwa, Kanji Lens | **붐빔**(3개 규칙) |
| 새 | 1 | **Satori Reader: 주황 바탕 흰 종이새(각진 종이접기)** | 까치 시안은 이것과 달라야 함: 주황 바탕·흰 각진 새 금지 |
| 종이배·물 | 1 | Moraro | |
| 벚꽃 | 1 | nemo | |

| 주 색 | 수 | 판정 |
|---|---|---|
| 파랑(하늘·코발트) | 7 (22%) | **붐빔** |
| 흰·크림 바탕 | 6 (19%) | 붐빔에 가까움 |
| 남색·검정 바탕 | 5 | 붐빔(3개 규칙) |
| 빨강 | 4 | 붐빔(3개 규칙) |
| 주황 | 2 (Satori, Furigana Ext) | 새+주황은 Satori와 겹침 |
| 보라 | 2, 노랑 1, 초록 1, 청록 1, 갈색 글자 1 | 열림 |

열린 자리(쓸 이유가 있을 때만): 짙은 청록·남청 광택(까치 날개의 실제 색), 한지색 바탕 위 먹색 새(=읽는 종이 위의 먹), 깊은 초록. "아무도 안 써서"로는 고르지 않는다.

## sd16 분포 (경쟁 32개)

중앙값 약 42. 30 미만 6개(Simple Furigana 18.3, Furigana Extension 21.1, Yomu Yomu 21.2, Sumiyomi 26.7, MaruReader 27.2, Kaizen 28.4). 70 이상: 요미네코 118.0(검정 위 흰 고양이), nemo 72.5, Niho 71.1, Todaii 70.8, Yomiwa 70.7.
교훈: 값 대비가 큰 하나의 굵은 실루엣(요미네코)이 가장 강하다.
