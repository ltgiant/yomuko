import { isIP } from 'node:net';

// IPv6 최대 표기 길이. 더 긴 값은 주소가 아니다 (긴 키로 메모리를 채우지 못하게)
const MAX_ADDRESS = 45;

/** IPv6 주소를 앞 64비트(/64)로 묶는다. 한 사용자가 보통 /64 하나를 쓴다 */
function prefix64(address: string): string {
  const [head = '', tail] = address.split('::');
  const headParts = head ? head.split(':') : [];
  const tailParts = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? [] : Array<string>(8 - headParts.length - tailParts.length).fill('0');
  const parts = [...headParts, ...zeros, ...tailParts];
  return `${parts
    .slice(0, 4)
    .map((part) => part.toLowerCase().replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}

/**
 * rate limit에 쓰는 클라이언트 구분 키. 신뢰하는 프록시 한 단(Vercel 등) 뒤에서만(TRUST_PROXY=true)
 * X-Forwarded-For의 맨 오른쪽, 즉 그 프록시가 본 주소를 쓴다(왼쪽 값은 클라이언트가 꾸밀 수 있다).
 * 신뢰하지 않으면 모든 요청을 한 키로 센다(비용 면에서 안전한 쪽).
 */
export function clientKey(request: Request): string {
  if (process.env.TRUST_PROXY !== 'true') return 'direct';
  const address = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? '';
  if (address === '' || address.length > MAX_ADDRESS) return 'unknown';
  const version = isIP(address);
  if (version === 4) return `ip:${address}`;
  if (version === 6) return `ip6:${prefix64(address)}`;
  return 'unknown';
}
