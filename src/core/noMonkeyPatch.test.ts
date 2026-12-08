import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.ts$/.test(n) && !/\.test\.ts$/.test(n)) out.push(p);
  }
  return out;
}

describe('no monkey-patching (AGENTS.md)', () => {
  it('nothing reassigns InputManager.consume or HUDManager.drawMinimap', () => {
    const bad = walk('src').filter((f) => /\.consume = |\.drawMinimap = /.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
});
