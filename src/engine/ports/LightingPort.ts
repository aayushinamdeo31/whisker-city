/** Time-of-day look computed by the engine-neutral clock/palette (features/time) and applied by the engine. */
export interface LightingState {
  /** 0..24 */
  hour: number;
  /** 0 = day .. 1 = deep night */
  night: number;
  sunColor: number;
  sunIntensity: number;
  /** Sun elevation/azimuth in radians. */
  sunElevation: number;
  sunAzimuth: number;
  skyTop: number;
  skyHorizon: number;
  ambientColor: number;
  ambientIntensity: number;
  fogColor: number;
  fogDensity: number;
  /** Multiplier for window/neon/lamp emissive (0..~3). */
  emissive: number;
  /** Neon sign colour multiplier (0..1). */
  neon: number;
  /** Hemisphere (sky bounce) light: sky colour, ground colour, intensity. */
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  /** Sky gradient middle and bottom stops (top = skyTop, horizon = skyHorizon). */
  skyMid: number;
  skyBottom: number;
  exposure: number;
}

/** Engine lighting, sky, fog, emissive and post-processing driven by LightingState. */
export interface LightingPort {
  apply(s: LightingState): void;
  /** Light source that follows a point (Lumo's lantern); null intensity disables. */
  setLantern(pos: { x: number; y: number; z: number } | null, intensity: number): void;
  setQuality(shadows: boolean, shadowMapSize: number, post: 'off' | 'basic' | 'full'): void;
}
