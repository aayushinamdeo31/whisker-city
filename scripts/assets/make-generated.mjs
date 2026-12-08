#!/usr/bin/env node
/**
 * Generates the few props no CC0 pack provides (original work of this project, released CC0) as GLBs into
 * .asset-cache/gen-props/x/<name>.glb (+ meta.json), ready for optimize.r2.mjs (pack 'gen-props').
 * Items: bus stop, three billboards, three neon signs, yarn ball, beach lounger, beach umbrella. Textures are drawn with sharp (SVG).
 *   node scripts/assets/make-generated.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outDir = join(root, '.asset-cache', 'gen-props', 'x');
mkdirSync(outDir, { recursive: true });
const io = new NodeIO();

/** Mesh builder: accumulates triangles per material key. */
class Builder {
  constructor() { this.m = new Map(); }
  g(k) { if (!this.m.has(k)) this.m.set(k, { p: [], n: [], u: [], i: [] }); return this.m.get(k); }
  quad(k, a, b, c, d, uv = [[0, 1], [1, 1], [1, 0], [0, 0]]) {
    const g = this.g(k), base = g.p.length / 3;
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n) || 1; n = n.map((v) => v / l);
    [a, b, c, d].forEach((p, i) => { g.p.push(...p); g.n.push(...n); g.u.push(...uv[i]); });
    g.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  tri(k, a, b, c) {
    const g = this.g(k), base = g.p.length / 3;
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n) || 1; n = n.map((v) => v / l);
    [a, b, c].forEach((p, i) => { g.p.push(...p); g.n.push(...n); g.u.push(i === 1 ? 1 : 0, i === 2 ? 1 : 0); });
    g.i.push(base, base + 1, base + 2);
  }
  /** Axis-aligned box centred at (x,y,z); frontUv puts the full texture on +Z, other faces use a corner pixel. */
  box(k, x, y, z, w, h, d, kFront = k) {
    const [x0, x1, y0, y1, z0, z1] = [x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2];
    this.quad(kFront, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    this.quad(k, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    this.quad(k, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    this.quad(k, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    this.quad(k, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    this.quad(k, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
  }
}


/** Writes one GLB. mats: key -> { color:[r,g,b,a], rough, metal, png (Buffer, base colour), glow (png also emissive), blend, double } */
async function write(name, builder, mats) {
  const doc = new Document();
  const buf = doc.createBuffer(), mesh = doc.createMesh(name);
  for (const [k, g] of builder.m) {
    const m = mats[k];
    const mat = doc.createMaterial(k).setBaseColorFactor(m.color).setRoughnessFactor(m.rough ?? 0.8).setMetallicFactor(m.metal ?? 0);
    if (m.png) {
      const t = doc.createTexture(k).setImage(new Uint8Array(m.png)).setMimeType('image/png');
      mat.setBaseColorTexture(t);
      if (m.glow) mat.setEmissiveTexture(t).setEmissiveFactor([0.6, 0.6, 0.6]);
    }
    if (m.blend) mat.setAlphaMode('BLEND');
    if (m.double) mat.setDoubleSided(true);
    const acc = (type, arr, T) => doc.createAccessor().setType(type).setArray(T.from(arr)).setBuffer(buf);
    mesh.addPrimitive(doc.createPrimitive().setMaterial(mat)
      .setAttribute('POSITION', acc('VEC3', g.p, Float32Array)).setAttribute('NORMAL', acc('VEC3', g.n, Float32Array))
      .setAttribute('TEXCOORD_0', acc('VEC2', g.u, Float32Array)).setIndices(acc('SCALAR', g.i, Uint32Array)));
  }
  doc.createScene(name).addChild(doc.createNode(name).setMesh(mesh));
  await io.write(join(outDir, `${name}.glb`), doc);
  console.log('wrote', name);
}
const solid = (color, extra = {}) => ({ color: [...color, 1], ...extra });
const png = (svg) => sharp(Buffer.from(svg)).png().toBuffer();
const F = 'DejaVu Sans, sans-serif';
const poster = (bg1, bg2, text, fg, sub, w = 1024, h = 512) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="${bg2}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><rect x="14" y="14" width="${w - 28}" height="${h - 28}" fill="none" stroke="${fg}" stroke-width="10" rx="24"/><text x="${w / 2}" y="${h * 0.52}" font-family="${F}" font-weight="bold" font-size="${w * 0.1}" fill="${fg}" text-anchor="middle">${text}</text><text x="${w / 2}" y="${h * 0.78}" font-family="${F}" font-size="${w * 0.05}" fill="${fg}" text-anchor="middle" opacity="0.85">${sub}</text><circle cx="90" cy="90" r="34" fill="${fg}" opacity="0.8"/><circle cx="${w - 90}" cy="${h - 90}" r="34" fill="${fg}" opacity="0.8"/></svg>`;
const metal = solid([0.25, 0.27, 0.3], { rough: 0.6, metal: 0.6 });

// ---- billboards (8.6 m tall, 6.6 m wide; poster on +Z) ----
for (const [id, a, c, t, fg, sub] of [['a', '#ff4fa3', '#6a1b9a', 'FISH &amp; CHIPS', '#fff6a8', 'open all night'], ['b', '#00b8d4', '#0d2a6b', 'MEOW MOBILE', '#e8ffff', 'purr-fect coverage'], ['c', '#ffb300', '#c62828', 'NIGHT MARKET', '#fff8e1', 'fresh catch daily']]) {
  const b = new Builder();
  b.box('metal', -2.3, 2.6, 0, 0.25, 5.2, 0.25); b.box('metal', 2.3, 2.6, 0, 0.25, 5.2, 0.25);
  b.box('metal', 0, 5.3, -0.05, 6.6, 0.2, 0.3); b.box('metal', 0, 8.55, -0.05, 6.6, 0.2, 0.3);
  b.box('back', 0, 6.9, -0.06, 6.4, 3.3, 0.12, 'face');
  await write(`billboard_${id}`, b, { metal, back: solid([0.35, 0.36, 0.4]), face: { color: [1, 1, 1, 1], png: await png(poster(a, c, t, fg, sub)), glow: true, rough: 0.6 } });
}

// ---- neon signs (1.9 x 0.9 m on a wall bracket; face on +Z) ----
for (const [id, fg, t] of [['bar', '#ff3df2', 'BAR'], ['open', '#35f2ff', 'OPEN'], ['fish', '#ffe94a', 'FISH']]) {
  const b = new Builder();
  b.box('metal', 0, 0.4, -0.1, 1.9, 0.9, 0.1); b.box('back', 0, 0.4, 0, 1.8, 0.8, 0.08, 'face');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="224"><rect width="512" height="224" fill="#0b0618"/><rect x="10" y="10" width="492" height="204" rx="18" fill="none" stroke="${fg}" stroke-width="8"/><text x="256" y="150" font-family="${F}" font-weight="bold" font-size="120" fill="${fg}" text-anchor="middle">${t}</text></svg>`;
  await write(`neon_${id}`, b, { metal: solid([0.1, 0.1, 0.12]), back: solid([0.1, 0.1, 0.12]), face: { color: [1, 1, 1, 1], png: await png(svg), glow: true } });
}

// ---- bus stop: 3.4 m wide shelter, open to +Z, bus sign on the right ----
{
  const b = new Builder();
  const [W, H, D] = [3.4, 2.5, 1.4];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('metal', sx * (W / 2 - 0.05), H / 2, sz * (D / 2 - 0.05), 0.1, H, 0.1);
  b.box('roof', 0, H + 0.06, 0, W + 0.4, 0.12, D + 0.5);
  b.box('glass', 0, H / 2 + 0.1, -D / 2 + 0.05, W - 0.1, H - 0.3, 0.04);
  b.box('glass', -W / 2 + 0.05, H / 2 + 0.1, 0, 0.04, H - 0.3, D - 0.1); b.box('glass', W / 2 - 0.05, H / 2 + 0.1, 0, 0.04, H - 0.3, D - 0.1);
  b.box('wood', 0, 0.5, -D / 2 + 0.35, W - 0.6, 0.08, 0.5); b.box('metal', -W / 2 + 0.5, 0.25, -D / 2 + 0.35, 0.08, 0.5, 0.4); b.box('metal', W / 2 - 0.5, 0.25, -D / 2 + 0.35, 0.08, 0.5, 0.4);
  b.box('metal', W / 2 + 0.35, 1.4, 0.4, 0.07, 2.8, 0.07); b.box('back', W / 2 + 0.35, 2.75, 0.4, 0.6, 0.6, 0.06, 'face');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#1e63d6"/><rect x="12" y="12" width="232" height="232" rx="30" fill="none" stroke="#fff" stroke-width="10"/><text x="128" y="160" font-family="${F}" font-weight="bold" font-size="92" fill="#fff" text-anchor="middle">BUS</text></svg>`;
  await write('bus_stop', b, { metal, back: solid([0.3, 0.3, 0.35]), face: { color: [1, 1, 1, 1], png: await png(svg), rough: 0.6 }, roof: solid([0.12, 0.35, 0.8]), glass: { color: [0.55, 0.8, 0.9, 0.35], rough: 0.1, blend: true, double: true }, wood: solid([0.55, 0.36, 0.2]) });
}

// ---- yarn ball: UV sphere r = 0.5 with wound-thread texture ----
{
  const b = new Builder(), g = b.g('yarn'), N = 16, M = 24;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) {
    const th = (i / N) * Math.PI, ph = (j / M) * Math.PI * 2;
    const n = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
    g.p.push(n[0] * 0.5, n[1] * 0.5 + 0.5, n[2] * 0.5); g.n.push(...n); g.u.push(j / M, i / N);
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, c = a + M + 1; g.i.push(a, c, a + 1, a + 1, c, c + 1); }
  let lines = '';
  for (let k = -8; k < 24; k++) lines += `<path d="M${k * 40} 0 Q${k * 40 + 90} 128 ${k * 40} 256" stroke="${k % 3 ? '#c2185b' : '#f48fb1'}" stroke-width="14" fill="none"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="256"><rect width="512" height="256" fill="#e91e63"/>${lines}</svg>`;
  await write('yarn_ball', b, { yarn: { color: [1, 1, 1, 1], png: await png(svg), rough: 0.95 } });
}

// ---- beach lounger (1.9 m long, head toward -Z) ----
{
  const b = new Builder();
  const stripe = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" fill="#fff"/><rect y="0" width="128" height="32" fill="#00acc1"/><rect y="64" width="128" height="32" fill="#00acc1"/></svg>`;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('wood', sx * 0.28, 0.14, sz * 0.7, 0.05, 0.28, 0.05);
  b.box('cloth', 0, 0.3, 0.2, 0.62, 0.08, 1.2, 'cloth');
  // reclined backrest: panel from (y .3, z -.4) up to (y .85, z -.85)
  const q = (x) => [[-0.31, 0.3, -0.4], [0.31, 0.3, -0.4], [0.31, 0.85, -0.85], [-0.31, 0.85, -0.85]].map((p) => [p[0] + x, p[1], p[2]]);
  const [p0, p1, p2, p3] = q(0);
  b.quad('cloth', p3, p2, p1, p0); b.quad('cloth', p0, p1, p2, p3);
  await write('beach_chair', b, { wood: solid([0.55, 0.36, 0.2]), cloth: { color: [1, 1, 1, 1], png: await png(stripe), rough: 0.9, double: true } });
}

// ---- beach umbrella: pole 2.2 m, 8-panel canopy r = 1.1 ----
{
  const b = new Builder(), seg = 8, R = 1.1;
  b.box('wood', 0, 1.1, 0, 0.05, 2.2, 0.05);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2, k = i % 2 ? 'white' : 'red';
    b.tri(k, [0, 2.45, 0], [Math.cos(a1) * R, 1.95, Math.sin(a1) * R], [Math.cos(a0) * R, 1.95, Math.sin(a0) * R]);
  }
  await write('beach_umbrella', b, { wood: solid([0.55, 0.36, 0.2]), red: solid([0.85, 0.12, 0.15], { double: true, rough: 0.9 }), white: solid([0.95, 0.95, 0.9], { double: true, rough: 0.9 }) });
}

import { readFileSync, existsSync } from 'node:fs';
const mp = join(root, '.asset-cache', 'gen-props', 'meta.json');
const meta = existsSync(mp) ? JSON.parse(readFileSync(mp, 'utf8')) : {};
for (const n of ['billboard_a', 'billboard_b', 'billboard_c', 'neon_bar', 'neon_open', 'neon_fish', 'bus_stop', 'yarn_ball', 'beach_chair', 'beach_umbrella']) {
  meta[n] = { title: n.replace(/_/g, ' '), author: 'Whisker City project (script-generated)', licence: 'CC0 1.0', page: 'scripts/assets/make-generated.mjs' };
}
writeFileSync(mp, JSON.stringify(meta, null, 1));
