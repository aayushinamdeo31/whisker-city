#!/usr/bin/env node
/**
 * Builds the smooth rigged cats (Tim Tim + citizen coats) from the CC-BY J-Toastie cat (see cat-source.mjs, docs/ASSETS.md).
 *   node scripts/assets/make-cats.mjs [tim|ginger|grey|black|calico|cream|siamese|all]
 * Pipeline: extract bind pose -> head/eye enlarge -> weld + Loop subdivide -> canonical rig -> procedural coat (COLOR_0) -> collar/bell -> clips.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extract, weld, loop, normals, buildCanonical, packWeights, writeGlb, sub, add, scl, len, norm, cross, dot } from './rigkit.mjs';
import { makeClips } from './gait.mjs';
import { CAT_SRC, CAT_CFG } from './cat-source.mjs';
import { COATS, srgb } from './coats.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const which = process.argv[2] ?? 'all';

/**
 * Builds one cat. opts: {coat, out, subdiv, headScale:[x,y,z], shape, eye:{r,color,glint}, collar:{...}|null, bell:boolean, attackName, name, timJson}
 * Output: 1 skinned primitive (fur + eyes + nose + collar, vertex colours) and, if opts.gloss, a second glossy one (eyes + bell).
 */
export async function buildCat(opts) {
  const ex = await extract(join(root, CAT_SRC), CAT_CFG);
  // body shaping: shorter legs (y warp below the belly), wider body, thicker neck
  const sh = { legK: 0.85, bodyX: 1.18, neckX: 1.3, y0: 0.36, ...(opts.shape ?? {}) };
  const warp = (v, wNeck) => {
    const y = v[1] < sh.y0 ? sh.y0 - (sh.y0 - v[1]) * sh.legK : v[1];
    return [v[0] * sh.bodyX * (1 + (sh.neckX - 1) * wNeck), y, v[2]];
  };
  for (const p of ex.prims) p.V = p.V.map((v, i) => warp(v, Math.min(1, p.W[i].get('Neck') ?? 0)));
  for (const [n, v] of ex.jpos) ex.jpos.set(n, warp(v, 0));
  let hp = ex.jpos.get('Head');
  const hs = opts.headScale ?? [1, 1, 1];
  for (const p of ex.prims) p.V = p.V.map((v, i) => {
    const wh = p.W[i].get('Head') ?? 0;
    return [0, 1, 2].map((k) => hp[k] + (v[k] - hp[k]) * (1 + (hs[k] - 1) * wh));
  });
  // neck shortening: head (and half the neck) slide down/back toward the shoulders
  if (opts.neckShort) {
    const [dx, dy, dz] = opts.neckShort;
    for (const p of ex.prims) p.V = p.V.map((v, i) => { const f = Math.min(1, p.W[i].get('Head') ?? 0) + 0.5 * Math.min(1, p.W[i].get('Neck') ?? 0) * (1 - Math.min(1, p.W[i].get('Head') ?? 0)); return [v[0] + dx * f, v[1] + dy * f, v[2] + dz * f]; });
    ex.jpos.set('Head', add(ex.jpos.get('Head'), [dx, dy, dz])); ex.jpos.set('Neck', add(ex.jpos.get('Neck'), [dx * 0.5, dy * 0.5, dz * 0.5]));
    hp = ex.jpos.get('Head');
  }
  // ears: taller, narrower, more pointed and upright (head-weighted verts above the ear base)
  if (opts.ears) {
    const E = { base: 0.04, up: 1.55, narrow: 0.7, taper: 0.55, inward: 0.016, cx: 0.075, ...opts.ears };
    const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (const p of ex.prims) p.V = p.V.map((v, i) => {
      const wh = p.W[i].get('Head') ?? 0, hy = v[1] - hp[1];
      if (wh < 0.3 || Math.abs(v[0]) < 0.03) return v;
      const m = sstep(E.base - 0.005, E.base + 0.02, hy) * Math.min(1, wh * 1.5);
      if (m <= 0) return v;
      const t = Math.max(0, hy - E.base), ny = E.base + t * E.up, sg = Math.sign(v[0]);
      const k = E.narrow * (1 - E.taper * Math.min(1, (t * E.up) / 0.1));
      const nx = sg * E.cx + (v[0] - sg * E.cx) * k - sg * E.inward * Math.min(1, t / 0.06);
      return [v[0] + (nx - v[0]) * m, v[1] + (hp[1] + ny - v[1]) * m, v[2]];
    });
  }
  const eyeC = [-1, 1].map((side) => { const vs = ex.prims.find((p) => p.name === 'eye_green').V.filter((v) => Math.sign(v[0]) === side); return scl(vs.reduce(add, [0, 0, 0]), 1 / vs.length); });
  const sk = buildCanonical(ex);
  const names = sk.joints.map((j) => j.name);
  const prims = [];
  for (const src of ex.prims) {
    if (src.name.startsWith('eye')) continue;
    let m = weld(src);
    const detail = CAT_CFG.detail.includes(src.name);
    if (!detail) for (let i = 0; i < opts.subdiv; i++) m = loop(m);
    if (!detail && opts.refine) m = refine(m, opts.refine);
    prims.push({ ...m, srcName: src.name });
  }
  // re-ground: lowest vertex of the body sits on y = 0 (joints, eyes follow)
  const body = prims.find((p) => p.srcName === 'default');
  const dy = Math.min(...body.V.map((v) => v[1]));
  for (const p of prims) p.V = p.V.map((v) => [v[0], v[1] - dy, v[2]]);
  for (const j of sk.joints) j.pos = [j.pos[0], j.pos[1] - dy, j.pos[2]];
  const eyeC2 = eyeC.map((c) => [c[0], c[1] - dy, c[2]]);
  const jp = (n) => sk.joints.find((j) => j.name === n).pos;
  const L = { head: jp('head'), neck: jp('neck'), chest: jp('chest'), hips: jp('hips'), root: jp('root'), tailTipY: Math.max(...body.V.map((v) => (v[2] < -0.2 ? v[1] : 0))) };
  const coat = COATS[opts.coat];

  // geometry groups: A = fur-like (vertex colour, rough 0.85), B = glossy (eyes, bell)
  const A = { V: [], N: [], C: [], J: [], Wt: [], T: [] }, B = opts.merge ? A : { V: [], N: [], C: [], J: [], Wt: [], T: [] };
  const push = (g, V, N, T, colourOf, weightsOf) => {
    const base = g.V.length;
    V.forEach((v, i) => { g.V.push(v); g.N.push(N[i]); g.C.push(colourOf(v, N[i], i)); const [j, w] = weightsOf(v, i); g.J.push(j); g.Wt.push(w); });
    T.forEach((t) => g.T.push(t.map((k) => k + base)));
  };
  const rigid = (joint) => { const [j, w] = packWeights(new Map([[joint, 1]]), names); return () => [j, w]; };
  for (const p of prims) {
    const N = normals(p);
    push(A, p.V, N, p.T, (v, n, i) => srgb(coat.paint({ p: v, n, part: p.srcName, jw: sk.mapW(p.W[i], v), L })), (v, i) => packWeights(sk.mapW(p.W[i], v), names));
  }
  const eye = makeEyes(eyeC2, opts.eye ?? {});
  for (const e of eye) push(e.gloss ? B : A, e.V, e.N, e.T, () => e.rgb, rigid('head'));
  if (opts.whiskers) {
    const np = prims.find((q) => q.srcName === 'nose'), nc = scl(np.V.reduce(add, [0, 0, 0]), 1 / np.V.length);
    const wk = makeWhiskers(nc, opts.whiskers);
    push(B, wk.V, wk.N, wk.T, () => srgb([0.93, 0.93, 0.95]), rigid('head'));
  }
  if (opts.collar) {
    const col = makeCollar(sk, A, body, opts.collar, opts.bell !== false);
    push(A, col.V, col.N, col.T, () => srgb(opts.collar.color ?? [0.62, 0.95, 0.12]), rigid('neck'));
    if (col.bell) push(B, col.bell.V, col.bell.N, col.bell.T, () => srgb([1, 0.78, 0.2]), rigid('neck'));
  }
  const outPrims = [{ name: 'Body', ...A, mat: { name: 'Fur', rough: 0.85 } }];
  if (B !== A && B.V.length) outPrims.push({ name: 'Gloss', ...B, mat: { name: 'Gloss', rough: 0.3, metal: 0.15 } });
  const clips = makeClips(sk, { size: 0.62, tailN: 5, halfWidth: 0.1 });
  if (opts.attackName) clips.find((c) => c.name === 'Swipe').name = opts.attackName;
  mkdirSync(dirname(opts.out), { recursive: true });
  const bb = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const p of outPrims) for (const v of p.V) for (let k = 0; k < 3; k++) { bb.min[k] = Math.min(bb.min[k], v[k]); bb.max[k] = Math.max(bb.max[k], v[k]); }
  await writeGlb(opts.out, { name: opts.name ?? 'Cat', prims: outPrims, joints: sk.joints, attach: [], clips });
  const tris = outPrims.reduce((n, p) => n + p.T.length, 0);
  const info = { min: bb.min, max: bb.max, anims: clips.map((c) => c.name), tris };
  if (opts.timJson) writeFileSync(join(root, '.asset-cache', 'timtim.json'), JSON.stringify(info));
  const regP = join(root, '.asset-cache', 'cats.json');
  const reg = existsSync(regP) ? JSON.parse(readFileSync(regP, 'utf8')) : {};
  reg[opts.out.replace(join(root, 'public') + '/', '')] = info;
  writeFileSync(regP, JSON.stringify(reg, null, 1));
  console.log(`${opts.out.split('/').pop()}: ${tris} tris, ${outPrims.length} prims, ${(statSync(opts.out).size / 1024).toFixed(0)} KB, h=${bb.max[1].toFixed(3)} clips ${info.anims.join(',')}`);
  return info;
}

