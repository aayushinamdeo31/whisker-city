#!/usr/bin/env node
// NOTE (M2b): superseded by make-cats.mjs; this voxel build now writes tim_tim_voxel.glb (reference only).
/**
 * Builds Tim Tim (approval-gated, NOT wired into the game): a rigged, animated glTF cat made from the CC0 Quaternius Cat
 * (.asset-cache/pp-animals/x/cat_a.glb, Poly Pizza qKICY6xla2). Steps:
 *  1. adaptively tessellate the blocky skinned mesh (weights interpolated) so per-vertex colour can carry detail;
 *  2. paint COLOR_0 procedurally from bind-pose position: tan tabby with dark stripes, white blaze/muzzle/chest/socks, big
 *     yellow-green eyes with pupils, dark tail tip, pink nose (model_sheet.jpeg / tim_tim.png);
 *  3. attach a lime collar and gold bell as rigid children of the Head joint;
 *  4. rename/prune clips to Idle/Walk/Run/Jump/Land/Swipe/Death;
 *  5. meshopt + write public/assets/models/timtim/tim_tim.glb and .asset-cache/timtim.json (bounds for the manifest).
 *   node scripts/assets/make-timtim.mjs
 */
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import { skinBounds } from './skinbounds.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = join(root, '.asset-cache', 'pp-animals', 'x', 'cat_a.glb');
const out = join(root, 'public', 'assets', 'models', 'timtim', 'tim_tim_voxel.glb');
mkdirSync(dirname(out), { recursive: true });
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
const R = doc.getRoot();
const meshNode = R.listNodes().find((n) => n.getSkin());
const skin = meshNode.getSkin();
const prim = meshNode.getMesh().listPrimitives()[0];

