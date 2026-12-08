/** Building archetypes per district: pure data, CityBuilder turns a template into geometry. */
export type BuildingStyle = 'artDeco' | 'tropical' | 'beachHut';

export interface BuildingTemplate {
  style: BuildingStyle;
  width: number;
  depth: number;
  height: number;
  color: number;
  accent: number;
  features: ('neon' | 'spire' | 'stepped' | 'overhang' | 'veranda')[];
}

const PALETTES: Record<BuildingStyle, { paint: number; accent: number }[]> = {
  artDeco: [
    { paint: 0xff8f7a, accent: 0xfff6e2 },
    { paint: 0x7fe0c8, accent: 0xfff6e2 },
    { paint: 0xfff1d6, accent: 0xff8fb5 },
    { paint: 0xb9a6ff, accent: 0xfff6e2 },
    { paint: 0xffc88a, accent: 0xffffff },
    { paint: 0x9fd8ff, accent: 0xfff6e2 },
  ],
  tropical: [
    { paint: 0xf4d03c, accent: 0xffffff },
    { paint: 0xff9f6e, accent: 0xffffff },
    { paint: 0x8fe3e8, accent: 0xffffff },
    { paint: 0xd7f5d0, accent: 0x2e7d32 },
    { paint: 0xffc6d9, accent: 0xffffff },
  ],
  beachHut: [
    { paint: 0xff6b6b, accent: 0xffffff },
    { paint: 0xffd93d, accent: 0xffffff },
    { paint: 0x6bcb77, accent: 0xffffff },
    { paint: 0x4d96ff, accent: 0xffffff },
  ],
};

/** Footprint must leave a margin to the sidewalk on every side of the tile. */
const MAX_FOOTPRINT = 20 - 2.4;

export function randomBuilding(style: BuildingStyle, rng: () => number): BuildingTemplate {
  const pal = PALETTES[style][Math.floor(rng() * PALETTES[style].length)] as { paint: number; accent: number };
  const clampFp = (v: number): number => Math.min(MAX_FOOTPRINT, v);
  switch (style) {
    case 'artDeco': {
      const roll = rng();
      return {
        style,
        width: clampFp(14 + rng() * 3.6),
        depth: clampFp(14 + rng() * 3.6),
        height: 12 + rng() * 20,
        color: pal.paint,
        accent: pal.accent,
        features: roll < 0.4 ? ['stepped', 'neon'] : roll < 0.7 ? ['spire', 'stepped'] : ['neon'],
      };
    }
    case 'tropical':
      return {
        style,
        width: clampFp(10 + rng() * 5),
        depth: clampFp(9 + rng() * 5),
        height: 3.6 + rng() * 3.4,
        color: pal.paint,
        accent: pal.accent,
        features: rng() < 0.6 ? ['overhang'] : ['veranda'],
      };
    case 'beachHut':
      return { style, width: 4 + rng() * 2, depth: 3.5 + rng() * 1.5, height: 3 + rng() * 1.2, color: pal.paint, accent: pal.accent, features: [] };
  }
}
