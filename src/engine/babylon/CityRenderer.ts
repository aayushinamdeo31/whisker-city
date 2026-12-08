import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { CollisionSystem } from '../../systems/CollisionSystem';
import type { CityLayout, Placement } from '../../world/layout/types';
import { placement } from '../shared/assetMath';
import type { BabylonRenderPort } from './BabylonRenderPort';
import { extractParts, placementMatrix, type PartGeo } from './city/geometry';
import { averageAlbedo, buildImpostors } from './city/impostors';
import { MergeBucket } from './city/MergeBucket';
import { addQuayFittings } from './city/quayFittings';
import { NightGlow } from './city/NightGlow';
import { bulb, fallbackWindows, linear, litWindows, pool, rng32 } from './city/nightParts';
import { findGlassPanes, type GlassPane } from './city/windows';

/** Distance (m) beyond which merged detail chunks are replaced by the impostor skyline, per tier (M5). */
export const CITY_VIEW_RADIUS = { low: 100, medium: 120, high: 140 } as const;

/** Side of a spatial chunk: every chunk's merged meshes are frustum-culled and hidden by distance as a unit. */
const CHUNK = 128;
/** Small props (benches, bins, flowers, parked cars...) are only drawn this close to the camera, whatever the tier's view radius. */
const NEAR_RADIUS = 64;

interface Chunk {
  /** Static city meshes (one per material). */
  meshes: Mesh[];
  /** Small-prop meshes (hidden beyond NEAR_RADIUS). */
  near: Mesh[];
  nx0: number;
  nx1: number;
  nz0: number;
  nz1: number;
  nearOn: boolean;
  /** Night-only meshes (windows + bulbs, pools). */
  night: Mesh[];
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  on: boolean;
  nightOn: boolean;
}

const _m = new Matrix();
const IDENT = Matrix.Identity();
const hexLinear = (h: number): [number, number, number] => linear(h);

/**
 * Renders an engine-neutral CityLayout (ADR-002 M3c): every placement is baked into per-(chunk, material) static meshes
 * (a few draw calls per chunk instead of one per asset), with per-vertex tint colours. Colliders go to the shared
 * CollisionSystem. At night an emissive layer adds lit windows, lamp bulbs and light pools (NightGlow). Chunks beyond
 * `viewRadius` are disabled; tall statics (buildings, billboards) are shadow casters.
 */
export class CityRenderer {
  private readonly chunks: Chunk[] = [];
  /** Chunks further than this from the camera are hidden. */
  viewRadius: number;
  /** Night glow shared with the lighting. */
  readonly glow: NightGlow;
  private timer = 0;
  private flatMat: PBRMaterial | null = null;
  /** Far-skyline impostor boxes (always on, one draw call). */
  private impostor: Mesh | null = null;
  private meshTotal = 0;
  private vertTotal = 0;

