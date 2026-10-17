import { describe, expect, it, vi } from 'vitest';
import { failure } from '../api/client';
import { OCR_APP_FAILED } from './native-ocr';
import { imageOcr, isAppFailure } from './ocr-client';

describe('imageOcr', () => {
  it('asks the service worker and checks the answer', async () => {
    const result = { width: 1, height: 1, lines: [] };
    const send = vi.fn(async () => ({ ok: true as const, data: result }));

    expect(await imageOcr(send)('https://a/b.png')).toEqual(result);
    expect(send).toHaveBeenCalledWith({ type: 'yomuko:ocrImage', url: 'https://a/b.png' });
  });

  it('answers null for images without text and throws on failures', async () => {
    expect(await imageOcr(async () => ({ ok: true as const, data: null }))('u')).toBeNull();
    await expect(
      imageOcr(async () => failure('server', 'ocr_failed', 'x', { retryable: true }))('u'),
    ).rejects.toThrow('ocr_failed');
  });

  it('tells a missing or broken app apart from one bad image', async () => {
    const fail = (code: string) =>
      imageOcr(async () => failure('unavailable', code, 'x', { retryable: true }))('u').catch((error: unknown) => error);

    expect(isAppFailure(await fail(OCR_APP_FAILED))).toBe(true);
    expect(isAppFailure(await fail('ocr_failed'))).toBe(false);
    expect(isAppFailure(new Error(OCR_APP_FAILED))).toBe(false);
  });
});
