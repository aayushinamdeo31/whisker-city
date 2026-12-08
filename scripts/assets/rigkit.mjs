/**
 * rigkit: turns a low-poly skinned quadruped GLB (untrusted data, only parsed) into a smooth, normalised, re-rigged character.
 *  - extract(): bind-pose world vertices + weights, re-oriented to +Z forward / +Y up / feet on y = 0, scaled to metres;
 *  - weldMesh() + loop(): weld split vertices and Loop-subdivide (weights follow the same stencils) for a smooth silhouette;
 *  - buildCanonical(): canonical skeleton (identity rest rotations, joints in world space) so clips are authored once (gait.mjs);
 *  - writeGlb(): skin + vertex colours (COLOR_0) + attachments + clips, meshopt-compressed.
 * Canonical joints: root > hips, chest > neck > head; hips > tail1..N; per leg (FL, FR, BL, BR; L = +x): <leg>_up > <leg>_lo > <leg>_ft.
 */
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { dedup, prune, meshopt } from '@gltf-transform/functions';

await MeshoptEncoder.ready; await MeshoptDecoder.ready;
export const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const xf = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * @param {string} file source GLB
 * @param {{rotY:number, height:number, body:string[], neck:string[], head:string[], tail:string[], legs:Record<string,{up:string[],lo:string[],ft?:string[]}>, detail?:string[]}} cfg
 *   rotY: radians about Y to face +Z; height: final bounding height (ground to highest vertex, tail excluded by caller's choice: uses all verts) in metres;
 *   legs keys 'a'..'d' (assigned FL/FR/BL/BR by position); detail: material names kept un-subdivided (eyes, nose).
 */
export async function extract(file, cfg) {
  const doc = await io.read(file);
  const R = doc.getRoot();
  const node = R.listNodes().find((n) => n.getSkin());
  const skin = node.getSkin(), joints = skin.listJoints();
  const jm = joints.map((j, i) => mul(j.getWorldMatrix(), skin.getInverseBindMatrices().getElement(i, new Array(16))));
  const c = Math.cos(cfg.rotY), s = Math.sin(cfg.rotY);
  const rot = (p) => [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c];
  const prims = [];
  for (const prim of node.getMesh().listPrimitives()) {
    const P = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0'), idx = prim.getIndices();
    const V = [], Wt = [];
    for (let i = 0; i < P.getCount(); i++) {
      const p = P.getElement(i, [0, 0, 0]), j = J.getElement(i, [0, 0, 0, 0]), w = W.getElement(i, [0, 0, 0, 0]);
      const a = [0, 0, 0], m = new Map();
      for (let k = 0; k < 4; k++) if (w[k] > 0) { const q = xf(jm[j[k]], p); a[0] += q[0] * w[k]; a[1] += q[1] * w[k]; a[2] += q[2] * w[k]; const jn = joints[j[k]].getName(); m.set(jn, (m.get(jn) ?? 0) + w[k]); }
      V.push(rot(a)); Wt.push(m);
    }
    const T = []; for (let t = 0; t < idx.getCount(); t += 3) T.push([idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)]);
    const mat = prim.getMaterial();
    prims.push({ name: mat?.getName() ?? 'm', color: mat?.getBaseColorFactor() ?? [1, 1, 1, 1], V, W: Wt, T });
  }
  const jpos = new Map(joints.map((j, i) => [j.getName(), rot([jm[i][12] * 0 + j.getWorldMatrix()[12], j.getWorldMatrix()[13], j.getWorldMatrix()[14]])]));
  // scale + ground
  let miny = Infinity, maxy = -Infinity;
  for (const p of prims) for (const v of p.V) { miny = Math.min(miny, v[1]); maxy = Math.max(maxy, v[1]); }
  const k = cfg.height / (maxy - miny);
  const tf = (v) => [v[0] * k, (v[1] - miny) * k, v[2] * k];
  for (const p of prims) p.V = p.V.map(tf);
  for (const [n, v] of jpos) jpos.set(n, tf(v));
  return { prims, jpos, cfg };
}

