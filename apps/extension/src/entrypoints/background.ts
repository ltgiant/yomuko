import { createMessageListener } from '../api/messages';
import { startServerRuntime } from '../api/server-runtime';
import { ANALYSIS_SOURCE, webOrigin } from '../config';
import { analyzeLocally } from '../dictionary/local-analysis';
import { createDictionary } from '../dictionary/lookup';
import { createPackSource } from '../dictionary/pack-source';
import { createNativeOcr } from '../image-text/native-ocr';

// 서비스 워커: 로컬 사전 분석과 이미지 OCR 중계. 리스너는 시작할 때 동기로 등록한다 (MV3 이벤트로 깨어남)
function startServer() {
  try {
    return startServerRuntime({
      webOrigin: webOrigin(),
      alarms: browser.alarms,
      permissions: browser.permissions,
      storageLocal: browser.storage.local,
    });
  } catch (error) {
    console.error('[YomuKo] 웹 앱 연동을 시작하지 못했습니다', error);
    return null;
  }
}

export default defineBackground(() => {
  // 확장에 든 사전 팩(public/dict). 조각은 처음 찾을 때 읽고 최근 것만 메모리에 둔다
  const dictionary = createDictionary(createPackSource());
  // 이미지 속 글자: 이미지를 받아 앱의 Vision OCR에 넘긴다 (Safari는 앱 ID를 무시한다)
  const ocrImage = createNativeOcr({
    fetch: (url, init) => fetch(url, init),
    sendNative: (message) => browser.runtime.sendNativeMessage('dev.yomuko.YomuKo', message),
  });
  // 웹 앱 API·단어 저장 큐·재전송 알람·토큰 보호(storage.local 접근 수준)는 서버 분석 빌드에만 둔다.
  // 기본(로컬) 빌드에는 코드도 권한도 넣지 않는다 (ANALYSIS_SOURCE는 빌드 상수라 이 가지는 번들에서 빠진다).
  // 서버 연동이 시작에 실패해도 메시지 리스너는 살려 둔다 (서버 메시지는 server_disabled로 답한다)
  const server = ANALYSIS_SOURCE === 'server' ? startServer() : null;

  browser.runtime.onMessage.addListener(
    createMessageListener(
      {
        server,
        analyzeLocally: (text) => analyzeLocally(text, dictionary),
        ocrImage,
      },
      browser.runtime.id,
    ),
  );
});
