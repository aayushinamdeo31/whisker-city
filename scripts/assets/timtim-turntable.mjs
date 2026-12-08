#!/usr/bin/env node
/**
 * Renders Tim Tim views (front, 3/4, side facing right, back, walk-cycle frame) with scripts/assets/viewer/viewer.html and writes
 * <prefix>-{front,3q,side,back,walk}.png plus <prefix>-compare.png (renders tiled under public/assets/extra/model_sheet.jpeg).
 * Usage: node scripts/assets/timtim-turntable.mjs <outPrefix> [glb]   (needs the vite dev server; env ORIGIN)
 */
import { chromium } from '@playwright/test';
import sharp from 'sharp';
const prefix = process.argv[2], glb = process.argv[3] ?? 'public/assets/models/timtim/tim_tim.glb';
const views = [['front', 0, 6, ''], ['3q', 35, 12, ''], ['side', -90, 6, ''], ['back', 180, 6, ''], ['walk', -90, 6, '&clip=Walk&t=0.2']];
const S = 520;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = [];
for (const [name, yaw, pitch, extra] of views) {
  const p = await b.newPage({ viewport: { width: S, height: S } });
  await p.goto(`${process.env.ORIGIN ?? 'http://localhost:5173'}/scripts/assets/viewer/viewer.html?w=${S}&h=${S}&glb=/${glb}&yaw=${yaw}&pitch=${pitch}&zoom=2.2&bg=%23f3efe3${extra}`);
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  const buf = await p.screenshot();
  const label = Buffer.from(`<svg width="${S}" height="30"><rect width="${S}" height="30" fill="#000a"/><text x="10" y="21" font-size="18" font-family="monospace" fill="#fff">Tim Tim glTF - ${name}</text></svg>`);
  const img = await sharp(buf).composite([{ input: label, top: S - 30, left: 0 }]).png().toBuffer();
  await sharp(img).toFile(`${prefix}-${name}.png`);
  shots.push(img);
  await p.close();
}
await b.close();
const W = S * shots.length;
const ref = await sharp('public/assets/extra/model_sheet.jpeg').resize(W, null).png().toBuffer();
const refH = (await sharp(ref).metadata()).height;
await sharp({ create: { width: W, height: refH + S, channels: 3, background: '#111' } })
  .composite([{ input: ref, top: 0, left: 0 }, ...shots.map((s, i) => ({ input: s, top: refH, left: i * S }))]).png().toFile(`${prefix}-compare.png`);
console.log('saved', `${prefix}-compare.png`);
