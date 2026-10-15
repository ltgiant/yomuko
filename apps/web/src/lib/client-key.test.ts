import { afterEach, describe, expect, it, vi } from 'vitest';
import { clientKey } from './client-key';

const request = (headers: Record<string, string>) => new Request('http://localhost/', { headers });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('clientKey', () => {
  it('puts everyone in one bucket unless a proxy is trusted', () => {
    expect(clientKey(request({ 'x-forwarded-for': '203.0.113.1' }))).toBe('direct');
  });

  it.each([
    ['the address a single trusted proxy saw', '198.51.100.7, 203.0.113.1', 'ip:203.0.113.1'],
    ['an overwritten header (Vercel)', '203.0.113.9', 'ip:203.0.113.9'],
    ['IPv6 grouped by /64', '2001:db8:1:2:3:4:5:6', 'ip6:2001:db8:1:2::/64'],
    ['compressed IPv6', '2001:db8::1', 'ip6:2001:db8:0:0::/64'],
    ['garbage', 'not-an-ip', 'unknown'],
    ['an overlong value', `${'1'.repeat(100)}`, 'unknown'],
  ])('uses %s behind a trusted proxy', (_, forwarded, key) => {
    vi.stubEnv('TRUST_PROXY', 'true');

    expect(clientKey(request({ 'x-forwarded-for': forwarded }))).toBe(key);
  });

  it('falls back when the header is missing', () => {
    vi.stubEnv('TRUST_PROXY', 'true');

    expect(clientKey(request({}))).toBe('unknown');
  });
});
