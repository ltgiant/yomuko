import type { Analysis } from '@yomuko/contracts';
import { describe, expect, it, vi } from 'vitest';
import type { ArticleTarget } from '../adapters/types';
import { type ApiResult, type ClientError, failure } from '../api/client';
import type { ExtensionMessage } from '../api/messages';
import { fixtureAnalysis } from '../hit-test/test-helpers';
import { MAX_TEXT_LENGTH, type SessionStatus, contentHash, startAnalysisSession } from './session';

const target: ArticleTarget = {
  source: 'nhk-easy',
  externalId: '20990101de00001',
  url: 'https://news.web.nhk/news/easy/20990101de00001/20990101de00001.html',
  blocks: [],
};
const ID = `an_${'a'.repeat(32)}`;
const pending: Analysis = { ...fixtureAnalysis, analysisId: ID, glossStatus: 'pending' };
const ready: Analysis = {
  ...pending,
  glossStatus: 'ready',
  gloss: { tokens: [], sentences: [{ s: 0, translationKo: '번역' }], grammar: [] },
};

const ok = (data: Analysis): ApiResult<Analysis> => ({ ok: true, data });
const fail = (
  kind: ClientError['kind'],
  retryable: boolean,
  retryAfterMs?: number,
): ApiResult<Analysis> => failure(kind, kind, kind, { retryable, retryAfterMs });

function scripted(...results: ApiResult<Analysis>[]) {
  const messages: ExtensionMessage[] = [];
  const send = vi.fn(async (message: ExtensionMessage) => {
    messages.push(message);
    return results.shift() ?? fail('network', true);
  });
  return { send, messages };
}

async function run(
  results: ApiResult<Analysis>[],
  { text = '本文', pollTimeoutMs = 60_000, signal = new AbortController().signal } = {},
) {
  const { send, messages } = scripted(...results);
  const analyses: Analysis[] = [];
  const statuses: SessionStatus[] = [];
  let clock = 0;
  const sleeps: number[] = [];
  const session = startAnalysisSession({
    target,
    text,
    signal,
    send,
    onAnalysis: (analysis) => analyses.push(analysis),
    onStatus: (status) => statuses.push(status),
    pollIntervalMs: 2000,
    pollTimeoutMs,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
  });
  await session.done;
  return { session, send, messages, analyses, statuses, sleeps };
}

describe('contentHash', () => {
  it('matches the worker format (sha256 of UTF-8)', async () => {
    expect(await contentHash('あ')).toBe(
      'sha256:dc5a4d3d82f7e15792959dc661538ae0e541ce66494516f5c9cfd9cd3308494d',
    );
  });
});