/** Merges vertices with identical positions (flat-shaded sources) inside one primitive; weights are averaged. */
export function weld(prim, eps = 1e-4) {
  const key = (v) => v.map((a) => Math.round(a / eps)).join(',');
  const map = new Map(), V = [], W = [], cnt = [], remap = [];
  prim.V.forEach((v, i) => {
    const kk = key(v);
    if (!map.has(kk)) { map.set(kk, V.length); V.push(v); W.push(new Map(prim.W[i])); cnt.push(1); }
    else { const n = map.get(kk); cnt[n]++; for (const [j, w] of prim.W[i]) W[n].set(j, (W[n].get(j) ?? 0) + w); }
    remap.push(map.get(kk));
  });
  W.forEach((m, n) => { for (const [j, w] of m) m.set(j, w / cnt[n]); });
  const T = prim.T.map((t) => t.map((i) => remap[i])).filter((t) => t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]);
  return { ...prim, V, W, T };
}

/** One Loop subdivision step. Positions and weights share the stencils. */
export function loop(prim) {
  const { V, W, T } = prim, n = V.length;
  const ek = (a, b) => (a < b ? a * 1e7 + b : b * 1e7 + a);
  const edges = new Map();
  T.forEach((t, fi) => { for (let e = 0; e < 3; e++) { const a = t[e], b = t[(e + 1) % 3], c = t[(e + 2) % 3], k = ek(a, b); if (!edges.has(k)) edges.set(k, { a, b, opp: [], mid: -1 }); edges.get(k).opp.push(c); } });
  const nbr = Array.from({ length: n }, () => new Set()), bnd = Array.from({ length: n }, () => []);
  for (const e of edges.values()) { nbr[e.a].add(e.b); nbr[e.b].add(e.a); if (e.opp.length !== 2) { bnd[e.a].push(e.b); bnd[e.b].push(e.a); } }
  const nV = V.map((v) => v.slice()), nW = W.map((m) => new Map(m));
  const comb = (terms) => { // terms: [[idx, coef]]
    const p = [0, 0, 0], m = new Map();
    for (const [i, c] of terms) { p[0] += V[i][0] * c; p[1] += V[i][1] * c; p[2] += V[i][2] * c; for (const [j, w] of W[i]) m.set(j, (m.get(j) ?? 0) + w * c); }
    return [p, m];
  };
  for (let i = 0; i < n; i++) {
    if (bnd[i].length === 2) { const [p, m] = comb([[i, 0.75], [bnd[i][0], 0.125], [bnd[i][1], 0.125]]); nV[i] = p; nW[i] = m; }
    else if (bnd[i].length === 0 && nbr[i].size >= 3) {
      const k = nbr[i].size, beta = k === 3 ? 3 / 16 : 3 / (8 * k);
      const [p, m] = comb([[i, 1 - k * beta], ...[...nbr[i]].map((j) => [j, beta])]); nV[i] = p; nW[i] = m;
    }
  }
  for (const e of edges.values()) {
    const [p, m] = e.opp.length === 2 ? comb([[e.a, 0.375], [e.b, 0.375], [e.opp[0], 0.125], [e.opp[1], 0.125]]) : comb([[e.a, 0.5], [e.b, 0.5]]);
    e.mid = nV.length; nV.push(p); nW.push(m);
  }
  const nT = [];
  for (const t of T) {
    const m = [0, 1, 2].map((e) => edges.get(ek(t[e], t[(e + 1) % 3])).mid);
    nT.push([t[0], m[0], m[2]], [t[1], m[1], m[0]], [t[2], m[2], m[1]], [m[0], m[1], m[2]]);
  }
  return { ...prim, V: nV, W: nW, T: nT };
}

/** Area-weighted smooth vertex normals. */
export function normals(prim) {
  const N = prim.V.map(() => [0, 0, 0]);
  for (const [a, b, c] of prim.T) {
    const n = cross(sub(prim.V[b], prim.V[a]), sub(prim.V[c], prim.V[a]));
    for (const i of [a, b, c]) { N[i][0] += n[0]; N[i][1] += n[1]; N[i][2] += n[2]; }
  }
  return N.map(norm);
}

/**
 * Canonical skeleton from the source joint positions. cfg groups: body (any joint list: weights split hips/chest by z), neck, head, tail, legs.
 * Returns {joints:[{name,parent,pos}], mapW(map)->Map canonicalName->w, legNames}.
 */
