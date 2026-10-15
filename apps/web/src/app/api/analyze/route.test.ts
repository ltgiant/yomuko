import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzeLimiter } from '@/lib/limits';
import { MAX_BODY_BYTES } from '@/lib/read-json';
import { POST } from './route';

const valid = {
  source: 'nhk-easy',
  externalId: '20990101de00001',
  url: 'https://news.web.nhk/news/easy/20990101de00001/20990101de00001.html',
  text: '本文',
  contentHash: `sha256:${'a'.repeat(64)}`,
};
const analysis = { analysisId: `an_${'0'.repeat(32)}`, tokens: [], sentences: [], dict: {}, gloss: null, glossStatus: 'disabled' };

function post(body: string, headers: Record<string, string> = {}): Request {
  return new Request('http://localhost:3000/api/analyze', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  });
}

let fetch: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubEnv('SERVICE_TOKEN', 's'.repeat(40));
  vi.stubEnv('WORKER_URL', 'http://127.0.0.1:8001');
  fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () =>
    Response.json({ success: true, data: analysis, error: null, meta: {} }),
  );
  vi.stubGlobal('fetch', fetch);
  analyzeLimiter.reset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('POST /api/analyze', () => {
  it('forwards a valid request to the worker without a gloss for signed-out readers', async () => {
    const response = await POST(post(JSON.stringify(valid)));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, data: analysis });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:8001/internal/analyze');
    expect(JSON.parse(init.body)).toEqual({ ...valid, gloss: false });
  });

  it.each([
    ['broken JSON', '{"source":'],
    ['unknown fields', JSON.stringify({ ...valid, gloss: true })],
    ['a missing field', JSON.stringify({ ...valid, text: undefined })],
  ])('rejects %s with invalid_input', async (_, body) => {
    const response = await POST(post(body));

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ success: false, error: { code: 'invalid_input' } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('only accepts JSON bodies (no simple cross-site form posts)', async () => {
    const response = await POST(post(JSON.stringify(valid), { 'content-type': 'text/plain' }));

    expect(response.status).toBe(415);
    expect(await response.json()).toMatchObject({ error: { code: 'unsupported_media_type' } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects text with unpaired surrogates before asking the worker', async () => {
    const response = await POST(post(JSON.stringify({ ...valid, text: '前\ud842後' })));

    expect(response.status).toBe(422);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('never lets a gloss through to signed-out readers', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetch.mockResolvedValueOnce(
      Response.json({ success: true, data: { ...analysis, gloss: {}, glossStatus: 'ready' }, error: null, meta: {} }),
    );

    expect((await POST(post(JSON.stringify(valid)))).status).toBe(503);
  });

  it('marks responses as not cacheable', async () => {
    const ok = await POST(post(JSON.stringify(valid)));
    const bad = await POST(post('{'));

    expect(ok.headers.get('cache-control')).toBe('no-store');
    expect(bad.headers.get('cache-control')).toBe('no-store');
  });

  it('answers invalid_input when the body cannot be read', async () => {
    const broken = new Request('http://localhost:3000/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: new ReadableStream({
        pull(controller) {
          controller.error(new Error('connection reset'));
        },
      }),
      // @ts-expect-error Node 전용 옵션 (스트림 본문)
      duplex: 'half',
    });

    expect((await POST(broken)).status).toBe(422);
  });

  it('rejects oversized bodies before parsing them', async () => {
    const big = JSON.stringify({ ...valid, text: 'a'.repeat(MAX_BODY_BYTES) });

    const declared = await POST(post(big, { 'content-length': String(big.length) }));
    const undeclared = await POST(post(big));

    expect(declared.status).toBe(413);
    expect(undeclared.status).toBe(413);
    expect(await undeclared.json()).toMatchObject({ error: { code: 'payload_too_large' } });
  });

  it('passes worker rejections through', async () => {
    fetch.mockResolvedValueOnce(
      Response.json(
        { success: false, data: null, error: { code: 'content_hash_mismatch', message: 'x' }, meta: {} },
        { status: 422 },
      ),
    );

    const response = await POST(post(JSON.stringify(valid)));

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ error: { code: 'content_hash_mismatch' } });
  });

  it('limits how often one client can ask', async () => {
    for (let k = 0; k < 20; k += 1) await POST(post(JSON.stringify(valid)));

    const response = await POST(post(JSON.stringify(valid)));

    expect(response.status).toBe(429);
    expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await response.json()).toMatchObject({ error: { code: 'rate_limited' } });
  });

  it('tells clients apart by forwarded address only behind a trusted proxy', async () => {
    vi.stubEnv('TRUST_PROXY', 'true');
    for (let k = 0; k < 20; k += 1) {
      await POST(post(JSON.stringify(valid), { 'x-forwarded-for': '203.0.113.1' }));
    }

    const other = await POST(post(JSON.stringify(valid), { 'x-forwarded-for': '203.0.113.2' }));
    const same = await POST(post(JSON.stringify(valid), { 'x-forwarded-for': '203.0.113.1' }));

    expect(other.status).toBe(200);
    expect(same.status).toBe(429);
  });
});
