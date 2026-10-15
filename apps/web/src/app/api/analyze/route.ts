import { isAnonymousAnalysis, parseAnalyzeRequest } from '@/lib/analyze-request';
import { clientKey } from '@/lib/client-key';
import { invalidInput, rateLimited, unsupportedMediaType } from '@/lib/http';
import { analyzeLimiter } from '@/lib/limits';
import { readJson } from '@/lib/read-json';
import { callWorker } from '@/lib/worker';

/**
 * 기사 분석 요청 (task 4.2, docs/system_design.md §3). 확장 서비스 워커가 부른다.
 * 로그인(4.1)·확장 토큰(4.3) 전에는 모두 비로그인 요청이라 LLM 풀이를 주지 않는다(gloss: false).
 */
export async function POST(request: Request): Promise<Response> {
  const decision = analyzeLimiter.take(clientKey(request));
  if (!decision.allowed) return rateLimited(decision.retryAfterMs);
  // 단순 교차 사이트 폼 전송(text/plain 등)은 받지 않는다. 확장은 언제나 JSON을 보낸다
  const contentType = request.headers.get('content-type') ?? '';
  if (!/^application\/json\s*(;|$)/i.test(contentType)) return unsupportedMediaType();
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const parsed = parseAnalyzeRequest(body.value);
  if (!parsed.ok) return invalidInput();
  return callWorker('POST', '/internal/analyze', { ...parsed.data, gloss: false }, {
    signal: request.signal,
    accept: isAnonymousAnalysis,
  });
}
