-- 스키마 제약 회귀 테스트. 트랜잭션 안에서 실행하고 마지막에 ROLLBACK 한다.
-- 실행: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f infra/tests/schema_test.sql
\set QUIET on
BEGIN;

-- 기대한 오류가 나면 통과, 아니면 실패시키는 헬퍼
CREATE FUNCTION pg_temp.expect_error(stmt text, expected_state text, label text) RETURNS void AS $$
BEGIN
  EXECUTE stmt;
  RAISE EXCEPTION 'FAIL %: expected SQLSTATE % but statement succeeded', label, expected_state;
EXCEPTION
  WHEN OTHERS THEN
    IF SQLSTATE <> expected_state THEN
      RAISE EXCEPTION 'FAIL %: expected SQLSTATE %, got % (%)', label, expected_state, SQLSTATE, SQLERRM;
    END IF;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION pg_temp.expect(cond boolean, label text) RETURNS void AS $$
BEGIN
  IF NOT cond THEN RAISE EXCEPTION 'FAIL %', label; END IF;
END;
$$ LANGUAGE plpgsql;

-- 픽스처
INSERT INTO app_user (id, email) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');
INSERT INTO dict_entry (id, headwords, readings, senses, source_ver, en_hash)
  VALUES (1423760, '{地区}', '{ちく}', '[]', 'test', 'h');
INSERT INTO vocab_item (id, user_id, lemma, reading, dict_id, meaning_ko) VALUES
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', '地区', 'ちく', 1423760, '지구');
INSERT INTO review_card (vocab_id, user_id, due, stability, difficulty, reps, lapses, state)
  VALUES ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', now(), 1, 5, 0, 0, 0);
INSERT INTO review_log (user_id, vocab_id, lemma, reading, client_review_id, rating, reviewed_at, snapshot)
  VALUES ('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', '地区', 'ちく', 'r-1', 3, now(), '{}');
INSERT INTO article_analysis (id, source, external_id, url, content_hash, tokens, sentences)
  VALUES ('an_1', 'nhk-easy', 'ne1', 'https://example.test', 'sha256:x', '[]', '[]');

-- 이메일은 대소문자 무시 유일
SELECT pg_temp.expect_error($$INSERT INTO app_user (email) VALUES ('A@Example.com')$$, '23505', 'email case-insensitive unique');

-- client_review_id는 사용자별 유일: 다른 사용자는 같은 값 허용, 같은 사용자는 거부
INSERT INTO review_log (user_id, lemma, reading, client_review_id, rating, reviewed_at, snapshot)
  VALUES ('00000000-0000-0000-0000-00000000000b', 'x', 'x', 'r-1', 3, now(), '{}');
SELECT pg_temp.expect_error($$INSERT INTO review_log (user_id, lemma, reading, client_review_id, rating, reviewed_at, snapshot)
  VALUES ('00000000-0000-0000-0000-00000000000a', 'x', 'x', 'r-1', 3, now(), '{}')$$, '23505', 'client_review_id unique per user');

-- review_card.user_id는 단어 소유자와 같아야 한다
SELECT pg_temp.expect_error($$INSERT INTO vocab_item (id, user_id, lemma, reading, meaning_ko)
  VALUES ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', '人', 'ひと', '사람');
  INSERT INTO review_card (vocab_id, user_id, due, stability, difficulty, reps, lapses, state)
  VALUES ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', now(), 1, 5, 0, 0, 0)$$,
  '23503', 'review_card owner must match vocab owner');

-- 값 범위 CHECK
SELECT pg_temp.expect_error($$UPDATE review_card SET state = 42$$, '23514', 'review_card.state range');
SELECT pg_temp.expect_error($$UPDATE review_card SET reps = -1$$, '23514', 'review_card.reps >= 0');
SELECT pg_temp.expect_error($$UPDATE dict_entry SET nf_rank = 49$$, '23514', 'dict_entry.nf_rank range');
SELECT pg_temp.expect_error($$UPDATE dict_entry SET ko_status = 'translating'$$, '23514', 'dict_entry.ko_status values');
UPDATE dict_entry SET ko_status = 'queued';
UPDATE dict_entry SET ko_status = 'pending';
SELECT pg_temp.expect_error($$INSERT INTO hanja_reading VALUES ('地区', '{지구}')$$, '23514', 'hanja_reading single char');
SELECT pg_temp.expect_error($$UPDATE article_analysis SET gloss_status = 'ready'$$, '23514', 'ready requires gloss');
SELECT pg_temp.expect_error($$UPDATE article_analysis SET gloss_status = 'disabled'$$, '23514', 'disabled is not stored');

-- 같은 분석에 활성 잡은 하나만
INSERT INTO gloss_job (analysis_id) VALUES ('an_1');
SELECT pg_temp.expect_error($$INSERT INTO gloss_job (analysis_id) VALUES ('an_1')$$, '23505', 'one active gloss_job per analysis');
SELECT pg_temp.expect_error($$UPDATE gloss_job SET status = 'running'$$, '23514', 'running requires started_at');
SELECT pg_temp.expect_error($$UPDATE gloss_job SET status = 'done'$$, '23514', 'done requires finished_at');
SELECT pg_temp.expect_error($$UPDATE gloss_job SET deferrals = -1$$, '23514', 'deferrals >= 0');
UPDATE gloss_job SET status = 'done', finished_at = now();
INSERT INTO gloss_job (analysis_id) VALUES ('an_1');  -- 끝난 잡이 있으면 새 잡 허용

-- 사전 항목을 지워도 단어장은 남고 dict_id만 비운다 (사전 재적재 대비)
DELETE FROM dict_entry WHERE id = 1423760;
SELECT pg_temp.expect((SELECT dict_id IS NULL FROM vocab_item WHERE id = '10000000-0000-0000-0000-000000000001'),
  'dict delete sets vocab.dict_id NULL');

-- 단어를 지우면 카드는 사라지고 평가 로그는 남는다
DELETE FROM vocab_item WHERE id = '10000000-0000-0000-0000-000000000001';
SELECT pg_temp.expect(NOT EXISTS (SELECT 1 FROM review_card WHERE vocab_id = '10000000-0000-0000-0000-000000000001'),
  'card deleted with vocab');
SELECT pg_temp.expect((SELECT count(*) = 1 AND bool_and(vocab_id IS NULL) FROM review_log
  WHERE user_id = '00000000-0000-0000-0000-00000000000a'), 'review_log survives vocab delete');

-- 사용자를 지우면 그 사용자의 로그도 지운다
DELETE FROM app_user WHERE id = '00000000-0000-0000-0000-00000000000a';
SELECT pg_temp.expect(NOT EXISTS (SELECT 1 FROM review_log WHERE user_id = '00000000-0000-0000-0000-00000000000a'),
  'review_log deleted with user');

ROLLBACK;
\echo 'schema_test: all checks passed'
