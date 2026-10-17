import { createApiClient } from '../api/client';
import { createMessageListener } from '../api/messages';
import { loadExtensionToken } from '../api/token';
import { createVocabQueue } from '../api/vocab-queue';
import { WEB_ORIGIN } from '../config';
import { analyzeLocally } from '../dictionary/local-analysis';
import { createDictionary } from '../dictionary/lookup';
import { createPackSource } from '../dictionary/pack-source';
import { createNativeOcr } from '../image-text/native-ocr';
import { hostPermissionPattern } from '../web-origin';

const VOCAB_FLUSH_ALARM = 'yomuko:vocab-flush';

// 서비스 워커: 웹 앱 API 호출과 단어 저장 큐. 리스너는 시작할 때 동기로 등록한다 (MV3 이벤트로 깨어남)
export default defineBackground(() => {
  const client = createApiClient({ baseUrl: WEB_ORIGIN, getToken: loadExtensionToken });
  const queue = createVocabQueue({ client });
  // 확장에 든 사전 팩(public/dict). 조각은 처음 찾을 때 읽고 최근 것만 메모리에 둔다
  const dictionary = createDictionary(createPackSource());
  // 이미지 속 글자: 이미지를 받아 앱의 Vision OCR에 넘긴다 (Safari는 앱 ID를 무시한다)
  const ocrImage = createNativeOcr({
    fetch: (url, init) => fetch(url, init),
    sendNative: (message) => browser.runtime.sendNativeMessage('dev.yomuko.YomuKo', message),
  });
  const flush = (): void => {
    queue.flush().catch(() => {}); // 실패는 큐가 로그로 남긴다
  };

  browser.runtime.onMessage.addListener(
    createMessageListener(
      {
        client,
        queue,
        // Safari는 사용자가 사이트 접근을 허용해야 한다. 없으면 요청을 보내지 않고 안내한다
        hasHostPermission: () =>
          browser.permissions.contains({ origins: [hostPermissionPattern(WEB_ORIGIN)] }),
        analyzeLocally: (text) => analyzeLocally(text, dictionary),
        ocrImage,
      },
      browser.runtime.id,
    ),
  );

  // 오프라인이었던 단어 저장을 주기적으로·시작할 때 다시 보낸다. 깨어날 때마다 주기가 초기화되지 않게
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === VOCAB_FLUSH_ALARM) flush();
  });
  void browser.alarms.get(VOCAB_FLUSH_ALARM).then((alarm) => {
    if (!alarm) void browser.alarms.create(VOCAB_FLUSH_ALARM, { periodInMinutes: 5 });
  });

  // 확장 토큰이 든 storage.local을 content script가 읽지 못하게 한다 (지원하는 브라우저에서만)
  const local = browser.storage.local as { setAccessLevel?: (options: { accessLevel: string }) => Promise<void> };
  local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {});
  flush();
});
