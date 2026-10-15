// services/worker/src/yomuko_worker/contracts.py에서 내보낸 JSON Schema로 TypeScript 타입을 만든다.
// 실행: pnpm contracts:generate (루트) — 스키마를 다시 내보낸 뒤 이 스크립트를 부른다.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { compileFromFile } from 'json-schema-to-typescript';

const schema = fileURLToPath(new URL('../schema/contracts.schema.json', import.meta.url));
const outDir = new URL('../src/generated/', import.meta.url);

const ts = await compileFromFile(schema, {
  bannerComment:
    '/* 자동 생성 파일. 직접 고치지 말고 `pnpm contracts:generate`로 다시 만든다.\n' +
    ' * 원천: services/worker/src/yomuko_worker/contracts.py */',
  additionalProperties: false,
  unreachableDefinitions: true,
  format: true,
  style: { singleQuote: true, semi: true, printWidth: 100 },
});

await mkdir(outDir, { recursive: true });
await writeFile(new URL('contracts.ts', outDir), ts);
