import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ASSETS, assetById, assetsByTag } from './assets';

const pub = join(process.cwd(), 'public');

describe('asset manifest', () => {
  it('has unique namespaced ids and urls', () => {
    const ids = ASSETS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(ASSETS.map((a) => a.url)).size).toBe(ASSETS.length);
    for (const id of ids) expect(id).toMatch(/^[a-z]+(\.[a-z0-9_]+)+$/);
  });

  it('points at real GLB files with a glTF header', () => {
    for (const a of ASSETS) {
      const f = join(pub, a.url);
      expect(existsSync(f), a.url).toBe(true);
      expect(readFileSync(f).subarray(0, 4).toString('latin1'), a.url).toBe('glTF');
    }
  });

  it('has finite positive scales, finite pivots/yaw and sane boxes', () => {
    for (const a of ASSETS) {
      expect(Number.isFinite(a.scale) && a.scale > 0, a.id).toBe(true);
      expect(Number.isFinite(a.pivotY), a.id).toBe(true);
      expect(Number.isFinite(a.yawOffset), a.id).toBe(true);
      expect(['box', 'cylinder', 'none']).toContain(a.collider);
      expect(a.tags.length).toBeGreaterThan(0);
      expect(a.box && a.box.every(Number.isFinite), a.id).toBe(true);
      if (a.box) { expect(a.box[1]).toBeCloseTo(0, 3); expect(a.box[4]).toBeGreaterThan(0.05); }
    }
  });

  it('keeps sizes cat-scale: cars ~4-7 m long, characters < 2.5 m', () => {
    for (const a of assetsByTag('vehicle', 'road')) {
      const len = Math.max(a.box![3] - a.box![0], a.box![5] - a.box![2]);
      expect(len, a.id).toBeGreaterThan(3.5);
      expect(len, a.id).toBeLessThan(7.5);
    }
    for (const a of assetsByTag('character')) expect(a.box![4], a.id).toBeLessThan(2.5);
  });

  it('lists clips for animated assets and finds assets by tag', () => {
    expect(assetById('char.robot')?.anims).toContain('Idle');
    expect(assetsByTag('downtown', 'building').length).toBeGreaterThanOrEqual(8);
    expect(assetsByTag('suburban', 'building').length).toBeGreaterThanOrEqual(8);
    expect(assetsByTag('neon', 'building').length).toBeGreaterThanOrEqual(8);
  });

  it('stays inside the 25 MB budget', () => {
    const total = ASSETS.reduce((s, a) => s + statSync(join(pub, a.url)).size, 0);
    expect(total).toBeLessThan(25 * 1024 * 1024);
  });
});
