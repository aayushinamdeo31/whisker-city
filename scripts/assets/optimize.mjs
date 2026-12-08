#!/usr/bin/env node
/**
 * Converts + optimizes the selected models into public/assets/models/<pack>/<name>.glb and (re)generates
 * src/data/assets.gen.ts from measured bounds + selection.mjs fits.
 *   node scripts/assets/optimize.mjs            convert/optimize missing models, then regenerate manifest
 *   node scripts/assets/optimize.mjs --force    redo every model
 *   node scripts/assets/optimize.mjs --manifest only regenerate the manifest (uses .asset-cache/measured.json)
 * Source archives are untrusted data and are only parsed, never executed.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, getBounds, textureCompress, meshopt, flatten, join as joinPrims, resample, sparse } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import { SELECTION } from './selection.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cache = join(root, '.asset-cache');
const outRoot = join(root, 'public', 'assets', 'models');
const measuredPath = join(cache, 'measured.json');
const args = new Set(process.argv.slice(2));
const force = args.has('--force');
const manifestOnly = args.has('--manifest');
const onlyPack = process.argv.find((a) => a.startsWith('--pack='))?.slice(7);
/** Kenney Nature Kit ships teal/orange stylised colours; remap to tropical green/brown/grey (linear base colours). */
const RECOLOR = { leafsGreen: [0.08, 0.45, 0.1], grass: [0.1, 0.5, 0.1], leafsDark: [0.04, 0.3, 0.1], woodBark: [0.3, 0.15, 0.06], wood: [0.4, 0.22, 0.1], dirt: [0.28, 0.16, 0.08], woodDark: [0.22, 0.1, 0.04], woodBarkDark: [0.2, 0.1, 0.04], dirtDark: [0.2, 0.11, 0.05], stone: [0.45, 0.45, 0.47], stoneDark: [0.3, 0.3, 0.32] };
const measured = existsSync(measuredPath) ? JSON.parse(readFileSync(measuredPath, 'utf8')) : {};

/** Recursively finds a source file by basename (glb > gltf > fbx). */
const index = new Map();
const walk = (dir, pack) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, pack);
    else {
      const ext = extname(e.name).toLowerCase();
      if (!['.glb', '.gltf', '.fbx'].includes(ext)) continue;
      const key = `${pack}/${basename(e.name, extname(e.name))}`;
      const prev = index.get(key);
      const rank = { '.glb': 0, '.gltf': 1, '.fbx': 2 };
      if (!prev || rank[ext] < rank[extname(prev).toLowerCase()]) index.set(key, p);
    }
  }
};
if (!manifestOnly) {
  for (const pack of new Set(SELECTION.map((s) => s.pack))) walk(join(cache, pack, 'x'), pack);
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
await MeshoptEncoder.ready; await MeshoptDecoder.ready;

/** 'RobotArmature|Robot_Idle' -> 'Idle'. */
const cleanClip = (n) => { let s = n.includes('|') ? n.split('|').pop() : n; if (/^[A-Za-z]+_/.test(s)) s = s.replace(/^[A-Za-z]+_/, ''); return s; };

let total = 0;
if (!manifestOnly) {
  for (const sel of SELECTION) {
    const outDir = join(outRoot, sel.pack);
    mkdirSync(outDir, { recursive: true });
    const fileName = `${sel.id.split('.').slice(1).join('_') || sel.id}.glb`;
    const out = join(outDir, fileName);
    sel.file = fileName;
    if (onlyPack && sel.pack !== onlyPack) { total += existsSync(out) ? statSync(out).size : 0; continue; }
    if (existsSync(out) && !force && !onlyPack && measured[sel.id]) { total += statSync(out).size; continue; }
    let src = index.get(`${sel.pack}/${sel.src === '*' ? sel.src : sel.src}`);
    if (!src && sel.src === '*') src = [...index.entries()].find(([k]) => k.startsWith(sel.pack + '/'))?.[1];
    if (!src) { console.error(`MISSING source ${sel.pack}/${sel.src}`); continue; }
    let input = src;
    if (extname(src).toLowerCase() === '.fbx') {
      mkdirSync(join(cache, '_conv'), { recursive: true });
      input = join(cache, '_conv', `${sel.pack}__${sel.id}.glb`);
      execFileSync('node', [join(root, 'scripts/assets/fbx2glb.mjs'), src, input, JSON.stringify(sel.palette ?? [])], { stdio: ['ignore', 'ignore', 'ignore'] });
    }
    const doc = await io.read(input);
    if (sel.pack === 'kenney-nature') for (const m of doc.getRoot().listMaterials()) { const c = RECOLOR[m.getName()]; if (c) m.setBaseColorFactor([...c, 1]); }
    doc.getRoot().listAnimations().forEach((a) => a.setName(cleanClip(a.getName())));
    // static models: merge same-material primitives (cars 4 -> 1 draw); skinned/animated ones stay as authored
    const staticModel = doc.getRoot().listSkins().length === 0 && doc.getRoot().listAnimations().length === 0;
    await doc.transform(
      dedup(), flatten(), ...(staticModel ? [joinPrims()] : []), prune(), weld(),
      textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 80 }),
      meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
    );
    // bounds are measured on the pre-quantised scene; re-read for safety from the written file
    await io.write(out, doc);
    const doc2 = await io.read(out);
    const b = getBounds(doc2.getRoot().listScenes()[0]);
    measured[sel.id] = { min: b.min, max: b.max, anims: doc2.getRoot().listAnimations().map((a) => a.getName()) };
    total += statSync(out).size;
    console.log(`${sel.id.padEnd(40)} ${(statSync(out).size / 1024).toFixed(0).padStart(5)} KB`);
  }
  writeFileSync(measuredPath, JSON.stringify(measured, null, 1));
  console.log(`TOTAL ${(total / 1e6).toFixed(2)} MB, ${SELECTION.length} models`);
}

