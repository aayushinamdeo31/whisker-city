import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ASSET_ROWS } from './assets.gen';
import { ASSETS_ALL, assetByIdAll } from './assets';
import { ASSET_ROWS_R2, R2_CREDITS, TIMTIM_ROW_R2 } from './assets.r2.gen';

const pub = join(process.cwd(), 'public');

/** Reads the JSON chunk of a GLB (meshopt-compressed files keep a plain JSON chunk). */
interface GlbJson { animations?: Array<{ name?: string }>; skins?: Array<{ joints: number[] }>; meshes?: Array<{ primitives: Array<{ indices?: number; attributes: Record<string, number> }> }>; accessors?: Array<{ count: number }> }
function glbJson(file: string): GlbJson {
  const b = readFileSync(file);
  const len = b.readUInt32LE(12);
  return JSON.parse(b.subarray(20, 20 + len).toString('utf8'));
}

describe('round-2 asset manifest', () => {
  it('has unique ids and urls, also against round 1', () => {
    const all = [...ASSET_ROWS, ...ASSET_ROWS_R2];
    expect(new Set(all.map((a) => a.id)).size).toBe(all.length);
    expect(new Set(all.map((a) => a.url)).size).toBe(all.length);
    for (const a of ASSET_ROWS_R2) expect(a.id).toMatch(/^[a-z]+(\.[a-z0-9_]+)+$/);
  });

  it('points at real GLB files', () => {
    for (const a of ASSET_ROWS_R2) {
      const f = join(pub, a.url);
      expect(existsSync(f), a.url).toBe(true);
      expect(readFileSync(f).subarray(0, 4).toString('latin1'), a.url).toBe('glTF');
    }
  });

  it('has finite scales, pivots and boxes', () => {
    for (const a of ASSET_ROWS_R2) {
      expect(Number.isFinite(a.scale) && a.scale > 0, a.id).toBe(true);
      expect(Number.isFinite(a.pivotY) && Number.isFinite(a.yawOffset), a.id).toBe(true);
      expect(a.tags.length, a.id).toBeGreaterThan(0);
      expect(a.box, a.id).toBeDefined();
      for (const v of a.box ?? []) expect(Number.isFinite(v), a.id).toBe(true);
      expect(a.box?.[4], a.id).toBeGreaterThan(0.01);
    }
  });

  it('lists exactly the clips present in each GLB, without duplicates', () => {
    for (const a of ASSET_ROWS_R2) {
      const clips = (glbJson(join(pub, a.url)).animations ?? []).map((c) => c.name ?? '');
      expect(a.anims ?? [], a.id).toEqual(clips);
      expect(new Set(clips).size, a.id).toBe(clips.length);
    }
  });

  it('gives every character the core clips Idle, Walk and Death', () => {
    for (const a of ASSET_ROWS_R2.filter((r) => r.tags.includes('character'))) {
      for (const c of ['Idle', 'Walk', 'Death']) expect(a.anims, `${a.id} ${c}`).toContain(c);
    }
  });

  it('covers every NPC role and the four weapons', () => {
    const has = (t: string): number => ASSET_ROWS_R2.filter((a) => a.tags.includes(t)).length;
    for (const t of ['citizen', 'police', 'bilge_rat', 'tinker', 'gloomite', 'weapon', 'pickup', 'billboard', 'busstop']) expect(has(t), t).toBeGreaterThan(0);
    for (const id of ['wpn.pistol', 'wpn.smg', 'wpn.shotgun', 'wpn.bomb']) expect(ASSET_ROWS_R2.some((a) => a.id === id), id).toBe(true);
    for (const a of ASSET_ROWS_R2.filter((r) => r.tags.includes('weapon'))) {
      expect(Math.max(a.box![3] - a.box![0], a.box![5] - a.box![2]), a.id).toBeLessThan(0.45);
    }
  });

  it('records a licence for every sourced asset and stays within budget', () => {
    for (const a of ASSET_ROWS_R2) {
      const c = R2_CREDITS[a.id];
      expect(c, a.id).toBeDefined();
      expect(c.licence, a.id).toMatch(/^CC0|^CC-BY/);
    }
    const total = ASSET_ROWS_R2.reduce((n, a) => n + statSync(join(pub, a.url)).size, 0);
    expect(total / 1e6).toBeLessThan(20);
  });

  it('ships the approval-gated Tim Tim glTF outside ASSET_ROWS_R2 with the required clips', () => {
    expect(TIMTIM_ROW_R2).toBeDefined();
    expect(ASSET_ROWS_R2.some((a) => a.id === TIMTIM_ROW_R2?.id)).toBe(false);
    const clips = (glbJson(join(pub, TIMTIM_ROW_R2!.url)).animations ?? []).map((c) => c.name ?? '');
    expect(TIMTIM_ROW_R2!.anims).toEqual(clips);
    for (const c of ['Idle', 'Walk', 'Run', 'Jump', 'Land', 'Swipe']) expect(clips).toContain(c);
  });

  it('lists exact attribution for every CC-BY asset (author, https page, changes note)', () => {
    const rows = [...ASSET_ROWS_R2.map((a) => a.id), TIMTIM_ROW_R2!.id];
    let ccby = 0;
    for (const id of rows) {
      const c = R2_CREDITS[id];
      expect(c, id).toBeDefined();
      expect(c.title.length, id).toBeGreaterThan(0);
      if (c.licence.startsWith('CC-BY')) {
        ccby++;
        expect(c.author, id).not.toMatch(/^\??$/);
        expect(c.page, id).toMatch(/^https:\/\//);
        expect(c.changes ?? '', id).not.toBe('');
        expect(c.licence, id).not.toMatch(/NC|ND/);
      }
    }
    expect(ccby).toBeGreaterThanOrEqual(9);
  });

  const trisOf = (file: string): number => {
    const j = glbJson(file);
    let n = 0;
    for (const m of j.meshes ?? []) for (const p of m.primitives) if (p.indices !== undefined) n += (j.accessors?.[p.indices].count ?? 0) / 3;
    return n;
  };

  it('keeps smooth rigged characters skinned, animated and inside tri/size budgets', () => {
    const smooth = ASSET_ROWS_R2.filter((a) => a.pack === 'cats');
    expect(smooth.map((a) => a.id)).toEqual(expect.arrayContaining(['char.cat_ginger', 'char.cat_grey', 'char.cat_black', 'char.cat_cream', 'char.cat_calico', 'char.cat_siamese', 'char.cop_dog']));
    for (const a of smooth) {
      const f = join(pub, a.url), j = glbJson(f);
      expect(j.skins?.length, a.id).toBe(1);
      expect(trisOf(f), a.id).toBeLessThanOrEqual(6000);
      expect(statSync(f).size, a.id).toBeLessThan(400 * 1024);
      for (const c of ['Idle', 'Walk', 'Run', 'Jump', 'Land', 'Attack', 'Death']) expect(a.anims, `${a.id} ${c}`).toContain(c);
      expect(a.box![4], a.id).toBeGreaterThan(0.3);
      expect(a.pivotY, a.id).toBeCloseTo(0, 2);
    }
    expect(new Set(smooth.filter((a) => a.tags.includes('citizen')).map((a) => a.url)).size).toBeGreaterThanOrEqual(6);
  });

  it('ships Tim Tim as a smooth skinned cat within 25k tris and 2 MB, plus the voxel reference', () => {
    const f = join(pub, TIMTIM_ROW_R2!.url);
    expect(trisOf(f)).toBeLessThanOrEqual(25000);
    expect(statSync(f).size).toBeLessThanOrEqual(2 * 1024 * 1024);
    expect(glbJson(f).skins?.length).toBe(1);
    expect(existsSync(join(pub, 'assets/models/timtim/tim_tim_voxel.glb'))).toBe(true);
    expect(TIMTIM_ROW_R2!.anims).toEqual(expect.arrayContaining(['Idle', 'Walk', 'Run', 'Jump', 'Land', 'Swipe', 'Death']));
  });

  it('exposes ASSETS_ALL = round 1 + round 2 without Tim Tim', () => {
    expect(ASSETS_ALL.length).toBe(ASSET_ROWS.length + ASSET_ROWS_R2.length);
    expect(assetByIdAll('char.cat_calico')?.pack).toBe('cats');
    expect(assetByIdAll(TIMTIM_ROW_R2!.id)).toBeUndefined();
  });
});
