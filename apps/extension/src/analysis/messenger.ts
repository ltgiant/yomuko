import type { Analysis } from '@yomuko/contracts';
import type { ApiResult } from '../api/client';
import type { ExtensionMessage } from '../api/messages';

/** 서비스 워커로 보내는 메시지 (browser.runtime.sendMessage) */
export type Messenger = (message: ExtensionMessage) => Promise<ApiResult<unknown>>;

/** 서비스 워커가 돌려준 값이 분석 결과인지 (메시지 응답은 신뢰하지 않는다) */
export function isAnalysis(value: unknown): value is Analysis {
  const data = value as Partial<Analysis> | null;
  return (
    typeof data?.analysisId === 'string' &&
    Array.isArray(data.tokens) &&
    Array.isArray(data.sentences) &&
    typeof data.glossStatus === 'string'
  );
}
