import type { SourceAdapter } from '../adapters/types';
import { type SyncedSetting, openSyncedSetting } from '../settings/synced';
import { isShortcut } from '../ui/shortcut';
import { DEFAULT_FURIGANA_MODE, type FuriganaMode, nextFuriganaMode } from './mode';
import { loadFuriganaMode, saveFuriganaMode, watchFuriganaMode } from './settings';
import { applyFuriganaMode } from './style';
import { type FuriganaToolbar, type ToolbarOptions, createFuriganaToolbar } from './toolbar';

export interface FuriganaControlsOptions {
  doc: Document;
  adapter: SourceAdapter;
  /**
   * 콘텐츠 스크립트 컨텍스트가 무효화되면 중단된다(ctx.signal). WXT는 컨텍스트를 확인할 때만
   * 무효화를 알아채므로 content script가 주기적으로 확인한다. 그때 페이지를 원래대로 되돌린다.
   */
  signal: AbortSignal;
  /** 기사를 기다리는 동안 미리 읽어 둔 모드 (없으면 여기서 읽는다) */
  initialMode?: Promise<FuriganaMode>;
  saveDelayMs?: number;
  createToolbar?: (doc: Document, options: ToolbarOptions) => FuriganaToolbar;
}

export interface FuriganaControls {
  /** 다른 기능(사전 모드 등)이 토글을 덧붙이는 툴바 */
  readonly toolbar: FuriganaToolbar;
}

const FURIGANA_STORE = { load: loadFuriganaMode, save: saveFuriganaMode, watch: watchFuriganaMode };

/**
 * 후리가나 3모드(F1, task 3.3): 저장된 모드 적용, 툴바, `f` 키, 다른 탭과의 동기화,
 * 페이지 자체 토글 반영. 사용자가 고른 모드(툴바·키·페이지 버튼)는 storage.sync에 저장한다.
 * 시작 전에 중단됐으면 null.
 */
export async function startFuriganaControls({
  doc,
  adapter,
  signal,
  initialMode,
  saveDelayMs,
  createToolbar = createFuriganaToolbar,
}: FuriganaControlsOptions): Promise<FuriganaControls | null> {
  if (signal.aborted) return null;
  let toolbar: FuriganaToolbar | null = null;
  const show = (next: FuriganaMode): void => {
    applyFuriganaMode(doc, next);
    toolbar?.setMode(next);
  };
  const setting: SyncedSetting<FuriganaMode> = await openSyncedSetting(FURIGANA_STORE, {
    fallback: DEFAULT_FURIGANA_MODE,
    initial: initialMode,
    saveDelayMs,
    onExternalChange: show,
  });
  if (signal.aborted) {
    setting.dispose();
    return null;
  }

  // 정리 작업은 만드는 즉시 등록한다. 시작 도중 예외가 나도 페이지를 되돌릴 수 있게
  const cleanups: (() => void)[] = [() => setting.dispose()];
  signal.addEventListener(
    'abort',
    () => {
      // DOM 복원이 먼저다(나중에 넣은 것부터). 설정 구독 해제는 맨 마지막
      for (const cleanup of cleanups.reverse()) cleanup();
    },
    { once: true },
  );

  const choose = (next: FuriganaMode): void => {
    setting.set(next);
    show(next);
  };
  const created = createToolbar(doc, { mode: setting.get(), onSelect: choose });
  toolbar = created;
  cleanups.push(() => applyFuriganaMode(doc, null), () => created.destroy());
  applyFuriganaMode(doc, setting.get());

  doc.addEventListener(
    'keydown',
    (event) => {
      if (isShortcut(event, 'f')) choose(nextFuriganaMode(setting.get()));
    },
    { signal },
  );
  const stopNative = adapter.watchNativeFurigana?.(doc, (shown) =>
    choose(shown ? 'always' : 'never'),
  );
  if (stopNative) cleanups.push(stopNative);
  return { toolbar: created };
}
