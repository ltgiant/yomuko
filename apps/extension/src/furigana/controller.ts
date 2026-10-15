import type { SourceAdapter } from '../adapters/types';
import { DEFAULT_FURIGANA_MODE, type FuriganaMode, nextFuriganaMode } from './mode';
import { loadFuriganaMode, saveFuriganaMode, watchFuriganaMode } from './settings';
import { isFuriganaShortcut } from './shortcut';
import { applyFuriganaMode } from './style';
import { type FuriganaToolbar, type ToolbarOptions, createFuriganaToolbar } from './toolbar';

// storage.sync는 쓰기 횟수 제한(분당 120회)이 있어 연달아 바꾸면 마지막 값만 저장한다
const SAVE_DELAY_MS = 300;
// 우리가 쓴 값이 storage 변경 알림으로 되돌아오는 동안은 무시한다(연타 때 모드가 되돌아가지 않게)
const ECHO_WINDOW_MS = 2000;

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

async function resolveMode(initial: Promise<FuriganaMode> | undefined): Promise<FuriganaMode> {
  try {
    return await (initial ?? loadFuriganaMode());
  } catch (error) {
    console.warn('[YomuKo] 후리가나 모드를 읽지 못해 기본값을 씁니다', error);
    return DEFAULT_FURIGANA_MODE;
  }
}

/**
 * 후리가나 3모드(F1, task 3.3): 저장된 모드 적용, 툴바, `f` 키, 다른 탭과의 동기화,
 * 페이지 자체 토글 반영. 사용자가 고른 모드(툴바·키·페이지 버튼)는 storage.sync에 저장한다.
 */
export async function startFuriganaControls({
  doc,
  adapter,
  signal,
  initialMode,
  saveDelayMs = SAVE_DELAY_MS,
  createToolbar = createFuriganaToolbar,
}: FuriganaControlsOptions): Promise<void> {
  if (signal.aborted) return;
  let mode = await resolveMode(initialMode);
  if (signal.aborted) return;

  // 정리 작업은 만드는 즉시 등록한다. 시작 도중 예외가 나도 페이지를 되돌릴 수 있게
  const cleanups: (() => void)[] = [];
  signal.addEventListener(
    'abort',
    () => {
      // DOM 복원이 먼저다. 무효화된 컨텍스트에서는 확장 API 해제가 던질 수 있다
      for (const cleanup of cleanups.reverse()) {
        try {
          cleanup();
        } catch {
          // 컨텍스트가 사라져 해제할 리스너도 함께 사라졌다
        }
      }
    },
    { once: true },
  );

  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const ownWrites = new Map<FuriganaMode, number>();
  const toolbar = createToolbar(doc, { mode, onSelect: (next) => choose(next) });
  cleanups.push(() => applyFuriganaMode(doc, null), () => toolbar.destroy());
  cleanups.push(() => clearTimeout(saveTimer));

  const show = (next: FuriganaMode): void => {
    mode = next;
    applyFuriganaMode(doc, next);
    toolbar.setMode(next);
  };
  const choose = (next: FuriganaMode): void => {
    show(next);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      ownWrites.set(next, Date.now() + ECHO_WINDOW_MS);
      saveFuriganaMode(next).catch((error: unknown) => {
        // 저장에 실패해도 이 페이지에서는 바뀐 모드로 계속 보인다
        console.warn('[YomuKo] 후리가나 모드를 저장하지 못했습니다', error);
      });
    }, saveDelayMs);
  };

  applyFuriganaMode(doc, mode);
  doc.addEventListener(
    'keydown',
    (event) => {
      if (isFuriganaShortcut(event)) choose(nextFuriganaMode(mode));
    },
    { signal },
  );
  const unwatch = watchFuriganaMode((next) => {
    const echoUntil = ownWrites.get(next);
    if (echoUntil !== undefined && Date.now() < echoUntil) return;
    if (next !== mode) show(next);
  });
  cleanups.unshift(unwatch); // 확장 API 해제는 마지막에
  const stopNative = adapter.watchNativeFurigana?.(doc, (shown) =>
    choose(shown ? 'always' : 'never'),
  );
  if (stopNative) cleanups.push(stopNative);
}
