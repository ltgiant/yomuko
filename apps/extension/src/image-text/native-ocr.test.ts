import { describe, expect, it, vi } from 'vitest';
import type { OcrResult } from '../snapshot/payload';
import { NativeOcrError, createNativeOcr, toBase64 } from './native-ocr';

const RESULT: OcrResult = {
  width: 10,
  height: 5,
  lines: [{ text: '日本', x: 0, y: 0, width: 10, height: 5 }],
};

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PAGE = 'https://example.com/page';

function response(body: BodyInit | null, type: string | null = 'image/png', status = 200, extra: HeadersInit = {}) {
  const headers = new Headers(extra);
  if (type !== null) headers.set('Content-Type', type);
  return new Response(body, { status, headers });
}

function setup(overrides: Partial<Parameters<typeof createNativeOcr>[0]> = {}) {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => response(PNG));
  const sendNative = vi.fn(async (_message: { type: 'ocr'; image: string }): Promise<unknown> => ({ ok: true, ...RESULT }));
  const ocr = createNativeOcr({ fetch, sendNative, ...overrides });
  return { ocr, fetch, sendNative };
}

describe('createNativeOcr', () => {
  it('downloads the image and asks the app to read it on the device', async () => {
    const { ocr, fetch, sendNative } = setup();

    expect(await ocr('https://example.com/a.png', PAGE)).toEqual(RESULT);
    expect(fetch).toHaveBeenCalledWith('https://example.com/a.png', expect.objectContaining({ credentials: 'include' }));
    expect(sendNative).toHaveBeenCalledWith({ type: 'ocr', image: toBase64(PNG) });
  });

  it('sends no cookies to other sites and refuses private-network addresses', async () => {
    const { ocr, fetch } = setup();

    await ocr('https://cdn.example.net/a.png', PAGE);
    expect(fetch).toHaveBeenLastCalledWith('https://cdn.example.net/a.png', expect.objectContaining({ credentials: 'omit' }));

    expect(await ocr('http://192.168.0.1/cam.jpg', PAGE)).toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('drops images that were redirected to a private-network address', async () => {
    const redirected = response(PNG);
    Object.defineProperty(redirected, 'url', { value: 'http://127.0.0.1/secret.png' });
    const { ocr, sendNative } = setup({ fetch: vi.fn(async () => redirected) });

    expect(await ocr('https://cdn.example.net/a.png', PAGE)).toBeNull();
    expect(sendNative).not.toHaveBeenCalled();
  });

  it('does not carry cookies through a redirect; follows it again without them', async () => {
    const redirect = response(null);
    Object.defineProperty(redirect, 'type', { value: 'opaqueredirect' });
    const fetch = vi.fn().mockResolvedValueOnce(redirect).mockResolvedValue(response(PNG));
    const { ocr } = setup({ fetch });

    expect(await ocr('https://example.com/r.png', PAGE)).toEqual(RESULT);
    expect(fetch).toHaveBeenNthCalledWith(
      1,
      'https://example.com/r.png',
      expect.objectContaining({ credentials: 'include', redirect: 'manual' }),
    );
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      'https://example.com/r.png',
      expect.objectContaining({ credentials: 'omit', redirect: 'follow' }),
    );
  });

  it('tries again later when another site wants a login for its image', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response('', 'image/png', 403)).mockResolvedValue(response(PNG));
    const { ocr } = setup({ fetch });

    await expect(ocr('https://cdn.example.net/a.png', PAGE)).rejects.toThrow('403');
    expect(await ocr('https://cdn.example.net/a.png', PAGE)).toEqual(RESULT);
  });

  it('remembers results per image and shares a read in progress', async () => {
    const { ocr, fetch } = setup();

    await Promise.all([ocr('https://example.com/a.png', PAGE), ocr('https://example.com/a.png', PAGE)]);
    await ocr('https://example.com/a.png', PAGE);

    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each([
    ['a missing image', () => response('', 'image/png', 404)],
    ['an SVG', () => response('<svg/>', 'image/svg+xml')],
    ['a page that is not an image', () => response('<html>', 'text/html')],
    ['bytes that are not a known image format', () => response(new Uint8Array([1, 2, 3]))],
    ['an image declared larger than the limit', () => response(PNG, 'image/png', 200, { 'Content-Length': '99999999' })],
  ])('skips %s without asking the app, and remembers it', async (_name, make) => {
    const fetch = vi.fn(async () => make());
    const { ocr, sendNative } = setup({ fetch });

    expect(await ocr('https://example.com/a', PAGE)).toBeNull();
    expect(await ocr('https://example.com/a', PAGE)).toBeNull();
    expect(sendNative).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('accepts images served without a proper type when the bytes are an image', async () => {
    const { ocr } = setup({ fetch: vi.fn(async () => response(PNG, null)) });

    expect(await ocr('https://example.com/a', PAGE)).toEqual(RESULT);
  });

  it('stops downloading as soon as the image passes the limit', async () => {
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(pulled === 1 ? PNG : new Uint8Array(8));
      },
    });
    const { ocr, sendNative } = setup({ fetch: vi.fn(async () => response(body)), maxBytes: 20 });

    expect(await ocr('https://example.com/a.png', PAGE)).toBeNull();
    expect(pulled).toBeLessThan(6);
    expect(sendNative).not.toHaveBeenCalled();
  });

  it('treats server trouble as a failure to try again later', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response('', 'image/png', 503)).mockResolvedValue(response(PNG));
    const { ocr } = setup({ fetch });

    await expect(ocr('https://example.com/a.png', PAGE)).rejects.toThrow('503');
    expect(await ocr('https://example.com/a.png', PAGE)).toEqual(RESULT);
  });

  it('remembers images the app cannot decode as having no text', async () => {
    const sendNative = vi.fn(async () => ({ ok: false, error: 'unreadable' }));
    const { ocr } = setup({ sendNative });

    expect(await ocr('https://example.com/a.png', PAGE)).toBeNull();
    expect(await ocr('https://example.com/a.png', PAGE)).toBeNull();
    expect(sendNative).toHaveBeenCalledOnce();
  });

  it.each([
    ['a native failure', { ok: false, error: 'vision' }],
    ['a malformed answer', { ok: true, width: -1 }],
    ['no answer', undefined],
    ['no app to answer', new Error('no native host')],
  ])('passes on %s as an app failure so that it is not remembered', async (_name, answer) => {
    const sendNative = vi.fn();
    if (answer instanceof Error) sendNative.mockRejectedValueOnce(answer);
    else sendNative.mockResolvedValueOnce(answer);
    sendNative.mockResolvedValue({ ok: true, ...RESULT });
    const { ocr } = setup({ sendNative });

    await expect(ocr('https://example.com/a.png', PAGE)).rejects.toBeInstanceOf(NativeOcrError);
    expect(await ocr('https://example.com/a.png', PAGE)).toEqual(RESULT);
  });

  it('gives up on the app when it does not answer', async () => {
    vi.useFakeTimers();
    const { ocr } = setup({ sendNative: () => new Promise(() => {}), nativeTimeoutMs: 1000 });

    const result = ocr('https://example.com/a.png', PAGE);
    const failed = expect(result).rejects.toBeInstanceOf(NativeOcrError);
    await vi.advanceTimersByTimeAsync(1000);
    await failed;
    vi.useRealTimers();
  });

  it('does not let a slow download hold up the app', async () => {
    const sendNative = vi.fn(async () => ({ ok: true, ...RESULT }));
    const fetch = vi
      .fn()
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValue(response(PNG));
    const { ocr } = setup({ fetch, sendNative });

    void ocr('https://slow.example.com/a.png', PAGE);
    expect(await ocr('https://example.com/b.png', PAGE)).toEqual(RESULT);
  });

  it('reads one image at a time across all tabs', async () => {
    const finish: (() => void)[] = [];
    const sendNative = vi.fn(
      () =>
        new Promise<unknown>((resolve) => {
          finish.push(() => resolve({ ok: true, ...RESULT }));
        }),
    );
    const { ocr } = setup({ sendNative, maxNative: 1 });

    const a = ocr('https://example.com/a.png', PAGE);
    const b = ocr('https://example.com/b.png', PAGE);
    await vi.waitFor(() => expect(sendNative).toHaveBeenCalledTimes(1));

    finish[0]!();
    await a;
    await vi.waitFor(() => expect(sendNative).toHaveBeenCalledTimes(2));
    finish[1]!();
    await b;
  });
});

describe('toBase64', () => {
  it('encodes large buffers in chunks', () => {
    const bytes = new Uint8Array(100_000).fill(65);

    expect(toBase64(bytes)).toBe(btoa('A'.repeat(100_000)));
  });
});
