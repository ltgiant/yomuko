/** storage.sync에 저장하는 사용자 설정 하나 (후리가나 모드, 사전 모드 등) */
export interface SettingStore<T> {
  load(): Promise<T>;
  save(value: T): Promise<void>;
  /** 다른 탭·팝업을 포함한 모든 변경. 반환값을 부르면 그만 받는다 */
  watch(onChange: (value: T) => void): () => void;
}

export interface SyncedSetting<T> {
  get(): T;
  /** 이 페이지에서 바로 바꾸고, 잠시 뒤 마지막 값만 저장한다 */
  set(value: T): void;
  /** 저장 예약과 변경 구독을 멈춘다. 무효화된 컨텍스트에서도 던지지 않는다 */
  dispose(): void;
}

export interface SyncedSettingOptions<T> {
  fallback: T;
  /** 기다리는 동안 미리 읽어 둔 값 */
  initial?: Promise<T>;
  /** 다른 탭에서 바꾼 값이 왔을 때 (지금 값과 다를 때만) */
  onExternalChange(value: T): void;
  saveDelayMs?: number;
}

// storage.sync는 쓰기 횟수 제한(분당 120회)이 있어 연달아 바꾸면 마지막 값만 저장한다
const SAVE_DELAY_MS = 300;
// 우리가 쓴 값이 변경 알림으로 되돌아오는 동안은 무시한다(연타 때 값이 되돌아가지 않게)
const ECHO_WINDOW_MS = 2000;

export async function openSyncedSetting<T>(
  store: SettingStore<T>,
  { fallback, initial, onExternalChange, saveDelayMs = SAVE_DELAY_MS }: SyncedSettingOptions<T>,
): Promise<SyncedSetting<T>> {
  let value: T;
  try {
    value = await (initial ?? store.load());
  } catch (error) {
    console.warn('[YomuKo] 설정을 읽지 못해 기본값을 씁니다', error);
    value = fallback;
  }

  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const ownWrites = new Map<T, number>();
  const unwatch = store.watch((next) => {
    const echoUntil = ownWrites.get(next);
    if (echoUntil !== undefined && Date.now() < echoUntil) return;
    if (next === value) return;
    value = next;
    onExternalChange(next);
  });

  return {
    get: () => value,
    set(next) {
      value = next;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        ownWrites.set(next, Date.now() + ECHO_WINDOW_MS);
        store.save(next).catch((error: unknown) => {
          // 저장에 실패해도 이 페이지에서는 바뀐 값으로 계속 동작한다
          console.warn('[YomuKo] 설정을 저장하지 못했습니다', error);
        });
      }, saveDelayMs);
    },
    dispose() {
      clearTimeout(saveTimer);
      try {
        unwatch();
      } catch {
        // 컨텍스트가 사라져 해제할 리스너도 함께 사라졌다
      }
    },
  };
}