/** Longest-edge bisection of triangles whose longest edge exceeds maxEdge (positions and weights interpolated; keeps the surface, adds colour resolution). */
function refine(m, maxEdge) {
  const V = m.V.map((v) => v.slice()), W = m.W.map((x) => new Map(x)), cache = new Map(), T = [];
  const mid = (a, b) => {
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    if (cache.has(k)) return cache.get(k);
    const w = new Map(); for (const [j, x] of W[a]) w.set(j, x / 2); for (const [j, x] of W[b]) w.set(j, (w.get(j) ?? 0) + x / 2);
    V.push(scl(add(V[a], V[b]), 0.5)); W.push(w); cache.set(k, V.length - 1); return V.length - 1;
  };
  const go = (a, b, c, d) => {
    const e = [len(sub(V[a], V[b])), len(sub(V[b], V[c])), len(sub(V[c], V[a]))], mx = Math.max(...e);
    if (mx <= maxEdge || d > 4) { T.push([a, b, c]); return; }
    if (mx === e[0]) { const x = mid(a, b); go(a, x, c, d + 1); go(x, b, c, d + 1); }
    else if (mx === e[1]) { const x = mid(b, c); go(a, b, x, d + 1); go(a, x, c, d + 1); }
    else { const x = mid(c, a); go(a, b, x, d + 1); go(x, b, c, d + 1); }
  };
  for (const t of m.T) go(t[0], t[1], t[2], 0);
  return { ...m, V, W, T };
}

