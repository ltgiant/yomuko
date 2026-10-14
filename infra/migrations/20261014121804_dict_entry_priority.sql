-- migrate:up

-- JMdict 우선순위 태그(news1, ichi1, nf01 …)와 신문 빈도 순위, 원문 해시.
-- en_hash가 바뀐 항목만 한국어 번역을 다시 만든다 (services/worker dictionary.load).
ALTER TABLE dict_entry
  ADD COLUMN en_hash  text,
  ADD COLUMN priority text[]   NOT NULL DEFAULT '{}',
  ADD COLUMN nf_rank  smallint CHECK (nf_rank BETWEEN 1 AND 48);

-- 기존 행은 빈 해시로 두어 다음 적재 때 번역 재생성 대상이 되게 한다
UPDATE dict_entry SET en_hash = '' WHERE en_hash IS NULL;
ALTER TABLE dict_entry ALTER COLUMN en_hash SET NOT NULL;

CREATE INDEX dict_entry_nf_rank_idx ON dict_entry (nf_rank) WHERE nf_rank IS NOT NULL;

-- migrate:down

DROP INDEX dict_entry_nf_rank_idx;
ALTER TABLE dict_entry
  DROP COLUMN nf_rank,
  DROP COLUMN priority,
  DROP COLUMN en_hash;
