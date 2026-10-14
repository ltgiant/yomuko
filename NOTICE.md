# 제3자 데이터 고지 (Third-party data notices)

YomuKo는 아래 데이터를 사용한다. 코드 의존성(npm, PyPI 패키지)의 라이선스는 각 패키지에 포함된 파일을 따른다.

## JMdict (일본어-영어 사전)

- 출처: [JMdict/EDICT Dictionary Project](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project), Electronic Dictionary Research and Development Group (EDRDG)
- 라이선스: [Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)](https://creativecommons.org/licenses/by-sa/4.0/legalcode), 이용 조건은 [EDRDG Licence](https://www.edrdg.org/edrdg/licence.html)
- 사용 범위: 표제어, 읽기, 품사·용법 태그, 영어 뜻을 사전 팝업과 한국어 뜻 생성에 사용한다.
- 고지 문구: "This application uses the JMdict dictionary files. These files are the property of the Electronic Dictionary Research and Development Group, and are used in conformance with the Group's licence."

EDRDG 조건에 따른 운영 의무:

- 사전 데이터를 보여주는 화면(확장의 단어 팝업, 웹 단어장)마다 출처를 짧게 표시하고, 메뉴에서 들어갈 수 있는 출처 화면(웹 `/credits`)을 둔다.
- 사전 서버로서 최소 월 1회 최신 JMdict로 갱신한다 (`pnpm dict:download` → `pnpm dict:load-jmdict`).

## JMdict-ko (YomuKo가 만든 한국어 뜻)

JMdict 항목을 바탕으로 YomuKo가 생성한 한국어 뜻과 sense별 숨김 표시는 JMdict의 파생 데이터다. CC BY-SA 4.0에 따라 **같은 CC BY-SA 4.0으로 제공**하고, 원 출처(JMdict, EDRDG)를 함께 표시한다. 한국어 뜻은 Claude(Anthropic) 모델로 생성했고 사람이 일부를 검수했다.

## Unihan (한국 한자음)

- 출처: Unicode Character Database, Unihan (`Unihan_Readings.txt`의 `kHangul` 필드, 읽기가 없는 일본식 약자의 대체 읽기를 찾는 데 쓰는 `Unihan_Variants.txt`의 이형자 필드)
- 라이선스: Unicode License V3. 저작권·허가 고지 전문은 [licenses/UNICODE-LICENSE-V3.txt](licenses/UNICODE-LICENSE-V3.txt)
- 사용 범위: 한자마다 한국 한자음(地 → 지)을 단어 팝업에 표시한다. 일본 신자체(区 → 구)는 이형자 관계로 구자체의 음을 빌린다.

## Sudachi 사전 (형태소 분석)

- 출처: [SudachiDict](https://github.com/WorksApplications/SudachiDict), Works Applications
- 라이선스: 확인 중 (task 2.1에서 저장소의 LICENSE/LEGAL 파일로 확인한 뒤 갱신)