// ---------- matrices ----------
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const xf = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
/** Inverse of an affine column-major 4x4. */
const inv = (m) => {
  const [a, b, c, d, e, f, g, h, i] = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const r = [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det, (f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det, (d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det];
  const t = [m[12], m[13], m[14]];
  return [r[0], r[3], r[6], 0, r[1], r[4], r[7], 0, r[2], r[5], r[8], 0, -(r[0] * t[0] + r[1] * t[1] + r[2] * t[2]), -(r[3] * t[0] + r[4] * t[1] + r[5] * t[2]), -(r[6] * t[0] + r[7] * t[1] + r[8] * t[2]), 1];
};
const joints = skin.listJoints();
const jm = joints.map((j, i) => mul(j.getWorldMatrix(), skin.getInverseBindMatrices().getElement(i, new Array(16))));

// ---------- source vertices ----------
const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
const idx = prim.getIndices();
const tex = await sharp(Buffer.from(R.listTextures()[0].getImage())).raw().toBuffer({ resolveWithObject: true });
const U = prim.getAttribute('TEXCOORD_0');
const cellClass = (u) => {
  const px = Math.min(tex.info.width - 1, Math.floor(u[0] * tex.info.width)), py = Math.min(tex.info.height - 1, Math.floor(u[1] * tex.info.height));
  const o = (py * tex.info.width + px) * tex.info.channels, r = tex.data[o], g = tex.data[o + 1];
  return r === 53 ? 'dark' : r === 208 ? 'pink' : g === 160 ? 'light' : 'body';
};
const verts = [];
for (let i = 0; i < P.getCount(); i++) {
  const p = P.getElement(i, [0, 0, 0]), j = J.getElement(i, [0, 0, 0, 0]), w = W.getElement(i, [0, 0, 0, 0]);
  const wp = [0, 0, 0];
  const jw = new Map();
  for (let k = 0; k < 4; k++) if (w[k] > 0) { const q = xf(jm[j[k]], p); wp[0] += q[0] * w[k]; wp[1] += q[1] * w[k]; wp[2] += q[2] * w[k]; jw.set(j[k], (jw.get(j[k]) ?? 0) + w[k]); }
  const nl = N.getElement(i, [0, 0, 0]), jd = j[w.indexOf(Math.max(...w))], M = jm[jd];
  const nwv = [M[0] * nl[0] + M[4] * nl[1] + M[8] * nl[2], M[1] * nl[0] + M[5] * nl[1] + M[9] * nl[2], M[2] * nl[0] + M[6] * nl[1] + M[10] * nl[2]], nl2 = Math.hypot(...nwv) || 1;
  verts.push({ p, n: nl, nw: nwv.map((v) => v / nl2), jw, wp, cls: cellClass(U.getElement(i, [0, 0])) });
}
const lerp = (a, b, t) => a + (b - a) * t;
const mid = (a, b) => {
  const jw = new Map();
  for (const [k, v] of a.jw) jw.set(k, (jw.get(k) ?? 0) + v / 2);
  for (const [k, v] of b.jw) jw.set(k, (jw.get(k) ?? 0) + v / 2);
  const n = a.n.map((v, i) => (v + b.n[i]) / 2), l = Math.hypot(...n) || 1;
  return { p: a.p.map((v, i) => lerp(v, b.p[i], 0.5)), n: n.map((v) => v / l), nw: a.nw.map((v, i) => lerp(v, b.nw[i], 0.5)), jw, wp: a.wp.map((v, i) => lerp(v, b.wp[i], 0.5)), cls: a.cls === b.cls ? a.cls : (a.cls === 'dark' || b.cls === 'dark' ? 'dark' : a.cls) };
};
const dist = (a, b) => Math.hypot(a.wp[0] - b.wp[0], a.wp[1] - b.wp[1], a.wp[2] - b.wp[2]);
const MAXE = 0.04, MAXE_EYE = 0.018;
const tris = [];
const split = (a, b, c, depth) => {
  const e = [dist(a, b), dist(b, c), dist(c, a)], m = Math.max(...e);
  const lim = a.cls === 'dark' || b.cls === 'dark' || c.cls === 'dark' ? MAXE_EYE : MAXE;
  if (m <= lim || depth > 9) { tris.push([a, b, c]); return; }
  if (m === e[0]) { const x = mid(a, b); split(a, x, c, depth + 1); split(x, b, c, depth + 1); }
  else if (m === e[1]) { const x = mid(b, c); split(a, b, x, depth + 1); split(a, x, c, depth + 1); }
  else { const x = mid(c, a); split(a, b, x, depth + 1); split(x, b, c, depth + 1); }
};
for (let t = 0; t < idx.getCount(); t += 3) split(verts[idx.getScalar(t)], verts[idx.getScalar(t + 1)], verts[idx.getScalar(t + 2)], 0);

// ---------- eye geometry (from dark-class verts) ----------
const dark = verts.filter((v) => v.cls === 'dark');
const eyeFor = (s) => { const vs = dark.filter((v) => Math.sign(v.wp[0]) === s); const ax = (k) => [Math.min(...vs.map((v) => v.wp[k])), Math.max(...vs.map((v) => v.wp[k]))]; return { x: ax(0), y: ax(1), z: ax(2), cx: (ax(0)[0] + ax(0)[1]) / 2, cy: (ax(1)[0] + ax(1)[1]) / 2 }; };
const eyes = [eyeFor(-1), eyeFor(1)];
console.log('eyes', eyes.map((e) => `x[${e.x.map((v) => v.toFixed(2))}] y[${e.y.map((v) => v.toFixed(2))}] z[${e.z.map((v) => v.toFixed(2))}]`).join(' | '));

// ---------- procedural Tim Tim colouring ----------
const srgb = (c) => c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], Math.min(1, Math.max(0, t))));
const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const TAN = [0.83, 0.62, 0.34], TAN2 = [0.74, 0.52, 0.27], STRIPE = [0.30, 0.19, 0.09], WHITE = [0.97, 0.94, 0.88], PINK = [0.93, 0.62, 0.62], TIP = [0.17, 0.11, 0.07];
function colour(v) {
  const [x, y, z] = v.wp, ax = Math.abs(x);
  if (v.cls === 'pink') return PINK;
  {
    const e = eyes[x < 0 ? 0 : 1];
    if (z > 0.9 && v.nw[2] > 0.5) {
      const dx = (x - e.cx) / 0.155, dy = (y - e.cy) / 0.175, r = Math.hypot(dx, dy);
      if (r < 1.05) {
        if (r > 0.93) return [0.08, 0.05, 0.03];
        if (Math.hypot(dx - 0.05, dy) < 0.5) return [0.02, 0.02, 0.02];
        if (Math.hypot(dx + 0.3, dy - 0.42) < 0.2) return [1, 1, 1];
        return mix([0.5, 0.76, 0.16], [0.85, 0.92, 0.32], 1 - r);
      }
    }
    if (v.cls === 'dark') return TAN;
  }
  const n = hash(Math.round(x * 90), Math.round(y * 90), Math.round(z * 90));
  let c = mix(TAN, TAN2, 0.35 * n + 0.1 * Math.sin(z * 9));
  const head = z > 0.42, tail = z < -0.7 && y > 0.85 && ax < 0.12, leg = y < 0.5 && ax > 0.16 && !tail;
  // stripes
  let s = 0;
  if (tail) s = sstep(0.3, 0.7, Math.sin(y * 34));
  else if (leg) s = sstep(0.35, 0.75, Math.sin(y * 44 + ax * 6)) * sstep(0.18, 0.3, y);
  else if (head) s = Math.max(sstep(0.4, 0.8, Math.sin(ax * 70 + y * 9)) * sstep(0.88, 1.02, y) * (1 - sstep(1.0, 1.12, z)), sstep(0.5, 0.9, Math.sin(y * 60 + z * 5)) * sstep(0.2, 0.38, ax) * sstep(0.7, 0.8, y) * (1 - sstep(0.85, 0.95, y)));
  else s = sstep(0.38, 0.75, Math.sin(z * 17 + Math.sin(y * 10 + ax * 6) * 1.3)) * sstep(0.45, 0.8, y + (ax < 0.25 ? 0.12 : 0));
  c = mix(c, STRIPE, s * 0.92);
  // white areas
  const muzzle = sstep(1.0, 1.06, z) * (1 - sstep(0.9, 0.97, y));
  const blaze = (1 - sstep(0.035, 0.07, ax - (z - 0.8) * 0.06)) * sstep(0.88, 0.95, y) * sstep(0.7, 0.9, z) * (1 - sstep(1.08, 1.15, z));
  const chest = (1 - sstep(0.22, 0.3, ax)) * (1 - sstep(0.62, 0.72, y)) * sstep(0.05, 0.2, z) * (1 - sstep(0.5, 0.6, z));
  const throat = (1 - sstep(0.12, 0.2, ax)) * (1 - sstep(0.78, 0.86, y)) * sstep(0.5, 0.65, z);
  const belly = (1 - sstep(0.4, 0.48, y)) * (1 - sstep(0.18, 0.3, ax)) * (z < 0.2 && z > -0.7 ? 1 : 0);
  const socks = (1 - sstep(0.13, 0.19, y)) * (leg ? 1 : 0);
  const w = Math.max(muzzle, blaze, chest, throat, belly * 0.8, socks);
  c = mix(c, WHITE, w);
  if (tail) c = mix(c, TIP, sstep(1.55, 1.65, y));
  if (head && y > 1.1 && z > 0.5 && v.nw[2] > 0.6 && ax > 0.1) c = mix(c, [0.86, 0.55, 0.52], 0.85);   // inner ears
  return c;
}

