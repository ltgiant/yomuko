import { storage } from 'wxt/utils/storage';

/** 사전 모드(단어 팝업) 켜짐 여부. 기본은 켬 */
export const DICTIONARY_STORAGE_KEY = 'dictionaryEnabled';

const item = storage.defineItem<unknown>(`sync:${DICTIONARY_STORAGE_KEY}`, { fallback: true });

// storage 값은 신뢰하지 않는다: 불리언이 아니면 기본값(켬)
const parse = (value: unknown): boolean => (typeof value === 'boolean' ? value : true);

export async function loadDictionaryEnabled(): Promise<boolean> {
  return parse(await item.getValue());
}

export async function saveDictionaryEnabled(enabled: boolean): Promise<void> {
  await item.setValue(enabled);
}

export function watchDictionaryEnabled(onChange: (enabled: boolean) => void): () => void {
  return item.watch((value) => onChange(parse(value)));
}
