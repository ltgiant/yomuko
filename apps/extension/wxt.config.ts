import { defineConfig } from 'wxt';

// See https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  manifest: {
    name: 'YomuKo',
    description: '일본어 매체 학습 오버레이',
    permissions: ['storage'],
    // CSS Custom Highlight API (ADR-3)
    minimum_chrome_version: '105',
  },
});
