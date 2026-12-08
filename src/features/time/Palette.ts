/**
 * Keyframed lighting palette (pure numbers). Layout is a flat Float64Array so sampling does not
 * allocate. Colours are sRGB 0..1 triples; the system converts them when writing to THREE.
 * The 17 h key is exactly the original CityBuilder sunset look.
 */

/** Offsets of each field inside a sampled palette. */
export const P = {
  sun: 0, // rgb
  sunI: 3,
  hemiSky: 4, // rgb
  hemiGround: 7, // rgb
  hemiI: 10,
  amb: 11, // rgb
  ambI: 14,
  fog: 15, // rgb
  fogD: 18,
  sky0: 19, // rgb x4 (top .. horizon)
  sky1: 22,
  sky2: 25,
  sky3: 28,
  exposure: 31,
  SIZE: 32,
} as const;

interface Key {
  h: number;
  sun: number;
  sunI: number;
  hemiSky: number;
  hemiGround: number;
  hemiI: number;
  amb: number;
  ambI: number;
  fog: number;
  fogD: number;
  sky: readonly [number, number, number, number];
  exposure: number;
}

const KEYS: readonly Key[] = [
  { h: 0, sun: 0x5a6ac8, sunI: 0.45, hemiSky: 0x24367a, hemiGround: 0x0c0c1c, hemiI: 0.45, amb: 0x4a5a9a, ambI: 0.38, fog: 0x140e2c, fogD: 0.0058, sky: [0x04031a, 0x100a38, 0x241a4e, 0x34255a], exposure: 1.0 },
  { h: 5, sun: 0x6a5a98, sunI: 0.55, hemiSky: 0x3a3a78, hemiGround: 0x14142a, hemiI: 0.5, amb: 0x5a5a92, ambI: 0.4, fog: 0x4a3e6a, fogD: 0.0054, sky: [0x120f38, 0x4a3070, 0xa85a7a, 0xe8906e], exposure: 1.0 },
  { h: 7, sun: 0xffc890, sunI: 2.0, hemiSky: 0xffc2a6, hemiGround: 0x3a3a52, hemiI: 0.95, amb: 0xdfdcff, ambI: 0.7, fog: 0xeaa890, fogD: 0.0048, sky: [0x35508f, 0xd0788e, 0xffb092, 0xffd7a2], exposure: 1.05 },
  { h: 12, sun: 0xfff2dc, sunI: 3.0, hemiSky: 0xbfe4ff, hemiGround: 0x4a4a60, hemiI: 1.15, amb: 0xe4ecff, ambI: 0.85, fog: 0xbad8e6, fogD: 0.004, sky: [0x3f86dc, 0x86c0f0, 0xc8e4f0, 0xfff0d8], exposure: 1.05 },
  { h: 17, sun: 0xffb36b, sunI: 2.7, hemiSky: 0xff9e7d, hemiGround: 0x2b2d42, hemiI: 1.05, amb: 0xcfd6ff, ambI: 0.75, fog: 0xf08f7c, fogD: 0.0046, sky: [0x2c1d5c, 0xc2467f, 0xff8e6e, 0xffc27a], exposure: 1.05 },
  { h: 19, sun: 0xff9a60, sunI: 2.0, hemiSky: 0xff8a90, hemiGround: 0x2b2d42, hemiI: 0.85, amb: 0xb8b8f0, ambI: 0.6, fog: 0xdc7a82, fogD: 0.0048, sky: [0x2a1c58, 0xa83a7c, 0xf0706c, 0xffa478], exposure: 1.05 },
  { h: 21, sun: 0x6f7fd0, sunI: 0.5, hemiSky: 0x2c3c82, hemiGround: 0x0e0e20, hemiI: 0.5, amb: 0x4d5da0, ambI: 0.4, fog: 0x1c1236, fogD: 0.0055, sky: [0x070522, 0x181048, 0x34225e, 0x4a2c64], exposure: 1.0 },
];

function flatten(k: Key, out: Float64Array): void {
  const rgb = (hex: number, at: number): void => {
    out[at] = ((hex >> 16) & 255) / 255;
    out[at + 1] = ((hex >> 8) & 255) / 255;
    out[at + 2] = (hex & 255) / 255;
  };
  rgb(k.sun, P.sun);
  out[P.sunI] = k.sunI;
  rgb(k.hemiSky, P.hemiSky);
  rgb(k.hemiGround, P.hemiGround);
  out[P.hemiI] = k.hemiI;
  rgb(k.amb, P.amb);
  out[P.ambI] = k.ambI;
  rgb(k.fog, P.fog);
  out[P.fogD] = k.fogD;
  rgb(k.sky[0], P.sky0);
  rgb(k.sky[1], P.sky1);
  rgb(k.sky[2], P.sky2);
  rgb(k.sky[3], P.sky3);
  out[P.exposure] = k.exposure;
}

/** Compiled keyframes (the 0 h key repeated at 24 h so the day wraps smoothly). */
const FLAT: { h: number; v: Float64Array }[] = [...KEYS, { ...(KEYS[0] as Key), h: 24 }].map((k) => {
  const v = new Float64Array(P.SIZE);
  flatten(k, v);
  return { h: k.h, v };
});

/** Interpolate the palette for an hour into `out` (length P.SIZE). No allocation. */
export function samplePalette(hour: number, out: Float64Array): Float64Array {
  const h = ((hour % 24) + 24) % 24;
  let i = 1;
  while (i < FLAT.length - 1 && h > (FLAT[i] as { h: number }).h) i++;
  const a = FLAT[i - 1] as { h: number; v: Float64Array };
  const b = FLAT[i] as { h: number; v: Float64Array };
  const t0 = (h - a.h) / (b.h - a.h);
  const t = t0 * t0 * (3 - 2 * t0);
  for (let k = 0; k < P.SIZE; k++) out[k] = (a.v[k] as number) + ((b.v[k] as number) - (a.v[k] as number)) * t;
  return out;
}
