import { defineConfig } from 'wxt';
import { hostPermissionPattern, parseWebOrigin } from './src/web-origin';

// See https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  // .env 파일은 설정을 읽은 뒤에 로드되므로, 웹 출처는 manifest를 만들 때 읽는다.
  // src/config.ts와 같은 값이어야 서비스 워커가 이 출처에만 API를 보낸다
  manifest: () => ({
    name: 'YomuKo',
    description: '일본어 매체 학습 오버레이',
    permissions: ['storage', 'alarms'],
    host_permissions: [hostPermissionPattern(parseWebOrigin(process.env.WXT_WEB_ORIGIN))],
    // CSS Custom Highlight API (ADR-3)
    minimum_chrome_version: '105',
  }),
});
