export type RateDecision = { allowed: true } | { allowed: false; retryAfterMs: number };

export interface RateLimiter {
  take(key: string): RateDecision;
  size(): number;
  reset(): void;
}

export interface RateLimiterOptions {
  limit: number;
  windowMs: number;
  /** 기억하는 키 수 상한. 넘으면 끝난 창부터, 그래도 넘으면 가장 오래된 키를 잊는다 */
  maxKeys?: number;
  now?: () => number;
}

/**
 * 키(클라이언트 주소 등)마다 고정 창 안의 요청 수를 센다. 프로세스 메모리에만 있으므로 인스턴스가
 * 하나일 때만 정확하다. 여러 인스턴스로 배포할 때는 공유 저장소(Redis 등)로 바꾼다.
 */
export function createRateLimiter({
  limit,
  windowMs,
  maxKeys = 10_000,
  // 단조 시계: 시스템 시계가 뒤로 가도 창이 멈추지 않는다
  now = () => performance.now(),
}: RateLimiterOptions): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();

  const makeRoom = (at: number): void => {
    if (windows.size < maxKeys) return;
    for (const [key, window] of windows) {
      if (at - window.start >= windowMs) windows.delete(key);
    }
    while (windows.size >= maxKeys) {
      const oldest = windows.keys().next().value;
      if (oldest === undefined) break;
      windows.delete(oldest);
    }
  };

  return {
    take(key) {
      const at = now();
      const window = windows.get(key);
      if (window === undefined || at - window.start >= windowMs) {
        windows.delete(key);
        makeRoom(at);
        windows.set(key, { start: at, count: 1 });
        return { allowed: true };
      }
      if (window.count < limit) {
        window.count += 1;
        return { allowed: true };
      }
      return { allowed: false, retryAfterMs: window.start + windowMs - at };
    },
    size: () => windows.size,
    reset: () => windows.clear(),
  };
}
