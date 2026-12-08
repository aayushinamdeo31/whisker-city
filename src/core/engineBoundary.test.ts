import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Engine boundary (ADR-001 / ADR-002): only `src/engine/three/` may import 'three', only `src/engine/babylon/`
 * may import '@babylonjs/*'. M1b: only the world procedural builders below remain (they are replaced in M3/M4).
 * The list may only SHRINK: never add a file; use RenderPort / CharacterPort / FxPort instead.
 */
export const LEGACY_ALLOW: readonly string[] = [
  // world procedural builders (three scene construction; replaced by CityLayout + glTF in M3, deleted in M4)
  'src/world/AmbientTraffic.ts',
  'src/world/AssetKit.ts',
  'src/world/Batches.ts',
  'src/world/CityBuilder.ts',
  'src/world/Coast.ts',
  'src/world/Grass.ts',
  'src/world/OceanSystem.ts',
  'src/world/PalmTrees.ts',
  'src/world/RoadGraph.ts',
  'src/world/Sidewalks.ts',
  'src/world/StreetFurniture.ts',
  'src/world/VegetationSystem.ts',
  'src/world/WindowFrames.ts',
  'src/world/WorldObjects.ts',
];

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.ts$/.test(n) && !/\.test\.ts$/.test(n)) out.push(p.split('\\').join('/'));
  }
  return out;
}

const SPEC = /(?:from|import|require\()\s*\(?\s*['"]([^'"]+)['"]/g;

function imports(src: string): string[] {
  const found: string[] = [];
  for (const m of src.matchAll(SPEC)) found.push(m[1] as string);
  return found;
}

const isThree = (s: string): boolean => s === 'three' || s.startsWith('three/');
const isBabylon = (s: string): boolean => s.startsWith('@babylonjs/');

describe('engine import boundary', () => {
  const files = walk('src');

  it('only src/engine/three/ (plus the shrinking LEGACY_ALLOW list) imports three', () => {
    const importers = files.filter((f) => imports(readFileSync(f, 'utf8')).some(isThree));
    const offenders = importers.filter((f) => !f.startsWith('src/engine/three/') && !LEGACY_ALLOW.includes(f));
    expect(offenders).toEqual([]);
  });

  it('LEGACY_ALLOW has no stale entries (remove files that no longer import three)', () => {
    const importers = new Set(files.filter((f) => imports(readFileSync(f, 'utf8')).some(isThree)));
    expect(LEGACY_ALLOW.filter((f) => !importers.has(f))).toEqual([]);
  });

  it('only src/engine/babylon/ imports @babylonjs/*', () => {
    const bad = files.filter((f) => !f.startsWith('src/engine/babylon/') && imports(readFileSync(f, 'utf8')).some(isBabylon));
    expect(bad).toEqual([]);
  });
});