// ---------- rebuild the primitive ----------
const key = (v) => v.p.map((a) => Math.round(a * 1e5)).join(',') + '|' + v.n.map((a) => Math.round(a * 50)).join(',');
const map = new Map(), outV = [], outI = [];
for (const t of tris) for (const v of t) { const k = key(v); if (!map.has(k)) { map.set(k, outV.length); outV.push(v); } outI.push(map.get(k)); }
const f32 = (a) => Float32Array.from(a.flat());
const jointsArr = new Uint16Array(outV.length * 4), weightsArr = new Float32Array(outV.length * 4);
outV.forEach((v, i) => {
  const top = [...v.jw].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s, e) => s + e[1], 0) || 1;
  top.forEach(([j, w], k) => { jointsArr[i * 4 + k] = j; weightsArr[i * 4 + k] = w / sum; });
});
const colors = new Float32Array(outV.length * 4);
outV.forEach((v, i) => { const c = srgb(colour(v)); colors.set([c[0], c[1], c[2], 1], i * 4); });
const buf = R.listBuffers()[0];
const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf);
const olds = prim.listAttributes().concat(prim.getIndices());
prim.setAttribute('POSITION', acc('VEC3', f32(outV.map((v) => v.p)))).setAttribute('NORMAL', acc('VEC3', f32(outV.map((v) => v.n))))
  .setAttribute('COLOR_0', acc('VEC4', colors)).setAttribute('JOINTS_0', acc('VEC4', jointsArr)).setAttribute('WEIGHTS_0', acc('VEC4', weightsArr))
  .setAttribute('TEXCOORD_0', null).setIndices(acc('SCALAR', Uint32Array.from(outI)));
olds.forEach((a) => { if (a && a.listParents().filter((p) => p.propertyType !== 'Root').length === 0) a.dispose(); });
const mat = prim.getMaterial();
mat.setBaseColorTexture(null).setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.85).setMetallicFactor(0).setName('TimTim_Fur');
console.log(`tessellated: ${tris.length} tris, ${outV.length} verts`);

