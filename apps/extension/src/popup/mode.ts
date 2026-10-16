import type { Analysis } from '@yomuko/contracts';
import type { FuriganaToolbar } from '../furigana/toolbar';
import { openSyncedSetting } from '../settings/synced';
import type { TextMap } from '../text/text-map';
import { isShortcut } from '../ui/shortcut';
import { type DictionaryPopup, type DictionaryPopupOptions, startDictionaryPopup } from './controller';
import { loadDictionaryEnabled, saveDictionaryEnabled, watchDictionaryEnabled } from './settings';

export interface DictionaryModeOptions {
  doc: Document;
  map: TextMap;
  analysis: Analysis;
  /** 무효화되면 팝업과 툴바 토글을 없앤다 */
  signal: AbortSignal;
  /** 사전 출처 페이지. null이면 팝업에 넣지 않는다 (popup.ts CardOptions) */
  creditsUrl: string | null;
  /** 켜고 끄는 버튼을 덧붙일 툴바 */
  toolbar: FuriganaToolbar | null;
  initialEnabled?: Promise<boolean>;
  saveDelayMs?: number;
  startPopup?: (options: DictionaryPopupOptions) => DictionaryPopup;
}

const DICTIONARY_STORE = {
  load: loadDictionaryEnabled,
  save: saveDictionaryEnabled,
  watch: watchDictionaryEnabled,
};

/**
 * 사전 모드 (F2 전제조건): `d` 키와 툴바 버튼으로 단어 팝업을 켜고 끈다. 끄면 하이라이트와 팝업이
 * 모두 사라진다. 선택은 storage.sync에 저장한다.
 */
export async function startDictionaryMode({
  doc,
  map,
  analysis: initial,
  signal,
  creditsUrl,
  toolbar,
  initialEnabled,
  saveDelayMs,
  startPopup = startDictionaryPopup,
}: DictionaryModeOptions): Promise<DictionaryPopup> {
  let analysis = initial;
  let running: { controller: AbortController; popup: DictionaryPopup } | null = null;
  const handle: DictionaryPopup = {
    setAnalysis(next) {
      analysis = next;
      running?.popup.setAnalysis(next);
    },
  };
  if (signal.aborted) return handle;

  const apply = (enabled: boolean): void => {
    toggle?.setPressed(enabled);
    if (enabled && running === null && !signal.aborted) {
      const controller = new AbortController();
      running = {
        controller,
        popup: startPopup({ doc, map, analysis, signal: controller.signal, creditsUrl }),
      };
    } else if (!enabled && running !== null) {
      running.controller.abort();
      running = null;
    }
  };
  let toggle: ReturnType<FuriganaToolbar['addToggle']> | null = null;
  const setting = await openSyncedSetting(DICTIONARY_STORE, {
    fallback: true,
    initial: initialEnabled,
    saveDelayMs,
    onExternalChange: apply,
  });
  if (signal.aborted) {
    setting.dispose();
    return handle;
  }

  const choose = (enabled: boolean): void => {
    setting.set(enabled);
    apply(enabled);
  };
  toggle =
    toolbar?.addToggle({
      label: '사전',
      title: '단어 팝업 사전 (d 키로 켜고 끄기)',
      shortcut: 'd',
      pressed: setting.get(),
      onToggle: choose,
    }) ?? null;
  doc.addEventListener(
    'keydown',
    (event) => {
      if (isShortcut(event, 'd')) choose(!setting.get());
    },
    { signal },
  );
  signal.addEventListener(
    'abort',
    () => {
      running?.controller.abort();
      running = null;
      toggle?.remove();
      setting.dispose();
    },
    { once: true },
  );
  apply(setting.get());
  return handle;
}