/** Whiskers: thin double-sided tapered ribbons (3 per side) rooted at the muzzle. Returns {V,N,T}. */
function makeWhiskers(nose, o = {}) {
  const V = [], N = [], T = [], L = o.len ?? 0.09, w = o.width ?? 0.0035;
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
    const p0 = add(nose, [side * 0.022, -0.006 - i * 0.006, -0.012]);
    const dir = norm([side * 1, (i - 1) * 0.16 - 0.06, 0.34 + i * 0.05]);
    const tip = add(p0, scl(dir, L)), droop = add(tip, [0, -0.008, 0]);
    const nrm = norm(cross(dir, [0, 0, 1])), a = add(p0, scl(nrm, w / 2)), b = add(p0, scl(nrm, -w / 2));
    const k = V.length;
    V.push(a, b, droop); N.push(nrm, nrm, nrm); T.push([k, k + 1, k + 2]);
    V.push(a, b, droop); N.push(scl(nrm, -1), scl(nrm, -1), scl(nrm, -1)); T.push([k + 3, k + 5, k + 4]);
  }
  return { V, N, T };
}

/** UV-sphere-ish ellipsoid helper (world bind coords). */
export function ellipsoid(c, r, nl = 12, nm = 18) {
  const V = [], N = [], T = [];
  for (let i = 0; i <= nl; i++) for (let j = 0; j <= nm; j++) {
    const a = (i / nl) * Math.PI, b = (j / nm) * 2 * Math.PI, n = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
    V.push([c[0] + n[0] * r[0], c[1] + n[1] * r[1], c[2] + n[2] * r[2]]); N.push(norm([n[0] / r[0], n[1] / r[1], n[2] / r[2]]));
  }
  for (let i = 0; i < nl; i++) for (let j = 0; j < nm; j++) { const q = i * (nm + 1) + j, w = q + nm + 1; T.push([q, w, q + 1], [q + 1, w, w + 1]); }
  return { V, N, T };
}

