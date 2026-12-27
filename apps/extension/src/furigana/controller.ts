import { DEFAULT_FURIGANA_MODE, type FuriganaMode } from './mode';
import { loadFuriganaMode, watchFuriganaMode } from './settings';
import { applyFuriganaMode } from './style';

export interface FuriganaModeOptions {
  doc: Document;
  /**
   * 콘텐츠 스크립트 컨텍스트가 무효화되면 중단된다(ctx.signal). WXT는 컨텍스트를 확인할 때만
   * 무효화를 알아채므로 content script가 주기적으로 확인한다. 그때 페이지를 원래대로 되돌린다.
   */
  signal: AbortSignal;
  load?: () => Promise<FuriganaMode>;
  watch?: (onChange: (mode: FuriganaMode) => void) => () => void;
}

/**
 * 후리가나 모드(F1): 저장된 모드를 원문에 ruby가 있는 모든 페이지에 적용하고, 설정 화면(확장
 * 팝업)에서 바꾸면 열린 페이지도 따라간다. 사이트별 어댑터는 두지 않는다 (ADR-10)
 */
export async function startFuriganaMode({
  doc,
  signal,
  load = loadFuriganaMode,
  watch = watchFuriganaMode,
}: FuriganaModeOptions): Promise<void> {
  if (signal.aborted) return;
  let changed = false; // 읽는 동안 바뀐 값이 있으면 읽은 값이 그보다 오래됐다
  const stop = watch((mode) => {
    changed = true;
    applyFuriganaMode(doc, mode);
  });
  signal.addEventListener(
    'abort',
    () => {
      // DOM 복원이 먼저다. 무효화된 컨텍스트에서는 확장 API 해제가 던질 수 있다
      applyFuriganaMode(doc, null);
      try {
        stop();
      } catch {
        // 컨텍스트가 사라지면 리스너도 함께 사라진다
      }
    },
    { once: true },
  );
  const saved = await load().catch((error: unknown) => {
    console.warn('[YomuKo] 후리가나 설정을 읽지 못해 기본값을 씁니다', error);
    return DEFAULT_FURIGANA_MODE;
  });
  if (!changed && !signal.aborted) applyFuriganaMode(doc, saved);
}
