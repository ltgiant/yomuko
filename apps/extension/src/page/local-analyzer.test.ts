import { describe, expect, it, vi } from 'vitest';
import { failure } from '../api/client';
import { fixtureAnalysis } from '../hit-test/test-helpers';
import { localAnalyzer } from './local-analyzer';

describe('localAnalyzer', () => {
  it('asks the service worker for an on-device analysis', async () => {
    const send = vi.fn(async () => ({ ok: true as const, data: fixtureAnalysis }));

    expect(await localAnalyzer(send)('本文')).toBe(fixtureAnalysis);
    expect(send).toHaveBeenCalledWith({ type: 'yomuko:analyzeLocal', text: '本文' });
  });

  it.each([
    ['an error result', async () => failure('server', 'dictionary_unavailable', 'x', { retryable: true })],
    ['a malformed reply', async () => ({ ok: true as const, data: { nope: 1 } })],
    [
      'a broken channel',
      async () => {
        throw new Error('Extension context invalidated.');
      },
    ],
  ])('answers null for %s', async (_name, send) => {
    expect(await localAnalyzer(send as never)('本文')).toBeNull();
  });
});