/** Big cartoon eyes (rigid on Head): dark rim, coloured flat ball, dark pupil, optional catch-light. Centres from the source eye geometry. */
function makeEyes(centres, o) {
  const r = o.r ?? 0.031, out = [];
  centres.forEach((c0, s) => {
    const side = s === 0 ? -1 : 1, c = add(c0, [side * (o.dx ?? 0.006), o.dy ?? 0.004, o.dz ?? 0.012]);
    const rim = ellipsoid(add(c, [0, 0, -0.002]), [r * 1.07, r * 1.13, r * 0.42]);
    const ball = ellipsoid(c, [r * 0.99, r * 1.05, r * 0.4]);
    const pc = add(c, [side * -0.002, -0.001, r * 0.3]);
    const pupil = ellipsoid(pc, [r * 0.5, r * 0.62, r * 0.2], 10, 14);
    out.push({ ...rim, rgb: srgb([0.1, 0.07, 0.04]), gloss: false }, { ...ball, rgb: srgb(o.color ?? [0.72, 0.88, 0.22]), gloss: true }, { ...pupil, rgb: srgb([0.02, 0.02, 0.02]), gloss: true });
    if (o.glint !== false) out.push({ ...ellipsoid(add(pc, [side * -r * 0.3, r * 0.36, r * 0.12]), [r * 0.15, r * 0.15, r * 0.09], 6, 8), rgb: [1, 1, 1], gloss: true });
  });
  return out;
}

