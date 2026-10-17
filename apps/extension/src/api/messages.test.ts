import type { AnalyzeRequest } from '@yomuko/contracts';
import { describe, expect, it, vi } from 'vitest';
import { fixtureAnalysis } from '../hit-test/test-helpers';
import type { ApiClient, VocabSaveRequest } from './client';
import { NativeOcrError } from '../image-text/native-ocr';
import { createMessageListener, handleMessage, isExtensionMessage } from './messages';
import type { VocabQueue } from './vocab-queue';

const EXTENSION_ID = 'yomuko-extension-id';
const request: AnalyzeRequest = {
  source: 'nhk-easy',
  externalId: 'a',
  url: 'https://news.web.nhk/news/easy/a/a.html',
  text: '本文',
  contentHash: `sha256:${'0'.repeat(64)}`,
};
const item: VocabSaveRequest = {
  lemma: '図書館',
  reading: 'としょかん',
  dictId: 1370420,
  meaningKo: '도서관',
  example: { text: '図書館で本を借りる。', url: request.url, analysisId: `an_${'a'.repeat(32)}`, sentenceIndex: 0 },
};

function deps(hasHostPermission = async () => true) {
  const client: ApiClient = {
    analyze: vi.fn(async () => ({ ok: true as const, data: fixtureAnalysis })),
    getAnalysis: vi.fn(async () => ({ ok: true as const, data: fixtureAnalysis })),
    saveVocab: vi.fn(),
  };
  const queue: VocabQueue = {
    enqueue: vi.fn(async () => ({ queued: 1, evicted: 0 })),
    flush: vi.fn(),
  };
  const analyzeLocally = vi.fn(async () => fixtureAnalysis);
  const ocrImage = vi.fn(async () => ({ width: 1, height: 1, lines: [] }));
  return { server: { client, queue, hasHostPermission }, client, queue, analyzeLocally, ocrImage };
}

/** 로컬 분석 빌드의 서비스 워커: 서버 런타임이 없다 */
function localDeps() {
  const d = deps();
  return { ...d, server: null };
}

describe('isExtensionMessage', () => {
  it.each([
    [{ type: 'yomuko:analyze', request }, true],
    [{ type: 'yomuko:getAnalysis', analysisId: 'an_x' }, true],
    [{ type: 'yomuko:saveVocab', item }, true],
    [{ type: 'yomuko:saveVocab', item: { ...item, dictId: undefined } }, true],
    [{ type: 'yomuko:analyze' }, false],
    [{ type: 'yomuko:analyze', request: { ...request, text: 1 } }, false],
    [{ type: 'yomuko:getAnalysis', analysisId: 3 }, false],
    [{ type: 'yomuko:saveVocab', item: { lemma: 'a' } }, false],
    [{ type: 'yomuko:saveVocab', item: { ...item, lemma: 'あ'.repeat(101) } }, false],
    [{ type: 'yomuko:saveVocab', item: { ...item, dictId: 1.5 } }, false],
    [{ type: 'yomuko:saveVocab', item: { ...item, example: { ...item.example, sentenceIndex: -1 } } }, false],
    [{ type: 'yomuko:saveVocab', item: { ...item, example: { ...item.example, text: 'x'.repeat(2001) } } }, false],
    [{ type: 'yomuko:analyzeLocal', text: '本文' }, true],
    [{ type: 'yomuko:analyzeLocal', text: 'あ'.repeat(20_001) }, false],
    [{ type: 'yomuko:analyzeLocal' }, false],
    [{ type: 'yomuko:ocrImage', url: 'https://example.com/a.png' }, true],
    [{ type: 'yomuko:ocrImage', url: 'file:///etc/passwd' }, false],
    [{ type: 'yomuko:ocrImage', url: 'data:image/png;base64,AAAA' }, false],
    [{ type: 'yomuko:ocrImage', url: 'javascript:alert(1)' }, false],
    [{ type: 'yomuko:ocrImage', url: 'https://' + 'a'.repeat(5000) }, false],
    [{ type: 'yomuko:token', token: 't' }, false],
    [{ type: 'other' }, false],
    [null, false],
    ['yomuko:analyze', false],
  ])('checks %o', (message, expected) => {
    expect(isExtensionMessage(message)).toBe(expected);
  });
});

