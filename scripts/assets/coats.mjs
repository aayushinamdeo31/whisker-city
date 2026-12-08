/**
 * Procedural coat painters for the rigkit cats (vertex colour, COLOR_0). Each COATS[id].paint(ctx) returns sRGB rgb in 0..1;
 * ctx = { p:[x,y,z] bind position (m, +Z forward, +Y up), n:normal, part:'default'|'nose'|..., jw: Map(joint -> weight), L: landmarks }.
 */
export const srgb = (c) => c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
const lerp = (a, b, t) => a + (b - a) * t;
export const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], Math.min(1, Math.max(0, t))));
export const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
/** Smooth value noise in 3D (positions in metres * freq). */
const noise = (x, y, z) => {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const u = (t) => t * t * (3 - 2 * t); let r = 0;
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) r += hash(ix + a, iy + b, iz + c) * (a ? u(fx) : 1 - u(fx)) * (b ? u(fy) : 1 - u(fy)) * (c ? u(fz) : 1 - u(fz));
  return r;
};

/** Region weights from skinning. */
function regions(ctx) {
  let head = 0, tail = 0, leg = 0, foot = 0, neck = 0;
  for (const [j, w] of ctx.jw) { if (j === 'head') head += w; else if (j === 'neck') neck += w; else if (j.startsWith('tail')) tail += w; else if (j.endsWith('_ft')) { foot += w; leg += w; } else if (j.endsWith('_lo')) leg += w; else if (j.endsWith('_up')) leg += w * 0.5; }
  return { head, tail, leg, foot, neck };
}

/**
 * Tabby painter factory. opts: base, base2, stripe, white{amount fn}, stripeAmt...
 * Layout assumes the shaped rigkit cat (see make-cats.mjs).
 */
