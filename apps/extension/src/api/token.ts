import { storage } from 'wxt/utils/storage';

// 확장 토큰은 연결 페이지(task 4.3)가 넘겨 주며 서비스 워커만 읽는다. storage.local은 기기 밖으로
// 동기화되지 않는다. content script도 읽을 수 있는 영역이므로 서비스 워커가 시작할 때 접근 수준을
// TRUSTED_CONTEXTS로 좁힌다(background.ts)
// 서버 분석 빌드에서만 쓴다. 번들러가 쓰지 않는 빌드에서 뺄 수 있게 순수 표시
const tokenItem = /*#__PURE__*/ storage.defineItem<unknown>('local:extensionToken');

/** 저장된 확장 토큰. 없거나 깨졌으면 null (비로그인) */
export async function loadExtensionToken(): Promise<string | null> {
  const value = await tokenItem.getValue();
  return typeof value === 'string' && value !== '' ? value : null;
}
