#!/usr/bin/env node
/**
 * Round-2 pipeline (M2). Reads scripts/assets/selection.r2.mjs, optimizes Poly Pizza GLBs from .asset-cache/<pack>/x/
 * into public/assets/models/<pack>/<name>.glb and writes ONLY src/data/assets.r2.gen.ts (ASSET_ROWS_R2 + R2_CREDITS).
 * The round-1 files (optimize.mjs, assets.gen.ts) are never touched.
 *   node scripts/assets/optimize.r2.mjs [--force] [--manifest]
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, getBounds, textureCompress, meshopt, flatten, join as joinPrims } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import { SELECTION_R2, PREBUILT_R2, TIMTIM_CREDIT_R2 } from './selection.r2.mjs';
import { normalizeClips } from './clips.mjs';
import { skinBounds } from './skinbounds.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cache = join(root, '.asset-cache');
const outRoot = join(root, 'public', 'assets', 'models');
const measuredPath = join(cache, 'measured.r2.json');
const force = process.argv.includes('--force');
const manifestOnly = process.argv.includes('--manifest');
const measured = existsSync(measuredPath) ? JSON.parse(readFileSync(measuredPath, 'utf8')) : {};
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const fileOf = (s) => `${s.id.split('.').slice(1).join('_')}.glb`;

let total = 0;
if (!manifestOnly) {
  for (const sel of SELECTION_R2) {
    const outDir = join(outRoot, sel.pack);
    mkdirSync(outDir, { recursive: true });
    const out = join(outDir, fileOf(sel));
    if (existsSync(out) && !force && measured[sel.id]) { total += statSync(out).size; continue; }
    const src = join(cache, sel.pack, 'x', `${sel.src}.glb`);
    if (!existsSync(src)) { console.error(`MISSING ${src}`); continue; }
    const doc = await io.read(src);
    const root_ = doc.getRoot();
    for (const m of root_.listMaterials()) {
      if (sel.tint) { const c = m.getBaseColorFactor(); m.setBaseColorFactor([c[0] * sel.tint[0], c[1] * sel.tint[1], c[2] * sel.tint[2], c[3]]); }
      for (const [re, rgb] of Object.entries(sel.mats ?? {})) if (new RegExp(`^${re}$`).test(m.getName())) m.setBaseColorFactor([...rgb, 1]);
    }
    if (sel.texMul) {
      for (const t of root_.listTextures()) {
        const buf = await sharp(Buffer.from(t.getImage())).linear(sel.texMul, [0, 0, 0]).png().toBuffer();
        t.setImage(new Uint8Array(buf)).setMimeType('image/png');
      }
    }
    if (sel.tex) {
      for (const t of root_.listTextures()) {
        const buf = await sharp(Buffer.from(t.getImage())).modulate(sel.tex).png().toBuffer();
        t.setImage(new Uint8Array(buf)).setMimeType('image/png');
      }
    }
    // skinned models: measure the true bind-pose size from the source (plain getBounds ignores skinning)
    const pre = doc.getRoot().listSkins().length ? skinBounds(doc) : null;
    if (sel.anims) normalizeClips(doc);
    else root_.listAnimations().forEach((a) => a.dispose());
    const staticModel = root_.listSkins().length === 0 && root_.listAnimations().length === 0;
    await doc.transform(
      dedup(), flatten(), ...(staticModel ? [joinPrims()] : []), prune(), weld(),
      textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 80 }),
      meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
    );
    await io.write(out, doc);
    const d2 = await io.read(out);
    const b = pre ?? getBounds(d2.getRoot().listScenes()[0]);
    measured[sel.id] = { min: b.min, max: b.max, anims: d2.getRoot().listAnimations().map((a) => a.getName()) };
    total += statSync(out).size;
    console.log(`${sel.id.padEnd(34)} ${(statSync(out).size / 1024).toFixed(0).padStart(5)} KB`);
  }
  writeFileSync(measuredPath, JSON.stringify(measured, null, 1));
  console.log(`TOTAL models ${(total / 1e6).toFixed(2)} MB, ${SELECTION_R2.length} rows`);
}

const r = (n) => Math.round(n * 1000) / 1000;
const rows = [], credits = {};
const cats = existsSync(join(cache, 'cats.json')) ? JSON.parse(readFileSync(join(cache, 'cats.json'), 'utf8')) : {};
for (const pb of PREBUILT_R2) {
  const m = cats[pb.url];
  if (!m) { console.error(`no cats.json entry for ${pb.url} (run make-cats.mjs / make-cop.mjs)`); continue; }
  rows.push({ id: pb.id, url: pb.url, scale: 1, pivotY: r(-m.min[1]), yawOffset: pb.yaw, collider: pb.collider, tags: pb.tags, anims: m.anims,
    box: [r(m.min[0]), 0, r(m.min[2]), r(m.max[0]), r(m.max[1] - m.min[1]), r(m.max[2])], pack: pb.pack });
  credits[pb.id] = pb.credit;
}
for (const sel of SELECTION_R2) {
  const m = measured[sel.id];
  if (!m) { console.error(`no measurement for ${sel.id}`); continue; }
  const sx = m.max[0] - m.min[0], sy = m.max[1] - m.min[1], sz = m.max[2] - m.min[2];
  const scale = sel.fit.k ?? (sel.fit.h ? sel.fit.h / sy : sel.fit.l / Math.max(sx, sz));
  rows.push({
    id: sel.id, url: `assets/models/${sel.pack}/${fileOf(sel)}`, scale: r(scale), pivotY: r(-m.min[1] * scale), yawOffset: sel.yaw,
    collider: sel.collider, tags: sel.tags, ...(m.anims.length ? { anims: m.anims } : {}),
    box: [r(m.min[0] * scale), 0, r(m.min[2] * scale), r(m.max[0] * scale), r((m.max[1] - m.min[1]) * scale), r(m.max[2] * scale)], pack: sel.pack,
  });
  const metaPath = join(cache, sel.pack, 'meta.json');
  const meta = existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, 'utf8'))[sel.src] : null;
  if (meta) credits[sel.id] = meta;
}
const fmt = (o) => JSON.stringify(o).replace(/"([a-zA-Z_]+)":/g, '$1:').replace(/'/g, "\\'").replace(/"/g, "'");
const header = `// GENERATED by scripts/assets/optimize.r2.mjs from scripts/assets/selection.r2.mjs + measured bounds. Do not edit by hand.\n// Round-2 assets (M2); concatenate with ASSET_ROWS from assets.gen.ts when wiring.\nimport type { AssetDef } from './assets';\n\n`;
const creditLines = Object.entries(credits).map(([id, c]) => `  '${id}': ${fmt(c)},`);
writeFileSync(join(root, 'src/data/assets.r2.gen.ts'),
  `${header}export const ASSET_ROWS_R2: readonly AssetDef[] = [\n${rows.map((x) => '  ' + fmt(x) + ',').join('\n')}\n];\n\n/** Per-asset source, author and licence (CC0 unless stated; CC-BY entries carry author, page and a changes note and are rendered by the in-game Credits screen). */\nexport const R2_CREDITS: Readonly<Record<string, { title: string; author: string; licence: string; page: string; changes?: string }>> = {\n${creditLines.join('\n')}\n};\n`);
// Tim Tim (approval gate): exported separately so wiring ASSET_ROWS_R2 does not replace the in-game cat.
const ttPath = join(cache, 'timtim.json');
let tt = 'undefined';
if (existsSync(ttPath)) {
  const m = JSON.parse(readFileSync(ttPath, 'utf8')), sy = m.max[1] - m.min[1], sx = m.max[0] - m.min[0], sz = m.max[2] - m.min[2];
  const scale = 1; void sx; void sz;
  tt = fmt({ id: 'char.tim_tim', url: 'assets/models/timtim/tim_tim.glb', scale: r(scale), pivotY: r(-m.min[1] * scale), yawOffset: 0, collider: 'cylinder', tags: ['character', 'player', 'cat', 'animal'], anims: m.anims, box: [r(m.min[0] * scale), 0, r(m.min[2] * scale), r(m.max[0] * scale), r(sy * scale), r(m.max[2] * scale)], pack: "timtim" });
}
writeFileSync(join(root, 'src/data/assets.r2.gen.ts'), readFileSync(join(root, 'src/data/assets.r2.gen.ts'), 'utf8').replace(/\n};\n$/, `\n  'char.tim_tim': ${fmt(TIMTIM_CREDIT_R2)},\n};\n`) +
  `\n/** Tim Tim glTF (rigged tan tabby, collar + bell). NOT part of ASSET_ROWS_R2: it only replaces the in-game cat after user approval. */\nexport const TIMTIM_ROW_R2: AssetDef | undefined = ${tt};\n`);
console.log(`manifest: ${rows.length} assets`);
