import type { AnalyzeRequest } from '@yomuko/contracts';
import { describe, expect, it, vi } from 'vitest';
import { fixtureAnalysis } from '../hit-test/test-helpers';
import { createApiClient } from './client';

const BASE = 'https://yomuko.example';
const request: AnalyzeRequest = {
  source: 'nhk-easy',
  externalId: '20990101de00001',
  url: 'https://news.web.nhk/news/easy/20990101de00001/20990101de00001.html',
  text: '本文',
  contentHash: `sha256:${'0'.repeat(64)}`,
};

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const okEnvelope = (data: unknown) => ({ success: true, data, error: null, meta: {} });
const failEnvelope = (code: string) => ({
  success: false,
  data: null,
  error: { code, message: `${code} 메시지` },
  meta: {},
});

describe('createApiClient', () => {
  it('posts analyze requests with the extension token and unwraps the envelope', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => json(200, okEnvelope(fixtureAnalysis)));
    const client = createApiClient({ baseUrl: BASE, fetch, getToken: async () => 'tok_123' });

    const result = await client.analyze(request);

    expect(result).toEqual({ ok: true, data: fixtureAnalysis });
    const [url, init] = fetch.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/api/analyze`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual(request);
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer tok_123');
    expect(init.credentials).toBe('omit'); // 웹 세션 쿠키는 보내지 않는다
    expect(init.redirect).toBe('manual'); // 로그인 페이지로 돌려보내면 인증 오류로 본다
  });

  it('sends no authorization header when signed out', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => json(200, okEnvelope(fixtureAnalysis)));
    const client = createApiClient({ baseUrl: BASE, fetch });

    await client.analyze(request);

    const [, init] = fetch.mock.calls[0]! as unknown as [string, RequestInit];
    expect(new Headers(init.headers).has('authorization')).toBe(false);
  });

  it('fetches an analysis by id and refuses malformed ids without a request', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => json(200, okEnvelope(fixtureAnalysis)));
    const client = createApiClient({ baseUrl: BASE, fetch });
    const id = `an_${'a'.repeat(32)}`;

    expect((await client.getAnalysis(id)).ok).toBe(true);
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/api/analyze/${id}`);

    const bad = await client.getAnalysis('../../admin');
    expect(bad).toMatchObject({ ok: false, error: { kind: 'invalid', retryable: false } });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each([
    [401, failEnvelope('unauthorized'), 'auth', false, false],
    [404, failEnvelope('not_found'), 'not_found', false, false],
    [400, failEnvelope('invalid_input'), 'invalid', false, true],
    [413, failEnvelope('payload_too_large'), 'too_large', false, true],
    [422, failEnvelope('invalid_text'), 'invalid', false, true],
    [409, failEnvelope('conflict'), 'server', false, false],
    [500, failEnvelope('internal_error'), 'server', true, false],
  ])('maps HTTP %i to a %s error', async (status, body, kind, retryable, rejected) => {
    const client = createApiClient({ baseUrl: BASE, fetch: async () => json(status, body) });

    const result = await client.analyze(request);

    // rejected: 서버가 이 요청 자체를 거부했다 (다시 보내도 같다). 단어 큐는 이때만 버린다
    expect(result).toMatchObject({ ok: false, error: { kind, retryable, rejected } });
    if (!result.ok) expect(result.error.code).toBe(body.error.code);
  });

  it('treats redirects (e.g. to a login page) as an auth problem, not a rejection', async () => {
    const client = createApiClient({
      baseUrl: BASE,
      fetch: async () => new Response(null, { status: 302, headers: { location: '/login' } }),
    });

    expect(await client.analyze(request)).toMatchObject({
      ok: false,
      error: { kind: 'auth', retryable: false, rejected: false },
    });
  });

  it('reports problems preparing the request without sending it', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => json(200, okEnvelope({})));
    const broken = createApiClient({
      baseUrl: BASE,
      fetch,
      getToken: async () => {
        throw new Error('storage unavailable');
      },
    });
    const badToken = createApiClient({ baseUrl: BASE, fetch, getToken: async () => 'tok\nX-Evil: 1' });

    expect(await broken.analyze(request)).toMatchObject({
      ok: false,
      error: { code: 'client_error', retryable: true, rejected: false },
    });
    expect(await badToken.analyze(request)).toMatchObject({ ok: false, error: { code: 'client_error' } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('honours Retry-After on 503 and 429', async () => {
    const client = createApiClient({
      baseUrl: BASE,
      fetch: async () => json(503, failEnvelope('unavailable'), { 'retry-after': '5' }),
    });

    expect(await client.analyze(request)).toMatchObject({
      ok: false,
      error: { kind: 'unavailable', retryable: true, retryAfterMs: 5000 },
    });
  });

  it('treats network failures and timeouts as retryable', async () => {
    const offline = createApiClient({
      baseUrl: BASE,
      fetch: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    const slow = createApiClient({
      baseUrl: BASE,
      timeoutMs: 10,
      fetch: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('timed out', 'TimeoutError')),
          );
        }),
    });

    expect(await offline.analyze(request)).toMatchObject({
      ok: false,
      error: { kind: 'network', retryable: true },
    });
    expect(await slow.analyze(request)).toMatchObject({
      ok: false,
      error: { kind: 'network', retryable: true },
    });
  });

  it('rejects responses that are not our envelope', async () => {
    const client = createApiClient({
      baseUrl: BASE,
      fetch: async () => new Response('<html>proxy error</html>', { status: 200 }),
    });

    // 프록시 오류 페이지 등. 요청을 거부한 것이 아니므로 나중에 다시 보낸다
    expect(await client.analyze(request)).toMatchObject({
      ok: false,
      error: { kind: 'server', code: 'bad_response', retryable: true, rejected: false },
    });
  });

  it('posts vocabulary items', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => json(200, okEnvelope({ id: 'v1' })));
    const client = createApiClient({ baseUrl: BASE, fetch });

    const result = await client.saveVocab({
      lemma: '図書館',
      reading: 'としょかん',
      dictId: 1370420,
      meaningKo: '도서관',
      example: { text: '図書館で本を借りる。', url: request.url, analysisId: 'an_x', sentenceIndex: 0 },
    });

    expect(result.ok).toBe(true);
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/api/vocab`);
  });

  it('requires an http(s) base URL', () => {
    expect(() => createApiClient({ baseUrl: 'file:///etc' })).toThrow();
  });
});
