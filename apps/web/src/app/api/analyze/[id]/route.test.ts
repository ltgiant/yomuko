import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pollLimiter } from '@/lib/limits';
import { GET } from './route';

const ID = `an_${'0'.repeat(32)}`;
const analysis = { analysisId: ID, tokens: [], sentences: [], dict: {}, gloss: null, glossStatus: 'disabled' };

function get(id: string) {
  return GET(new Request(`http://localhost:3000/api/analyze/${id}`), {
    params: Promise.resolve({ id }),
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
  pollLimiter.reset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('GET /api/analyze/{id}', () => {
  it('returns the full analysis without a gloss for signed-out readers', async () => {
    const response = await get(ID);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: analysis });
    expect(fetch.mock.calls[0]![0]).toBe(`http://127.0.0.1:8001/internal/analyze/${ID}?gloss=false`);
    expect(fetch.mock.calls[0]![1].method).toBe('GET');
  });

  it('ignores client query parameters such as gloss=true', async () => {
    await GET(new Request(`http://localhost:3000/api/analyze/${ID}?gloss=true`), {
      params: Promise.resolve({ id: ID }),
    });

    expect(fetch.mock.calls[0]![0]).toBe(`http://127.0.0.1:8001/internal/analyze/${ID}?gloss=false`);
  });

  it('rejects malformed ids without asking the worker', async () => {
    const response = await get('an_../../internal');

    expect(response.status).toBe(422);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('passes a missing analysis through as 404', async () => {
    fetch.mockResolvedValueOnce(
      Response.json({ success: false, data: null, error: { code: 'not_found', message: 'x' }, meta: {} }, { status: 404 }),
    );

    expect((await get(ID)).status).toBe(404);
  });

  it('limits polling per client', async () => {
    for (let k = 0; k < 120; k += 1) await get(ID);

    expect((await get(ID)).status).toBe(429);
  });
});
