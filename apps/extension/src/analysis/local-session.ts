import type { Analysis } from '@yomuko/contracts';
import type { ApiResult } from '../api/client';
import {
  type AnalysisSession,
  MAX_TEXT_LENGTH,
  type Messenger,
  type SessionStatus,
  isAnalysis,
} from './session';

/** Safari가 응답 없이 연결을 놓아도 로딩에 머물지 않게 기다리는 상한 */
export const LOCAL_TIMEOUT_MS = 30_000;

export interface LocalAnalysisOptions {
  /** 텍스트 맵이 만든 본문 */
  text: string;
  signal: AbortSignal;
  /** 서비스 워커로 보내는 메시지 (browser.runtime.sendMessage) */
  send: Messenger;
  onAnalysis(analysis: Analysis): void;
  onStatus(status: SessionStatus): void;
  timeoutMs?: number;
}

const TIMED_OUT = Symbol('timeout');

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const error = (message: string, code: string, retryable = true): SessionStatus => ({
  state: 'error',
  message,
  retryable,
  code,
});

/**
 * 본문을 서버로 보내지 않고 서비스 워커의 로컬 사전으로 분석한다 (ADR-9, task L3).
 * 서버 세션(startAnalysisSession)과 같은 상태를 알려 툴바·재시도를 그대로 쓴다.
 */
export function startLocalAnalysis({
  text,
  signal,
  send,
  onAnalysis,
  onStatus,
  timeoutMs = LOCAL_TIMEOUT_MS,
}: LocalAnalysisOptions): AnalysisSession {
  let running: Promise<void> | null = null;

  const analyze = async (): Promise<SessionStatus | null> => {
    if (text.length > MAX_TEXT_LENGTH) return error('본문이 너무 깁니다', 'too_large', false);
    onStatus({ state: 'loading' });
    let result: ApiResult<unknown> | typeof TIMED_OUT;
    try {
      result = await withTimeout(send({ type: 'yomuko:analyzeLocal', text }), timeoutMs);
    } catch {
      // 확장이 업데이트되면 이 페이지의 연결이 끊긴다. 새로 고치면 다시 붙는다
      return signal.aborted ? null : error('확장과 연결이 끊겼습니다', 'extension');
    }
    if (signal.aborted) return null;
    if (result === TIMED_OUT) return error('분석이 너무 오래 걸립니다', 'timeout');
    if (!result.ok) {
      const { message, retryable, code } = result.error;
      return { state: 'error', message, retryable, code };
    }
    if (!isAnalysis(result.data)) return error('분석 결과를 읽지 못했습니다', 'bad_response');
    try {
      onAnalysis(result.data);
    } catch (cause) {
      console.error('[YomuKo] 분석을 화면에 붙이지 못했습니다', cause);
      return error('분석을 화면에 표시하지 못했습니다', 'render');
    }
    return { state: 'ready', glossStatus: result.data.glossStatus };
  };

  const start = (): Promise<void> => {
    running = analyze()
      .then((status) => {
        if (status !== null && !signal.aborted) onStatus(status);
      })
      .catch((cause: unknown) => console.error('[YomuKo] 분석 상태를 알리지 못했습니다', cause))
      .finally(() => {
        running = null;
      });
    return running;
  };

  const session = {
    done: start(),
    retry() {
      if (running !== null || signal.aborted) return;
      session.done = start();
    },
  };
  return session;
}