export function buildCanonical(ex) {
  const { cfg, jpos } = ex;
  const P = (names) => { const ps = names.map((n) => jpos.get(n)).filter(Boolean); return ps.length ? scl(ps.reduce(add), 1 / ps.length) : null; };
  const legSets = Object.entries(cfg.legs).map(([key, l]) => ({ key, up: P(l.up), lo: P(l.lo), ft: l.ft ? P(l.ft) : null, def: l }));
  for (const l of legSets) l.hip = l.up;
  const zs = legSets.map((l) => l.up[2]).sort((a, b) => a - b);
  const zMid = (zs[1] + zs[2]) / 2;
  for (const l of legSets) l.name = (l.up[2] > zMid ? 'F' : 'B') + (l.up[0] > 0 ? 'L' : 'R');
  const hipsZ = legSets.filter((l) => l.name[0] === 'B').reduce((s, l) => s + l.up[2], 0) / 2, chestZ = legSets.filter((l) => l.name[0] === 'F').reduce((s, l) => s + l.up[2], 0) / 2;
  const bodyY = (legSets.reduce((s, l) => s + l.up[1], 0) / 4);
  const neckP = P(cfg.neck), headP = P(cfg.head);
  const tailP = cfg.tail.map((n) => jpos.get(n));
  const joints = [];
  const J = (name, parent, pos) => joints.push({ name, parent, pos });
  J('root', null, [0, bodyY, (hipsZ + chestZ) / 2]);
  J('hips', 'root', [0, bodyY, hipsZ]);
  J('chest', 'root', [0, bodyY, chestZ]);
  J('neck', 'chest', neckP);
  J('head', 'neck', headP);
  tailP.forEach((p, i) => J(`tail${i + 1}`, i === 0 ? 'hips' : `tail${i}`, p));
  const srcMap = new Map();
  for (const l of legSets) {
    const par = l.name[0] === 'F' ? 'chest' : 'hips';
    J(`${l.name}_up`, par, l.up); J(`${l.name}_lo`, `${l.name}_up`, l.lo);
    const ft = l.ft ?? [l.lo[0], l.lo[1] * 0.25, l.lo[2]];
    J(`${l.name}_ft`, `${l.name}_lo`, ft);
    for (const [part, key] of [['up', 'up'], ['lo', 'lo'], ['ft', 'ft']]) for (const n of [...(l.def[key] ?? []), ...(part === 'ft' ? l.def.ftx ?? [] : [])]) srcMap.set(n, `${l.name}_${part}`);
  }
  for (const n of cfg.body) srcMap.set(n, '@body');
  for (const n of cfg.neck) srcMap.set(n, 'neck');
  for (const n of cfg.head) srcMap.set(n, 'head');
  cfg.tail.forEach((n, i) => srcMap.set(n, `tail${i + 1}`));
  const smooth = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
  /** Maps source weights at a vertex position to canonical weights (top 4, normalised). */
  const mapW = (m, p) => {
    const o = new Map();
    for (const [sj, w] of m) {
      const c = srcMap.get(sj) ?? '@body';
      if (c === '@body') { const t = smooth((p[2] - hipsZ) / (chestZ - hipsZ)); o.set('chest', (o.get('chest') ?? 0) + w * t); o.set('hips', (o.get('hips') ?? 0) + w * (1 - t)); }
      else o.set(c, (o.get(c) ?? 0) + w);
    }
    return o;
  };
  return { joints, mapW, legSets };
}

/** Top-4 normalised joint/weight arrays for a vertex. */
export function packWeights(m, names) {
  const top = [...m].filter(([, w]) => w > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s, e) => s + e[1], 0) || 1;
  const j = [0, 0, 0, 0], w = [0, 0, 0, 0];
  top.forEach(([n, x], i) => { j[i] = names.indexOf(n); w[i] = x / sum; });
  if (!top.length) { j[0] = 0; w[0] = 1; }
  return [j, w];
}

