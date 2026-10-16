import type { Analysis, AnalyzeRequest } from '@yomuko/contracts';
import type { ArticleTarget } from '../adapters/types';
import { type ApiResult, type ClientError, failure } from '../api/client';
import type { ExtensionMessage } from '../api/messages';

/** 워커가 받는 본문 길이 상한 (services/worker tokenize.MAX_TEXT_LENGTH) */
export const MAX_TEXT_LENGTH = 20_000;
const POLL_INTERVAL_MS = 2_000;
const POLL_TIMEOUT_MS = 60_000;
const MAX_RETRY_AFTER_MS = 30_000;

export type Messenger = (message: ExtensionMessage) => Promise<ApiResult<unknown>>;

export type SessionStatus =
  | { state: 'loading' }
  | { state: 'ready'; glossStatus: Analysis['glossStatus'] }
  /** code: 원인을 알려 주는 짧은 코드 (API 오류 코드 등, 문제 보고용) */
  | { state: 'error'; message: string; retryable: boolean; code?: string };

export interface AnalysisSessionOptions {
  target: ArticleTarget;
  /** 텍스트 맵이 만든 본문 */
  text: string;
  signal: AbortSignal;
  /** 서비스 워커로 보내는 메시지 (browser.runtime.sendMessage) */
  send: Messenger;
  /** 첫 분석과 이후 풀이 갱신마다 */
  onAnalysis(analysis: Analysis): void;
  onStatus(status: SessionStatus): void;
  pollIntervalMs?: number;
  pollTimeoutMs?: number;
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

export interface AnalysisSession {
  /** 실패했거나 풀이가 늦어질 때 처음부터 다시 요청한다 (진행 중이면 무시) */
  retry(): void;
  /** 지금 진행 중인 요청·폴링이 끝나면 풀린다 */
  readonly done: Promise<void>;
}

/** 워커와 같은 형식의 본문 해시: "sha256:" + UTF-8 바이트의 SHA-256 16진수 */
export async function contentHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `sha256:${hex}`;
}

const sleepFor = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    // 이미 중단됐으면 abort 이벤트가 다시 오지 않으므로 바로 끝낸다
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

const MESSAGES: Partial<Record<ClientError['kind'], string>> = {
  network: '서버에 연결하지 못했습니다',
  unavailable: '서버가 바쁩니다. 잠시 후 다시 시도하세요',
  auth: '확장 연결이 만료됐습니다',
  permission: '확장 설정에서 YomuKo 웹 앱 접근을 허용해 주세요',
  invalid: '이 기사는 분석할 수 없습니다',
  too_large: '본문이 너무 길어 분석하지 않습니다',
};

/** 폴링 중 더 기다려도 소용없는 실패 */
function pollFailure(error: ClientError): SessionStatus {
  const code = error.code;
  if (error.kind === 'not_found') {
    // 분석 캐시가 지워졌다. 처음부터 다시 요청하면 된다
    return { state: 'error', message: '분석을 다시 불러와야 합니다', retryable: true, code };
  }
  if (error.kind === 'auth') return { state: 'error', message: MESSAGES.auth!, retryable: false, code };
  return { state: 'error', message: '문맥 풀이를 확인하지 못했습니다', retryable: false, code };
}

export function isAnalysis(value: unknown): value is Analysis {
  const data = value as Partial<Analysis> | null;
  return (
    typeof data?.analysisId === 'string' &&
    Array.isArray(data.tokens) &&
    Array.isArray(data.sentences) &&
    typeof data.glossStatus === 'string'
  );
}

/**
 * 기사 분석 요청과 풀이 폴링 (task 3.7): 본문 해시를 붙여 분석을 요청하고, 풀이가 생성 중이면
 * 2초마다 최대 60초까지 다시 받아 바뀔 때마다 알린다.
 */
export function startAnalysisSession({
  target,
  text,
  signal,
  send,
  onAnalysis,
  onStatus,
  pollIntervalMs = POLL_INTERVAL_MS,
  pollTimeoutMs = POLL_TIMEOUT_MS,
  now = Date.now,
  sleep = sleepFor,
}: AnalysisSessionOptions): AnalysisSession {
  let running = false;

  const request = async (message: ExtensionMessage): Promise<ApiResult<unknown>> => {
    try {
      return await send(message);
    } catch {
      // 서비스 워커가 없거나 확장이 다시 로드됐다
      return failure('network', 'messaging', '확장과 연결하지 못했습니다', { retryable: true });
    }
  };
  const report = (status: SessionStatus): void => {
    if (!signal.aborted) onStatus(status);
  };

  const poll = async (first: Analysis): Promise<void> => {
    let last = first;
    let wait = pollIntervalMs;
    const deadline = now() + pollTimeoutMs;
    while (last.glossStatus === 'pending') {
      await sleep(wait, signal);
      wait = pollIntervalMs;
      if (signal.aborted) return;
      if (now() > deadline) {
        report({ state: 'error', message: '문맥 풀이가 늦어지고 있습니다', retryable: true });
        return;
      }
      const result = await request({ type: 'yomuko:getAnalysis', analysisId: last.analysisId });
      if (signal.aborted) return;
      if (!result.ok) {
        if (!result.error.retryable) return report(pollFailure(result.error));
        // 서버가 기다리라고 한 만큼 기다린다 (너무 길면 상한까지만)
        wait = Math.min(Math.max(pollIntervalMs, result.error.retryAfterMs ?? 0), MAX_RETRY_AFTER_MS);
        continue;
      }
      if (!isAnalysis(result.data)) continue;
      const next = result.data;
      if (next.glossStatus === last.glossStatus && JSON.stringify(next.gloss) === JSON.stringify(last.gloss)) {
        continue;
      }
      last = next;
      onAnalysis(next);
      report({ state: 'ready', glossStatus: next.glossStatus });
    }
  };

  const run = async (): Promise<void> => {
    if (signal.aborted) return;
    report({ state: 'loading' });
    if (text.trim() === '') {
      return report({ state: 'error', message: '본문이 비어 있습니다', retryable: false });
    }
    if (text.length > MAX_TEXT_LENGTH) {
      return report({ state: 'error', message: '본문이 너무 길어 분석하지 않습니다', retryable: false });
    }
    const analyzeRequest: AnalyzeRequest = {
      source: target.source,
      externalId: target.externalId,
      url: target.url,
      text,
      contentHash: await contentHash(text),
    };
    const result = await request({ type: 'yomuko:analyze', request: analyzeRequest });
    if (signal.aborted) return;
    if (!result.ok) {
      return report({
        state: 'error',
        message: MESSAGES[result.error.kind] ?? '분석을 불러오지 못했습니다',
        retryable: result.error.retryable,
        code: result.error.code,
      });
    }
    if (!isAnalysis(result.data)) {
      return report({ state: 'error', message: '분석 응답을 읽지 못했습니다', retryable: true });
    }
    onAnalysis(result.data);
    report({ state: 'ready', glossStatus: result.data.glossStatus });
    await poll(result.data);
  };

  const session = {
    done: Promise.resolve(),
    retry() {
      if (running) return;
      start();
    },
  };
  const start = (): void => {
    running = true;
    session.done = run().finally(() => {
      running = false;
    });
  };
  start();
  return session;
}
