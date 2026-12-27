#!/usr/bin/env node
// 빌드 산출물이 빌드 모드와 맞는지 확인한다 (CI). 로컬 분석 빌드(기본)에는 서버 연동 권한·코드가
// 없어야 하고, 서버 분석 빌드(WXT_ANALYSIS_SOURCE=server)의 서비스 워커에는 있어야 한다. 번들러가
// 바뀌거나 /*#__PURE__*/ 표시가 빠져 휴면 서버 코드가 다시 들어가면 여기서 잡는다.
// 콘텐츠 스크립트는 어느 빌드에서도 서버를 부르지 않는다 (기사 단위 서버 분석은 ADR-10에서 걷어냄).
//
//   node scripts/check-build.mjs local  .output/safari-mv3
//   node scripts/check-build.mjs server .output/safari-mv3
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [mode, outDir] = process.argv.slice(2);
if ((mode !== 'local' && mode !== 'server') || !outDir) {
  console.error('usage: check-build.mjs <local|server> <outDir>');
  process.exit(2);
}

/** 서버 분석 빌드에만 있어야 하는 것 */
const SERVER_PERMISSIONS = ['alarms'];
const SERVER_BACKGROUND_STRINGS = ['/api/analyze', '/api/vocab', 'vocabQueue', 'extensionToken', 'TRUSTED_CONTEXTS'];
/** 어느 빌드의 콘텐츠 스크립트에도 없어야 하는 것 (웹 앱 출처·기사 해시·서버 메시지) */
const SERVER_CONTENT_STRINGS = ['/credits', 'sha256:', 'yomuko:getAnalysis', 'yomuko:saveVocab'];

const manifest = JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf8'));
const background = readFileSync(join(outDir, manifest.background.service_worker), 'utf8');
const content = manifest.content_scripts.map((script) => script.js.map((file) => readFileSync(join(outDir, file), 'utf8')).join('\n')).join('\n');
const hostPermissions = manifest.host_permissions ?? [];
const server = mode === 'server';
const problems = [];

const expect = (condition, message) => {
  if (!condition) problems.push(message);
};

// 웹 앱 출처 host 권한: Safari OCR용 모든 사이트 패턴(*)이 아닌 구체적 호스트가 서버 빌드의 표식이다
const webOriginPatterns = hostPermissions.filter((pattern) => !pattern.includes('*://') && !pattern.includes('://*/'));
expect(server ? webOriginPatterns.length === 1 : webOriginPatterns.length === 0, `host_permissions ${JSON.stringify(hostPermissions)}`);
for (const permission of SERVER_PERMISSIONS) {
  expect(manifest.permissions.includes(permission) === server, `permission ${permission} ${server ? 'missing' : 'present'}`);
}
for (const text of SERVER_BACKGROUND_STRINGS) {
  expect(background.includes(text) === server, `background.js ${server ? 'lacks' : 'contains'} "${text}"`);
}
for (const text of SERVER_CONTENT_STRINGS) {
  expect(!content.includes(text), `content script contains "${text}"`);
}
expect(manifest.permissions.includes('storage'), 'permission storage missing');
expect(manifest.version !== '0.0.0', 'manifest version is still 0.0.0');

if (problems.length > 0) {
  console.error(`✗ ${outDir} is not a clean ${mode} build:`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`✓ ${outDir} matches the ${mode} build (version ${manifest.version}, permissions ${manifest.permissions.join(', ')})`);
