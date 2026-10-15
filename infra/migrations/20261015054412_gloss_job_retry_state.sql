-- migrate:up

-- 잡이 done·failed로 끝난 시각. 실패한 풀이를 다시 큐에 넣을 때 쿨다운 기준으로 쓴다
ALTER TABLE gloss_job ADD COLUMN finished_at timestamptz;
UPDATE gloss_job SET finished_at = coalesce(started_at, now()) WHERE status IN ('done', 'failed');
ALTER TABLE gloss_job ADD CONSTRAINT gloss_job_finished_check
  CHECK (status NOT IN ('done', 'failed') OR finished_at IS NOT NULL);

-- 일시적 API 장애로 시도를 쓰지 않고 미룬 횟수. 상한을 넘으면 시도로 센다(무한 반복 방지)
ALTER TABLE gloss_job ADD COLUMN deferrals integer NOT NULL DEFAULT 0 CHECK (deferrals >= 0);

-- migrate:down

ALTER TABLE gloss_job DROP COLUMN deferrals;
ALTER TABLE gloss_job DROP CONSTRAINT gloss_job_finished_check;
ALTER TABLE gloss_job DROP COLUMN finished_at;
