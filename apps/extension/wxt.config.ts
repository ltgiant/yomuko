import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'wxt';
import { packMetaProblem } from './src/dictionary/format';
import { manifestPermissions } from './src/manifest-permissions';

const DICT_META = fileURLToPath(new URL('./public/dict/meta.json', import.meta.url));
const serverAnalysis = () => process.env.WXT_ANALYSIS_SOURCE === 'server';

// See https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  // .env 파일은 설정을 읽은 뒤에 로드되므로, 빌드 모드·웹 출처는 manifest를 만들 때 읽는다.
  // src/config.ts와 같은 값이어야 서비스 워커의 코드와 manifest 권한이 맞는다
  manifest: ({ browser }) => ({
    name: 'YomuKo',
    // Chrome Web Store 요약(132자 이하)으로 그대로 쓰인다
    description: '일본어 웹페이지에서 단어에 마우스를 올리면 읽기·한자음·한국어 뜻을 보여 주고, 후리가나 표시를 조절합니다.',
    // 로컬 분석(기본) 빌드는 storage(+Safari OCR)만. 웹 앱 출처·alarms는 서버 분석 빌드에만 (manifest-permissions.ts)
    ...manifestPermissions({
      browser,
      source: serverAnalysis() ? 'server' : 'local',
      webOrigin: process.env.WXT_WEB_ORIGIN,
    }),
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
