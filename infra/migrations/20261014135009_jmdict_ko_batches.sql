-- migrate:up

-- 배치에 들어가 결과를 기다리는 항목은 queued. 수거 후 done, 실패하면 다시 pending
ALTER TABLE dict_entry DROP CONSTRAINT dict_entry_ko_status_check;
ALTER TABLE dict_entry ADD CONSTRAINT dict_entry_ko_status_check
  CHECK (ko_status IN ('pending', 'queued', 'done', 'reviewed'));
CREATE INDEX dict_entry_ko_todo_idx ON dict_entry (ko_status, nf_rank, id)
  WHERE ko_status IN ('pending', 'queued');

-- JMdict-ko 생성 배치 (Anthropic Message Batches). 중간에 끊겨도 이 기록으로 이어서 수거한다
CREATE TABLE dict_translation_batch (
  id                 bigserial     PRIMARY KEY,
  provider_batch_id  text          NOT NULL UNIQUE,
  model              text          NOT NULL,
  effort             text          NOT NULL,
  prompt_sha256      text          NOT NULL,
  -- custom_id → [[entry_id, en_hash], …]. 수거 시 en_hash가 바뀐 항목은 결과를 쓰지 않는다
  requests           jsonb         NOT NULL,
  request_count      integer       NOT NULL CHECK (request_count > 0),
  entry_count        integer       NOT NULL CHECK (entry_count > 0),
  status             text          NOT NULL DEFAULT 'submitted'
                     CHECK (status IN ('submitted', 'collected', 'canceled')),
  translated         integer,
  failed             integer,
  input_tokens       bigint,
  output_tokens      bigint,
  cost_usd           numeric(12, 4),
  submitted_at       timestamptz   NOT NULL DEFAULT now(),
  collected_at       timestamptz,
  CHECK (status <> 'collected' OR collected_at IS NOT NULL)
);
CREATE INDEX dict_translation_batch_open_idx ON dict_translation_batch (submitted_at)
  WHERE status = 'submitted';

-- migrate:down

DROP TABLE dict_translation_batch;
DROP INDEX dict_entry_ko_todo_idx;
UPDATE dict_entry SET ko_status = 'pending' WHERE ko_status = 'queued';
ALTER TABLE dict_entry DROP CONSTRAINT dict_entry_ko_status_check;
ALTER TABLE dict_entry ADD CONSTRAINT dict_entry_ko_status_check
  CHECK (ko_status IN ('pending', 'done', 'reviewed'));
