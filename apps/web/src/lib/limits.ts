import { createRateLimiter } from './rate-limit';

// 비로그인 기준. 기사 하나를 열 때 분석 1회와 풀이 확인(2초 간격, 최대 60초)을 한다.
// 로그인 사용자별 한도와 LLM 일일 쿼터는 로그인(4.1) 뒤에 더한다
export const analyzeLimiter = createRateLimiter({ limit: 20, windowMs: 60_000 });
export const pollLimiter = createRateLimiter({ limit: 120, windowMs: 60_000 });
