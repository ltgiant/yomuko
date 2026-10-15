import { type ApiEnvelope, fail } from '@yomuko/contracts';

// 응답은 요청자마다 다를 수 있으므로(로그인 뒤) 어느 단계에서도 캐시하지 않는다
const NO_STORE = { 'Cache-Control': 'no-store' };

export function envelope(body: ApiEnvelope<unknown>, status = 200, headers?: HeadersInit): Response {
  return Response.json(body, { status, headers: { ...NO_STORE, ...Object.fromEntries(new Headers(headers)) } });
}

/** 워커가 준 봉투를 그대로 넘긴다 */
export function passThrough(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export function failure(
  status: number,
  code: string,
  message: string,
  headers?: HeadersInit,
): Response {
  return envelope(fail(code, message), status, headers);
}

export const invalidInput = () => failure(422, 'invalid_input', '요청 형식이 올바르지 않습니다');

export const unsupportedMediaType = () =>
  failure(415, 'unsupported_media_type', 'application/json 본문만 받습니다');

export function rateLimited(retryAfterMs: number): Response {
  return failure(429, 'rate_limited', '요청이 너무 많습니다. 잠시 후 다시 시도하세요', {
    'Retry-After': String(Math.max(1, Math.ceil(retryAfterMs / 1000))),
  });
}

export const unavailable = () =>
  failure(503, 'unavailable', '잠시 후 다시 시도하세요', { 'Retry-After': '5' });
