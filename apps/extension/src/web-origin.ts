export const DEFAULT_WEB_ORIGIN = 'http://localhost:3000';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * 웹 앱(BFF) 출처. 확장 토큰을 보내므로 https만 받고, http는 로컬 개발 서버만 허용한다.
 * wxt.config.ts(manifest host_permissions)와 src/config.ts(API·/credits)가 함께 쓴다.
 */
export function parseWebOrigin(value: string | undefined): string {
  if (!value) return DEFAULT_WEB_ORIGIN;
  const url = new URL(value);
  if (url.username || url.password) throw new Error(`web origin must not carry credentials: ${value}`);
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname));
  if (!secure) throw new Error(`web origin must be https (http only for localhost): ${value}`);
  return url.origin;
}
