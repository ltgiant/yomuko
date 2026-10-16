import type { Analysis } from '@yomuko/contracts';
import { type AnalysisSession, MAX_TEXT_LENGTH, type Messenger, type SessionStatus } from './session';

export interface LocalAnalysisOptions {
  /** 텍스트 맵이 만든 본문 */
  text: string;
  signal: AbortSignal;
  /** 서비스 워커로 보내는 메시지 (browser.runtime.sendMessage) */
  send: Messenger;
  onAnalysis(analysis: Analysis): void;
  onStatus(status: SessionStatus): void;
}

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
}: LocalAnalysisOptions): AnalysisSession {
  let running: Promise<void> | null = null;

  const run = async (): Promise<void> => {
    if (text.length > MAX_TEXT_LENGTH) {
      onStatus({ state: 'error', message: '본문이 너무 깁니다', retryable: false, code: 'too_large' });
      return;
    }
    onStatus({ state: 'loading' });
    let status: SessionStatus;
    try {
      const result = await send({ type: 'yomuko:analyzeLocal', text });
      if (signal.aborted) return;
      if (result.ok) {
        const analysis = result.data as Analysis;
        onAnalysis(analysis);
        status = { state: 'ready', glossStatus: analysis.glossStatus };
      } else {
        const { message, retryable, code } = result.error;
        status = { state: 'error', message, retryable, code };
      }
    } catch {
      if (signal.aborted) return;
      // 확장이 업데이트되면 이 페이지의 연결이 끊긴다. 새로 고치면 다시 붙는다
      status = { state: 'error', message: '확장과 연결이 끊겼습니다', retryable: true, code: 'extension' };
    }
    onStatus(status);
  };

  const start = (): Promise<void> => {
    running = run().finally(() => {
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