describe('startAnalysisSession', () => {
  it('sends the article with its hash and reports the analysis', async () => {
    const { messages, analyses, statuses } = await run([ok({ ...fixtureAnalysis })]);

    expect(messages[0]).toEqual({
      type: 'yomuko:analyze',
      request: {
        source: 'nhk-easy',
        externalId: '20990101de00001',
        url: target.url,
        text: '本文',
        contentHash: await contentHash('本文'),
      },
    });
    expect(analyses).toHaveLength(1);
    expect(statuses).toEqual([{ state: 'loading' }, { state: 'ready', glossStatus: 'disabled' }]);
  });

  it('polls every 2 seconds while the gloss is pending and reports each change', async () => {
    const { messages, analyses, statuses } = await run([ok(pending), ok(pending), ok(ready)]);

    expect(messages.slice(1)).toEqual([
      { type: 'yomuko:getAnalysis', analysisId: ID },
      { type: 'yomuko:getAnalysis', analysisId: ID },
    ]);
    expect(analyses.map((analysis) => analysis.glossStatus)).toEqual(['pending', 'ready']);
    expect(statuses.at(-1)).toEqual({ state: 'ready', glossStatus: 'ready' });
  });

  it('keeps polling through temporary failures', async () => {
    const { analyses } = await run([ok(pending), fail('network', true), ok(ready)]);

    expect(analyses.map((analysis) => analysis.glossStatus)).toEqual(['pending', 'ready']);
  });

  it.each([
    ['not_found', '분석을 다시 불러와야 합니다', true],
    ['auth', '확장 연결이 만료됐습니다', false],
    ['invalid', '문맥 풀이를 확인하지 못했습니다', false],
  ] as const)('reports a permanent %s failure while polling', async (kind, message, retryable) => {
    const { send, statuses } = await run([ok(pending), fail(kind, false)]);

    expect(send).toHaveBeenCalledTimes(2);
    expect(statuses.at(-1)).toEqual({ state: 'error', message, retryable, code: kind });
  });

  it('waits as long as the server asks before polling again, within limits', async () => {
    const { sleeps } = await run([
      ok(pending),
      fail('unavailable', true, 5000),
      fail('unavailable', true, 120_000),
      ok(ready),
    ]);

    expect(sleeps).toEqual([2000, 5000, 30_000]);
  });

  it('explains a missing web app permission (Safari)', async () => {
    const { statuses } = await run([fail('permission', true)]);

    expect(statuses.at(-1)).toEqual({
      state: 'error',
      message: '확장 설정에서 YomuKo 웹 앱 접근을 허용해 주세요',
      retryable: true,
      code: 'permission',
    });
  });

  it('gives up after 60 seconds with a retryable status', async () => {
    const results = [ok(pending), ...Array.from({ length: 40 }, () => ok(pending))];

    const { send, statuses } = await run(results);

    expect(send).toHaveBeenCalledTimes(1 + 30);
    expect(statuses.at(-1)).toEqual({
      state: 'error',
      message: '문맥 풀이가 늦어지고 있습니다',
      retryable: true,
    });
  });

  it('reports a failed analysis request', async () => {
    const { statuses, analyses } = await run([fail('network', true)]);

    expect(analyses).toHaveLength(0);
    expect(statuses.at(-1)).toEqual({
      state: 'error',
      message: '서버에 연결하지 못했습니다',
      code: 'network',
      retryable: true,
    });
  });

  it.each([
    ['', '본문이 비어 있습니다'],
    ['あ'.repeat(MAX_TEXT_LENGTH + 1), '본문이 너무 길어 분석하지 않습니다'],
  ])('does not send unusable text (%#)', async (text, message) => {
    const { send, statuses } = await run([], { text });

    expect(send).not.toHaveBeenCalled();
    expect(statuses.at(-1)).toEqual({ state: 'error', message, retryable: false });
  });

  it('ignores responses that are not analyses', async () => {
    const { analyses, statuses } = await run([
      { ok: true, data: { nope: true } as unknown as Analysis },
    ]);

    expect(analyses).toHaveLength(0);
    expect(statuses.at(-1)).toMatchObject({ state: 'error', retryable: true });
  });

  it('retries the whole request on demand, once at a time', async () => {
    const { session, send, analyses } = await run([fail('network', true), ok(fixtureAnalysis)]);

    session.retry();
    session.retry(); // 진행 중이면 무시한다
    await session.done;

    expect(send).toHaveBeenCalledTimes(2);
    expect(analyses).toHaveLength(1);
  });

  it('stops quietly when aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    const { send, statuses } = await run([ok(pending)], { signal: controller.signal });

    expect(send).not.toHaveBeenCalled();
    expect(statuses).toEqual([]);
  });

  it('waits with real timers by default and wakes up when aborted', async () => {
    const controller = new AbortController();
    const { send } = scripted(ok(pending));
    const session = startAnalysisSession({
      target,
      text: '本文',
      signal: controller.signal,
      send,
      onAnalysis: () => controller.abort(), // 폴링 대기 중에 중단된다
      onStatus: () => {},
      pollIntervalMs: 60_000,
    });

    await session.done;

    expect(send).toHaveBeenCalledOnce();
  });

  it('turns a rejected message into a retryable error', async () => {
    const statuses: SessionStatus[] = [];
    const session = startAnalysisSession({
      target,
      text: '本文',
      signal: new AbortController().signal,
      send: () => Promise.reject(new Error('Extension context invalidated.')),
      onAnalysis: () => {},
      onStatus: (status) => statuses.push(status),
    });
    await session.done;

    expect(statuses.at(-1)).toMatchObject({ state: 'error', retryable: true });
  });
});
