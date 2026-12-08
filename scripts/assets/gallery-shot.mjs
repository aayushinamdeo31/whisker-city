#!/usr/bin/env node
/**
 * Screenshot the dev asset gallery (needs `npm run dev`). Usage: node scripts/assets/gallery-shot.mjs <out.png> "<query string>"
 * e.g. node scripts/assets/gallery-shot.mjs /tmp/x.png "q=veh.&row=70"
 */
import { chromium } from '@playwright/test';
const [out, qs = '', page = 'asset-gallery'] = process.argv.slice(2); // page: 'asset-gallery' (Babylon, rounds 1+2; the r2 page was merged into it in M4)
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', (m) => { if (['warning', 'error'].includes(m.type())) console.log('[page]', m.text()); });
p.on('pageerror', (e) => console.log('[pageerror]', e.message));
await p.goto(`${process.env.GALLERY_ORIGIN ?? 'http://localhost:5173'}/${page}.html?${qs}`);
await p.waitForFunction(() => window.__galleryReady === true, null, { timeout: 120000 });
await p.waitForTimeout(2500);
await p.screenshot({ path: out });
await b.close();
console.log('saved', out);
