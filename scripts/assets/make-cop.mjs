#!/usr/bin/env node
/**
 * Builds the bulldog-style police dog from the CC0 Quaternius Pug (.asset-cache/pp-animals/x/pug.glb, Poly Pizza 1gXKv15ik8) through rigkit:
 * weld + Loop subdivide, canonical rig, bulldog coat (fawn with white), navy police cap and gold badge, procedural clips.
 *   node scripts/assets/make-cop.mjs
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extract, weld, loop, normals, buildCanonical, packWeights, writeGlb, sub, add, scl, norm } from './rigkit.mjs';
import { makeClips } from './gait.mjs';
import { ellipsoid } from './make-cats.mjs';
import { srgb, mix, sstep } from './coats.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CFG = {
  rotY: 0, height: 0.8,
  body: ['root', 'Body', 'Back', 'Torso', 'Hips', 'Shoulders'], neck: ['Neck'], head: ['Head'], tail: [],
  legs: {
    a: { up: ['FrontUpLeg.R'], lo: ['FrontLowLeg.R'], ftx: ['FrontFoot.R'] }, b: { up: ['FrontUpLeg.L'], lo: ['FrontLowLeg.L'], ftx: ['FrontFoot.L'] },
    c: { up: ['BackUpLeg.R'], lo: ['BackLowLeg.R'], ftx: ['BackFoot.R'] }, d: { up: ['BackUpLeg.L'], lo: ['BackLowLeg.L'], ftx: ['BackFoot.L'] },
  },
  detail: [],
};
const ex = await extract(join(root, '.asset-cache/pp-animals/x/pug.glb'), CFG);
// clavicle bones carry leg-top weight: fold into the leg 'up' bones
for (const p of ex.prims) p.W = p.W.map((m) => { const o = new Map(m); for (const [a, b] of [['FrontLeg.R', 'FrontUpLeg.R'], ['FrontLeg.L', 'FrontUpLeg.L'], ['BackLeg.R', 'BackUpLeg.R'], ['BackLeg.L', 'BackUpLeg.L']]) if (o.has(a)) { o.set(b, (o.get(b) ?? 0) + o.get(a)); o.delete(a); } return o; });
const sk = buildCanonical(ex);
const names = sk.joints.map((j) => j.name);
let prims = ex.prims.map((p) => { let m = weld(p); m = loop(m); return { ...m, src: p.name }; });
const dy = Math.min(...prims.flatMap((p) => p.V.map((v) => v[1])));
for (const p of prims) p.V = p.V.map((v) => [v[0], v[1] - dy, v[2]]);
for (const j of sk.joints) j.pos = [j.pos[0], j.pos[1] - dy, j.pos[2]];
const jp = (n) => sk.joints.find((j) => j.name === n).pos;
const L = { head: jp('head'), chest: jp('chest'), root: jp('root') };
// head extents (weight on head > 0.5)
const hv = prims.flatMap((p) => p.V.filter((_, i) => (sk.mapW(p.W[i], p.V[i]).get('head') ?? 0) > 0.5));
const hb = [0, 1, 2].map((k) => [Math.min(...hv.map((v) => v[k])), Math.max(...hv.map((v) => v[k]))]);
console.log('head bbox', hb.map((b) => b.map((v) => v.toFixed(2)).join('..')).join(' | '));

const FAWN = [0.63, 0.42, 0.22], FAWN2 = [0.52, 0.34, 0.17], WHITE = [0.95, 0.92, 0.86], DARK = [0.22, 0.14, 0.1];
const G = { V: [], N: [], C: [], J: [], Wt: [], T: [] };
const push = (V, N, T, col, wf) => { const b = G.V.length; V.forEach((v, i) => { G.V.push(v); G.N.push(N[i]); G.C.push(col(v, N[i], i)); const [j, w] = wf(v, i); G.J.push(j); G.Wt.push(w); }); T.forEach((t) => G.T.push(t.map((k) => k + b))); };
for (const p of prims) {
  const N = normals(p);
  push(p.V, N, p.T, (v, n, i) => {
    const w = sk.mapW(p.W[i], v), [x, y, z] = v, ax = Math.abs(x);
    if (p.src === 'Brown') return srgb(DARK);
    const foot = [...w].filter(([j]) => j.endsWith('_lo')).reduce((s, [, q]) => s + q, 0) * (y < 0.12 ? 1 : 0);
    let c = mix(FAWN, FAWN2, 0.5 * (0.5 + 0.5 * Math.sin(z * 40 + x * 30)));
    const head = w.get('head') ?? 0;
    c = mix(c, FAWN2, sstep(L.root[1] + 0.05, L.root[1] + 0.2, y) * 0.5 * (1 - head));
    const chest = (1 - sstep(0.05, 0.1, ax)) * (1 - sstep(L.root[1] - 0.04, L.root[1] + 0.06, y)) * sstep(L.chest[2] - 0.1, L.chest[2] + 0.04, z) * (1 - head);
    const blaze = head > 0.5 ? (1 - sstep(0.012, 0.03, ax)) * sstep(L.head[1] - 0.02, L.head[1] + 0.06, y) : 0;
    c = mix(c, WHITE, Math.max(chest, blaze * 0.9, foot * 0.9 + (y < 0.05 ? 0.9 : 0)));
    void n;
    return srgb(c);
  }, (v, i) => packWeights(sk.mapW(p.W[i], v), names));
}
// navy cap on the head + gold badge on the chest (rigid)
const hc = [(hb[0][0] + hb[0][1]) / 2, 0, (hb[2][0] + hb[2][1]) / 2], hw = (hb[0][1] - hb[0][0]) / 2, hl = (hb[2][1] - hb[2][0]) / 2;
const NAVY = [0.02, 0.04, 0.17], rigid = (j) => { const [a, b] = packWeights(new Map([[j, 1]]), names); return () => [a, b]; };
const capC = [hc[0], hb[1][1] - 0.05, hc[2] + hl * 0.0];
const dome = ellipsoid(capC, [hw * 0.92, 0.1, hl * 0.95], 12, 20);
push(dome.V, dome.N, dome.T, () => srgb(NAVY), rigid('head'));
const visor = ellipsoid([capC[0], capC[1] - 0.025, capC[2] + hl * 0.85], [hw * 0.7, 0.01, hl * 0.42], 6, 14);
push(visor.V, visor.N, visor.T, () => srgb([0.04, 0.05, 0.1]), rigid('head'));
const cband = ellipsoid([capC[0], capC[1] - 0.045, capC[2]], [hw * 0.95, 0.014, hl * 0.97], 6, 20);
push(cband.V, cband.N, cband.T, () => srgb([0.85, 0.7, 0.2]), rigid('head'));
const frontZ = Math.max(...prims.flatMap((p) => p.V.filter((v) => Math.abs(v[0] - 0.08) < 0.07 && v[1] > L.chest[1] - 0.1 && v[1] < L.chest[1] + 0.15 && v[2] < L.head[2] - 0.05).map((v) => v[2])));
console.log('chest', L.chest.map((v) => v.toFixed(2)).join(','), 'frontZ', frontZ);
const badge = ellipsoid([0.08, L.chest[1] + 0.02, frontZ - 0.004], [0.05, 0.055, 0.018], 8, 12);
push(badge.V, badge.N, badge.T, () => srgb([1, 0.8, 0.22]), rigid('chest'));
const clips = makeClips(sk, { size: 0.8, tailN: 0, halfWidth: 0.16 });
clips.find((c) => c.name === 'Swipe').name = 'Attack';
const out = join(root, 'public', 'assets', 'models', 'cats', 'cop_bulldog.glb');
mkdirSync(dirname(out), { recursive: true });
await writeGlb(out, { name: 'CopBulldog', prims: [{ name: 'Body', ...G, mat: { name: 'Fur', rough: 0.85 } }], joints: sk.joints, attach: [], clips });
const mn = [Infinity, Infinity, Infinity], mxv = [-Infinity, -Infinity, -Infinity];
for (const v of G.V) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], v[k]); mxv[k] = Math.max(mxv[k], v[k]); }
const info = { min: mn, max: mxv, anims: clips.map((c) => c.name), tris: G.T.length };
const regP = join(root, '.asset-cache', 'cats.json'), reg = existsSync(regP) ? JSON.parse(readFileSync(regP, 'utf8')) : {};
reg['assets/models/cats/cop_bulldog.glb'] = info; writeFileSync(regP, JSON.stringify(reg, null, 1));
console.log(`cop_bulldog.glb ${info.tris} tris ${(statSync(out).size / 1024).toFixed(0)} KB h=${mxv[1].toFixed(2)} clips ${info.anims.join(',')}`);
void sub; void add; void scl; void norm;