// ---------- collar + bell on the Head joint ----------
const head = joints.find((j) => j.getName() === 'Head');
const hInv = inv(head.getWorldMatrix());
const ring = outV.filter((v) => v.wp[2] > 0.62 && v.wp[2] < 0.9 && Math.abs(v.wp[0]) < 0.42 && v.wp[1] > 0.45 && v.wp[1] < 1.07);
const bb = (k) => [Math.min(...ring.map((v) => v.wp[k])), Math.max(...ring.map((v) => v.wp[k]))];
const [rx, ry] = [bb(0), bb(1)];
console.log('neck x', rx.map((v) => v.toFixed(2)), 'y', ry.map((v) => v.toFixed(2)));
const lime = doc.createMaterial('Collar').setBaseColorFactor([...srgb([0.62, 0.95, 0.12]), 1]).setRoughnessFactor(0.5);
const gold = doc.createMaterial('Bell').setBaseColorFactor([...srgb([1, 0.78, 0.2]), 1]).setMetallicFactor(1).setRoughnessFactor(0.28);
const zc = 0.5, th = 0.09, depth = 0.14, pad = 0.06;
const cx = (rx[0] + rx[1]) / 2, cy = (ry[0] + ry[1]) / 2, hw = (rx[1] - rx[0]) / 2 + pad, hh = (ry[1] - ry[0]) / 2 + pad;
/** Adds a box (world bind coords) as a rigid child of the Head joint. */
function worldBox(name, mat_, c, s) {
  const [x, y, z] = c, [w, h, d] = s.map((v) => v / 2);
  const corners = [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1], [1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1], [-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], [1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1], [-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]];
  const normals = [[0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0]];
  const pos = [], nor = [], ind = [];
  corners.forEach((q, i) => { pos.push(...xf(hInv, [x + q[0] * w, y + q[1] * h, z + q[2] * d])); nor.push(...normals[Math.floor(i / 4)]); });
  for (let f = 0; f < 6; f++) ind.push(f * 4, f * 4 + 1, f * 4 + 2, f * 4, f * 4 + 2, f * 4 + 3);
  const meshB = doc.createMesh(name).addPrimitive(doc.createPrimitive().setMaterial(mat_).setAttribute('POSITION', acc('VEC3', Float32Array.from(pos))).setAttribute('NORMAL', acc('VEC3', Float32Array.from(nor))).setIndices(acc('SCALAR', Uint16Array.from(ind))));
  head.addChild(doc.createNode(name).setMesh(meshB));
}
worldBox('collar_top', lime, [cx, cy + hh, zc], [hw * 2 + th, th, depth]);
worldBox('collar_bottom', lime, [cx, cy - hh, zc], [hw * 2 + th, th, depth]);
worldBox('collar_left', lime, [cx - hw, cy, zc], [th, hh * 2, depth]);
worldBox('collar_right', lime, [cx + hw, cy, zc], [th, hh * 2, depth]);
// bell: small gold UV sphere under the chin, inside head joint space (normals are rotated by the joint's rotation only; joint is axis-aligned)
{
  const r = 0.11, c = [cx, cy - hh - 0.06, zc + 0.14], pos = [], nor = [], ind = [], NL = 10, NM = 14;
  for (let i = 0; i <= NL; i++) for (let j = 0; j <= NM; j++) {
    const a = (i / NL) * Math.PI, b = (j / NM) * Math.PI * 2, n = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
    pos.push(...xf(hInv, [c[0] + n[0] * r, c[1] + n[1] * r, c[2] + n[2] * r])); nor.push(...n);
  }
  for (let i = 0; i < NL; i++) for (let j = 0; j < NM; j++) { const a = i * (NM + 1) + j, b = a + NM + 1; ind.push(a, b, a + 1, a + 1, b, b + 1); }
  const m = doc.createMesh('bell').addPrimitive(doc.createPrimitive().setMaterial(gold).setAttribute('POSITION', acc('VEC3', Float32Array.from(pos))).setAttribute('NORMAL', acc('VEC3', Float32Array.from(nor))).setIndices(acc('SCALAR', Uint16Array.from(ind))));
  head.addChild(doc.createNode('bell').setMesh(m));
}

// ---------- clips ----------
const clipOf = (n) => n.split('|').pop();
const WANT = { Idle: 'Idle', Walk: 'Walk', Run: 'Run', Jump_Start: 'Jump', Jump_Loop: 'Land', Headbutt: 'Swipe', Death: 'Death' };
for (const a of R.listAnimations()) { const w = WANT[clipOf(a.getName())]; if (w) a.setName(w); else a.dispose(); }

await doc.transform(dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(out, doc);
const d2 = await io.read(out);
const b = skinBounds(doc);
const clips = d2.getRoot().listAnimations().map((a) => a.getName());
writeFileSync(join(root, '.asset-cache', 'timtim.voxel.json'), JSON.stringify({ min: b.min, max: b.max, anims: clips }));
console.log(`wrote ${out} ${(statSync(out).size / 1024).toFixed(0)} KB clips=${clips.join(',')} bounds ${b.min.map((v) => v.toFixed(2))} .. ${b.max.map((v) => v.toFixed(2))}`);
