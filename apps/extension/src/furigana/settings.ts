import { storage } from 'wxt/utils/storage';
import { DEFAULT_FURIGANA_MODE, type FuriganaMode, parseFuriganaMode } from './mode';

/** storage.sync 키. Safari는 sync 영역을 기기 간에 동기화하지 않으므로 기기별 설정이 된다 */
export const FURIGANA_STORAGE_KEY = 'furiganaMode';

const item = storage.defineItem<unknown>(`sync:${FURIGANA_STORAGE_KEY}`, {
  fallback: DEFAULT_FURIGANA_MODE,
});

export async function loadFuriganaMode(): Promise<FuriganaMode> {
  return parseFuriganaMode(await item.getValue());
}

export async function saveFuriganaMode(mode: FuriganaMode): Promise<void> {
  await item.setValue(mode);
}

/** 다른 탭·팝업에서 바꾼 모드를 받는다. 반환값을 부르면 그만 받는다 */
export function watchFuriganaMode(onChange: (mode: FuriganaMode) => void): () => void {
  return item.watch((value) => onChange(parseFuriganaMode(value)));
}
