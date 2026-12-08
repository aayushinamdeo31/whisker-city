// Bakes public/assets/env/*.hdr into prefiltered Babylon .env files (faster load, correct IBL mips).
// usage: (npm run dev in another shell)  node scripts/env/bake-env.mjs [size=256] [baseUrl=http://localhost:5173]
import { chromium } from 'playwright';
import { writeFileSync, readdirSync } from 'node:fs';
const size = Number(process.argv[2] ?? 256);
const base = process.argv[3] ?? 'http://localhost:5173';
const dir = new URL('../../public/assets/env/', import.meta.url).pathname;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage();
p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto(`${base}/assets/env/CREDITS.json`);
for (const f of readdirSync(dir).filter((n) => n.endsWith('.hdr'))) {
  const b64 = await p.evaluate(async ([u, s]) => (await import('/scripts/env/bake-entry.ts')).bake(u, s), [`${base}/assets/env/${f}`, size]);
  const out = dir + f.replace(/\.hdr$/, '.env');
  writeFileSync(out, Buffer.from(b64, 'base64'));
  console.log(f, '->', out, (Buffer.from(b64, 'base64').length / 1024).toFixed(0), 'KB');
}
await b.close();
