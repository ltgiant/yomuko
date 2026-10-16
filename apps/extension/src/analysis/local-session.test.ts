import { describe, expect, it, vi } from 'vitest';
import { failure } from '../api/client';
import { fixtureAnalysis } from '../hit-test/test-helpers';
import { startLocalAnalysis } from './local-session';
import type { SessionStatus } from './session';

function start(send: Parameters<typeof startLocalAnalysis>[0]['send'], text = '本文') {
  const controller = new AbortController();
  const statuses: SessionStatus[] = [];
  const onAnalysis = vi.fn();
  const session = startLocalAnalysis({
    text,
    signal: controller.signal,
    send,
    onAnalysis,
    onStatus: (status) => statuses.push(status),
  });
  return { controller, statuses, onAnalysis, session };
}

describe('startLocalAnalysis', () => {
  it('asks the service worker to analyze on the device and reports the result', async () => {
    const send = vi.fn(async () => ({ ok: true as const, data: fixtureAnalysis }));
    const { statuses, onAnalysis, session } = start(send);

    await session.done;

    expect(send).toHaveBeenCalledWith({ type: 'yomuko:analyzeLocal', text: '本文' });
    expect(onAnalysis).toHaveBeenCalledWith(fixtureAnalysis);
    expect(statuses).toEqual([
      { state: 'loading' },
      { state: 'ready', glossStatus: fixtureAnalysis.glossStatus },
    ]);
  });

  it('shows the error and retries on request', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(
        failure('server', 'dictionary_unavailable', '사전을 읽지 못했습니다', { retryable: true }),
      )
      .mockResolvedValueOnce({ ok: true, data: fixtureAnalysis });
    const { statuses, onAnalysis, session } = start(send);
    await session.done;

    expect(statuses.at(-1)).toEqual({
      state: 'error',
      message: '사전을 읽지 못했습니다',
      retryable: true,
      code: 'dictionary_unavailable',
    });

    session.retry();
    session.retry(); // 진행 중이면 무시한다
    await session.done;

    expect(send).toHaveBeenCalledTimes(2);
    expect(onAnalysis).toHaveBeenCalledOnce();
  });

  it('treats a broken extension channel as a retryable error', async () => {
    const { statuses, session } = start(async () => {
      throw new Error('Extension context invalidated.');
    });
    await session.done;

    expect(statuses.at(-1)).toMatchObject({ state: 'error', retryable: true, code: 'extension' });
  });

  it('refuses text that is too long without asking', async () => {
    const send = vi.fn();
    const { statuses, session } = start(send, 'あ'.repeat(20_001));
    await session.done;

    expect(send).not.toHaveBeenCalled();
    expect(statuses).toEqual([
      { state: 'error', message: '본문이 너무 깁니다', retryable: false, code: 'too_large' },
    ]);
  });

  it('rejects a reply that is not an analysis', async () => {
    const { statuses, onAnalysis, session } = start(async () => ({ ok: true as const, data: { nope: 1 } }));
    await session.done;

    expect(onAnalysis).not.toHaveBeenCalled();
    expect(statuses.at(-1)).toMatchObject({ state: 'error', retryable: true, code: 'bad_response' });
  });

  it('gives up waiting when the service worker never answers', async () => {
    vi.useFakeTimers();
    const send = vi.fn(() => new Promise<never>(() => {}));
    const { statuses, session } = start(send);

    await vi.advanceTimersByTimeAsync(30_000);
    await session.done;
    session.retry();

    expect(statuses.at(-2)).toMatchObject({ state: 'error', retryable: true, code: 'timeout' });
    expect(send).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('reports a page that fails to show the analysis instead of a broken channel', async () => {
    const send = vi.fn(async () => ({ ok: true as const, data: fixtureAnalysis }));
    const controller = new AbortController();
    const statuses: SessionStatus[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const session = startLocalAnalysis({
      text: '本文',
      signal: controller.signal,
      send,
      onAnalysis: () => {
        throw new Error('render failed');
      },
      onStatus: (status) => statuses.push(status),
    });

    await session.done;

    expect(statuses.at(-1)).toMatchObject({ state: 'error', code: 'render' });
  });

  it('stays quiet after it is aborted', async () => {
    let answer: (value: unknown) => void = () => {};
    const send = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { controller, statuses, onAnalysis, session } = start(send as never);

    controller.abort();
    answer({ ok: true, data: fixtureAnalysis });
    await session.done;
    session.retry();

    expect(onAnalysis).not.toHaveBeenCalled();
    expect(statuses).toEqual([{ state: 'loading' }]);
    expect(send).toHaveBeenCalledOnce();
  });
});