function tabby(o) {
  return (ctx) => {
    const { p, n, L } = ctx, [x, y, z] = p, ax = Math.abs(x), r = regions(ctx);
    const hx = x, hy = y - L.head[1], hz = z - L.head[2];
    const nz = noise(x * 90, y * 90, z * 90);
    let c = mix(o.base, o.base2, 0.45 * nz + 0.1 * Math.sin(z * 30));
    const isHead = r.head > 0.5, isTail = r.tail > 0.5, isLeg = r.leg > 0.5 && !isHead && !isTail && y < L.root[1] - 0.02;
    // ----- stripes -----
    let s = 0;
    if (o.mackerel) {
      // fine mackerel tabby: thin dark bands down the flanks, banded legs and tail, forehead lines
      const wb = Math.sin(y * 38) * 0.004 + (nz - 0.5) * 0.004;
      if (isTail) s = sstep(0.55, 0.8, Math.sin(y * 230 - z * 80));
      else if (isLeg) s = sstep(0.55, 0.8, Math.sin(y * 330)) * sstep(0.04, 0.12, y) * 0.9;
      else if (isHead) {
        const lines = sstep(0.62, 0.85, Math.sin(ax * 520 + hy * 20)) * sstep(0.035, 0.065, hy) * (1 - sstep(0.1, 0.13, hy)) * sstep(-0.01, 0.03, hz);
        const mM = sstep(0.6, 0.85, Math.sin(hy * 520 + ax * 60)) * sstep(0.03, 0.05, ax) * (1 - sstep(0.07, 0.1, ax)) * sstep(0.025, 0.05, hy) * (1 - sstep(0.07, 0.09, hy));
        const cheek = sstep(0.62, 0.88, Math.sin(hy * 420 + 1.0)) * sstep(0.04, 0.065, ax) * sstep(-0.06, -0.03, hy) * (1 - sstep(-0.02, 0.0, hy));
        s = Math.max(lines * 0.9, mM * 0.8, cheek * 0.85);
      } else {
        const stripes = sstep(0.6, 0.82, Math.sin((z + wb) * 245 + 0.6));
        const side = sstep(L.root[1] - 0.115, L.root[1] + 0.0, y + (ax < 0.03 ? 0.05 : 0));
        const spine = (1 - sstep(0.008, 0.02, ax)) * sstep(L.root[1] + 0.02, L.root[1] + 0.06, y);
        s = Math.max(stripes * side, spine * 0.85);
      }
      c = mix(c, o.stripe, s * (o.stripeAmt ?? 0.92));
    } else {
    const wob = Math.sin(y * 55 + ax * 25) * 0.008 + (nz - 0.5) * 0.012;
    if (isTail) s = sstep(0.35, 0.7, Math.sin((y * 0 + z * 0 + p[2] * 0) + (L.tailLen ? (-z) * 150 : 0) + y * 150));
    else if (isLeg) s = sstep(0.3, 0.7, Math.sin(y * 140 + ax * 20)) * sstep(0.04, 0.14, y) * 0.9;
    else if (isHead) {
      const m = sstep(0.4, 0.8, Math.sin(ax * 260 + hy * 60)) * sstep(0.03, 0.07, hy) * (1 - sstep(0.1, 0.14, hy)) * sstep(-0.01, 0.04, hz);
      const cheek = sstep(0.5, 0.85, Math.sin(hy * 400 + hz * 60)) * sstep(0.03, 0.055, ax) * (1 - sstep(0.07, 0.09, ax)) * (1 - sstep(0.015, 0.0, hy - 0.0)) * 0;
      const cheek2 = sstep(0.55, 0.9, Math.sin(hy * 330 + 1.0)) * sstep(0.035, 0.06, ax) * (1 - sstep(-0.045, -0.015, hy)) * sstep(-0.09, -0.04, hy) * 0.9;
      s = Math.max(m * 0.9, cheek, cheek2);
    } else {
      const along = z + wob;
      const stripes = sstep(0.38, 0.72, Math.sin(along * 150 + 0.6));
      const side = sstep(L.root[1] - 0.12, L.root[1] + 0.04, y + (ax < 0.03 ? 0.06 : 0));
      const spine = (1 - sstep(0.012, 0.03, ax)) * sstep(L.root[1] + 0.02, L.root[1] + 0.07, y);
      s = Math.max(stripes * side, spine * 0.8);
    }
    c = mix(c, o.stripe, s * (o.stripeAmt ?? 0.92));
    }
    // ----- white areas -----
    let w = 0;
    const front = sstep(0.0, 0.035, hz) , low = 1 - sstep(-0.075, -0.045, hy);
    if (isHead) {
      const muzzle = sstep(0.045, 0.07, hz) * (1 - sstep(-0.02, 0.01, hy)) + sstep(0.06, 0.085, hz) * (1 - sstep(0.02, 0.05, hy));
      const blaze = (1 - sstep(0.008, 0.018, ax - (hz * 0.05))) * sstep(0.0, 0.03, hz) * sstep(-0.02, 0.0, hy) * (1 - sstep(0.07, 0.1, hy));
      const chin = (1 - sstep(-0.075, -0.055, hy)) * sstep(0.0, 0.03, hz);
      const cheekW = sstep(0.035, 0.06, ax) * (1 - sstep(-0.05, -0.02, hy)) * front * 0.7;
      w = Math.max(muzzle, blaze, chin, cheekW * 0);
      void low;
    } else if (r.neck > 0.3 || (z > L.chest[2] - 0.02 && !isLeg)) {
      const chest = (1 - sstep(0.035, 0.065, ax)) * (1 - sstep(L.chest[1] - 0.02, L.chest[1] + 0.07, y)) * sstep(L.chest[2] - 0.04, L.chest[2] + 0.04, z);
      const throat = (1 - sstep(0.03, 0.055, ax)) * sstep(0.05, 0.15, n[2] + 0.1) * (1 - sstep(L.head[1] - 0.08, L.head[1] - 0.04, y)) * sstep(L.chest[1], L.chest[1] + 0.05, y);
      w = Math.max(chest, throat * 0.0);
    }
    if (!isHead && !isLeg && !isTail) {
      const belly = (1 - sstep(L.root[1] - 0.095, L.root[1] - 0.05, y)) * (1 - sstep(0.05, 0.085, ax)) * sstep(-0.2, -0.12, z) * 0.85;
      w = Math.max(w, belly);
    }
    if (isLeg) w = Math.max(w, 1 - sstep(0.035, 0.07, y));
    if (r.foot > 0.5) w = 1;
    c = mix(c, o.white, w * (o.whiteAmt ?? 1));
    // ----- tail tip, ears, nose -----
    if (isTail) c = mix(c, o.tip, sstep(L.tailTipY - 0.075, L.tailTipY - 0.04, y));
    if (isHead && n[2] > 0.15) { const d = Math.hypot(ax - 0.07, hy - (o.earY ?? 0.085)); c = mix(c, o.ear, (1 - sstep(0.02, 0.045, d)) * 0.9); }
    if (ctx.part === 'nose') return o.nose;
    return c;
  };
}

const TIM = { mackerel: true, earY: 0.1, base: [0.70, 0.56, 0.36], base2: [0.57, 0.44, 0.27], stripe: [0.25, 0.17, 0.10], white: [0.96, 0.93, 0.86], tip: [0.15, 0.10, 0.06], ear: [0.90, 0.58, 0.55], nose: [0.93, 0.55, 0.58] };
const BASEW = { white: [0.96, 0.93, 0.86], ear: [0.90, 0.60, 0.58], nose: [0.90, 0.55, 0.58] };

