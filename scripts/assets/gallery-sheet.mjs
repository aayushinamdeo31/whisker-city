#!/usr/bin/env node
/**
 * Contact sheet of close-up shots (one per id) from the round-2 gallery, tiled with sharp.
 * Usage: node scripts/assets/gallery-sheet.mjs <out.png> <zoom> <id,id,...> [cols=4] [yaw=30] [pitch=18]   (env GALLERY_ORIGIN, default http://localhost:5173)
 */
import { chromium } from '@playwright/test';
import sharp from 'sharp';
const [out, zoom, ids, cols = '4', yaw = '30', pitch = '18'] = process.argv.slice(2);
const list = ids.split(',');
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const W = Number(process.env.SHEET_W ?? 480), H = Number(process.env.SHEET_H ?? 360), tiles = [];
for (const id of list) {
  const p = await b.newPage({ viewport: { width: W, height: H } });
  await p.goto(`${process.env.GALLERY_ORIGIN ?? 'http://localhost:5173'}/asset-gallery-r2.html?q=${encodeURIComponent(id)}&row=200&exact=1&bare=1&fit=1&zoom=${zoom}&yaw=${yaw}&pitch=${pitch}`);
  await p.waitForFunction(() => window.__galleryReady === true, null, { timeout: 120000 });
  await p.waitForTimeout(1500);
  const png = await p.screenshot();
  tiles.push({ input: await sharp(png).composite([{ input: Buffer.from(`<svg width="${W}" height="24"><rect width="${W}" height="24" fill="#000a"/><text x="6" y="17" font-size="14" font-family="monospace" fill="#fff">${id}</text></svg>`), top: H - 24, left: 0 }]).png().toBuffer() });
  await p.close();
}
await b.close();
const c = Number(cols), rows = Math.ceil(tiles.length / c);
await sharp({ create: { width: W * c, height: H * rows, channels: 3, background: '#222' } })
  .composite(tiles.map((t, i) => ({ ...t, left: (i % c) * W, top: Math.floor(i / c) * H }))).png().toFile(out);
console.log('saved', out);
