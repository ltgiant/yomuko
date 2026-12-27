import { describe, expect, it } from 'vitest';
import { manifestPermissions } from './manifest-permissions';

describe('manifestPermissions', () => {
  it('asks only for storage in the local build (no web app origin, no alarms)', () => {
    expect(manifestPermissions({ browser: 'chrome', source: 'local' })).toEqual({
      permissions: ['storage'],
      host_permissions: [],
    });
  });

  it('adds nativeMessaging and every site on Safari for the on-device OCR', () => {
    expect(manifestPermissions({ browser: 'safari', source: 'local' })).toEqual({
      permissions: ['storage', 'nativeMessaging'],
      host_permissions: ['http://*/*', 'https://*/*'],
    });
  });

  it('adds the web app origin and alarms only in the server analysis build', () => {
    expect(
      manifestPermissions({ browser: 'chrome', source: 'server', webOrigin: 'https://yomuko.example/' }),
    ).toEqual({
      permissions: ['storage', 'alarms'],
      host_permissions: ['https://yomuko.example/*'],
    });
    // 출처를 주지 않으면 로컬 개발 서버 (포트는 패턴에 넣지 않는다: Safari가 받지 않는다)
    expect(manifestPermissions({ browser: 'safari', source: 'server' })).toEqual({
      permissions: ['storage', 'alarms', 'nativeMessaging'],
      host_permissions: ['http://localhost/*', 'http://*/*', 'https://*/*'],
    });
  });

  it('refuses an insecure web app origin in the server build (the extension token travels with requests)', () => {
    expect(() => manifestPermissions({ browser: 'chrome', source: 'server', webOrigin: 'http://yomuko.example' })).toThrow();
    // 로컬 빌드는 출처를 쓰지 않으므로 검사하지 않는다
    expect(() => manifestPermissions({ browser: 'chrome', source: 'local', webOrigin: 'http://yomuko.example' })).not.toThrow();
  });
});
