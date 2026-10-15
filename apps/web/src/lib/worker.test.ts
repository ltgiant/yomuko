import { afterEach, describe, expect, it, vi } from 'vitest';
import { callWorker } from './worker';

const env = { SERVICE_TOKEN: 's'.repeat(40), WORKER_URL: 'http://127.0.0.1:8001' };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function stubEnv(values: Record<string, string>) {
  for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
}

describe('callWorker', () => {
  it('sends the service token and passes the worker answer through', async () => {
    stubEnv(env);
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () =>
      Response.json({ success: true, data: { x: 1 }, error: null, meta: {} }, { status: 200 }),
    );

    const response = await callWorker('POST', '/internal/analyze', { a: 1 }, { fetch });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: { x: 1 } });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:8001/internal/analyze');
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${env.SERVICE_TOKEN}`);
    expect(init?.body).toBe('{"a":1}');
    expect(init?.redirect).toBe('error'); // 서비스 토큰을 다른 곳으로 따라 보내지 않는다
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('keeps worker client errors (422) as they are', async () => {
    stubEnv(env);
    const body = { success: false, data: null, error: { code: 'invalid_url', message: 'x' }, meta: {} };

    const response = await callWorker('POST', '/internal/analyze', {}, {
      fetch: async () => Response.json(body, { status: 422 }),
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual(body);
  });

  it.each([
    ['the worker is down', async () => Promise.reject(new TypeError('fetch failed'))],
    ['the worker fails', async () => new Response('boom', { status: 500 })],
    ['the worker answers garbage', async () => new Response('<html>', { status: 200 })],
  ])('answers 503 with Retry-After when %s, without details', async (_, fetch) => {
    stubEnv(env);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await callWorker('GET', '/internal/analyze/an_x', undefined, { fetch });

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('5');
    expect(await response.json()).toMatchObject({
      success: false,
      error: { code: 'unavailable' },
    });
  });

  it('refuses successful answers that fail the caller check', async () => {
    stubEnv(env);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await callWorker('GET', '/internal/analyze/an_x', undefined, {
      fetch: async () => Response.json({ success: true, data: { gloss: { tokens: [] } }, error: null, meta: {} }),
      accept: (data) => (data as { gloss: unknown }).gloss === null,
    });

    expect(response.status).toBe(503);
  });

  it('stops waiting when the client goes away', async () => {
    stubEnv(env);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const client = new AbortController();
    client.abort();
    let seen: AbortSignal | undefined;

    await callWorker('GET', '/internal/ping', undefined, {
      signal: client.signal,
      fetch: async (_url: string, init?: RequestInit) => {
        seen = init?.signal ?? undefined;
        throw new DOMException('aborted', 'AbortError');
      },
    });

    expect(seen?.aborted).toBe(true);
  });

  it('refuses to run without a proper service token', async () => {
    stubEnv({ SERVICE_TOKEN: 'short', WORKER_URL: env.WORKER_URL });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetch = vi.fn();

    const response = await callWorker('GET', '/internal/ping', undefined, { fetch });

    expect(response.status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['', 'not a url'])('treats WORKER_URL %o safely', async (value) => {
    stubEnv({ ...env, WORKER_URL: value });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetch = vi.fn(async () => Response.json({ success: true, data: {}, error: null, meta: {} }));

    const response = await callWorker('GET', '/internal/ping', undefined, { fetch });

    // 빈 값은 기본(로컬 워커)으로, 깨진 값은 설정 오류로 본다. 어느 쪽도 예외를 던지지 않는다
    expect(response.status).toBe(value === '' ? 200 : 503);
  });

  it('only talks to the worker over https unless it is local', async () => {
    stubEnv({ ...env, WORKER_URL: 'http://worker.example' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetch = vi.fn();

    expect((await callWorker('GET', '/internal/ping', undefined, { fetch })).status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
  });
});
