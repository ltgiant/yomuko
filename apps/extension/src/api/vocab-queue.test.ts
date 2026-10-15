import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { type ApiClient, type ApiResult, type ClientError, type VocabSaveRequest, failure } from './client';
import { ROTATE_AFTER, createVocabQueue, loadQueue } from './vocab-queue';

const item = (lemma: string): VocabSaveRequest => ({
  lemma,
  reading: lemma,
  meaningKo: '뜻',
  example: { text: `${lemma}。`, url: 'https://news.web.nhk/news/easy/a/a.html', analysisId: 'an_x', sentenceIndex: 0 },
});

const error = (kind: ClientError['kind'], { retryable = false, rejected = false } = {}): ApiResult<unknown> =>
  failure(kind, kind, kind, { retryable, rejected });
const offline = () => error('network', { retryable: true });

function fakeClient(...results: ApiResult<unknown>[]) {
  const sent: VocabSaveRequest[] = [];
  const client: ApiClient = {
    analyze: vi.fn(),
    getAnalysis: vi.fn(),
    saveVocab: vi.fn(async (request: VocabSaveRequest) => {
      sent.push(request);
      return results.shift() ?? { ok: true as const, data: {} };
    }),
  };
  return { client, lemmas: () => sent.map((request) => request.lemma), sent };
}

let ids = 0;
const options = () => ({ newId: () => `id-${(ids += 1)}` });

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
  ids = 0;
});

describe('createVocabQueue', () => {
  it('answers once the word is stored and sends it in the background with an idempotency key', async () => {
    const { client, sent } = fakeClient();
    const queue = createVocabQueue({ client, ...options() });

    expect(await queue.enqueue(item('図書館'))).toEqual({ queued: 1, evicted: 0 });
    await queue.flush(); // 뒤에서 돌던 전송이 끝나기를 기다린다

    expect(sent).toEqual([{ ...item('図書館'), clientRequestId: 'id-1' }]);
    expect(await loadQueue()).toEqual([]);
  });

  it('keeps words while offline and sends them in order later', async () => {
    const { client, lemmas } = fakeClient(offline(), offline(), offline());
    const queue = createVocabQueue({ client, ...options() });

    await queue.enqueue(item('一')); // 뒤에서 보낸다: 실패
    await queue.enqueue(item('二')); // 맨 앞 一이 다시 실패하면 거기서 멈춘다
    await queue.flush(); // 또 실패
    expect((await loadQueue()).map((entry) => entry.item.lemma)).toEqual(['一', '二']);

    expect(await queue.flush()).toEqual({ sent: 2, dropped: 0, remaining: 0 });
    expect(lemmas()).toEqual(['一', '一', '一', '一', '二']);
  });

  it.each([
    ['a redirect to a login page', error('auth')],
    ['a missing endpoint', error('not_found')],
    ['an HTML error page', error('server', { retryable: true })],
    ['an unexpected conflict', error('server')],
  ])('never drops a word because of %s', async (_, result) => {
    const { client } = fakeClient(result, result);
    const queue = createVocabQueue({ client, ...options() });

    await queue.enqueue(item('一'));
    await queue.flush();

    expect(await loadQueue()).toHaveLength(1);
  });

  it('drops only words the server rejected', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { client } = fakeClient(error('invalid', { rejected: true }));
    const queue = createVocabQueue({ client, ...options() });

    await queue.enqueue(item('一'));

    expect(await queue.flush()).toMatchObject({ remaining: 0 });
    expect(await loadQueue()).toEqual([]);
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it('moves a word that keeps failing behind the others so they still get saved', async () => {
    await fakeBrowser.storage.local.set({
      vocabQueue: [
        { id: 'a', item: item('一'), queuedAt: 0, attempts: ROTATE_AFTER - 1 },
        { id: 'b', item: item('二'), queuedAt: 0, attempts: 0 },
      ],
    });
    const { client, lemmas } = fakeClient(error('server', { retryable: true }));
    const queue = createVocabQueue({ client, ...options() });

    expect(await queue.flush()).toEqual({ sent: 1, dropped: 0, remaining: 1 });

    expect(lemmas()).toEqual(['一', '二']);
    expect((await loadQueue()).map((entry) => [entry.id, entry.attempts])).toEqual([['a', 0]]);
  });

  it('counts failures of the head word before rotating it', async () => {
    const { client } = fakeClient(error('server', { retryable: true }), error('server', { retryable: true }));
    const queue = createVocabQueue({ client, ...options() });

    await queue.enqueue(item('一'));
    await queue.flush();

    expect((await loadQueue())[0]?.attempts).toBe(2);
  });

  it('never sends the same word twice when flushes overlap', async () => {
    const { client, lemmas } = fakeClient(offline());
    const queue = createVocabQueue({ client, ...options() });
    await queue.enqueue(item('一'));
    await queue.flush();

    await Promise.all([queue.flush(), queue.flush()]);

    expect(lemmas()).toEqual(['一', '一']);
  });

  it('reports words evicted beyond the queue limit', async () => {
    const { client } = fakeClient(...Array.from({ length: 10 }, offline));
    const queue = createVocabQueue({ client, maxQueued: 2, ...options() });

    await queue.enqueue(item('一'));
    await queue.enqueue(item('二'));
    expect(await queue.enqueue(item('三'))).toEqual({ queued: 2, evicted: 1 });
    await queue.flush();

    expect((await loadQueue()).map((entry) => entry.item.lemma)).toEqual(['二', '三']);
  });

  it('logs background flush failures instead of leaving them unhandled', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const client: ApiClient = {
      analyze: vi.fn(),
      getAnalysis: vi.fn(),
      saveVocab: vi.fn(async () => {
        throw new Error('boom');
      }),
    };
    const queue = createVocabQueue({ client, ...options() });

    await queue.enqueue(item('一'));
    await queue.flush().catch(() => {});

    expect(warn).toHaveBeenCalled();
    expect(await loadQueue()).toHaveLength(1);
  });

  it('treats corrupted storage as an empty queue', async () => {
    await fakeBrowser.storage.local.set({ vocabQueue: 'oops' });

    expect(await loadQueue()).toEqual([]);
  });
});
