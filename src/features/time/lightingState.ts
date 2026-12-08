import type { LightingState } from '../../engine/ports/LightingPort';
import { P, samplePalette } from './Palette';

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const _sample = new Float64Array(P.SIZE);

const hexAt = (s: Float64Array, at: number): number =>
  (Math.round((s[at] as number) * 255) << 16) | (Math.round((s[at + 1] as number) * 255) << 8) | Math.round((s[at + 2] as number) * 255);

/** A neutral LightingState to allocate once and refill with `computeLighting`. */
export function newLightingState(): LightingState {
  return {
    hour: 0, night: 0, sunColor: 0, sunIntensity: 0, sunElevation: 0, sunAzimuth: 0, skyTop: 0, skyHorizon: 0,
    ambientColor: 0, ambientIntensity: 0, fogColor: 0, fogDensity: 0, emissive: 0, neon: 0, hemiSky: 0,
    hemiGround: 0, hemiIntensity: 0, skyMid: 0, skyBottom: 0, exposure: 0,
  };
}

/**
 * Pure time-of-day look: palette sample for `hour` plus the glow curves for `night` (0 day .. 1 deep night).
 * Fills and returns `out` (no allocation). Colours are sRGB 0xRRGGBB. Sun elevation peaks at noon.
 */
export function computeLighting(hour: number, night: number, out: LightingState): LightingState {
  const s = samplePalette(hour, _sample);
  out.hour = hour;
  out.night = night;
  out.sunColor = hexAt(s, P.sun);
  out.sunIntensity = s[P.sunI] as number;
  out.sunElevation = Math.sin(((hour - 6) / 12) * Math.PI) * (Math.PI / 2.4);
  out.sunAzimuth = ((hour / 24) * Math.PI * 2) % (Math.PI * 2);
  out.hemiSky = hexAt(s, P.hemiSky);
  out.hemiGround = hexAt(s, P.hemiGround);
  out.hemiIntensity = s[P.hemiI] as number;
  out.ambientColor = hexAt(s, P.amb);
  out.ambientIntensity = s[P.ambI] as number;
  out.fogColor = hexAt(s, P.fog);
  out.fogDensity = s[P.fogD] as number;
  out.skyTop = hexAt(s, P.sky0);
  out.skyMid = hexAt(s, P.sky1);
  out.skyHorizon = hexAt(s, P.sky2);
  out.skyBottom = hexAt(s, P.sky3);
  out.exposure = s[P.exposure] as number;
  out.emissive = 0.15 + 1.45 * smooth(0.15, 0.7, night);
  out.neon = 0.35 + 0.65 * smooth(0.1, 0.6, night);
  return out;
}
