import { describe, expect, it } from 'vitest';
import { DEFAULT_WEB_ORIGIN, hostPermissionPattern, parseWebOrigin } from './web-origin';

describe('parseWebOrigin', () => {
  it('defaults to the local web app', () => {
    expect(parseWebOrigin(undefined)).toBe(DEFAULT_WEB_ORIGIN);
    expect(parseWebOrigin('')).toBe(DEFAULT_WEB_ORIGIN);
  });

  it.each([
    ['https://yomuko.example/', 'https://yomuko.example'],
    ['https://yomuko.example/some/path', 'https://yomuko.example'],
    ['http://localhost:3000', 'http://localhost:3000'],
    ['http://127.0.0.1:8080', 'http://127.0.0.1:8080'],
  ])('accepts %s', (value, origin) => {
    expect(parseWebOrigin(value)).toBe(origin);
  });

  it.each(['http://yomuko.example', 'ftp://yomuko.example', 'not a url', 'https://user:pw@yomuko.example'])(
    'rejects %s (the extension token must not travel in plain text)',
    (value) => {
      expect(() => parseWebOrigin(value)).toThrow();
    },
  );
});

describe('hostPermissionPattern', () => {
  it('leaves the port out so Safari accepts the pattern (it matches every port)', () => {
    expect(hostPermissionPattern('http://localhost:3000')).toBe('http://localhost/*');
    expect(hostPermissionPattern('https://yomuko.example')).toBe('https://yomuko.example/*');
  });
});
