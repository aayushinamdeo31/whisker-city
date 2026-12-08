#!/usr/bin/env node
/**
 * Downloads every CC0 source pack into .asset-cache/<pack>/ (idempotent) and unzips it there.
 * Archives are untrusted data: nothing from them is ever executed; paths are passed as args.
 * Usage: node scripts/assets/fetch.mjs [packId ...]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKS } from './packs.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cache = join(root, '.asset-cache');
const only = new Set(process.argv.slice(2));

for (const p of PACKS) {
  if (only.size && !only.has(p.id)) continue;
  const dir = join(cache, p.id);
  const zip = join(dir, 'pack.zip');
  const out = join(dir, 'x');
  if (existsSync(join(dir, '.done'))) { console.log(`ok    ${p.id} (cached)`); continue; }
  mkdirSync(out, { recursive: true });
  if (!existsSync(zip)) {
    const res = await fetch(p.url, { headers: { 'user-agent': 'whisker-city-asset-fetch' } });
    if (!res.ok) { console.error(`FAIL  ${p.id}: HTTP ${res.status} ${p.url}`); continue; }
    writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  }
  // -n: never overwrite; unzip refuses absolute paths and strips ".." components.
  execFileSync('unzip', ['-q', '-n', zip, '-d', out], { stdio: 'inherit' });
  writeFileSync(join(dir, '.done'), new Date().toISOString());
  console.log(`got   ${p.id} (${(statSync(zip).size / 1e6).toFixed(1)} MB)`);
}
void readdirSync;
