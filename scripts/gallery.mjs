// Builds docs/screenshots/index.html from docs/screenshots/<workstream>/*.png (newest workstream first).
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const root = new URL('../docs/screenshots/', import.meta.url).pathname;
const dirs = readdirSync(root).filter((d) => statSync(join(root, d)).isDirectory()).sort((a, b) => statSync(join(root, b)).mtimeMs - statSync(join(root, a)).mtimeMs);
const sections = dirs.map((d) => {
  const imgs = readdirSync(join(root, d)).filter((f) => f.endsWith('.png')).sort();
  return `<h2>${d}</h2><div class="g">${imgs.map((f) => `<figure><a href="${d}/${f}"><img src="${d}/${f}" loading="lazy"></a><figcaption>${f}</figcaption></figure>`).join('')}</div>`;
}).join('');
writeFileSync(join(root, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Whisker City screenshots</title><style>body{font:14px system-ui;background:#16121f;color:#eee;margin:24px}h2{color:#ffcf4a;border-bottom:1px solid #444}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:12px}figure{margin:0}img{width:100%;border-radius:6px}figcaption{opacity:.7}</style><h1>Whisker City — workstream screenshots</h1>${sections}`);
console.log('gallery:', join(root, 'index.html'), dirs.length, 'workstreams');
