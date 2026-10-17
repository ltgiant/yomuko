import { hostPermissionPattern } from '../web-origin';
import { type ApiClient, createApiClient } from './client';
import type { ServerDeps } from './messages';
import { loadExtensionToken } from './token';
import { type VocabQueue, createVocabQueue } from './vocab-queue';

export const VOCAB_FLUSH_ALARM = 'yomuko:vocab-flush';
const FLUSH_PERIOD_MINUTES = 5;

/** browser.alarms 중 쓰는 부분 */
export interface AlarmsApi {
  get(name: string): Promise<{ name: string } | undefined>;
  create(name: string, alarmInfo: { periodInMinutes: number }): unknown;
  onAlarm: { addListener(listener: (alarm: { name: string }) => void): void };
}

/** browser.permissions 중 쓰는 부분 */
export interface PermissionsApi {
  contains(permissions: { origins: string[] }): Promise<boolean>;
}

/** browser.storage.local 중 쓰는 부분. setAccessLevel은 Chrome에만 있다 */
export interface StorageLocalApi {
  setAccessLevel?(options: { accessLevel: string }): Promise<void>;
}

export interface ServerRuntimeOptions {
  /** 웹 앱(BFF) 출처 */
  webOrigin: string;
  alarms: AlarmsApi;
  permissions: PermissionsApi;
  storageLocal: StorageLocalApi;
  /** 테스트용. 없으면 webOrigin으로 만든다 */
  client?: ApiClient;
  queue?: VocabQueue;
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
}

/**
 * 서버 분석 빌드(WXT_ANALYSIS_SOURCE=server)의 서비스 워커 쪽 서버 연동: 웹 앱 API 클라이언트,
 * 단어 저장 오프라인 큐와 재전송 알람, 확장 토큰 보호. 기본인 로컬 분석 빌드에는 넣지 않는다
 * (background.ts가 빌드 모드로 가른다). 리스너는 시작할 때 동기로 등록한다 (MV3 이벤트로 깨어남).
 */
export function startServerRuntime({
  webOrigin,
  alarms,
  permissions,
  storageLocal,
  fetch,
  client = createApiClient({ baseUrl: webOrigin, getToken: loadExtensionToken, ...(fetch ? { fetch } : {}) }),
  queue = createVocabQueue({ client }),
}: ServerRuntimeOptions): ServerDeps {
  const flush = (): void => {
    queue.flush().catch(() => {}); // 실패는 큐가 로그로 남긴다
  };

  // 오프라인이었던 단어 저장을 주기적으로·시작할 때 다시 보낸다. 깨어날 때마다 주기가 초기화되지 않게
  alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === VOCAB_FLUSH_ALARM) flush();
  });
  void alarms.get(VOCAB_FLUSH_ALARM).then((alarm) => {
    if (!alarm) void alarms.create(VOCAB_FLUSH_ALARM, { periodInMinutes: FLUSH_PERIOD_MINUTES });
  });

  // 확장 토큰이 든 storage.local을 content script가 읽지 못하게 한다 (지원하는 브라우저에서만)
  storageLocal.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {});
  flush();

  return {
    client,
    queue,
    // Safari는 사용자가 사이트 접근을 허용해야 한다. 없으면 요청을 보내지 않고 안내한다
    hasHostPermission: () => permissions.contains({ origins: [hostPermissionPattern(webOrigin)] }),
  };
}