/** Calico: white with orange and black patches (noise fields), white paws and blaze. */
function calico(ctx) {
  const t = tabby({ ...BASEW, base: [0.97, 0.95, 0.9], base2: [0.93, 0.9, 0.85], stripe: [0.9, 0.9, 0.9], stripeAmt: 0, whiteAmt: 1, tip: [0.15, 0.1, 0.07] });
  let c = t(ctx);
  if (ctx.part !== 'default') return c;
  const [x, y, z] = ctx.p, f1 = noise(x * 11 + 3, y * 11, z * 11 + 7), f2 = noise(x * 10 + 40, y * 10 + 9, z * 10), r = regions(ctx);
  const keep = 1 - sstep(0.5, 0.9, r.foot);
  c = mix(c, [0.86, 0.5, 0.18], sstep(0.5, 0.56, f1) * keep);
  c = mix(c, [0.07, 0.065, 0.07], sstep(0.56, 0.62, f2) * keep * (1 - sstep(0.3, 0.6, 1 - Math.min(1, r.leg))));
  if (r.tail > 0.5) c = mix(c, [0.07, 0.065, 0.07], 0.9);
  return c;
}

/** Siamese: cream body that darkens toward the back, seal points on face mask, ears, legs, tail. */
function siamese(ctx) {
  const { p, L } = ctx, [x, y, z] = p, r = regions(ctx), hy = y - L.head[1], hz = z - L.head[2], ax = Math.abs(x);
  if (ctx.part === 'nose') return [0.35, 0.22, 0.22];
  let c = mix([0.95, 0.9, 0.8], [0.84, 0.74, 0.6], sstep(L.root[1] - 0.05, L.root[1] + 0.1, y) * 0.8 * (1 - r.head));
  const POINT = [0.27, 0.19, 0.15];
  let m = 0;
  if (r.head > 0.5) m = Math.max(sstep(0.04, 0.065, hy) * 1.0 * (ax > 0.03 ? 1 : 0), (1 - sstep(0.035, 0.06, ax)) * sstep(-0.01, 0.045, hz) * (1 - sstep(0.03, 0.07, hy)) * 0.95, sstep(0.065, 0.09, hy));
  if (r.tail > 0.4) m = Math.max(m, 0.95);
  if (r.leg > 0.5 && y < 0.2) m = Math.max(m, sstep(0.2, 0.08, y) * 0.95);
  m = Math.max(m, sstep(0.3, 0.7, r.foot));
  return mix(c, POINT, m);
}

/** Plain palette cats (ginger, grey, black, cream, chunky variants) built on the tabby painter. */
const PAL = {
  ginger: { base: [0.88, 0.54, 0.22], base2: [0.8, 0.44, 0.15], stripe: [0.62, 0.3, 0.09], stripeAmt: 0.55, ...BASEW, tip: [0.62, 0.3, 0.09], whiteAmt: 0.9 },
  grey: { base: [0.52, 0.53, 0.56], base2: [0.43, 0.44, 0.47], stripe: [0.2, 0.2, 0.23], stripeAmt: 0.85, ...BASEW, tip: [0.15, 0.15, 0.17], whiteAmt: 0.75 },
  black: { base: [0.075, 0.07, 0.08], base2: [0.1, 0.095, 0.105], stripe: [0.05, 0.05, 0.055], stripeAmt: 0, white: [0.2, 0.2, 0.22], whiteAmt: 0, tip: [0.05, 0.05, 0.05], ear: [0.25, 0.14, 0.15], nose: [0.32, 0.2, 0.22] },
  cream: { base: [0.93, 0.83, 0.64], base2: [0.88, 0.76, 0.55], stripe: [0.8, 0.65, 0.42], stripeAmt: 0.45, ...BASEW, white: [0.99, 0.97, 0.92], tip: [0.78, 0.62, 0.4], whiteAmt: 0.85 },
  chunky: { base: [0.9, 0.58, 0.26], base2: [0.82, 0.47, 0.18], stripe: [0.64, 0.32, 0.1], stripeAmt: 0.6, ...BASEW, tip: [0.64, 0.32, 0.1], whiteAmt: 1 },
  chunky_grey: { base: [0.6, 0.62, 0.66], base2: [0.5, 0.52, 0.56], stripe: [0.28, 0.29, 0.33], stripeAmt: 0.7, ...BASEW, tip: [0.2, 0.2, 0.23], whiteAmt: 1 },
};
export const COATS = {
  tim: { paint: tabby(TIM) },
  calico: { paint: calico },
  siamese: { paint: siamese },
  ...Object.fromEntries(Object.entries(PAL).map(([k, o]) => [k, { paint: tabby(o) }])),
};