  constructor(
    port: BabylonRenderPort,
    private readonly layout: CityLayout,
    collision: CollisionSystem,
    viewRadius: number,
  ) {
    this.viewRadius = viewRadius;
    this.glow = NightGlow.ensure(port.scene);
    this.glow.sources = layout.lights;
    const parts = new Map<string, PartGeo[] | null>();
    const panes = new Map<string, GlassPane[]>();
    const partsOf = (id: string): PartGeo[] | null => {
      let p = parts.get(id);
      if (p === undefined) parts.set(id, (p = extractParts(port, id)));
      return p;
    };
    type Acc = { chunk: Chunk; solid: Map<string, { b: MergeBucket; mat: Material; cast: boolean; near: boolean }>; win: MergeBucket; pool: MergeBucket; cx: number; cz: number };
    const accs = new Map<string, Acc>();
    const accAt = (x: number, z: number): Acc => {
      const cx = Math.floor((x + 256) / CHUNK);
      const cz = Math.floor((z + 256) / CHUNK);
      const key = `${cx},${cz}`;
      let a = accs.get(key);
      if (!a) {
        const chunk: Chunk = { meshes: [], near: [], nx0: Infinity, nx1: -Infinity, nz0: Infinity, nz1: -Infinity, nearOn: true, night: [], x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, on: true, nightOn: false };
        a = { chunk, solid: new Map(), win: new MergeBucket(), pool: new MergeBucket(), cx, cz };
        accs.set(key, a);
      }
      const c = a.chunk;
      c.x0 = Math.min(c.x0, x - 6); c.x1 = Math.max(c.x1, x + 6);
      c.z0 = Math.min(c.z0, z - 6); c.z1 = Math.max(c.z1, z + 6);
      return a;
    };

    for (const p of layout.placements) {
      const def = port.def(p.assetId);
      if (!def) continue;
      if (p.collider) collision.add(p.collider.min, p.collider.max, p.collider.kind, { blocksSight: p.collider.kind === 'building' });
      const geo = partsOf(p.assetId);
      if (!geo) continue;
      const a = accAt(p.pos.x, p.pos.z);
      const pl = placement(def, { pos: p.pos, yaw: p.yaw, scale: p.scale });
      placementMatrix(pl.x, pl.y, pl.z, pl.yaw, pl.scale, _m);
      const cast = castsShadow(p.assetId, def.box?.[4] ?? 0);
      const near = !isFar(p.assetId, def.box?.[4] ?? 0);
      if (near) {
        const c = a.chunk;
        c.nx0 = Math.min(c.nx0, p.pos.x - 4); c.nx1 = Math.max(c.nx1, p.pos.x + 4);
        c.nz0 = Math.min(c.nz0, p.pos.z - 4); c.nz1 = Math.max(c.nz1, p.pos.z + 4);
      }
      const [tr, tg, tb] = p.tint === undefined ? [1, 1, 1] : hexLinear(p.tint);
      for (const part of geo) {
        // plain single-colour materials share one white material, the colour moves into the vertex colours (one draw instead of one per colour)
        const flat = flatColor(part.material);
        const key = `${flat ? 'flat' : part.material.uniqueId}|${cast ? 1 : 0}|${near ? 1 : 0}`;
        let s = a.solid.get(key);
        if (!s) a.solid.set(key, (s = { b: new MergeBucket(), mat: flat ? this.flatMaterial() : part.material, cast, near }));
        if (flat) s.b.add(part, _m, tr * flat.r, tg * flat.g, tb * flat.b);
        else s.b.add(part, _m, tr, tg, tb);
      }
      if (p.assetId.startsWith('city.building')) {
        let r = panes.get(p.assetId);
        const pal = port.entry(p.assetId)?.palette;
        if (!r) panes.set(p.assetId, (r = pal ? findGlassPanes(geo, def.scale, pal) : []));
        const rnd = rng32(Math.floor(p.pos.x * 31 + p.pos.z * 17 + 1e5));
        const c = p.collider;
        // palette detection can miss most glass (curtain walls, odd textures): then strips are laid on the footprint faces
        const sparse = c ? r.length < ((c.max.x - c.min.x) + (c.max.z - c.min.z)) * 2 * (c.max.y - c.min.y) / 25 : false;
        if (c && sparse) {
          const w = fallbackWindows(c.min, c.max, p.district, rnd);
          if (w) a.win.add(w, IDENT, 1, 1, 1);
        } else if (r.length) {
          const w = litWindows(r, p.district, rnd);
          if (w) a.win.add(w, _m, 1, 1, 1);
        }
      }
    }
    // quay bollards and cleats: generated iron fittings, grouped per chunk into the shared flat-colour bucket
    const fitByChunk = new Map<Acc, typeof layout.quay>();
    for (const f of layout.quay) {
      const a = accAt(f.x, f.z);
      const list = fitByChunk.get(a);
      if (list) list.push(f);
      else fitByChunk.set(a, [f]);
      a.chunk.nx0 = Math.min(a.chunk.nx0, f.x - 4); a.chunk.nx1 = Math.max(a.chunk.nx1, f.x + 4);
      a.chunk.nz0 = Math.min(a.chunk.nz0, f.z - 4); a.chunk.nz1 = Math.max(a.chunk.nz1, f.z + 4);
    }
    for (const [a, list] of fitByChunk) {
      const key = 'flat|0|1';
      let s = a.solid.get(key);
      if (!s) a.solid.set(key, (s = { b: new MergeBucket(), mat: this.flatMaterial(), cast: false, near: true }));
      addQuayFittings(s.b, s.mat, list);
    }
    // lamp bulbs, neon tubes and light pools
    for (const l of layout.lights) {
      const a = accAt(l.x, l.z);
      const rgb = hexLinear(l.color);
      a.win.add(bulb(l.x, l.y, l.z, rgb, l.kind === 'lamp' ? 0.42 : 0.5), IDENT, 1, 1, 1);
      if (l.kind === 'lamp') a.pool.add(pool(l.x, 0.16, l.z, l.radius * 0.72, rgb, 0.16), IDENT, 1, 1, 1);
    }
    // far-chunk LOD: one merged mesh of averaged-colour boxes standing in for every building-like placement
    const avg = new Map<string, [number, number, number] | null>();
    const imp = buildImpostors(layout.placements, this.flatMaterial(), (p) => {
      if (!p.assetId.startsWith('city.building')) return [0.42, 0.42, 0.44];
      let c = avg.get(p.assetId);
      if (c === undefined) { const pal = port.entry(p.assetId)?.palette; avg.set(p.assetId, (c = pal ? averageAlbedo(pal) : null)); }
      return c ?? [0.4, 0.4, 0.42];
    });
    if (imp) {
      this.impostor = imp.build('city:impostors', port.scene, this.flatMaterial());
      this.impostor.alwaysSelectAsActiveMesh = true;
      this.impostor.receiveShadows = false;
    }
    for (const a of accs.values()) {
      for (const s of a.solid.values()) {
        const mesh = s.b.build(`city:${a.cx},${a.cz}`, port.scene, s.mat);
        (s.near ? a.chunk.near : a.chunk.meshes).push(mesh);
        this.meshTotal++;
        this.vertTotal += s.b.vertices;
        port.meshHook?.(mesh, s.cast);
      }
      if (a.win.vertices) {
        const m = a.win.build(`glow:${a.cx},${a.cz}`, port.scene, this.glow.glowMat);
        m.receiveShadows = false;
        m.setEnabled(false);
        a.chunk.night.push(m);
      }
      if (a.pool.vertices) {
        const m = a.pool.build(`pool:${a.cx},${a.cz}`, port.scene, this.glow.poolMat);
        m.receiveShadows = false;
        m.setEnabled(false);
        a.chunk.night.push(m);
      }
      this.chunks.push(a.chunk);
    }
  }

