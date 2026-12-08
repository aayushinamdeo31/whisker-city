#!/usr/bin/env node
/**
 * Poly Pizza helper (no login, no API key; scrapes the public pages).
 *   node scripts/assets/polypizza.mjs search <term> [--cc0]     list results: publicID | title | author | licence
 *   node scripts/assets/polypizza.mjs get <publicID> <pack> <name>   download the GLB into .asset-cache/<pack>/x/<name>.glb
 *                                                                    and record title/author/licence in .asset-cache/<pack>/meta.json
 * Downloaded files are untrusted data: they are only parsed by gltf-transform, never executed. NC/ND licences are refused.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const UA = { 'user-agent': 'Mozilla/5.0 whisker-city-asset-fetch' };
const [cmd, a, b, c] = process.argv.slice(2);
const html = async (u) => { const r = await fetch(u, { headers: UA }); if (!r.ok) throw new Error(`HTTP ${r.status} ${u}`); return r.text(); };
const state = (h) => { const i = h.indexOf('__SERVER_APP_STATE__ ='); return JSON.parse(h.slice(h.indexOf('{', i), h.indexOf('</script>', i)).replace(/;\s*$/, '')); };

if (cmd === 'search') {
  const h = await html(`https://poly.pizza/search/${encodeURIComponent(a)}`);
  const res = state(h).initialData.result ?? [];
  for (const r of res) {
    if (process.argv.includes('--cc0') && !/CC0/.test(r.licence)) continue;
    console.log(`${r.publicID.padEnd(12)} | ${r.title.padEnd(28)} | ${r.creator.username.padEnd(16)} | ${r.licence}`);
  }
} else if (cmd === 'get') {
  const h = await html(`https://poly.pizza/m/${a}`);
  const title = /<title[^>]*>(.*?) - Free 3D Model By (.*?) - Poly Pizza/.exec(h);
  const lic = /"Licence":"([^"]*)"/.exec(h)?.[1] ?? '?';
  const glb = /https:\/\/static\.poly\.pizza\/[0-9a-f-]+\.glb(?!\.)/.exec(h)?.[0];
  if (!glb) throw new Error(`no glb url for ${a}`);
  if (!/^(CC0|CC-BY)/.test(lic) || /NC|ND/.test(lic)) throw new Error(`licence refused: ${lic}`);
  const dir = join(root, '.asset-cache', b, 'x');
  mkdirSync(dir, { recursive: true });
  const r = await fetch(glb, { headers: UA });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${glb}`);
  writeFileSync(join(dir, `${c}.glb`), Buffer.from(await r.arrayBuffer()));
  const mp = join(root, '.asset-cache', b, 'meta.json');
  const meta = existsSync(mp) ? JSON.parse(readFileSync(mp, 'utf8')) : {};
  meta[c] = { title: title?.[1] ?? c, author: title?.[2] ?? '?', licence: lic, page: `https://poly.pizza/m/${a}` };
  writeFileSync(mp, JSON.stringify(meta, null, 1));
  console.log(`got ${b}/${c}: ${meta[c].title} by ${meta[c].author} (${lic})`);
} else console.error('usage: search <term> | get <id> <pack> <name>');
