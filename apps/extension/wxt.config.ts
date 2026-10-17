import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'wxt';
import { packMetaProblem } from './src/dictionary/format';
import { hostPermissionPattern, parseWebOrigin } from './src/web-origin';

const DICT_META = fileURLToPath(new URL('./public/dict/meta.json', import.meta.url));
const serverAnalysis = () => process.env.WXT_ANALYSIS_SOURCE === 'server';

// See https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  // .env 파일은 설정을 읽은 뒤에 로드되므로, 웹 출처는 manifest를 만들 때 읽는다.
  // src/config.ts와 같은 값이어야 서비스 워커가 이 출처에만 API를 보낸다
  manifest: ({ browser }) => ({
    name: 'YomuKo',
    description: '일본어 매체 학습 오버레이',
    // Safari만: 이미지 속 글자를 앱의 Vision OCR로 읽는다 (nativeMessaging). 다른 브라우저는 읽을 앱이 없다
    permissions: ['storage', 'alarms', ...(browser === 'safari' ? ['nativeMessaging'] : [])],
    // Safari는 페이지 이미지를 받아 OCR하려고 모든 사이트 접근을 요청한다 (사용자가 사이트마다 허용한다)
    host_permissions: [
      hostPermissionPattern(parseWebOrigin(process.env.WXT_WEB_ORIGIN)),
      ...(browser === 'safari' ? ['http://*/*', 'https://*/*'] : []),
    ],
    // CSS Custom Highlight API (ADR-3)
    minimum_chrome_version: '105',
  }),
  hooks: {
    // 로컬 분석(기본)은 사전 팩(pnpm dict:pack, git 제외)이 있어야 한다. 앱 빌드는
    // YOMUKO_REQUIRE_DICT=1로 없으면 멈추고, CI처럼 DB가 없는 빌드는 경고만 한다
    'build:before': () => {
      if (serverAnalysis()) return;
      if (!existsSync(DICT_META)) {
        const message = '사전 팩이 없습니다. 루트에서 pnpm dict:pack을 먼저 실행하세요';
        if (process.env.YOMUKO_REQUIRE_DICT === '1') throw new Error(message);
        console.warn(`[YomuKo] ${message} (로컬 분석이 실패합니다)`);
        return;
      }
      const problem = packMetaProblem(JSON.parse(readFileSync(DICT_META, 'utf8')));
      if (problem !== null) throw new Error(problem);
    },
    // 서버 분석 빌드에는 사전 팩(약 36MB)을 넣지 않는다
    'build:publicAssets': (_wxt, files) => {
      if (!serverAnalysis()) return;
      for (let k = files.length - 1; k >= 0; k -= 1) {
        if (files[k]!.relativeDest.startsWith('dict/')) files.splice(k, 1);
      }
    },
  },
});
