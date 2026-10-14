-- migrate:up

-- 사전 -----------------------------------------------------------------------
-- 사전 데이터는 재적재된다. 로더는 TRUNCATE 대신 INSERT … ON CONFLICT (id) DO UPDATE를 쓴다.

CREATE TABLE dict_entry (
  id          integer PRIMARY KEY,                -- JMdict ent_seq
  headwords   text[]  NOT NULL,
  readings    text[]  NOT NULL,
  senses      jsonb   NOT NULL,                   -- [{pos[], en[], ko[]}]
  ko_status   text    NOT NULL DEFAULT 'pending'
              CHECK (ko_status IN ('pending', 'done', 'reviewed')),
  source_ver  text    NOT NULL
);
CREATE INDEX dict_entry_headwords_idx ON dict_entry USING gin (headwords);
CREATE INDEX dict_entry_readings_idx  ON dict_entry USING gin (readings);

CREATE TABLE hanja_reading (
  char  text   PRIMARY KEY CHECK (char_length(char) = 1),
  ko    text[] NOT NULL                           -- Unihan kHangul
);

-- 분석 캐시 ------------------------------------------------------------------
-- content_hash는 워커가 text로부터 다시 계산한 값만 저장한다 (클라이언트 값 신뢰 금지).
-- 'disabled'(비로그인 요청자)는 요청자별 상태라 저장하지 않고 응답 시점에 계산한다.

CREATE TABLE article_analysis (
  id            text        PRIMARY KEY,
  source        text        NOT NULL,
  external_id   text        NOT NULL,
  url           text        NOT NULL,
  content_hash  text        NOT NULL,
  tokens        jsonb       NOT NULL,
  sentences     jsonb       NOT NULL,
  gloss         jsonb,
  gloss_status  text        NOT NULL DEFAULT 'pending'
                CHECK (gloss_status IN ('pending', 'ready', 'failed')),
  gloss_model   text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, external_id, content_hash),
  CHECK (gloss_status <> 'ready' OR gloss IS NOT NULL)
);

CREATE TABLE gloss_job (
  id           bigserial   PRIMARY KEY,
  analysis_id  text        NOT NULL REFERENCES article_analysis (id) ON DELETE CASCADE,
  status       text        NOT NULL DEFAULT 'queued'
               CHECK (status IN ('queued', 'running', 'done', 'failed')),
  attempts     integer     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error   text,
  run_after    timestamptz NOT NULL DEFAULT now(),
  started_at   timestamptz,                       -- running 전이 시각. 오래된 running은 회수한다
  CHECK (status <> 'running' OR started_at IS NOT NULL)
);
CREATE INDEX gloss_job_analysis_idx ON gloss_job (analysis_id);
-- 같은 분석에 대기·실행 중인 잡은 하나만
CREATE UNIQUE INDEX gloss_job_active_uniq ON gloss_job (analysis_id)
  WHERE status IN ('queued', 'running');
-- 잡 워커가 SELECT … FOR UPDATE SKIP LOCKED로 꺼내 가는 대상
CREATE INDEX gloss_job_ready_idx ON gloss_job (run_after) WHERE status = 'queued';
-- 워커가 죽어 남은 running 잡 회수용
CREATE INDEX gloss_job_running_idx ON gloss_job (started_at) WHERE status = 'running';

-- 사용자 ---------------------------------------------------------------------

CREATE TABLE app_user (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  email       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX app_user_email_uniq ON app_user (lower(email));

CREATE TABLE extension_token (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid        NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  token_hash  text        NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz
);
CREATE INDEX extension_token_user_idx ON extension_token (user_id);

-- 단어장 / 복습 ---------------------------------------------------------------

CREATE TABLE vocab_item (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid        NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  lemma       text        NOT NULL,
  reading     text        NOT NULL,
  dict_id     integer     REFERENCES dict_entry (id) ON DELETE SET NULL,
  meaning_ko  text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, lemma, reading),
  UNIQUE (id, user_id)                            -- review_card 복합 FK 대상
);
CREATE INDEX vocab_item_dict_idx ON vocab_item (dict_id);

CREATE TABLE vocab_example (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  vocab_id        uuid        NOT NULL REFERENCES vocab_item (id) ON DELETE CASCADE,
  text            text        NOT NULL,           -- 사용자 개인 학습용 예문
  url             text        NOT NULL,
  analysis_id     text        REFERENCES article_analysis (id) ON DELETE SET NULL,
  sentence_index  integer     CHECK (sentence_index >= 0),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vocab_example_vocab_idx    ON vocab_example (vocab_id);
CREATE INDEX vocab_example_analysis_idx ON vocab_example (analysis_id);

CREATE TABLE review_card (                        -- ts-fsrs Card 필드
  vocab_id     uuid             PRIMARY KEY,
  user_id      uuid             NOT NULL,
  due          timestamptz      NOT NULL,
  stability    double precision NOT NULL,
  difficulty   double precision NOT NULL,
  reps         integer          NOT NULL CHECK (reps >= 0),
  lapses       integer          NOT NULL CHECK (lapses >= 0),
  state        smallint         NOT NULL CHECK (state BETWEEN 0 AND 3),
  last_review  timestamptz,
  -- user_id가 단어의 소유자와 항상 같도록 복합 FK로 묶는다
  FOREIGN KEY (vocab_id, user_id) REFERENCES vocab_item (id, user_id) ON DELETE CASCADE
);
CREATE INDEX review_card_user_due_idx ON review_card (user_id, due);

-- 평가 로그는 단어를 지워도 남긴다 (FSRS 파라미터 최적화용, ADR-7).
CREATE TABLE review_log (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid        NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  vocab_id          uuid        REFERENCES vocab_item (id) ON DELETE SET NULL,
  lemma             text        NOT NULL,
  reading           text        NOT NULL,
  client_review_id  text        NOT NULL,
  rating            smallint    NOT NULL CHECK (rating BETWEEN 1 AND 4),
  reviewed_at       timestamptz NOT NULL,
  snapshot          jsonb       NOT NULL,         -- 평가 직전 카드 상태
  UNIQUE (user_id, client_review_id)
);
CREATE INDEX review_log_vocab_idx         ON review_log (vocab_id);
CREATE INDEX review_log_user_reviewed_idx ON review_log (user_id, reviewed_at);

-- migrate:down

DROP TABLE review_log;
DROP TABLE review_card;
DROP TABLE vocab_example;
DROP TABLE vocab_item;
DROP TABLE extension_token;
DROP TABLE app_user;
DROP TABLE gloss_job;
DROP TABLE article_analysis;
DROP TABLE hanja_reading;
DROP TABLE dict_entry;