/**
 * Writes the character GLB.
 * @param {{prims:Array<{name:string,V:number[][],N:number[][],C?:number[][],J:number[][],Wt:number[][],T:number[][],mat:{name:string,rough?:number,metal?:number,color?:number[]}}>, joints:Array, attach:Array<{joint:string,name:string,mat:object,V:number[][],N:number[][],T:number[][]}>, clips:Array<{name:string,tracks:Array<{joint:string,path:'rotation'|'translation',times:number[],values:number[]}>}>}} spec
 */
export async function writeGlb(out, spec) {
  const doc = new Document();
  const buf = doc.createBuffer();
  const scene = doc.createScene('Scene');
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf);
  const nodes = new Map();
  for (const j of spec.joints) { const n = doc.createNode(j.name); nodes.set(j.name, n); }
  const rootJ = spec.joints[0];
  for (const j of spec.joints) {
    const n = nodes.get(j.name);
    const pp = j.parent ? spec.joints.find((q) => q.name === j.parent).pos : [0, 0, 0];
    n.setTranslation(sub(j.pos, pp));
    if (j.parent) nodes.get(j.parent).addChild(n);
  }
  const ibm = new Float32Array(spec.joints.length * 16);
  spec.joints.forEach((j, i) => ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -j.pos[0], -j.pos[1], -j.pos[2], 1], i * 16));
  const skin = doc.createSkin('Skin').setInverseBindMatrices(acc('MAT4', ibm)).setSkeleton(nodes.get(rootJ.name));
  spec.joints.forEach((j) => skin.addJoint(nodes.get(j.name)));
  const mesh = doc.createMesh(spec.name ?? 'Character');
  for (const p of spec.prims) {
    const m = doc.createMaterial(p.mat.name).setBaseColorFactor(p.mat.color ?? [1, 1, 1, 1]).setRoughnessFactor(p.mat.rough ?? 0.85).setMetallicFactor(p.mat.metal ?? 0);
    const f = (a) => Float32Array.from(a.flat());
    const pr = doc.createPrimitive().setMaterial(m)
      .setAttribute('POSITION', acc('VEC3', f(p.V))).setAttribute('NORMAL', acc('VEC3', f(p.N)))
      .setAttribute('JOINTS_0', acc('VEC4', Uint16Array.from(p.J.flat()))).setAttribute('WEIGHTS_0', acc('VEC4', f(p.Wt)))
      .setIndices(acc('SCALAR', Uint32Array.from(p.T.flat())));
    if (p.C) pr.setAttribute('COLOR_0', acc('VEC4', Float32Array.from(p.C.flatMap((c) => [c[0], c[1], c[2], 1]))));
    mesh.addPrimitive(pr);
  }
  const mn = doc.createNode('Character').setMesh(mesh).setSkin(skin);
  scene.addChild(nodes.get(rootJ.name)); scene.addChild(mn);
  for (const a of spec.attach ?? []) {
    const jp = spec.joints.find((q) => q.name === a.joint).pos;
    const m = doc.createMaterial(a.mat.name).setBaseColorFactor(a.mat.color).setRoughnessFactor(a.mat.rough ?? 0.6).setMetallicFactor(a.mat.metal ?? 0);
    const f = (arr) => Float32Array.from(arr.flat());
    const pr = doc.createPrimitive().setMaterial(m).setAttribute('POSITION', acc('VEC3', f(a.V.map((v) => sub(v, jp))))).setAttribute('NORMAL', acc('VEC3', f(a.N))).setIndices(acc('SCALAR', Uint32Array.from(a.T.flat())));
    nodes.get(a.joint).addChild(doc.createNode(a.name).setMesh(doc.createMesh(a.name).addPrimitive(pr)));
  }
  for (const c of spec.clips ?? []) {
    const an = doc.createAnimation(c.name);
    for (const t of c.tracks) {
      const s = doc.createAnimationSampler().setInput(acc('SCALAR', Float32Array.from(t.times))).setOutput(acc(t.path === 'rotation' ? 'VEC4' : 'VEC3', Float32Array.from(t.values))).setInterpolation('LINEAR');
      an.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(t.joint)).setTargetPath(t.path).setSampler(s));
    }
  }
  await doc.transform(dedup(), prune(), ...(process.env.NOMESHOPT ? [] : [meshopt({ encoder: MeshoptEncoder, level: 'medium' })]));
  await io.write(out, doc);
  return doc;
}