// ---- manifest ----
const r = (n) => Math.round(n * 1000) / 1000;
const rows = [];
for (const sel of SELECTION) {
  const m = measured[sel.id];
  if (!m) { console.error(`no measurement for ${sel.id}`); continue; }
  const sx = m.max[0] - m.min[0], sy = m.max[1] - m.min[1], sz = m.max[2] - m.min[2];
  let scale = 1;
  if (sel.fit.k) scale = sel.fit.k;
  else if (sel.fit.h) scale = sel.fit.h / sy;
  else if (sel.fit.l) scale = sel.fit.l / Math.max(sx, sz);
  rows.push({
    id: sel.id,
    url: `assets/models/${sel.pack}/${sel.id.split('.').slice(1).join('_') || sel.id}.glb`,
    scale: r(scale),
    pivotY: r(-m.min[1] * scale),
    yawOffset: sel.yaw,
    collider: sel.collider,
    tags: sel.tags,
    ...(m.anims.length ? { anims: m.anims } : {}),
    box: [r(m.min[0] * scale), 0, r(m.min[2] * scale), r(m.max[0] * scale), r((m.max[1] - m.min[1]) * scale), r(m.max[2] * scale)],
    pack: sel.pack,
  });
}
const header = `// GENERATED by scripts/assets/optimize.mjs from scripts/assets/selection.mjs + measured bounds. Do not edit by hand;\n// tune fits/yaw in selection.mjs and run \`node scripts/assets/optimize.mjs --manifest\`.\nimport type { AssetDef } from './assets';\n\n`;
const lines = rows.map((row) => '  ' + JSON.stringify(row).replace(/"([a-zA-Z]+)":/g, '$1:').replace(/'/g, "\\'").replace(/"/g, "'") + ',');
writeFileSync(join(root, 'src/data/assets.gen.ts'), `${header}export const ASSET_ROWS: readonly AssetDef[] = [\n${lines.join('\n')}\n];\n`);
console.log(`manifest: ${rows.length} assets`);
