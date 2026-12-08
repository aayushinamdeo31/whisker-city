import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Engine boundary (ADR-001 / ADR-002, final since M4): nothing in `src/` may import 'three' (the engine was removed),
 * and '@babylonjs/*' is confined to `src/engine/babylon/`. `LEGACY_ALLOW` is empty and stays empty.
 */
export const LEGACY_ALLOW: readonly string[] = [];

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

  it('no file under src/ imports three', () => {
    expect(files.filter((f) => imports(readFileSync(f, 'utf8')).some(isThree))).toEqual([]);
  });

  it('LEGACY_ALLOW is empty', () => {
    expect(LEGACY_ALLOW).toEqual([]);
  });

  it('only src/engine/babylon/ imports @babylonjs/*', () => {
    const bad = files.filter((f) => !f.startsWith('src/engine/babylon/') && imports(readFileSync(f, 'utf8')).some(isBabylon));
    expect(bad).toEqual([]);
  });
});
