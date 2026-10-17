import { describe, expect, it } from 'vitest';
import { imageFetchPolicy, isPrivateHost } from './image-url';

describe('isPrivateHost', () => {
  it.each([
    'localhost',
    'localhost.',
    'printer.local.',
    'intranet.',
    'app.localhost',
    'printer.local',
    'intranet',
    'db.internal',
    'router.home.arpa',
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.0.10',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '[::1]',
    '[::]',
    '[fd00::1]',
    '[fe80::1]',
    '[::ffff:7f00:1]',
    '[::7f00:1]',
    '[64:ff9b::7f00:1]',
    '[2002:7f00:1::]',
    '198.18.0.1',
  ])('treats %s as this device or a private network', (host) => {
    expect(isPrivateHost(host)).toBe(true);
  });

  it.each(['example.com', 'example.com.', 'cdn.example.co.jp', '8.8.8.8', '172.32.0.1', '[2001:db8::1]'])(
    'treats %s as public',
    (host) => {
      expect(isPrivateHost(host)).toBe(false);
    },
  );
});

describe('imageFetchPolicy', () => {
  const PAGE = 'https://news.example.com/article/1';

  it('sends cookies only to the page’s own origin', () => {
    expect(imageFetchPolicy('https://news.example.com/img/a.png', PAGE)).toEqual({ credentials: 'include' });
    expect(imageFetchPolicy('https://cdn.example.net/a.png', PAGE)).toEqual({ credentials: 'omit' });
    expect(imageFetchPolicy('https://cdn.example.net/a.png', null)).toEqual({ credentials: 'omit' });
  });

  it('reads private-network images only for a page on that same origin', () => {
    expect(imageFetchPolicy('http://192.168.0.1/admin.png', PAGE)).toBeNull();
    expect(imageFetchPolicy('http://localhost:8766/banner.png', PAGE)).toBeNull();
    expect(imageFetchPolicy('http://localhost:8766/banner.png', 'http://localhost:8766/index.html')).toEqual({
      credentials: 'include',
    });
  });

  it.each(['https://user:pass@example.com/a.png', 'ftp://example.com/a.png', 'data:image/png;base64,AA', 'nonsense'])(
    'refuses %s',
    (url) => {
      expect(imageFetchPolicy(url, PAGE)).toBeNull();
    },
  );
});
