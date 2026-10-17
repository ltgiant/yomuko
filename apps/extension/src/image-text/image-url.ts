/**
 * 서비스 워커가 페이지가 고른 이미지 주소를 확장 권한으로 받아도 되는지. 확장은 CORS를 거치지 않으므로
 * 아무 페이지나 이 기기·사설망 주소를 대신 받게 하거나 다른 사이트 쿠키로 로그인된 이미지를 읽게 할 수
 * 있다. 그래서 사설망 주소는 그 페이지 자신의 것만 받고, 쿠키는 같은 출처에만 보낸다.
 *
 * 주소 이름만 보므로 공개 이름이 사설 IP로 풀리는 경우(nip.io, DNS 리바인딩)는 막지 못한다. 확장은 DNS
 * 답을 볼 수 없다. 핵심 방어는 다른 출처에 쿠키를 보내지 않는 것이고, 이 검사는 흔한 경우를 거르는 턱이다.
 */

export interface ImageFetchPolicy {
  readonly credentials: 'include' | 'omit';
}

const PRIVATE_NAME = /(^|\.)(localhost|local|internal|home\.arpa)$/i;

function isPrivateIPv4(host: string): boolean | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return null;
  const [a, b] = [Number(match[1]), Number(match[2])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || // 장비 시험망
    (a === 100 && b >= 64 && b <= 127) // 통신사 내부망 (CGNAT)
  );
}

function isPrivateIPv6(host: string): boolean {
  const address = host.slice(1, -1).toLowerCase();
  return (
    address.startsWith('::') || // 미지정·루프백·IPv4를 담은 주소 (::1, ::ffff:7f00:1, ::7f00:1)
    /^f[cd]/.test(address) || // 고유 로컬 fc00::/7
    /^fe[89ab]/.test(address) || // 링크 로컬 fe80::/10
    address.startsWith('64:ff9b:') || // NAT64로 IPv4를 가리키는 주소
    address.startsWith('2002:') // 6to4로 IPv4를 가리키는 주소
  );
}

/** URL.hostname이 이 기기나 사설망을 가리키는지 (IPv4는 URL이 이미 정규화해 둔 형태) */
export function isPrivateHost(hostname: string): boolean {
  if (hostname.startsWith('[')) return isPrivateIPv6(hostname);
  const host = hostname.replace(/\.+$/, ''); // 'localhost.'처럼 끝에 점을 붙여도 같은 곳이다
  const ipv4 = isPrivateIPv4(host);
  if (ipv4 !== null) return ipv4;
  return !host.includes('.') || PRIVATE_NAME.test(host);
}

function originOf(url: string | null): string | null {
  if (url === null) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** 받아도 되면 쿠키 정책, 안 되면 null. pageUrl은 이미지를 요청한 페이지(프레임) 주소 */
export function imageFetchPolicy(url: string, pageUrl: string | null): ImageFetchPolicy | null {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return null;
  }
  if (target.protocol !== 'https:' && target.protocol !== 'http:') return null;
  if (target.username !== '' || target.password !== '') return null;
  const sameOrigin = target.origin === originOf(pageUrl);
  if (!sameOrigin && isPrivateHost(target.hostname)) return null;
  return { credentials: sameOrigin ? 'include' : 'omit' };
}
