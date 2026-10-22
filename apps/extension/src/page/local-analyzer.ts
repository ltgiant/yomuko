import type { Analysis } from '@yomuko/contracts';
import { type Messenger, isAnalysis } from '../analysis/messenger';

/** 서비스 워커의 로컬 사전 분석 (ADR-9). 실패하면 null — 팝업은 그냥 뜨지 않는다 */
export function localAnalyzer(send: Messenger): (text: string) => Promise<Analysis | null> {
  return async (text) => {
    try {
      const result = await send({ type: 'yomuko:analyzeLocal', text });
      return result.ok && isAnalysis(result.data) ? result.data : null;
    } catch {
      return null; // 확장이 업데이트돼 연결이 끊긴 경우 등
    }
  };
}
