#!/usr/bin/env node
/**
 * Verifies every asset path referenced by src/assets/AssetLoader.ts exists under public/,
 * and that audio/image files are what their extension claims (the shipped soundtrack.mpeg is
 * really a saved HTML page, so the magic-byte sniff matters).
 *
 *   npm run check:assets
 */
import { readFileSync, existsSync, openSync, readSync, closeSync, statSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(join(root, 'src/assets/AssetLoader.ts'), 'utf8');

// resolve the `const G = '...'` prefix used inside template literals
const g = /const G = '([^']+)'/.exec(src)?.[1] ?? '';
const paths = new Set();
for (const m of src.matchAll(/(?:'|`)((?:\$\{G\}|game-assets\/|assets\/)[^'`]+\.(?:png|jpg|jpeg|mp3|mpeg|mp4|json|webp))(?:'|`)/g)) {
  paths.add(m[1].replace('${G}', g));
}

const OPTIONAL = [/soundtrack\.(mp3|mpeg)$/]; // loader falls back to the SFX tracks when soundtrack.mp3 is absent
const head = (file, n = 16) => {
  const fd = openSync(file, 'r');
  const buf = Buffer.alloc(n);
  readSync(fd, buf, 0, n, 0);
  closeSync(fd);
  return buf;
};
const sniff = (file) => {
  const b = head(file);
  const ext = extname(file).toLowerCase();
  const text = b.toString('latin1');
  if (ext === '.png') {
    if (b[0] === 0x89 && text.slice(1, 4) === 'PNG') return 'ok';
    // Browsers sniff image bytes, so JPEG data in a .png file still loads (it just has no alpha channel).
    if (b[0] === 0xff && b[1] === 0xd8) return 'warn:JPEG data with a .png extension (loads fine, but has no transparency)';
    return `not an image (starts ${JSON.stringify(text.slice(0, 8))})`;
  }
  if (['.mp3', '.mpeg'].includes(ext)) {
    const isMp3 = text.startsWith('ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0);
    return isMp3 ? 'ok' : `not MPEG audio (starts ${JSON.stringify(text.slice(0, 15))})`;
  }
  if (ext === '.mp4') return text.slice(4, 8) === 'ftyp' ? 'ok' : 'not an MP4';
  return 'ok';
};

let errors = 0;
let warnings = 0;
for (const p of [...paths].sort()) {
  const file = join(root, 'public', p);
  const optional = OPTIONAL.some((r) => r.test(p));
  if (!existsSync(file) || statSync(file).size === 0) {
    if (optional) { warnings++; console.log(`WARN  missing (optional, fallback audio used): ${p}`); }
    else { errors++; console.log(`FAIL  missing: ${p}`); }
    continue;
  }
  const s = sniff(file);
  if (s.startsWith('warn:')) { warnings++; console.log(`WARN  ${p}: ${s.slice(5)}`); continue; }
  if (s !== 'ok') {
    if (optional) { warnings++; console.log(`WARN  ${p}: ${s} -> fallback audio will be used`); }
    else { errors++; console.log(`FAIL  ${p}: ${s}`); }
  } else console.log(`ok    ${p}`);
}
import { readdirSync } from 'node:fs';
const walkPublic = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkPublic(join(d, e.name)) : [join(d, e.name)]));
for (const f of walkPublic(join(root, 'public'))) {
  if (/\.(mp3|mpeg|mp4|png|jpe?g)$/i.test(f) && /^\s*<(!doctype html|html)/i.test(head(f, 64).toString('latin1'))) {
    warnings++;
    console.log(`WARN  ${f.replace(root + '/', '')} is an HTML page saved as media: delete it before sharing dist/ (the build strips it from dist/ automatically)`);
  }
}
console.log(`\n${paths.size} paths checked, ${errors} error(s), ${warnings} warning(s)`);
process.exit(errors ? 1 : 0);
