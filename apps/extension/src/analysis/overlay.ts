import type { Analysis } from '@yomuko/contracts';
import type { FuriganaToolbar, ToolbarStatus } from '../furigana/toolbar';
import type { DictionaryPopup } from '../popup/controller';
import { type DictionaryModeOptions, startDictionaryMode } from '../popup/mode';
import type { TextMap } from '../text/text-map';
import { type Translation, type TranslationOptions, startTranslation as startTranslationDefault } from '../translation/controller';
import type { SessionStatus } from './session';

export interface OverlayOptions {
  doc: Document;
  map: TextMap;
  signal: AbortSignal;
  toolbar: FuriganaToolbar | null;
  /** 사전 출처 페이지. null이면 팝업에 넣지 않는다 (popup.ts CardOptions) */
  creditsUrl: string | null;
  /** 분석·풀이를 다시 요청한다 (번역 실패의 [재시도]) */
  retry(): void;
  startDictionary?: (options: DictionaryModeOptions) => Promise<DictionaryPopup>;
  startTranslation?: (options: TranslationOptions) => Translation;
  /** 번역 토글을 둘지. 로컬 분석(ADR-9)은 문장 번역이 없어 끈다 */
  translation?: boolean;
}

export interface Overlay {
  /** 분석 세션이 받은 첫 분석과 풀이 갱신 */
  onAnalysis(analysis: Analysis): void;
}

/** 분석 결과를 단어 팝업(사전 모드)과 번역 토글에 연결한다 (task 3.7) */
export function createOverlay({
  doc,
  map,
  signal,
  toolbar,
  creditsUrl,
  retry,
  startDictionary = startDictionaryMode,
  startTranslation = startTranslationDefault,
  translation: withTranslation = true,
}: OverlayOptions): Overlay {
  let dictionary: Promise<DictionaryPopup> | null = null;
  let translation: Translation | null = null;
  return {
    onAnalysis(analysis) {
      if (dictionary === null) {
        dictionary = startDictionary({ doc, map, analysis, signal, creditsUrl, toolbar });
        dictionary.catch((error: unknown) => console.warn('[YomuKo] 단어 팝업을 시작하지 못했습니다', error));
        if (withTranslation) {
          translation = startTranslation({ doc, map, analysis, signal, toolbar, onRetry: retry });
        }
        return;
      }
      // 사전 모드가 저장된 설정을 읽는 동안 온 갱신도 순서대로 전한다
      dictionary.then((popup) => popup.setAnalysis(analysis)).catch(() => {});
      translation?.setAnalysis(analysis);
    },
  };
}

/** 분석 세션 상태를 툴바 표시로 바꾼다. 준비되면 숨긴다 */
export function toolbarStatus(status: SessionStatus, retry: () => void): ToolbarStatus | null {
  if (status.state === 'loading') return { state: 'loading' };
  if (status.state === 'ready') return null;
  const base = status.code
    ? { state: 'error' as const, message: status.message, code: status.code }
    : { state: 'error' as const, message: status.message };
  return status.retryable ? { ...base, onRetry: retry } : base;
}
