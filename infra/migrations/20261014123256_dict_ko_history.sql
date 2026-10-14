-- migrate:up

-- 원문 전체(표기·읽기·우선순위·sense 메타데이터) 해시. 바뀐 행만 다시 쓴다.
-- en_hash(영어 뜻만)와 달리, 이 값이 바뀌어도 한국어 번역은 유지된다.
ALTER TABLE dict_entry ADD COLUMN source_hash text NOT NULL DEFAULT '';

-- 영어 뜻이 바뀌어 초기화된 한국어 번역 보관 (LLM 비용·사람 검수 결과 보존)
-- 사전 항목이 지워져도 남기도록 FK를 두지 않는다
CREATE TABLE dict_entry_ko_history (
  id           bigserial   PRIMARY KEY,
  entry_id     integer     NOT NULL,
  en_hash      text        NOT NULL,
  senses       jsonb       NOT NULL,
  ko_status    text        NOT NULL,
  archived_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dict_entry_ko_history_entry_idx ON dict_entry_ko_history (entry_id);

-- 사전 적재 기록. 원본에서 사라진 항목(stale)은 지우지 않고 수만 남긴다
CREATE TABLE dict_source_load (
  id              bigserial   PRIMARY KEY,
  source          text        NOT NULL,
  version         text        NOT NULL,
  total           integer     NOT NULL,
  inserted        integer     NOT NULL,
  updated         integer     NOT NULL,
  ko_reset        integer     NOT NULL,
  reviewed_reset  integer     NOT NULL,
  stale           integer     NOT NULL,
  loaded_at       timestamptz NOT NULL DEFAULT now()
);

-- migrate:down

DROP TABLE dict_source_load;
DROP TABLE dict_entry_ko_history;
ALTER TABLE dict_entry DROP COLUMN source_hash;