  private flatMaterial(): PBRMaterial {
    if (!this.flatMat) {
      const m = new PBRMaterial('city:flat', this.glow.glowMat.getScene());
      m.metallic = 0;
      m.roughness = 0.78;
      m.environmentIntensity = 1;
      m.maxSimultaneousLights = 10;
      m.backFaceCulling = true;
      this.flatMat = m;
    }
    return this.flatMat;
  }

  /** Number of merged static meshes (diagnostics / tests). */
  get batchCount(): number {
    return this.meshTotal;
  }

  /** Total baked vertices (memory diagnostics). */
  get vertexCount(): number {
    return this.vertTotal;
  }

  /** Hide chunks beyond the view radius and night layers by day; call every frame (self-throttled to ~4 Hz). */
  update(dt: number, cam: { x: number; z: number }): void {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.25;
    const r2 = this.viewRadius * this.viewRadius;
    const night = this.glow.active;
    for (const c of this.chunks) {
      const dx = Math.max(c.x0 - cam.x, 0, cam.x - c.x1);
      const dz = Math.max(c.z0 - cam.z, 0, cam.z - c.z1);
      const on = dx * dx + dz * dz < r2;
      if (on !== c.on) {
        c.on = on;
        for (const m of c.meshes) m.setEnabled(on);
        for (const m of c.near) m.setEnabled(false);
        c.nearOn = false;
      }
      const ndx = Math.max(c.nx0 - cam.x, 0, cam.x - c.nx1);
      const ndz = Math.max(c.nz0 - cam.z, 0, cam.z - c.nz1);
      const nearOn = on && ndx * ndx + ndz * ndz < Math.pow(Math.min(NEAR_RADIUS, this.viewRadius * 0.6), 2);
      if (nearOn !== c.nearOn) {
        c.nearOn = nearOn;
        for (const m of c.near) m.setEnabled(nearOn);
      }
      const nOn = on && night;
      if (nOn !== c.nightOn) {
        c.nightOn = nOn;
        for (const m of c.night) m.setEnabled(nOn);
      }
    }
  }

  /** The layout this renderer draws. */
  get source(): CityLayout {
    return this.layout;
  }
}

/** Tall statics (buildings, billboards, silos) cast shadows; trees, lamps, signs and small props do not (draw-call budget). */
function castsShadow(id: string, height: number): boolean {
  return height >= 3.5 && !/^(nature|city\.detail)\./.test(id) && !/light|pole|sign|tree|palm|fence|antenna/.test(id);
}
export type { Placement };

/** Landmarks that stay visible out to the full view radius: buildings, trees, lamps, traffic lights, billboards, dock structures, boats. */
function isFar(id: string, height: number): boolean {
  if (height >= 3.5) return true;
  return /^(city\.building|boat\.|nature\.(tree|suburb_tree|pirate_palm)|prop\.(kk_streetlight|light_|retro_light|q_streetlight|kk_trafficlight|traffic|electricity|kk_watertower))/.test(id);
}

/** Albedo of a plain opaque PBR material (no textures, emissive, metal or transparency), else null. */
function flatColor(m: { getClassName(): string }): { r: number; g: number; b: number } | null {
  if (m.getClassName() !== 'PBRMaterial') return null;
  const p = m as PBRMaterial;
  if (p.albedoTexture || p.emissiveTexture || p.bumpTexture || p.metallicTexture || p.reflectivityTexture || p.opacityTexture || p.unlit) return null;
  if (p.alpha < 1 || (p.metallic ?? 0) > 0.05 || p.emissiveColor.r + p.emissiveColor.g + p.emissiveColor.b > 0.01 || p.twoSidedLighting || !p.backFaceCulling) return null;
  return { r: p.albedoColor.r, g: p.albedoColor.g, b: p.albedoColor.b };
}
