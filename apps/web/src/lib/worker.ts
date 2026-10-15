import { z } from 'zod';
import { passThrough, unavailable } from './http';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
// 확장의 요청 타임아웃(15초)보다 짧게 둔다. 클라이언트가 포기한 뒤에도 워커를 붙잡지 않게
const TIMEOUT_MS = 12_000;
// 워커 응답 가운데 그대로 넘기는 것 (봉투가 있을 때만). 401·403은 서비스 토큰 설정 문제다
const PASS_THROUGH = new Set([200, 404, 413, 422]);

function isAllowedWorkerUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname));
}

export const workerEnv = z.object({
  SERVICE_TOKEN: z.string().min(32),
  // 빈 값은 설정하지 않은 것으로 본다. 서비스 토큰을 보내므로 https만, http는 로컬 워커만 허용한다
  WORKER_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z
      .string()
      .default('http://127.0.0.1:8001')
      .refine(isAllowedWorkerUrl, 'WORKER_URL must be https (http only for localhost)'),
  ),
});

function isEnvelope(value: unknown): boolean {
  return typeof value === 'object' && value !== null && typeof (value as { success?: unknown }).success === 'boolean';
}

export interface WorkerCallOptions {
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  /** 클라이언트가 끊으면 워커 호출도 끊는다 (request.signal) */
  signal?: AbortSignal;
  /** 성공 응답의 data를 한 번 더 확인한다 (예: 비로그인 응답에 풀이가 없는지). 아니면 503 */
  accept?: (data: unknown) => boolean;
}

/**
 * 워커 내부 API 호출 (서비스 토큰). 워커의 성공·거부 응답은 봉투째 넘기고, 그 밖의 실패(연결 안 됨,
 * 5xx, 설정 오류)는 내부 사정을 숨기고 503 + Retry-After로 바꾼다.
 */
export async function callWorker(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
  { fetch = (url, init) => globalThis.fetch(url, init), signal, accept }: WorkerCallOptions = {},
): Promise<Response> {
  const env = workerEnv.safeParse(process.env);
  if (!env.success) {
    console.error('[web] 워커 설정이 올바르지 않습니다 (SERVICE_TOKEN·WORKER_URL)');
    return unavailable();
  }
  const { SERVICE_TOKEN, WORKER_URL } = env.data;
  let response: Response;
  try {
    response = await fetch(`${new URL(WORKER_URL).origin}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${SERVICE_TOKEN}`,
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      // 서비스 토큰을 다른 곳으로 따라 보내지 않는다 (워커는 리다이렉트할 일이 없다)
      redirect: 'error',
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)])
        : AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (error) {
    console.error('[web] 워커에 연결하지 못했습니다', (error as Error).name);
    return unavailable();
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!PASS_THROUGH.has(response.status) || !isEnvelope(payload)) {
    console.error('[web] 워커 응답을 넘길 수 없습니다', response.status);
    return unavailable();
  }
  if (response.status === 200 && accept && !accept((payload as { data: unknown }).data)) {
    console.error('[web] 워커 응답이 요청 조건과 맞지 않습니다');
    return unavailable();
  }
  return passThrough(payload, response.status);
}
