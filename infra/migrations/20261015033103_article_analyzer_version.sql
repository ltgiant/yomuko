-- migrate:up

-- 분석 결과를 만든 분석기 버전(Sudachi 사전 + 조인 규칙). 다르면 캐시를 버리고 다시 분석한다
ALTER TABLE article_analysis ADD COLUMN analyzer text NOT NULL DEFAULT '';

-- migrate:down

ALTER TABLE article_analysis DROP COLUMN analyzer;
