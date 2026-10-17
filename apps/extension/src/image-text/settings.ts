import { storage } from 'wxt/utils/storage';

/** 이미지 속 글자 읽기 켜짐 여부. 기본은 켬 (배터리를 더 쓰므로 설정에서 끌 수 있다) */
export const IMAGE_TEXT_STORAGE_KEY = 'imageTextEnabled';

const item = storage.defineItem<unknown>(`sync:${IMAGE_TEXT_STORAGE_KEY}`, { fallback: true });

// storage 값은 신뢰하지 않는다: 불리언이 아니면 기본값(켬)
const parse = (value: unknown): boolean => (typeof value === 'boolean' ? value : true);

export async function loadImageTextEnabled(): Promise<boolean> {
  return parse(await item.getValue());
}

export async function saveImageTextEnabled(enabled: boolean): Promise<void> {
  await item.setValue(enabled);
}

export function watchImageTextEnabled(onChange: (enabled: boolean) => void): () => void {
  return item.watch((value) => onChange(parse(value)));
}