describe('handleMessage', () => {
  it('routes analysis requests with only the five request fields', async () => {
    const d = deps();

    expect(
      await handleMessage({ type: 'yomuko:analyze', request: { ...request, gloss: true } as AnalyzeRequest }, d),
    ).toEqual({ ok: true, data: fixtureAnalysis });
    await handleMessage({ type: 'yomuko:getAnalysis', analysisId: 'an_x' }, d);

    // gloss 여부는 BFF가 정한다. content script가 끼워 넣은 필드는 보내지 않는다
    expect(d.client.analyze).toHaveBeenCalledWith(request);
    expect(d.client.getAnalysis).toHaveBeenCalledWith('an_x');
  });

  it('asks for the web app permission when the browser has not granted it (Safari)', async () => {
    const d = deps(async () => false);

    expect(await handleMessage({ type: 'yomuko:analyze', request }, d)).toMatchObject({
      ok: false,
      error: { kind: 'permission', retryable: true },
    });
    expect(d.client.analyze).not.toHaveBeenCalled();
  });

  it('still tries the request when the permission check itself fails', async () => {
    const d = deps(async () => {
      throw new Error('Invalid call to permissions.contains()');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(await handleMessage({ type: 'yomuko:analyze', request }, d)).toMatchObject({ ok: true });
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it('puts vocabulary saves in the offline queue and answers right away', async () => {
    const d = deps();

    expect(await handleMessage({ type: 'yomuko:saveVocab', item }, d)).toEqual({
      ok: true,
      data: { queued: 1, evicted: 0 },
    });
    expect(d.queue.enqueue).toHaveBeenCalledWith(item);
  });

  it('analyzes on the device without the web app permission', async () => {
    const d = deps(async () => false);

    expect(await handleMessage({ type: 'yomuko:analyzeLocal', text: '本文' }, d)).toEqual({
      ok: true,
      data: fixtureAnalysis,
    });
    expect(d.analyzeLocally).toHaveBeenCalledWith('本文');
    expect(d.client.analyze).not.toHaveBeenCalled();
  });

  it('reads image text on the device and reports native failures', async () => {
    const d = deps(async () => false);
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const sender = { id: EXTENSION_ID, url: 'https://example.com/frame', tab: { url: 'https://example.com/' } };
    expect(await handleMessage({ type: 'yomuko:ocrImage', url: 'https://example.com/a.png' }, d, sender)).toEqual({
      ok: true,
      data: { width: 1, height: 1, lines: [] },
    });
    // 이미지를 요청한 프레임 주소로 쿠키·사설망 정책을 정한다
    expect(d.ocrImage).toHaveBeenLastCalledWith('https://example.com/a.png', 'https://example.com/frame');
    await handleMessage({ type: 'yomuko:ocrImage', url: 'https://example.com/a.png' }, d, { tab: sender.tab });
    expect(d.ocrImage).toHaveBeenLastCalledWith('https://example.com/a.png', 'https://example.com/');
    await handleMessage({ type: 'yomuko:ocrImage', url: 'https://example.com/a.png' }, d);
    expect(d.ocrImage).toHaveBeenLastCalledWith('https://example.com/a.png', null);
    d.ocrImage.mockRejectedValueOnce(new Error('download'));
    expect(await handleMessage({ type: 'yomuko:ocrImage', url: 'https://example.com/a.png' }, d)).toMatchObject({
      ok: false,
      error: { kind: 'unavailable', code: 'ocr_failed', retryable: true },
    });
    d.ocrImage.mockRejectedValueOnce(new NativeOcrError('no native host'));
    expect(await handleMessage({ type: 'yomuko:ocrImage', url: 'https://example.com/a.png' }, d)).toMatchObject({
      ok: false,
      error: { code: 'ocr_app_failed' },
    });
  });

  it('reports a dictionary pack that cannot be read', async () => {
    const d = deps();
    d.analyzeLocally.mockRejectedValueOnce(new Error('dict/i/3.json: 404'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(await handleMessage({ type: 'yomuko:analyzeLocal', text: '本文' }, d)).toMatchObject({
      ok: false,
      error: { code: 'dictionary_unavailable', retryable: true },
    });
  });

  it('answers server messages with server_disabled in the local-only build', async () => {
    const d = localDeps();
    const serverMessages = [
      { type: 'yomuko:analyze', request },
      { type: 'yomuko:getAnalysis', analysisId: 'an_x' },
      { type: 'yomuko:saveVocab', item },
    ] as const;

    for (const message of serverMessages) {
      expect(await handleMessage(message, d)).toMatchObject({
        ok: false,
        error: { kind: 'unavailable', code: 'server_disabled', retryable: false },
      });
    }
    expect(d.client.analyze).not.toHaveBeenCalled();
    expect(d.queue.enqueue).not.toHaveBeenCalled();
    // 기기 안 분석·OCR은 그대로 된다
    expect(await handleMessage({ type: 'yomuko:analyzeLocal', text: '本文' }, d)).toEqual({
      ok: true,
      data: fixtureAnalysis,
    });
    expect(await handleMessage({ type: 'yomuko:ocrImage', url: 'https://example.com/a.png' }, d)).toEqual({
      ok: true,
      data: { width: 1, height: 1, lines: [] },
    });
  });

  it('turns unexpected exceptions into an error result', async () => {
    const d = deps();
    d.server.queue.enqueue = async () => {
      throw new Error('QUOTA_BYTES quota exceeded');
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(await handleMessage({ type: 'yomuko:saveVocab', item }, d)).toMatchObject({
      ok: false,
      error: { code: 'internal_error', retryable: true },
    });
  });
});

describe('createMessageListener', () => {
  it('answers our content scripts through sendResponse and keeps the channel open', async () => {
    const listener = createMessageListener(deps(), EXTENSION_ID);
    const sendResponse = vi.fn();

    const keepOpen = listener({ type: 'yomuko:analyze', request }, { id: EXTENSION_ID }, sendResponse);
    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalled());

    expect(keepOpen).toBe(true); // Chrome은 Promise 반환을 응답으로 쓰지 않는다
    expect(sendResponse).toHaveBeenCalledWith({ ok: true, data: fixtureAnalysis });
  });

  it('ignores other extensions and messages meant for other listeners', () => {
    const listener = createMessageListener(deps(), EXTENSION_ID);
    const sendResponse = vi.fn();

    expect(listener({ type: 'yomuko:analyze', request }, { id: 'evil' }, sendResponse)).toBeUndefined();
    expect(listener({ type: 'yomuko:token', token: 't' }, { id: EXTENSION_ID }, sendResponse)).toBeUndefined();
    expect(sendResponse).not.toHaveBeenCalled();
  });
});
