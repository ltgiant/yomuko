// 덧말(Deotmal) 로고 PNG 생성 스크립트
// 실행: node docs/brand/logo/render.mjs   (저장소 루트에서)
// 의존: apps/web 에 설치된 sharp(libvips+librsvg)만 쓴다. 전역 설치 없음.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
const require = createRequire(path.join(repoRoot, 'apps/web/package.json'));
const sharp = require('sharp');

const outDir = path.join(here, 'png');
mkdirSync(outDir, { recursive: true });

const svg = (name) => readFileSync(path.join(here, name));
const master = svg('deotmal-master.svg');
const masterDark = svg('deotmal-master-dark.svg');
const masterTinted = svg('deotmal-master-tinted.svg');
const small = svg('deotmal-small.svg');
const glyph = svg('deotmal-glyph.svg');

// SVG 고유 크기(1024 또는 16)에 맞춰 density를 올려 벡터로 직접 래스터화한다(비트맵 확대 없음).
function raster(buf, intrinsic, size) {
  return sharp(buf, { density: (72 * size) / intrinsic }).resize(size, size, { fit: 'fill' });
}

async function opaque(buf, intrinsic, size, file) {
  // 알파 채널을 제거해 App Store 1024 요건(불투명)을 만족시킨다.
  const png = await raster(buf, intrinsic, size).flatten({ background: '#223A5E' }).removeAlpha().png({ compressionLevel: 9 }).toBuffer();
  writeFileSync(path.join(outDir, file), png);
  return file;
}

// 둥근 사각 마스크(투명 모서리). Chrome 툴바·관리 페이지는 시스템이 마스크하지 않으므로 직접 깎는다.
function roundedMask(size, radius) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="#fff"/></svg>`);
}

async function roundedTile(buf, intrinsic, artSize, canvasSize, file) {
  const radius = Math.round(artSize * 0.2237); // iOS 아이콘 비율(약 22.37%)에 맞춘 둥글기
  const tile = await raster(buf, intrinsic, artSize).png().toBuffer();
  const masked = await sharp(tile)
    .composite([{ input: await sharp(roundedMask(artSize, radius)).png().toBuffer(), blend: 'dest-in' }])
    .png()
    .toBuffer();
  const pad = (canvasSize - artSize) / 2;
  const png = await sharp(masked)
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
  writeFileSync(path.join(outDir, file), png);
  return file;
}

async function mono(buf, size, file, color) {
  // currentColor → 지정 색으로 치환한 뒤 투명 배경으로 래스터화 (Safari 템플릿 이미지는 알파만 쓴다)
  const colored = Buffer.from(buf.toString().replace('fill="currentColor"', `fill="${color}"`));
  const png = await raster(colored, 16, size).png({ compressionLevel: 9 }).toBuffer();
  writeFileSync(path.join(outDir, file), png);
  return file;
}

const done = [];
// 1) App Store / iOS 마케팅 아이콘 (1024, 불투명, 모서리 그대로)
done.push(await opaque(master, 1024, 1024, 'app-icon-1024.png'));
done.push(await opaque(masterDark, 1024, 1024, 'app-icon-1024-dark.png'));
done.push(await opaque(masterTinted, 1024, 1024, 'app-icon-1024-tinted.png'));

// 2) macOS AppIcon.appiconset (apps/macos/.../Contents.json 파일명 그대로). 32px 이하는 단순화판(small)에서.
const macSet = [
  ['mac-icon-16@1x.png', 16, small, 16],
  ['mac-icon-16@2x.png', 32, small, 16],
  ['mac-icon-32@1x.png', 32, small, 16],
  ['mac-icon-32@2x.png', 64, master, 1024],
  ['mac-icon-128@1x.png', 128, master, 1024],
  ['mac-icon-128@2x.png', 256, master, 1024],
  ['mac-icon-256@1x.png', 256, master, 1024],
  ['mac-icon-256@2x.png', 512, master, 1024],
  ['mac-icon-512@1x.png', 512, master, 1024],
  ['mac-icon-512@2x.png', 1024, master, 1024],
];
for (const [file, size, src, intrinsic] of macSet) done.push(await opaque(src, intrinsic, size, file));

// 3) 확장 컬러 아이콘 (Chrome: manifest icons / action.default_icon). 둥근 모서리 + 투명 배경.
//    128은 Chrome Web Store 규격(96px 아트워크 + 16px 투명 여백).
done.push(await roundedTile(small, 16, 16, 16, 'ext-16.png'));
done.push(await roundedTile(small, 16, 32, 32, 'ext-32.png'));
done.push(await roundedTile(small, 16, 48, 48, 'ext-48.png'));
done.push(await roundedTile(master, 1024, 96, 96, 'ext-96.png'));
done.push(await roundedTile(master, 1024, 96, 128, 'ext-128.png'));

// 4) 툴바 글리프 (단색, 투명 배경). 검정 = Safari 템플릿 이미지용(시스템이 다시 칠함), 흰색 = 다크 툴바 미리보기용.
for (const size of [16, 32, 48, 96, 128]) {
  done.push(await mono(glyph, size, `glyph-${size}.png`, '#000000'));
}
done.push(await mono(glyph, 32, 'glyph-32-white.png', '#FFFFFF'));

for (const f of done) {
  const meta = await sharp(path.join(outDir, f)).metadata();
  console.log(`${f.padEnd(28)} ${meta.width}x${meta.height} channels=${meta.channels} alpha=${meta.hasAlpha}`);
}
