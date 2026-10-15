import { ANALYSIS_ID, isAnonymousAnalysis } from '@/lib/analyze-request';
import { clientKey } from '@/lib/client-key';
import { invalidInput, rateLimited } from '@/lib/http';
import { pollLimiter } from '@/lib/limits';
import { callWorker } from '@/lib/worker';

/** 분석 다시 받기 — 풀이 생성 확인용 폴링 (task 4.2). 전체 Analysis를 돌려준다(확장이 모양을 검사) */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const decision = pollLimiter.take(clientKey(request));
  if (!decision.allowed) return rateLimited(decision.retryAfterMs);
  const { id } = await params;
  if (!ANALYSIS_ID.test(id)) return invalidInput();
  return callWorker('GET', `/internal/analyze/${id}?gloss=false`, undefined, {
    signal: request.signal,
    accept: isAnonymousAnalysis,
  });
}
