#!/usr/bin/env node
/**
 * Contact sheet of GLBs rendered by scripts/assets/viewer/viewer.html (needs the vite dev server).
 * Usage: node scripts/assets/viewer-shot.mjs <out.png> <cols> <yaw> <pitch> <clip|-> <t> <zoom> <file.glb>...   (env ORIGIN, default http://localhost:5173)
 */
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { resolve, relative } from 'node:path';
const [out, cols, yawsArg, pitch, clipArg, tArg, zoom, ...files] = process.argv.slice(2);
// yaw/clip/t may be comma lists, cycled per file index
const pick = (a, i) => { const l = a.split(','); return l[i % l.length]; };
const W = 480, H = 400, tiles = [];
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
for (const [fi, f] of files.entries()) {
  const yaw = pick(yawsArg, fi), clip = pick(clipArg, fi), t = pick(tArg, fi);
  const p = await b.newPage({ viewport: { width: W, height: H } });
  const u = '/' + relative(process.cwd(), resolve(f));
  await p.goto(`${process.env.ORIGIN ?? 'http://localhost:5173'}/scripts/assets/viewer/viewer.html?w=${W}&h=${H}&glb=${encodeURIComponent(u)}&yaw=${yaw}&pitch=${pitch}&zoom=${zoom}&t=${t}${process.env.EXTRA ?? ""}${clip === '-' ? '' : '&clip=' + clip}`);
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  const err = await p.evaluate(() => window.__err);
  if (err) console.log('ERR', f, err);
  const png = await p.screenshot();
  tiles.push(await sharp(png).composite([{ input: Buffer.from(`<svg width="${W}" height="22"><rect width="${W}" height="22" fill="#000a"/><text x="6" y="16" font-size="13" font-family="monospace" fill="#fff">${f.split('/').pop()}</text></svg>`), top: H - 22, left: 0 }]).png().toBuffer());
  await p.close();
}
await b.close();
const c = Number(cols), rows = Math.ceil(tiles.length / c);
await sharp({ create: { width: W * c, height: H * rows, channels: 3, background: '#222' } }).composite(tiles.map((input, i) => ({ input, left: (i % c) * W, top: Math.floor(i / c) * H }))).png().toFile(out);
console.log('saved', out);