/** Thin flat collar band around the neck (radial profile sampled from the body) plus an optional bell. Returns {V,N,T,bell?}. */
function makeCollar(sk, _a, body, o, wantBell) {
  const jn = new Map(sk.joints.map((j) => [j.name, j.pos]));
  const b = jn.get('head'), chestJ = jn.get('chest');
  const a = [0, jn.get('neck')[1] - (o.drop ?? 0.1), chestJ[2] + 0.04];
  const axis = norm(sub(b, a)), t = o.t ?? 0.6, c = add(a, scl(sub(b, a), t));
  const u = norm(cross(axis, [1, 0, 0])), v = cross(axis, u);
  const slab = o.slab ?? 0.035, seg = 32;
  const rad = Array.from({ length: seg }, () => 0);
  body.V.forEach((p) => {
    const d = sub(p, c), h = dot(d, axis); if (Math.abs(h) > slab) return;
    const rr = sub(d, scl(axis, h)); if (len(rr) > (o.rmax ?? 0.085)) return;
    const ang = Math.atan2(dot(rr, v), dot(rr, u)), k = ((Math.round((ang / (2 * Math.PI)) * seg) % seg) + seg) % seg;
    rad[k] = Math.max(rad[k], len(rr));
  });
  const nz = rad.filter((r) => r > 0), avg = nz.reduce((x, y) => x + y, 0) / (nz.length || 1);
  for (let i = 0; i < seg; i++) if (!rad[i]) rad[i] = avg;
  let sm = rad.slice(); for (let it = 0; it < 4; it++) sm = sm.map((_, i) => (sm[(i + seg - 1) % seg] + 2 * sm[i] + sm[(i + 1) % seg]) / 4);
  const out = o.pad ?? 0.004, th = o.th ?? 0.014, hw = o.width ?? 0.032, tube = 8;
  const V = [], N = [], T = [], sp = (x, e) => Math.sign(x) * Math.abs(x) ** e;
  for (let i = 0; i < seg; i++) for (let k = 0; k < tube; k++) {
    const ang = (i / seg) * 2 * Math.PI, ra = (k / tube) * 2 * Math.PI;
    const dir = add(scl(u, Math.cos(ang)), scl(v, Math.sin(ang)));
    const cr = sp(Math.cos(ra), 0.45), sr = sp(Math.sin(ra), 0.45);
    V.push(add(add(c, scl(dir, sm[i] + out + cr * th * 0.5)), scl(axis, sr * hw * 0.5)));
    N.push(norm(add(scl(dir, Math.cos(ra)), scl(axis, Math.sin(ra) * 0.3))));
  }
  for (let i = 0; i < seg; i++) for (let k = 0; k < tube; k++) {
    const a0 = i * tube + k, a1 = ((i + 1) % seg) * tube + k, a2 = i * tube + ((k + 1) % tube), a3 = ((i + 1) % seg) * tube + ((k + 1) % tube);
    T.push([a0, a2, a1], [a1, a2, a3]);
  }
  const res = { V, N, T };
  if (wantBell) {
    const br = o.bell ?? 0.017;
    let best = c, bestd = -9;
    for (let i = 0; i < seg; i++) { const dir = add(scl(u, Math.cos((i / seg) * 2 * Math.PI)), scl(v, Math.sin((i / seg) * 2 * Math.PI))); const sc = dot(dir, [0, -0.3, 1]); if (sc > bestd) { bestd = sc; best = add(c, scl(dir, sm[i] + out + th * 0.5 + br * 0.6)); } }
    res.bell = ellipsoid(add(best, [0, -br * 0.4, 0]), [br, br, br], 10, 14);
  }
  return res;
}

const OUT = join(root, 'public', 'assets', 'models');
const CIT = { merge: true, subdiv: 1, headScale: [1.15, 1.1, 1.05], collar: null, attackName: 'Attack', eye: { r: 0.026, glint: false } };
const EYE = { amber: [0.95, 0.72, 0.2], green: [0.65, 0.85, 0.25], blue: [0.45, 0.7, 0.95] };
const cit = (id, coat, eye, extra = {}) => ({ ...CIT, coat, out: join(OUT, 'cats', `${id}.glb`), name: id, ...extra, eye: { ...CIT.eye, color: EYE[eye] } });
/** All builds: Tim Tim (subdiv 2, collar + bell) and the citizen coats (subdiv 1, one primitive). */
export const JOBS = {
  tim: { coat: 'tim', out: join(OUT, 'timtim', 'tim_tim.glb'), subdiv: 2, headScale: [1.12, 1.22, 1.15], shape: { legK: 0.78, bodyX: 1.28 }, eye: { r: 0.031 }, collar: {}, ears: { up: 1.22, narrow: 0.78, taper: 0.4, inward: 0.01 }, neckShort: [0, -0.03, -0.012], whiskers: {}, refine: 0.0115, name: 'TimTim', timJson: true },
  ginger: cit('cat_ginger', 'ginger', 'amber'),
  grey: cit('cat_grey', 'grey', 'green'),
  black: cit('cat_black', 'black', 'green'),
  cream: cit('cat_cream', 'cream', 'blue'),
  calico: cit('cat_calico', 'calico', 'amber'),
  siamese: cit('cat_siamese', 'siamese', 'blue'),
  chunky: cit('cat_chunky', 'chunky', 'amber', { shape: { legK: 0.8, bodyX: 1.5, neckX: 1.15 }, headScale: [1.2, 1.15, 1.1] }),
  chunky_grey: cit('cat_chunky_grey', 'chunky_grey', 'green', { shape: { legK: 0.8, bodyX: 1.5, neckX: 1.15 }, headScale: [1.2, 1.15, 1.1] }),
};
if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [k, o] of Object.entries(JOBS)) if (which === 'all' || which === k) await buildCat(o);
}
