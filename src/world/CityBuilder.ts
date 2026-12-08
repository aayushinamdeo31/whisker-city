import type { Vec3 } from '../core/math';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TexKey } from '../assets/AssetLoader';
import type { ThreeAssets } from '../engine/three/ThreeAssets';
import { GRID, HALF, ISLAND_HALF, PALETTE, SIDEWALK_OFFSET, TILE, WORLD_MAX_X } from '../core/constants';
import { makeCanvas, mulberry32 } from '../core/util';
import { CollisionSystem } from '../systems/CollisionSystem';
import type { Particles } from '../engine/three/Particles';
import type { Physics } from '../systems/Physics';
import { BlobShadow } from '../engine/three/views/BlobShadow';
import { ThreeRingView } from '../engine/three/views/RingView';
import { PickupField, PropField } from './WorldObjects';
import { RingMarker } from './RingMarker';
import { PalmTrees } from './PalmTrees';
import { VegetationSystem } from './VegetationSystem';
import { OceanSystem } from './OceanSystem';
import { StreetFurniture } from './StreetFurniture';
import { randomBuilding, type BuildingTemplate } from './Buildings';
import { instantiate } from '../engine/three/Models';
import type { ModelKey } from '../assets/modelManifest';
import { RoadGraph, isRoadTile, tileCenterX, tileCenterZ, worldToTile, type RoadTile, type TileType } from './RoadGraph';
import { detectTier, profileFor } from '../core/Quality';
import { Batches, detailDensity } from './Batches';
import { buildSidewalks, KERB_H, type SidewalkResult } from './Sidewalks';
import { WindowFrames, frameChunk, type FrameRange } from './WindowFrames';
import { GrassField } from './Grass';
import * as Dress from './StreetDressing';
import * as Coast from './Coast';
import { ThreeRenderPort } from '../engine/three/ThreeRenderPort';
import { AssetKit } from './AssetKit';
import { buildCityLayout } from './layout/buildCityLayout';
import { renderLayout } from './layout/LayoutRenderer';
import { setSharedRender } from './RenderHub';

export type MissionId = 'frenzy' | 'getaway' | 'drift';
export type District = 'downtown' | 'warrens' | 'heights' | 'docks' | 'beach';

export const DISTRICT_NAMES: Record<District, string> = {
  downtown: 'Deco Downtown',
  warrens: 'The Neon Warrens',
  heights: 'Palm Heights',
  docks: 'Rustwater Docks',
  beach: 'Sunset Beach',
};

export interface BuildingRec {
  group: THREE.Object3D;
  /** Legacy path (GLB storefronts): per-building materials whose opacity is driven directly. */
  mats: THREE.Material[];
  /** Merged shell meshes: faded by swapping to a lazily built transparent twin and back. */
  meshes?: THREE.Mesh[];
  solids?: THREE.Material[];
  ghosts?: THREE.Material[] | null;
  ghosted?: boolean;
  /** Window-frame instances belonging to this building (hidden while it is faded). */
  frames?: FrameRange | null;
  framesHidden?: boolean;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  opacity: number;
}

export interface FadeCard {
  sprite: THREE.Sprite;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  opacity: number;
}

export interface CarSpawn {
  x: number;
  z: number;
  heading: number;
}

/** Named places the gameplay layer hangs services on (shops, safehouse, vet). */
export interface Landmark {
  id: 'safehouse' | 'armory' | 'vet' | 'garage';
  label: string;
  pos: THREE.Vector3;
}

const SUN_OFFSET = new THREE.Vector3(46, 40, 30);
const WINDOW_CELL = 12;

export { districtOf } from './districts';
import { districtOf } from './districts';

/** Everything static or semi-static in Whisker City, plus helpers the gameplay layer needs. */
export class World {
  readonly collision = new CollisionSystem(10);
  readonly roads = new RoadGraph();
  readonly buildings: BuildingRec[] = [];
  readonly fishSpots: THREE.Vector3[] = [];
  readonly carSpawns: CarSpawn[] = [];
  readonly cards: FadeCard[] = [];
  readonly landmarks: Landmark[] = [];
  /** Steam grates in the Warrens: the ambience layer puffs particles from these. */
  readonly steamVents: THREE.Vector3[] = [];
  /** Parking bays notched into the sidewalks (world rects), for debugging and gameplay hooks. */
  readonly kerbBays: { x0: number; x1: number; z0: number; z1: number }[] = [];
  /** Materials whose glow follows the day/night cycle. */
  readonly windowMats: THREE.MeshToonMaterial[] = [];
  readonly neonMats: THREE.MeshBasicMaterial[] = [];
  readonly palms = new PalmTrees();
  readonly vegetation = new VegetationSystem();
  readonly furniture = new StreetFurniture();
  readonly playerSpawn = new THREE.Vector3(tileCenterX(5) - 7, 0, tileCenterZ(6) + 5);
  readonly rings = {} as Record<MissionId, RingMarker>;
  readonly boulevardZ = tileCenterZ(GRID - 1);
  /** Per-district window-frame instances (built by CityBuilder). */
  frames: WindowFrames | null = null;
  readonly grass = new GrassField();
  /** Asset placement helper (manifest GLBs through the RenderPort); null in unit tests. */
  kit: AssetKit | null = null;
  /** Ground height of the raised sidewalks (0.15) or 0: for gameplay code that spawns things at y = 0. */
  groundAtXZ: (x: number, z: number) => number = () => 0;
  props!: PropField;
  pickups!: PickupField;
  sun!: THREE.DirectionalLight;
  hemi!: THREE.HemisphereLight;
  ambient!: THREE.AmbientLight;
  ocean!: OceanSystem;
  private cullTimer = 0;
  /** Buildings further than this from the camera are hidden (tier-driven; the haze has swallowed them anyway). */
  private readonly cullDist = Math.min(profileFor(detectTier()).viewDistance, 210);

  constructor(readonly scene: THREE.Scene) {}

  districtAt(x: number, z: number): District {
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF) return 'beach';
    return districtOf(worldToTile(x), worldToTile(z));
  }

  update(dt: number, t: number, focusIn: Vec3, camIn: Vec3, playerPos: Vec3 | null): void {
    const focus = _wfocus.set(focusIn.x, focusIn.y, focusIn.z);
    const camPos = _wcam.set(camIn.x, camIn.y, camIn.z);
    this.sun.position.copy(focus).add(SUN_OFFSET);
    this.sun.target.position.copy(focus);
    this.sun.target.updateMatrixWorld();

    this.props.update(dt, playerPos);
    this.pickups.update(dt, t, playerPos);
    for (const ring of Object.values(this.rings)) ring.update(t);
    this.updateOcclusion(camPos, focus, dt);
    this.palms.update(camPos, focus, dt);
    this.vegetation.update(camPos, focus, dt);
    this.grass.update(t);
    this.kit?.port.update(dt);

    this.cullTimer -= dt;
    if (this.cullTimer <= 0) {
      this.cullTimer = 0.25;
      this.kit?.tick(camPos);
      this.frames?.update(camPos, Math.min(this.cullDist, 150));
      const d2 = this.cullDist * this.cullDist;
      for (const b of this.buildings) {
        const cx = (b.minX + b.maxX) / 2 - camPos.x;
        const cz = (b.minZ + b.maxZ) / 2 - camPos.z;
        b.group.visible = cx * cx + cz * cz < d2;
      }
    }
  }

  private static slabHit(cam: Vec3, target: Vec3, dx: number, dz: number, b: { minX: number; maxX: number; minZ: number; maxZ: number; height: number }, margin: number, roofPad: number): boolean {
    let t0 = 0;
    let t1 = 1;
    const slab = (p: number, d: number, lo: number, hi: number): boolean => {
      if (Math.abs(d) < 1e-6) return p >= lo && p <= hi;
      let a = (lo - p) / d;
      let c = (hi - p) / d;
      if (a > c) [a, c] = [c, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, c);
      return t0 <= t1;
    };
    if (!(slab(cam.x, dx, b.minX - margin, b.maxX + margin) && slab(cam.z, dz, b.minZ - margin, b.maxZ + margin))) return false;
    const tm = (t0 + t1) / 2;
    return cam.y + (target.y + 1 - cam.y) * tm < b.height + roofPad;
  }

  /** Fade buildings that stand between the camera and the cat so Tim Tim is never hidden. */
  private updateOcclusion(cam: Vec3, target: Vec3, dt: number): void {
    const dx = target.x - cam.x;
    const dz = target.z - cam.z;
    for (const card of this.cards) {
      const goal = World.slabHit(cam, target, dx, dz, card, 0.6, 1) ? 0.18 : 1;
      if (Math.abs(card.opacity - goal) < 0.002) continue;
      card.opacity += (goal - card.opacity) * Math.min(1, dt * 9);
      const m = card.sprite.material;
      const solid = card.opacity > 0.985;
      m.opacity = solid ? 1 : card.opacity;
      m.transparent = !solid;
      m.alphaTest = solid ? 0.4 : 0.02;
      m.depthWrite = solid;
      m.needsUpdate = true;
    }
    const reach = Math.hypot(dx, dz) + 4;
    for (const b of this.buildings) {
      let hit = false;
      if (b.height > 4.5 && b.group.visible) {
        // cheap reject: only buildings near the camera->target segment can block it
        const cx = (b.minX + b.maxX) / 2;
        const cz = (b.minZ + b.maxZ) / 2;
        if (Math.hypot(cx - cam.x, cz - cam.z) < reach + 12) hit = World.slabHit(cam, target, dx, dz, b, 1.2, 1.5);
      }
      const goal = hit ? 0.2 : 1;
      if (b.meshes) {
        if (Math.abs(b.opacity - goal) >= 0.002) b.opacity += (goal - b.opacity) * Math.min(1, dt * 8);
        else if (!b.ghosted) continue;
        const solid = b.opacity > 0.985;
        if (!solid && !b.ghosted) World.swapToGhost(b);
        else if (solid && b.ghosted) World.swapToSolid(b);
        if (b.ghosted && b.ghosts && b.solids) {
          for (let i = 0; i < b.ghosts.length; i++) {
            const g = b.ghosts[i] as THREE.Material & { emissiveIntensity?: number };
            const src = b.solids[i] as THREE.Material & { emissiveIntensity?: number };
            g.opacity = b.opacity;
            g.depthWrite = b.opacity > 0.5;
            if (src.emissiveIntensity !== undefined) g.emissiveIntensity = src.emissiveIntensity; // follow the day/night glow
          }
        }
        if (b.frames && this.frames) {
          const hide = b.opacity < 0.75;
          if (hide !== !!b.framesHidden) {
            b.framesHidden = hide;
            this.frames.setHidden(b.frames, hide);
          }
        }
        continue;
      }
      if (Math.abs(b.opacity - goal) < 0.002) continue;
      b.opacity += (goal - b.opacity) * Math.min(1, dt * 8);
      const solid = b.opacity > 0.985;
      for (const m of b.mats) {
        m.opacity = solid ? 1 : b.opacity;
        m.transparent = !solid;
        m.depthWrite = solid || b.opacity > 0.5;
      }
    }
  }

  private static swapToGhost(b: BuildingRec): void {
    const meshes = b.meshes as THREE.Mesh[];
    if (!b.ghosts) {
      b.solids = meshes.map((m) => m.material as THREE.Material);
      b.ghosts = b.solids.map((m) => {
        const g = m.clone();
        g.transparent = true;
        return g;
      });
    }
    meshes.forEach((m, i) => (m.material = (b.ghosts as THREE.Material[])[i] as THREE.Material));
    b.ghosted = true;
  }

  private static swapToSolid(b: BuildingRec): void {
    (b.meshes as THREE.Mesh[]).forEach((m, i) => (m.material = (b.solids as THREE.Material[])[i] as THREE.Material));
    b.ghosted = false;
  }
}

// ------------------------------------------------------------------------------ geometry kit
/**
 * Shared render kit. Every building shell is flattened into at most three meshes (windowed facade,
 * plain vertex-coloured trim/roof/details, unlit glow) using these few shared materials, so the
 * draw-call count is ~3 per building however much relief it carries.
 */
interface Kit {
  facade: [THREE.MeshToonMaterial, THREE.MeshToonMaterial];
  plain: THREE.MeshToonMaterial;
  corr: THREE.MeshToonMaterial;
  corrMap: THREE.Texture | null;
  windows: WindowFrames | null;
  /** [u0, v0, u1, v1] of each sign in the atlas, keyed `${text}|${color}`. */
  signRects: Map<string, [number, number, number, number]>;
}
/** UV of a blank (plain white, non-emissive) texel in the window / corrugated textures: lets trim and roofs share the wall material. */
const BLANK_UV: Record<'f' | 'corr', [number, number]> = { f: [4 / 256, 1 - 4 / 256], corr: [6.5 / 64, 0.5] };
let KIT: Kit;


/** Collects geometry while one structure is built, then merges it into one mesh per render class. */
class Bucket {
  private readonly parts = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();

  add(mat: THREE.Material, geo: THREE.BufferGeometry): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((g.getAttribute('position').count) * 2), 2));
    const ud = mat.userData as { facade?: { warren: boolean; color: THREE.Color } };
    let key: string;
    let target: THREE.Material = mat;
    let color: THREE.Color | null = null;
    const toon = mat as THREE.MeshToonMaterial;
    if (ud.facade) {
      key = ud.facade.warren ? 'f1' : 'f0';
      target = KIT.facade[ud.facade.warren ? 1 : 0];
      color = ud.facade.color;
    } else if (toon.isMeshToonMaterial && !toon.map) {
      key = 'plain';
      target = KIT.plain;
      color = toon.color;
    } else if (toon.isMeshToonMaterial && toon.map && toon.map === KIT.corrMap) {
      key = 'corr';
      target = KIT.corr;
      color = toon.color;
    } else key = mat.uuid;
    if (color) {
      const n = g.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        col[i * 3] = color.r;
        col[i * 3 + 1] = color.g;
        col[i * 3 + 2] = color.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    let entry = this.parts.get(key);
    if (!entry) {
      entry = { mat: target, geos: [] };
      this.parts.set(key, entry);
    }
    entry.geos.push(g);
  }

  /** Axis-aligned box centred at (x, y0 + h/2, z). */
  box(mat: THREE.Material, w: number, h: number, d: number, x: number, y0: number, z: number, rotY = 0, pitch = 0, roll = 0): void {
    const g = new THREE.BoxGeometry(w, h, d);
    if (pitch) g.rotateX(pitch);
    if (roll) g.rotateZ(roll);
    if (rotY) g.rotateY(rotY);
    g.translate(x, y0 + h / 2, z);
    this.add(mat, g);
  }

  cyl(mat: THREE.Material, rt: number, rb: number, h: number, x: number, y0: number, z: number, seg = 10): void {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    g.translate(x, y0 + h / 2, z);
    this.add(mat, g);
  }

  /** Four walls carrying a window texture at a fixed world scale, plus a roof cap. Registers real window frames. */
  facade(side: THREE.Material, cap: THREE.Material, w: number, h: number, d: number, x: number, y0: number, z: number, cell = WINDOW_CELL): void {
    const frames = side.userData.facade ? KIT.windows : null;
    const wall = (width: number, rotY: number, ox: number, oz: number): void => {
      const g = new THREE.PlaneGeometry(width, h);
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * width) / cell, (uv.getY(i) * h) / cell);
      g.rotateY(rotY);
      g.translate(x + ox, y0 + h / 2, z + oz);
      this.add(side, g);
      frames?.wall(x + ox, z + oz, y0, width, h, rotY, cell);
    };
    wall(w, 0, 0, d / 2);
    wall(w, Math.PI, 0, -d / 2);
    wall(d, Math.PI / 2, w / 2, 0);
    wall(d, -Math.PI / 2, -w / 2, 0);
    const top = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
    top.translate(x, y0 + h, z);
    this.add(cap, top);
  }

  flush(parent: THREE.Object3D, castShadow = true): void {
    // trim, roofs and details ride along in the wall mesh (blank texel + vertex colour): one mesh per building
    const plain = this.parts.get('plain');
    const host = this.parts.get('f0') ?? this.parts.get('f1') ?? this.parts.get('corr');
    if (plain && host) {
      const spot = host.mat === KIT.corr ? BLANK_UV.corr : BLANK_UV.f;
      for (const g of plain.geos) {
        const uv = g.getAttribute('uv') as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, spot[0], spot[1]);
        host.geos.push(g);
      }
      this.parts.delete('plain');
    }
    for (const { mat, geos } of this.parts.values()) {
      const g = mergeGeometries(geos, false);
      if (!g) continue;
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = castShadow && !(mat as THREE.MeshBasicMaterial).isMeshBasicMaterial;
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
    this.parts.clear();
  }
}

/** Cheap instancing helper for repeated boxes (containers, pallets, puddles, bulbs...). */
class InstanceSet {
  readonly matrices: THREE.Matrix4[] = [];
  readonly colors: THREE.Color[] = [];

  push(x: number, y: number, z: number, sx: number, sy: number, sz: number, rotY = 0, color?: number): void {
    this.matrices.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(_up, rotY), new THREE.Vector3(sx, sy, sz)));
    this.colors.push(new THREE.Color(color ?? 0xffffff));
  }

  build(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material, shadows = true): THREE.InstancedMesh | null {
    if (!this.matrices.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, this.matrices.length);
    this.matrices.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, this.colors[i] as THREE.Color);
    });
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    scene.add(mesh);
    return mesh;
  }
}

const _up = new THREE.Vector3(0, 1, 0);
const _wfocus = new THREE.Vector3();
const _wcam = new THREE.Vector3();

const WARREN_SIGNS = ['NOODLES', 'PURR BAR', 'FISH 24H', 'ARCADE', 'CATNIP', 'TUNA TACO', 'LAUNDRY', 'MEOW MART', 'KARAOKE', 'BOT REPAIR', 'HOTEL', 'TEA HOUSE', 'DUMPLING', 'NIGHT MKT'];
const NEON_COLORS = ['#ff4fd8', '#3de8ff', '#ffcf4a', '#7dff6a', '#ff6a4f', '#b48cff'];

// ================================================================================ builder
export class CityBuilder {
  private readonly rng = mulberry32(0xc47c17);
  private gradient!: THREE.DataTexture;
  private windowMap!: THREE.CanvasTexture;
  private windowGlow!: THREE.CanvasTexture;
  private warrenMap!: THREE.CanvasTexture;
  private warrenGlow!: THREE.CanvasTexture;
  private corrugated!: THREE.CanvasTexture;
  private readonly shared = new Map<string, THREE.Material>();
  // instanced sets filled while the districts are built
  private readonly containers = new InstanceSet();
  private readonly pallets = new InstanceSet();
  private readonly puddles = new InstanceSet();
  private readonly bulbs = new InstanceSet();
  private readonly cablePts: number[] = [];
  // WP7: depth + instancing
  private readonly rng2 = mulberry32(0x7ee7);
  private readonly density = detailDensity();
  private batches!: Batches;
  private windows!: WindowFrames;
  private sw!: SidewalkResult;
  private vcMat!: THREE.MeshToonMaterial;
  private pierX = 0;
  private readonly toonByColor = new Map<number, THREE.MeshToonMaterial>();
  private readonly facadeTokens = new Map<string, THREE.MeshToonMaterial>();
  private facadesRegistered = false;
  private signAtlas: THREE.Texture | null = null;
  /** `?layout=assets`: lots, props, nature and boats come from the engine-neutral CityLayout instead of the procedural builders. */
  private readonly layoutMode = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('layout') === 'assets';
  private kit: AssetKit | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly assets: ThreeAssets,
    private readonly particles: Particles,
    private readonly physics: Physics,
  ) {}

  build(): World {
    const w = new World(this.scene);
    this.makeSharedTextures();
    this.batches = new Batches(this.gradient);
    this.batches.signMap = this.signAtlas;
    w.neonMats.push(this.batches.neonMaterial);
    this.windows = new WindowFrames(this.density >= 1 ? 20 : this.density >= 0.7 ? 14 : 9);
    KIT.windows = this.windows;
    w.frames = this.windows;
    w.props = new PropField(this.scene, w.collision, this.particles, this.physics, this.gradient);
    w.pickups = new PickupField(this.scene, this.assets, w.collision, this.particles);
    this.setupLighting(w);
    const assetRoot = new THREE.Group();
    assetRoot.name = 'assets';
    this.scene.add(assetRoot);
    const port = new ThreeRenderPort({ parent: assetRoot, toonGradient: this.gradient });
    setSharedRender(port);
    this.kit = w.kit = new AssetKit(port, w.collision, (x, z) => w.groundAtXZ(x, z));
    this.kit.viewRadius = this.density >= 1 ? 115 : this.density >= 0.7 ? 95 : 75;
    w.ocean = new OceanSystem(this.scene, ISLAND_HALF);

    // solid structures first, so every later scatter pass can test against their colliders
    this.buildRoads(w);
    this.buildGround();
    this.buildStorefronts(w);
    this.buildBlocks(w);
    this.buildCoast(w);
    this.buildBoundaries(w);
    this.buildLandmarks(w);
    this.buildStreetFurniture(w);
    this.buildStreetDressing(w);
    this.buildBoulevardPalms(w);
    this.buildCoastDetail(w);
    this.scatterObjects(w);
    this.buildRings(w);
    this.buildSpawns(w);

    // batched geometry last
    this.flushInstances(w);
    w.palms.build(this.scene, this.gradient, this.assets.models.palm);
    w.vegetation.build(this.scene, this.gradient);
    for (const t of w.vegetation.trunkColliders) {
      w.collision.add({ x: t.x - t.r, y: 0, z: t.z - t.r }, { x: t.x + t.r, y: 4, z: t.z + t.r }, 'palm', { blocksSight: false });
    }
    return w;
  }

  // ----------------------------------------------------------------------------- textures
  private makeSharedTextures(): void {
    this.gradient = new THREE.DataTexture(new Uint8Array([70, 150, 255]), 3, 1, THREE.RedFormat);
    this.gradient.minFilter = this.gradient.magFilter = THREE.NearestFilter;
    this.gradient.needsUpdate = true;

    const windows = (seed: number, glass: string, litChance: number, grime: boolean): [THREE.CanvasTexture, THREE.CanvasTexture] => {
      const [wc, wg] = makeCanvas(256, 256);
      const [gc, gg] = makeCanvas(256, 256);
      wg.fillStyle = '#ffffff';
      wg.fillRect(0, 0, 256, 256);
      gg.fillStyle = '#000';
      gg.fillRect(0, 0, 256, 256);
      const r = mulberry32(seed);
      for (let cy = 0; cy < 4; cy++) {
        for (let cx = 0; cx < 4; cx++) {
          const x = cx * 64 + 14;
          const y = cy * 64 + 12;
          wg.fillStyle = glass;
          wg.fillRect(x, y, 36, 40);
          wg.fillStyle = 'rgba(255,255,255,0.25)';
          wg.fillRect(x + 3, y + 3, 7, 34);
          wg.fillStyle = grime ? '#8d8a86' : '#c9c0b8';
          wg.fillRect(x - 3, y + 40, 42, 4);
          if (r() < litChance) {
            gg.fillStyle = ['#ffcf80', '#ffb0a0', '#9fe8ff', '#ff9ee8'][Math.floor(r() * (grime ? 4 : 2))] as string;
            gg.fillRect(x + 1, y + 1, 34, 38);
          }
        }
      }
      if (grime) {
        for (let i = 0; i < 70; i++) {
          wg.fillStyle = `rgba(40,30,30,${0.04 + r() * 0.08})`;
          wg.fillRect(r() * 256, r() * 256, 3 + r() * 18, 10 + r() * 60);
        }
      }
      // reserved blank texel block (trim/roof geometry samples it; keep it free of grime)
      wg.fillStyle = '#ffffff';
      wg.fillRect(0, 0, 9, 9);
      gg.fillStyle = '#000';
      gg.fillRect(0, 0, 9, 9);
      const a = new THREE.CanvasTexture(wc);
      const b = new THREE.CanvasTexture(gc);
      for (const t of [a, b]) {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
      }
      return [a, b];
    };
    [this.windowMap, this.windowGlow] = windows(77, '#2f4263', 0.4, false);
    [this.warrenMap, this.warrenGlow] = windows(91, '#1d2436', 0.62, true);

    const [cc, cg] = makeCanvas(64, 64);
    cg.fillStyle = '#ffffff';
    cg.fillRect(0, 0, 64, 64);
    for (let x = 0; x < 64; x += 8) {
      cg.fillStyle = 'rgba(0,0,0,0.18)';
      cg.fillRect(x, 0, 3, 64);
      cg.fillStyle = 'rgba(255,255,255,0.4)';
      cg.fillRect(x + 4, 0, 1, 64);
    }
    this.corrugated = new THREE.CanvasTexture(cc);
    this.corrugated.wrapS = this.corrugated.wrapT = THREE.RepeatWrapping;
    this.corrugated.colorSpace = THREE.SRGBColorSpace;

    const facade = (map: THREE.Texture, glow: THREE.Texture): THREE.MeshToonMaterial =>
      new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, map, emissive: 0xffffff, emissiveMap: glow, emissiveIntensity: 0.5, gradientMap: this.gradient });
    KIT = {
      facade: [facade(this.windowMap, this.windowGlow), facade(this.warrenMap, this.warrenGlow)],
      plain: new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: this.gradient }),
      corr: new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, map: this.corrugated, gradientMap: this.gradient }),
      corrMap: this.corrugated,
      windows: null,
      signRects: new Map(),
    };
    this.signAtlas = this.makeSignAtlas();
    this.vcMat = new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: this.gradient });
  }

  /** Colour token: Bucket flattens it into the shared vertex-coloured plain material. */
  private toon(color: number): THREE.MeshToonMaterial {
    let m = this.toonByColor.get(color);
    if (!m) {
      m = new THREE.MeshToonMaterial({ color, gradientMap: this.gradient });
      this.toonByColor.set(color, m);
    }
    return m;
  }

  /** Shared (never faded) material by key. */
  private sharedToon(key: string, color: number, extra: THREE.MeshToonMaterialParameters = {}): THREE.Material {
    let m = this.shared.get(key);
    if (!m) {
      m = new THREE.MeshToonMaterial({ color, gradientMap: this.gradient, ...extra });
      this.shared.set(key, m);
    }
    return m;
  }

  /** Facade token (never rendered itself): Bucket maps it to the shared per-district window material + vertex colour. */
  private windowMat(w: World, color: number, warren: boolean): THREE.MeshToonMaterial {
    if (!this.facadesRegistered) {
      this.facadesRegistered = true;
      w.windowMats.push(KIT.facade[0], KIT.facade[1]);
    }
    const key = `${color}|${warren ? 1 : 0}`;
    let m = this.facadeTokens.get(key);
    if (!m) {
      m = new THREE.MeshToonMaterial({ color });
      m.userData.facade = { warren, color: new THREE.Color(color) };
      this.facadeTokens.set(key, m);
    }
    return m;
  }

  /** Neon bar: an unlit instanced box in the district's neon batch. */
  private neonBar(color: string, w: number, h: number, d: number, x: number, y0: number, z: number, yaw = 0): void {
    this.batches.neon(this.chunkAt(x, z), x, y0, z, w, h, d, new THREE.Color(color).getHex(), yaw);
  }

  /** Blade sign plane from the sign atlas (instanced). */
  private signAt(text: string, color: string, x: number, y: number, z: number, yaw: number): void {
    const rect = KIT.signRects.get(`${text}|${color}`);
    if (rect) this.batches.sign(this.chunkAt(x, z), x, y, z, yaw, rect);
  }

  private chunkAt(x: number, z: number): string {
    return Math.max(Math.abs(x), Math.abs(z)) > HALF ? 'beach' : districtOf(worldToTile(x), worldToTile(z));
  }

  /** One atlas holds every sign (14 texts x 6 neon colours) plus a blank cell, so signs and neon bars share one material. */
  private makeSignAtlas(): THREE.CanvasTexture {
    const cols = 12;
    const rows = 8;
    const cw = 96;
    const ch = 256;
    const [c, g] = makeCanvas(cols * cw, rows * ch);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, cols * cw, rows * ch);
    let idx = 0;
    const rects = KIT.signRects;
    const put = (text: string, color: string): void => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      idx++;
      const ox = col * cw;
      const oy = row * ch;
      g.save();
      g.beginPath();
      g.rect(ox, oy, cw, ch);
      g.clip();
      g.fillStyle = '#120a1e';
      g.fillRect(ox, oy, cw, ch);
      g.strokeStyle = color;
      g.lineWidth = 6;
      g.shadowColor = color;
      g.shadowBlur = 10;
      g.strokeRect(ox + 8, oy + 8, cw - 16, ch - 16);
      g.shadowBlur = 0;
      g.fillStyle = '#ffffff';
      g.font = '900 34px "Trebuchet MS", system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const letters = text.replace(/ /g, '').slice(0, 6).split('');
      letters.forEach((chr, i) => g.fillText(chr, ox + 48, oy + 36 + i * (190 / Math.max(1, letters.length - 1 || 1))));
      g.restore();
      const pad = 1.5;
      rects.set(`${text}|${color}`, [(ox + pad) / (cols * cw), 1 - (oy + ch - pad) / (rows * ch), (ox + cw - pad) / (cols * cw), 1 - (oy + pad) / (rows * ch)]);
    };
    for (const text of WARREN_SIGNS) for (const color of NEON_COLORS) put(text, color);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    return tex;
  }

  // ------------------------------------------------------------------------------ lighting
  private setupLighting(w: World): void {
    const [c, g] = makeCanvas(4, 512);
    const grad = g.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#2c1d5c');
    grad.addColorStop(0.45, '#c2467f');
    grad.addColorStop(0.78, '#ff8e6e');
    grad.addColorStop(1, '#ffc27a');
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 512);
    const sky = new THREE.CanvasTexture(c);
    sky.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = sky;
    this.scene.fog = new THREE.FogExp2(0xf08f7c, 0.0046);

    const sun = new THREE.DirectionalLight(PALETTE.sun, 2.7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const cam = sun.shadow.camera;
    cam.left = -48;
    cam.right = 48;
    cam.top = 48;
    cam.bottom = -48;
    cam.near = 1;
    cam.far = 190;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.05;
    sun.shadow.radius = 3;
    this.scene.add(sun, sun.target);
    w.sun = sun;
    w.hemi = new THREE.HemisphereLight(PALETTE.sky, PALETTE.ground, 1.05);
    w.ambient = new THREE.AmbientLight(0xcfd6ff, 0.75);
    this.scene.add(w.hemi, w.ambient);
  }

  // --------------------------------------------------------------------------------- roads
  private buildRoads(w: World): void {
    const texFor: Record<TileType, TexKey> = { straight: 'roadStraight', corner: 'roadCorner', tjunction: 'roadTJunction', intersection: 'roadIntersection' };
    const geo = new THREE.PlaneGeometry(TILE, TILE).rotateX(-Math.PI / 2); // texture top = north (-Z)
    const groups = new Map<TileType, RoadTile[]>();
    for (const t of w.roads.tiles) {
      if (!groups.has(t.type)) groups.set(t.type, []);
      groups.get(t.type)?.push(t);
    }
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    for (const [type, tiles] of groups) {
      const tex = this.assets.tex[texFor[type]];
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }), tiles.length);
      tiles.forEach((t, i) => {
        // rotation counts quarter-turns clockwise seen from above; +Y rotation is anticlockwise
        q.setFromAxisAngle(_up, (-t.rotation * Math.PI) / 2);
        m4.compose(new THREE.Vector3(tileCenterX(t.c), 0, tileCenterZ(t.r)), q, one);
        mesh.setMatrixAt(i, m4);
      });
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
    // raised sidewalks over the painted ones (kerbs, parking bays), then the colliders they bring
    this.sw = buildSidewalks(this.scene, w.roads, w.collision, this.gradient, (x, z) => this.protectedPts(w).some((p) => Math.hypot(p.x - x, p.z - z) < 7));
    w.groundAtXZ = (x, z) => (this.sw.onSlab(x, z) ? KERB_H : 0);
    for (const bay of this.sw.bays) w.kerbBays.push({ x0: bay.x0, x1: bay.x1, z0: bay.z0, z1: bay.z1 });
  }

  /** Spawn point, service landmarks and mission rings: nothing parks or grows here. */
  private protectedPts(w: World): { x: number; z: number }[] {
    const sp = (c: number, r: number, dx: number, side: number): { x: number; z: number } => ({ x: tileCenterX(c) + dx, z: tileCenterZ(r) + side * SIDEWALK_OFFSET });
    return [
      w.playerSpawn,
      sp(4, 6, 2, 1),
      sp(14, 6, 0, -1),
      sp(8, 9, -2, -1),
      sp(4, 15, 0, 1),
      { x: tileCenterX(5) + 4, z: tileCenterZ(6) + SIDEWALK_OFFSET },
      { x: tileCenterX(7), z: tileCenterZ(6) - SIDEWALK_OFFSET },
      { x: tileCenterX(1), z: w.boulevardZ + SIDEWALK_OFFSET },
    ];
  }

  /** One instanced ground draw call per district surface (paving, wet alley tarmac, lawns, concrete). */
  private buildGround(): void {
    const surface = (draw: (g: CanvasRenderingContext2D) => void, repeat: number): THREE.CanvasTexture => {
      const [c, g] = makeCanvas(128, 128);
      draw(g);
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      t.repeat.set(repeat, repeat);
      return t;
    };
    const paving = surface((g) => {
      g.fillStyle = '#b9b2a6';
      g.fillRect(0, 0, 128, 128);
      g.strokeStyle = 'rgba(80,70,60,0.28)';
      g.lineWidth = 2;
      g.strokeRect(1, 1, 126, 126);
      g.beginPath();
      g.moveTo(64, 0);
      g.lineTo(64, 128);
      g.moveTo(0, 64);
      g.lineTo(128, 64);
      g.stroke();
    }, 3);
    const tarmac = surface((g) => {
      g.fillStyle = '#3a3a46';
      g.fillRect(0, 0, 128, 128);
      const r = mulberry32(3);
      for (let i = 0; i < 120; i++) {
        g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.03 + r() * 0.05})`;
        g.fillRect(r() * 128, r() * 128, 2 + r() * 8, 2 + r() * 8);
      }
    }, 4);
    const lawn = surface((g) => {
      g.fillStyle = '#6fbf73';
      g.fillRect(0, 0, 128, 128);
      const r = mulberry32(4);
      for (let i = 0; i < 160; i++) {
        g.fillStyle = `rgba(${r() < 0.5 ? '40,120,50' : '150,220,120'},0.35)`;
        g.fillRect(r() * 128, r() * 128, 2, 5);
      }
    }, 4);
    const concrete = surface((g) => {
      g.fillStyle = '#9a9790';
      g.fillRect(0, 0, 128, 128);
      g.strokeStyle = 'rgba(40,40,40,0.25)';
      g.lineWidth = 2;
      g.strokeRect(0, 0, 128, 128);
      g.fillStyle = 'rgba(80,60,40,0.12)';
      g.fillRect(20, 30, 50, 30);
    }, 2);
    const sets: Record<Exclude<District, 'beach'>, { tex: THREE.Texture; rough: number; metal: number; tiles: THREE.Matrix4[] }> = {
      downtown: { tex: paving, rough: 1, metal: 0, tiles: [] },
      warrens: { tex: tarmac, rough: 0.35, metal: 0.25, tiles: [] },
      heights: { tex: lawn, rough: 1, metal: 0, tiles: [] },
      docks: { tex: concrete, rough: 0.9, metal: 0, tiles: [] },
    };
    for (let r = 0; r < GRID; r++) {
      for (let c = 0; c < GRID; c++) {
        if (isRoadTile(c, r)) continue;
        const d = districtOf(c, r);
        if (d === 'beach') continue;
        sets[d].tiles.push(new THREE.Matrix4().makeTranslation(tileCenterX(c), 0.005, tileCenterZ(r)));
      }
    }
    const geo = new THREE.PlaneGeometry(TILE, TILE).rotateX(-Math.PI / 2);
    for (const s of Object.values(sets)) {
      if (!s.tiles.length) continue;
      const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ map: s.tex, roughness: s.rough, metalness: s.metal }), s.tiles.length);
      s.tiles.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
  }

  // -------------------------------------------------------------------------------- blocks
  private buildBlocks(w: World): void {
    if (this.layoutMode && this.kit) {
      const layout = buildCityLayout(0xc47c17, profileFor(detectTier()).tier);
      renderLayout(layout, this.kit, w.collision);
      for (const f of layout.fishSpots) w.fishSpots.push(new THREE.Vector3(f.x, f.y, f.z));
      return;
    }
    const reserved = new Set(['5,7', '7,5']); // Fish Diner + Paw Store plazas
    for (let r = 0; r < GRID; r++) {
      for (let c = 0; c < GRID; c++) {
        if (isRoadTile(c, r)) continue;
        const cx = tileCenterX(c);
        const cz = tileCenterZ(r);
        const roll = this.rng();
        if (reserved.has(`${c},${r}`)) {
          this.buildPlaza(w, cx, cz);
          continue;
        }
        switch (districtOf(c, r)) {
          case 'downtown':
            if (roll < 0.16) this.buildTerrace(w, cx, cz, this.rng() < 0.5 ? PALETTE.coral : PALETTE.mint);
            else if (roll < 0.24) this.buildPlaza(w, cx, cz);
            else this.buildArtDeco(w, cx, cz, randomBuilding('artDeco', this.rng));
            break;
          case 'warrens':
            this.buildWarrenBlock(w, cx, cz);
            break;
          case 'heights':
            if (roll < 0.16) this.buildPark(w, cx, cz);
            else this.buildHouseLot(w, cx, cz);
            break;
          case 'docks':
            if (roll < 0.42) this.buildWarehouse(w, cx, cz);
            else this.buildContainerYard(w, cx, cz, c === GRID - 2 || r === GRID - 2);
            break;
          case 'beach':
            break;
        }
      }
    }
  }

  private record(w: World, group: THREE.Object3D, _mats: THREE.Material[], cx: number, cz: number, hw: number, hd: number, height: number, solidH = height, kind: 'building' | 'kiosk' = 'building'): void {
    this.scene.add(group);
    w.collision.add({ x: cx - hw, y: 0, z: cz - hd }, { x: cx + hw, y: solidH, z: cz + hd }, kind, kind === 'kiosk' ? { blocksSight: false } : {});
    const meshes: THREE.Mesh[] = [];
    group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    w.buildings.push({ group, mats: [], meshes, ghosts: null, ghosted: false, frames: this.windows.end(), framesHidden: false, minX: cx - hw, maxX: cx + hw, minZ: cz - hd, maxZ: cz + hd, height, opacity: 1 });
  }

  // ---------------------------------------------------------------- facade relief helpers
  private wallsOf(cx: number, cz: number, hw: number, hd: number): { th: number; wx: number; wz: number; width: number }[] {
    return [
      { th: 0, wx: cx, wz: cz + hd, width: hw * 2 },
      { th: Math.PI, wx: cx, wz: cz - hd, width: hw * 2 },
      { th: Math.PI / 2, wx: cx + hw, wz: cz, width: hd * 2 },
      { th: -Math.PI / 2, wx: cx - hw, wz: cz, width: hd * 2 },
    ];
  }

  /** Axis-aligned box in a wall's local frame (lx along the wall, ln out of it); `bw` runs along the wall. */
  private wallBox(b: Bucket, mat: THREE.Material, wall: { th: number; wx: number; wz: number }, bw: number, bh: number, bd: number, lx: number, ln: number, y0: number, pitch = 0): void {
    const x = wall.wx + lx * Math.cos(wall.th) + ln * Math.sin(wall.th);
    const z = wall.wz - lx * Math.sin(wall.th) + ln * Math.cos(wall.th);
    const alongX = Math.abs(Math.sin(wall.th)) < 0.5;
    // positive `pitch` tips the outer edge down, whichever way the wall faces
    if (alongX) b.box(mat, bw, bh, bd, x, y0, z, 0, wall.th === 0 ? pitch : -pitch);
    else b.box(mat, bd, bh, bw, x, y0, z, 0, 0, wall.th > 0 ? -pitch : pitch);
  }

  /** Floor ledges: a slim band round the building every second floor. */
  private ledges(b: Bucket, trim: THREE.Material, walls: { th: number; wx: number; wz: number; width: number }[], y0: number, h: number, cell: number): void {
    const step = cell * 0.5;
    for (const wall of walls) {
      for (let y = y0 + step; y < y0 + h - 0.6; y += step) this.wallBox(b, trim, wall, wall.width + 0.3, 0.14, 0.3, 0, 0.12, y - 0.07);
    }
  }

  /** A balcony under the window at lateral position lx, bottom of slab at y. */
  private balcony(b: Bucket, wall: { th: number; wx: number; wz: number }, lx: number, y: number, slab: THREE.Material, rail: THREE.Material, w = 2.0, dep = 0.95): void {
    this.wallBox(b, slab, wall, w, 0.14, dep, lx, dep / 2, y);
    this.wallBox(b, rail, wall, w, 0.06, 0.06, lx, dep - 0.04, y + 1.12);
    this.wallBox(b, rail, wall, w, 0.05, 0.05, lx, dep - 0.04, y + 0.62);
    for (let i = 0; i <= 5; i++) this.wallBox(b, rail, wall, 0.05, 1.0, 0.05, lx - w / 2 + 0.03 + (i * (w - 0.06)) / 5, dep - 0.04, y + 0.14);
    for (const sx of [-1, 1]) {
      this.wallBox(b, rail, wall, 0.05, 0.06, dep - 0.08, lx + sx * (w / 2 - 0.03), dep / 2, y + 1.12);
      this.wallBox(b, rail, wall, 0.05, 1.0, 0.05, lx + sx * (w / 2 - 0.03), 0.06, y + 0.14);
    }
  }

  /** Balconies on random window cells of one wall (lateral/vertical positions follow the window grid). */
  private balconies(b: Bucket, wall: { th: number; wx: number; wz: number; width: number }, y0: number, h: number, cell: number, count: number, slab: THREE.Material, rail: THREE.Material, minFloor = 1): void {
    const cols = Math.floor((wall.width - 0.5) / (cell * 0.25));
    const rows = Math.floor((h - 1) / (cell * 0.25));
    const taken = new Set<string>();
    for (let i = 0; i < count; i++) {
      const col = Math.floor(this.rng2() * cols);
      const row = minFloor + Math.floor(this.rng2() * Math.max(1, Math.min(rows - minFloor, 6)));
      if (row >= rows || taken.has(`${col}|${row}`)) continue;
      taken.add(`${col}|${row}`);
      const lx = -wall.width / 2 + cell * (0.125 + 0.25 * col);
      const v = cell * (0.125 + 0.25 * row);
      const s = cell / 12;
      if (lx - 1 < -wall.width / 2 + 0.2 || lx + 1 > wall.width / 2 - 0.2) continue;
      this.balcony(b, wall, lx, y0 + v - 0.9375 * s - 0.32, slab, rail, 2.0 * s + 0.2, 0.95 * Math.max(0.8, s));
    }
  }

  /** Directions (as wall indexes into wallsOf) whose neighbouring tile is a road, nearest the player-facing streets first. */
  private roadFacing(cx: number, cz: number): number[] {
    const c = worldToTile(cx);
    const r = worldToTile(cz);
    const out: number[] = [];
    if (isRoadTile(c, r + 1)) out.push(0);
    if (isRoadTile(c, r - 1)) out.push(1);
    if (isRoadTile(c + 1, r)) out.push(2);
    if (isRoadTile(c - 1, r)) out.push(3);
    return out;
  }

  /** Door with pilasters, canopy and two steps on a wall; steps get colliders so the cat can climb them. */
  private entrance(w: World, b: Bucket, wall: { th: number; wx: number; wz: number; width: number }, canopyColor: number, doorW = 1.8): void {
    const frame = this.toon(0xf4ead6);
    const door = this.toon(0x1d1b26);
    this.windows.exclude(wall.wx, wall.wz, 2.1, 4.6);
    this.wallBox(b, door, wall, doorW, 2.7, 0.14, 0, 0.07, 0);
    for (const sx of [-1, 1]) this.wallBox(b, frame, wall, 0.32, 3.2, 0.34, sx * (doorW / 2 + 0.2), 0.17, 0);
    this.wallBox(b, frame, wall, doorW + 1.0, 0.3, 0.34, 0, 0.17, 2.9);
    this.wallBox(b, this.toon(canopyColor), wall, doorW + 1.5, 0.16, 1.15, 0, 0.62, 3.2, 0.12);
    this.wallBox(b, this.toon(0xd8d0bf), wall, doorW + 1.5, 0.15, 1.0, 0, 0.5, 0);
    this.wallBox(b, this.toon(0xd8d0bf), wall, doorW + 0.9, 0.3, 0.55, 0, 0.28, 0);
    // colliders (axis-aligned footprints of the two steps)
    const along = Math.abs(Math.sin(wall.th)) < 0.5;
    const sgn = Math.cos(wall.th) + Math.sin(wall.th) > 0 ? 1 : -1;
    const step = (ww: number, dd: number, h: number): void => {
      const cxs = along ? wall.wx : wall.wx + sgn * dd / 2;
      const czs = along ? wall.wz + sgn * dd / 2 : wall.wz;
      const hx = along ? ww / 2 : dd / 2;
      const hz = along ? dd / 2 : ww / 2;
      w.collision.add({ x: cxs - hx, y: 0, z: czs - hz }, { x: cxs + hx, y: h, z: czs + hz }, 'furniture', { blocksSight: false });
    };
    step(doorW + 1.5, 1.0, 0.15);
    step(doorW + 0.9, 0.55, 0.3);
  }

  /** Roof parapet ring + rooftop kit: AC units with fans, stair head, water tower, antenna. */
  private rooftop(b: Bucket, cx: number, cz: number, rw: number, rd: number, y: number, parapet: THREE.Material, towerOk: boolean): void {
    const ring = 0.32;
    const ph = 0.75;
    b.box(parapet, rw, ph, ring, cx, y, cz + rd / 2 - ring / 2);
    b.box(parapet, rw, ph, ring, cx, y, cz - rd / 2 + ring / 2);
    b.box(parapet, ring, ph, rd - ring * 2, cx + rw / 2 - ring / 2, y, cz);
    b.box(parapet, ring, ph, rd - ring * 2, cx - rw / 2 + ring / 2, y, cz);
    const grey = this.toon(0x9aa1ab);
    const dark = this.toon(0x2b2e36);
    const rngs = this.rng2;
    for (const [fx, fz] of [[0.28, -0.25], [-0.3, 0.3]] as const) {
      const x = cx + fx * rw;
      const z = cz + fz * rd;
      b.box(grey, 1.4, 0.95, 1.1, x, y, z, 0);
      b.cyl(dark, 0.36, 0.36, 0.08, x - 0.25, y + 0.95, z, 10);
      b.box(dark, 0.3, 0.4, 1.0, x + 0.45, y + 0.2, z);
    }
    b.box(this.toon(0xd9d1c0), 2.2, 2.1, 2.0, cx - 0.3 * rw, y, cz - 0.28 * rd); // stair head
    b.box(dark, 0.9, 1.5, 0.08, cx - 0.3 * rw, y, cz - 0.28 * rd + 1.02);
    if (towerOk && rw > 6 && rd > 6) {
      const tx = cx + 0.25 * rw;
      const tz = cz + 0.26 * rd;
      const wood = this.toon(0x7a5a42);
      for (const [lx, lz] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]] as const) b.box(wood, 0.14, 1.5, 0.14, tx + lx, y, tz + lz);
      b.cyl(wood, 1.05, 1.05, 0.12, tx, y + 1.5, tz, 14);
      b.cyl(this.toon(0x8d6a4c), 1.1, 1.1, 1.7, tx, y + 1.6, tz, 14);
      for (const hy of [1.9, 2.5]) b.cyl(this.toon(0x3b3f48), 1.14, 1.14, 0.07, tx, y + hy, tz, 14);
      b.add(this.toon(0x5a4636), new THREE.ConeGeometry(1.3, 0.8, 14).translate(tx, y + 3.3 + 0.4, tz));
    }
    const ax = cx + (rngs() < 0.5 ? -0.3 : 0.3) * rw;
    const az = cz + 0.3 * rd;
    b.cyl(dark, 0.04, 0.05, 4.2, ax, y, az, 6);
    b.box(dark, 1.2, 0.04, 0.04, ax, y + 3.4, az);
    b.box(dark, 0.8, 0.04, 0.04, ax, y + 2.7, az);
  }

  /** Art-deco tower: podium, windowed shaft, stepped crown, neon bands, ledges, balconies, entrance, parapet, rooftop kit. */
  private buildArtDeco(w: World, cx: number, cz: number, t: BuildingTemplate): void {
    const group = new THREE.Group();
    const b = new Bucket();
    const side = this.windowMat(w, t.color, false);
    const pod = this.windowMat(w, PALETTE.cream, false);
    const roof = this.toon(new THREE.Color(t.color).multiplyScalar(0.7).getHex());
    const trim = this.toon(t.accent);
    const W = t.width;
    const D = t.depth;
    const H = t.height;
    const podH = 4.2;
    const sw = W - 2.2;
    const sd = D - 2.2;
    this.windows.begin(frameChunk(cx, cz), 0xfff3dc);
    const facing = this.roadFacing(cx, cz);
    const podWalls = this.wallsOf(cx, cz, W / 2, D / 2);
    const entWall = facing.length ? (podWalls[facing[Math.floor(this.rng2() * facing.length)] as number] as (typeof podWalls)[number]) : null;
    if (entWall) this.entrance(w, b, entWall, [PALETTE.coral, PALETTE.mint, PALETTE.lavender, 0xffc88a][Math.floor(this.rng2() * 4)] as number);
    b.facade(pod, roof, W, podH, D, cx, 0, cz);
    b.facade(side, roof, sw, H - podH, sd, cx, podH, cz);
    b.box(trim, W + 0.6, 0.4, D + 0.6, cx, podH - 0.2, cz);
    b.box(trim, sw + 0.5, 0.45, sd + 0.5, cx, H - 0.1, cz);
    this.ledges(b, trim, this.wallsOf(cx, cz, sw / 2, sd / 2), podH, H - podH, WINDOW_CELL);
    const shaftWalls = this.wallsOf(cx, cz, sw / 2, sd / 2);
    const slab = this.toon(0xe9dfcb);
    const rail = this.toon(0x2d3039);
    for (const wi of facing.length ? facing : [0]) {
      if (this.rng2() < 0.75) this.balconies(b, shaftWalls[wi] as (typeof shaftWalls)[number], podH, Math.min(H - podH, 26), WINDOW_CELL, 3, slab, rail, 1);
    }
    let top = H;
    let rw = sw;
    let rd = sd;
    if (t.features.includes('stepped')) {
      b.facade(side, roof, sw - 3, 2.6, sd - 3, cx, H, cz);
      b.facade(side, roof, sw - 6, 2.2, sd - 6, cx, H + 2.6, cz);
      top = H + 4.8;
      rw = sw - 6;
      rd = sd - 6;
    }
    if (t.features.includes('spire')) {
      b.box(trim, 0.5, 5.5, 0.5, cx, top, cz);
      top += 5.5;
    }
    if (!t.features.includes('spire')) this.rooftop(b, cx, cz, rw, rd, top, this.toon(new THREE.Color(t.color).multiplyScalar(0.85).getHex()), true);
    if (t.features.includes('neon') || this.rng() < 0.5) {
      const neon = NEON_COLORS[Math.floor(this.rng() * 2)] as string;
      this.neonBar(neon, W + 0.25, 0.24, 0.24, cx, podH + 0.25, cz + D / 2 + 0.1);
      this.neonBar(neon, 0.24, 0.24, D + 0.25, cx + W / 2 + 0.1, podH + 0.25, cz);
    }
    b.flush(group);
    this.record(w, group, [], cx, cz, W / 2, D / 2, H, H + 2);
  }

  /** Low climbable terrace (one jump) with golden fish on the roof. */
  private buildTerrace(w: World, cx: number, cz: number, color: number): void {
    const H = 1.35;
    const W = TILE - 3;
    const group = new THREE.Group();
    const b = new Bucket();
    const side = this.windowMat(w, color, false);
    const roof = this.toon(PALETTE.cream);
    this.windows.begin(frameChunk(cx, cz), 0xfff6e2);
    b.facade(side, roof, W, H, W, cx, 0, cz, 4);
    b.box(this.toon(0xfff6e2), W + 0.4, 0.3, W + 0.4, cx, H - 0.1, cz);
    this.neonBar('#ff4fd8', W, 0.2, 0.2, cx, H + 0.2, cz - W / 2 + 0.3);
    b.flush(group);
    this.record(w, group, [], cx, cz, W / 2, W / 2, H, H, 'kiosk');
    for (const [ox, oz] of [[-4.2, -3.6], [4.4, 3.2], [0.4, 0.8]] as const) w.fishSpots.push(new THREE.Vector3(cx + ox, H, cz + oz));
  }

  private buildPlaza(w: World, cx: number, cz: number): void {
    this.batches.decal(this.chunkAt(cx, cz), cx, 0.01, cz, TILE - 3, 0.03, TILE - 3, 0x6fbf73);
    for (const [ox, oz] of [[-6, 6], [6.5, 5], [-5.5, -6], [6, -6.5]] as const) this.addPalm(w, cx + ox, cz + oz, 6.2 + this.rng());
    for (const [ox, oz] of [[-3, 0], [3, 1], [0, -3.5]] as const) w.vegetation.addBush(cx + ox, cz + oz, 0.6 + this.rng() * 0.4);
    w.furniture.add('bench', cx, cz + 5, Math.PI);
    w.furniture.add('bench', cx, cz - 5, 0);
    for (const [ox, oz] of [[-1.5, 2.5], [2, -1], [-3, -3.5]] as const) w.props.add(this.rng() < 0.6 ? 'crate' : 'can', cx + ox, cz + oz);
    // 3D greenery: flower beds, hedges, grass tufts
    const dc = this.dressCtx(w);
    Dress.addFlowerBed(dc, cx - 7.4, cz, 1.2, 5.2, 0);
    Dress.addFlowerBed(dc, cx + 7.4, cz + 0.5, 1.2, 4.6, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) Dress.addHedge(dc, cx + sx * 4.6, cz + sz * 8.0, 4.2, false);
    this.scatterGrass(w, cx, cz, 7.6, 7.6, 70, 0.03);
  }

  /** Grass tufts scattered over a lot (skips solid ground), density-scaled. */
  private scatterGrass(w: World, cx: number, cz: number, hx: number, hz: number, n: number, y = 0, skip?: (x: number, z: number) => boolean): void {
    const total = Math.round(n * this.density);
    for (let i = 0; i < total; i++) {
      const x = cx + (this.rng2() * 2 - 1) * hx;
      const z = cz + (this.rng2() * 2 - 1) * hz;
      if (w.collision.pointBlocked(x, z, 0.5, 0.1) || (skip && skip(x, z))) continue;
      w.grass.add(w.districtAt(x, z), x, z, 0.8 + this.rng2() * 0.8, this.rng2() * 6.28, this.rng2(), y);
    }
  }

  private dressCtx(w: World): Dress.DressCtx {
    const prot = this.protectedPts(w);
    return {
      b: this.batches,
      kit: this.kit,
      collision: w.collision,
      roads: w.roads,
      rng: this.rng2,
      density: this.density,
      chunk: (x, z) => w.districtAt(x, z),
      protectedSpot: (x, z, r) => prot.some((p) => Math.hypot(p.x - x, p.z - z) < r),
    };
  }

  private coastCtx(w: World): Coast.CoastCtx {
    return {
      b: this.batches,
      grass: w.grass,
      collision: w.collision,
      scene: this.scene,
      vcMat: this.vcMat,
      rng: this.rng2,
      density: this.density,
      free: (x, z, r) => !w.collision.pointBlocked(x, z, r, 0.1) && !w.furniture.near(x, z, r),
    };
  }

  // ------------------------------------------------------------------------ the Neon Warrens
  /**
   * A tile packed with crooked little buildings around a cross of narrow alleys: blade signs, pipes,
   * steam, puddles, string lights, and climb routes (dumpster -> AC unit -> balcony -> roof) that turn
   * the rooftops into a second, cat-only street level with golden fish up top.
   */
  private buildWarrenBlock(w: World, cx: number, cz: number): void {
    const U = 8.8; // usable half-extent of the tile
    const A = 3.0; // alley width
    const longX = this.rng() < 0.3; // merge the two halves along X (no north-south alley)
    const lots: { x0: number; x1: number; z0: number; z1: number }[] = [];
    const zs = [[-U, -A / 2], [A / 2, U]] as const;
    for (const [z0, z1] of zs) {
      if (longX) lots.push({ x0: -U, x1: U, z0, z1 });
      else {
        lots.push({ x0: -U, x1: -A / 2, z0, z1 });
        lots.push({ x0: A / 2, x1: U, z0, z1 });
      }
    }
    const palette = [0x5b5f78, 0x6e5a66, 0x4d6b6a, 0x7a6a58, 0x585070, 0x6a7280, 0x8a5c4a];
    const roofs: { x: number; z: number; h: number; hw: number; hd: number }[] = [];
    for (const lot of lots) {
      const climbable = this.rng() < 0.55;
      const H = climbable ? 5.8 : 8 + Math.floor(this.rng() * 4) * 2;
      const bx = cx + (lot.x0 + lot.x1) / 2;
      const bz = cz + (lot.z0 + lot.z1) / 2;
      const hw = (lot.x1 - lot.x0) / 2;
      const hd = (lot.z1 - lot.z0) / 2;
      const group = new THREE.Group();
      const b = new Bucket();
      const side = this.windowMat(w, palette[Math.floor(this.rng() * palette.length)] as number, true);
      const roof = this.toon(0x3b3d48);
      this.windows.begin(frameChunk(bx, bz), 0x8f94a3);
      b.facade(side, roof, hw * 2, H, hd * 2, bx, 0, bz, 9);
      b.box(this.toon(0x2c2e38), hw * 2 + 0.3, 0.35, hd * 2 + 0.3, bx, H - 0.1, bz); // parapet
      b.box(this.toon(0x23252e), hw * 2 + 0.3, 0.7, 0.28, bx, H, bz + hd - 0.14); // raised parapet walls
      b.box(this.toon(0x23252e), hw * 2 + 0.3, 0.7, 0.28, bx, H, bz - hd + 0.14);
      this.ledges(b, this.toon(0x2c2e38), this.wallsOf(bx, bz, hw, hd), 0, H, 9);
      // the alley-facing wall: z side towards the tile centre
      const faceZ = bz + (bz < cz ? hd : -hd);
      const out = bz < cz ? 1 : -1; // outward normal (into the alley)
      const metal = this.sharedToon('pipe', 0x5d6470);
      // pipes
      for (const px of [bx - hw + 0.6, bx + hw - 0.9]) b.cyl(metal, 0.09, 0.09, H - 0.4, px, 0, faceZ + out * 0.15, 6);
      // awning over a door
      const awnX = bx + (this.rng() - 0.5) * hw;
      const awning = this.sharedToon(`awn${Math.floor(this.rng() * 4)}`, [0xc0392b, 0x16a085, 0x8e44ad, 0xd35400][Math.floor(this.rng() * 4)] as number);
      b.box(awning, 2.4, 0.18, 1.1, awnX, 2.8, faceZ + out * 0.55);
      w.collision.add({ x: awnX - 1.2, y: 2.75, z: Math.min(faceZ, faceZ + out * 1.1) }, { x: awnX + 1.2, y: 2.98, z: Math.max(faceZ, faceZ + out * 1.1) }, 'kiosk', { blocksSight: false });
      b.box(this.sharedToon('door', 0x1b1b22), 1.2, 2.2, 0.08, awnX, 0, faceZ + out * 0.04);
      // rooftop clutter
      b.box(this.sharedToon('ac', 0x9aa1ab), 1.2, 0.9, 1, bx - hw * 0.4, H, bz);
      if (!climbable) b.cyl(this.sharedToon('tank', 0x7a6a5a), 0.9, 0.9, 1.6, bx + hw * 0.4, H, bz);
      b.box(metal, 0.06, 2.6, 0.06, bx + hw * 0.7, H, bz - hd * 0.5); // antenna

      if (!climbable && H > 7) this.balconies(b, { th: out > 0 ? 0 : Math.PI, wx: bx, wz: faceZ, width: hw * 2 }, 0, H, 9, 2, this.toon(0x3d3f4a), this.toon(0x5d6470), 2);
      if (climbable) {
        // climb route along the alley wall: dumpster (1.3) -> AC (2.85) -> balcony (4.3) -> roof (5.8)
        const dir = this.rng() < 0.5 ? 1 : -1;
        const sx = bx - dir * (hw - 1.6);
        const steps = [
          { dx: 0, w: 1.8, d: 1.1, y0: 0, y1: 1.3, mat: this.sharedToon('dumpster', 0x2f6b4f) },
          { dx: dir * 1.5, w: 1.0, d: 1.0, y0: 2.45, y1: 2.85, mat: this.sharedToon('ac', 0x9aa1ab) },
          { dx: dir * 2.9, w: 1.8, d: 1.1, y0: 4.05, y1: 4.3, mat: this.sharedToon('balcony', 0x3d3f4a) },
        ];
        for (const s of steps) {
          const x = sx + s.dx;
          const z0 = faceZ;
          const z1 = faceZ + out * s.d;
          b.box(s.mat, s.w, s.y1 - s.y0, s.d, x, s.y0, (z0 + z1) / 2);
          w.collision.add({ x: x - s.w / 2, y: s.y0, z: Math.min(z0, z1) }, { x: x + s.w / 2, y: s.y1, z: Math.max(z0, z1) }, 'kiosk', { blocksSight: false });
        }
        // balcony railing posts (visual)
        b.box(metal, 1.8, 0.06, 0.06, sx + dir * 2.9, 4.95, faceZ + out * 1.08);
        w.fishSpots.push(new THREE.Vector3(bx + (this.rng() - 0.5) * hw, H, bz));
      }
      // blade sign sticking out into the alley + glowing window band (instanced neon + sign atlas)
      const text = WARREN_SIGNS[Math.floor(this.rng() * WARREN_SIGNS.length)] as string;
      const col = NEON_COLORS[Math.floor(this.rng() * NEON_COLORS.length)] as string;
      this.signAt(text, col, bx + (this.rng() - 0.5) * hw, Math.min(H - 1.6, 4.6), faceZ + out * 0.6, Math.PI / 2);
      this.neonBar(col, hw * 2 - 0.4, 0.12, 0.12, bx, H - 0.6, faceZ + out * 0.08);
      b.flush(group);

      this.record(w, group, [], bx, bz, hw, hd, H, H);
      roofs.push({ x: bx, z: bz, h: H, hw, hd });
    }

    // planks bridging the east-west alley between equal-height roofs
    for (const a of roofs) {
      for (const o of roofs) {
        if (o === a || o.z <= a.z || Math.abs(o.x - a.x) > 0.5 || o.h !== a.h) continue;
        const z0 = a.z + a.hd;
        const z1 = o.z - o.hd;
        const g = new THREE.Group();
        const b = new Bucket();
        b.box(this.sharedToon('plank', 0x8a6a48), 1.1, 0.16, z1 - z0 + 0.8, a.x, a.h - 0.16, (z0 + z1) / 2);
        b.flush(g);
        this.scene.add(g);
        w.collision.add({ x: a.x - 0.55, y: a.h - 0.2, z: z0 - 0.4 }, { x: a.x + 0.55, y: a.h, z: z1 + 0.4 }, 'kiosk', { blocksSight: false });
      }
    }

    // hanging cables with string lights across the alley, puddles, steam grates
    for (let i = 0; i < 2; i++) {
      const x = cx + (this.rng() - 0.5) * 12;
      const y = 4.6 + this.rng() * 1.6;
      const p0 = new THREE.Vector3(x, y, cz - A / 2);
      const p1 = new THREE.Vector3(x + (this.rng() - 0.5) * 2, y + (this.rng() - 0.5), cz + A / 2);
      const seg = 8;
      let prev = p0.clone();
      for (let k = 1; k <= seg; k++) {
        const t = k / seg;
        const p = p0.clone().lerp(p1, t);
        p.y -= Math.sin(t * Math.PI) * 0.6;
        this.cablePts.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
        if (k < seg) this.bulbs.push(p.x, p.y - 0.12, p.z, 1, 1, 1, 0, new THREE.Color(NEON_COLORS[Math.floor(this.rng() * NEON_COLORS.length)]).getHex());
        prev = p;
      }
    }
    for (let i = 0; i < 3; i++) {
      const along = (this.rng() - 0.5) * 14;
      const vertical = !longX && this.rng() < 0.5;
      this.puddles.push(cx + (vertical ? (this.rng() - 0.5) * 1.2 : along), 0.012, cz + (vertical ? along : (this.rng() - 0.5) * 1.2), 0.8 + this.rng() * 1.2, 1, 0.5 + this.rng() * 0.7, this.rng() * 3);
    }
    w.steamVents.push(new THREE.Vector3(cx + (this.rng() - 0.5) * 10, 0.05, cz + (this.rng() - 0.5) * 0.8));
    // ground-level mess you can hop on
    w.props.add('can', cx + (this.rng() - 0.5) * 10, cz + (this.rng() < 0.5 ? -0.6 : 0.6));
  }

  // ------------------------------------------------------------------------ Palm Heights
  /** Fallback house (and the 15% variety share): procedural walls, hipped roof, porch. */
  private buildProceduralHouse(w: World, cx: number, cz: number): void {
    const t = randomBuilding('tropical', this.rng);
    const W = Math.min(t.width, 11);
    const D = Math.min(t.depth, 8);
    const hx = cx + (this.rng() - 0.5) * (17 - W) * 0.6;
    const hz = cz - 8.8 + D / 2 + 1.2; // set back from the north road, yard to the south
    const group = new THREE.Group();
    const b = new Bucket();
    const walls = this.windowMat(w, t.color, false);
    const roofMat = this.toon(this.rng() < 0.5 ? 0xc0603a : 0x4f8aa8);
    this.windows.begin(frameChunk(hx, hz), 0xffffff);
    this.windows.exclude(hx, hz + D / 2, 1.0, 2.4);
    b.facade(walls, roofMat, W, t.height, D, hx, 0, hz, 6);
    // hipped roof: a four-sided cone stretched to the footprint
    const roof = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4);
    roof.scale(W + 1.2, 2.2, D + 1.2);
    roof.translate(hx, t.height + 1.1, hz);
    b.add(roofMat, roof);
    const trim = this.toon(t.accent);
    b.box(trim, W + 0.3, 0.25, D + 0.3, hx, t.height - 0.1, hz);
    if (t.features.includes('veranda')) {
      b.box(trim, W, 0.15, 2.2, hx, 2.6, hz + D / 2 + 1.1);
      for (const px of [-W / 2 + 0.3, W / 2 - 0.3]) b.cyl(this.sharedToon('post', 0xffffff), 0.1, 0.1, 2.6, hx + px, 0, hz + D / 2 + 2, 6);
    }
    b.box(this.sharedToon('door', 0x5a3a2a), 1.1, 2.1, 0.1, hx, 0, hz + D / 2 + 0.03);
    // porch: door frame, two steps (climbable), little roof, chimney
    b.box(this.toon(0xffffff), 0.16, 2.3, 0.18, hx - 0.68, 0, hz + D / 2 + 0.09);
    b.box(this.toon(0xffffff), 0.16, 2.3, 0.18, hx + 0.68, 0, hz + D / 2 + 0.09);
    b.box(this.toon(0xffffff), 1.5, 0.16, 0.2, hx, 2.2, hz + D / 2 + 0.1);
    b.box(this.toon(0xe9e1d0), 1.9, 0.15, 0.9, hx, 0, hz + D / 2 + 0.45);
    b.box(this.toon(0xe9e1d0), 1.5, 0.3, 0.5, hx, 0, hz + D / 2 + 0.25);
    w.collision.add({ x: hx - 0.95, y: 0, z: hz + D / 2 }, { x: hx + 0.95, y: 0.15, z: hz + D / 2 + 0.9 }, 'furniture', { blocksSight: false });
    w.collision.add({ x: hx - 0.75, y: 0, z: hz + D / 2 }, { x: hx + 0.75, y: 0.3, z: hz + D / 2 + 0.5 }, 'furniture', { blocksSight: false });
    b.box(this.toon(0xb0613f), 0.8, 2.4, 0.8, hx + W * 0.25, t.height + 0.8, hz - D * 0.2);
    b.flush(group);
    this.record(w, group, [], hx, hz, W / 2, D / 2, t.height + 2.2, t.height);
    {
      const dc = this.dressCtx(w);
      for (const sx of [-1, 1]) Dress.addFlowerBed(dc, hx + sx * (W / 2 - 1.6), hz + D / 2 + 1.0, 2.4, 0.8, 0);
    }

  }

  private buildHouseLot(w: World, cx: number, cz: number): void {
    this.buildProceduralHouse(w, cx, cz);
    // yard: pool or garden, hedges, a tree, a low fence along the south edge (one jump to clear)
    const yardZ = cz + 4.6;
    let poolX = -999;
    if (this.rng() < 0.45) {
      poolX = cx + (this.rng() - 0.5) * 4;
      this.batches.box('heights', poolX, 0, yardZ, 6.6, 0.12, 3.8, 0xf2efe6, 0, false);
      this.batches.decal('heights', poolX, 0.1, yardZ, 6, 0.03, 3.2, 0x3fd0e8);
    } else {
      w.vegetation.addTropical(cx + (this.rng() < 0.5 ? -5 : 5), yardZ, 5.5 + this.rng() * 2.5);
    }
    for (let i = 0; i < 4; i++) w.vegetation.addBush(cx - 7.5 + i * 5, cz + 8.2, 0.6 + this.rng() * 0.3);
    // picket fences (instanced pickets + rails) and a hedge along each inner side
    for (const fx of [cx - 8.6, cx + 8.6]) {
      for (const ry of [0.25, 0.62]) this.batches.box('heights', fx, ry, cz + 0.5, 0.08, 0.08, 16, 0xf4f1ea, 0, false);
      for (let pz = cz - 7.2; pz <= cz + 8.2; pz += 0.8) this.batches.box('heights', fx, 0, pz, 0.1, 0.9, 0.14, 0xf4f1ea, 0, false);
    }
    {
      const dc = this.dressCtx(w);
      for (const sx of [-1, 1]) Dress.addHedge(dc, cx + sx * 7.8, cz + 3.5, 6.4, true);
    }
    this.scatterGrass(w, cx, cz + 3.6, 8, 5.2, 130, 0, (x, z) => Math.abs(x - poolX) < 3.7 && Math.abs(z - yardZ) < 2.3);
    for (const fx of [cx - 8.6, cx + 8.6]) w.collision.add({ x: fx - 0.1, y: 0, z: cz - 7.5 }, { x: fx + 0.1, y: 0.9, z: cz + 8.5 }, 'kiosk', { blocksSight: false });
    if (this.rng() < 0.5) w.fishSpots.push(new THREE.Vector3(cx + (this.rng() - 0.5) * 10, 0, yardZ + 1.5));
  }

  private buildPark(w: World, cx: number, cz: number): void {
    for (let i = 0; i < 4; i++) w.vegetation.addTropical(cx + (this.rng() - 0.5) * 14, cz + (this.rng() - 0.5) * 14, 5 + this.rng() * 3);
    for (let i = 0; i < 7; i++) w.vegetation.addBush(cx + (this.rng() - 0.5) * 15, cz + (this.rng() - 0.5) * 15, 0.5 + this.rng() * 0.6);
    // fountain: a wide basin you can hop onto
    const g = new THREE.Group();
    const b = new Bucket();
    b.cyl(this.sharedToon('stone', 0xe6dccb), 2.6, 2.8, 0.7, cx, 0, cz, 18);
    b.cyl(this.sharedToon('stone', 0xe6dccb), 0.4, 0.5, 2.2, cx, 0.7, cz, 10);
    b.flush(g);
    this.batches.cyl('heights', cx, 0.69, cz, 2.4, 0.04, 0x3fd0e8);
    this.scene.add(g);
    w.collision.add({ x: cx - 2.2, y: 0, z: cz - 2.2 }, { x: cx + 2.2, y: 0.7, z: cz + 2.2 }, 'kiosk', { blocksSight: false });
    w.fishSpots.push(new THREE.Vector3(cx + 1.4, 0.7, cz));
    w.furniture.add('bench', cx, cz + 5.5, Math.PI);
    w.furniture.add('bench', cx + 5.5, cz, -Math.PI / 2);
    // ring of flower beds round the fountain, hedged borders, a lawn of grass tufts
    const dc = this.dressCtx(w);
    for (const [ox, oz, yaw] of [[-3.9, -3.9, 0.785], [3.9, -3.9, -0.785], [-3.9, 3.9, -0.785], [3.9, 3.9, 0.785]] as const) Dress.addFlowerBed(dc, cx + ox, cz + oz, 2.2, 1.0, yaw);
    for (const sz of [-1, 1]) for (const sx of [-1, 1]) Dress.addHedge(dc, cx + sx * 5.2, cz + sz * 8.6, 6.0, false);
    this.scatterGrass(w, cx, cz, 9, 9, 220, 0, (x, z) => Math.hypot(x - cx, z - cz) < 3.2);
  }

  // --------------------------------------------------------------------- Rustwater Docks
  private buildWarehouse(w: World, cx: number, cz: number): void {
    const W = 15 + this.rng() * 2;
    const D = 11 + this.rng() * 4;
    const H = 7 + this.rng() * 2;
    const group = new THREE.Group();
    const b = new Bucket();
    const colors = [0x8a8f96, 0x9a6a4a, 0x5f7f8f, 0xa08a5a];
    const walls = new THREE.MeshToonMaterial({ color: colors[Math.floor(this.rng() * colors.length)], map: this.corrugated, gradientMap: this.gradient });
    const roof = this.toon(0x55585e);
    b.facade(walls, roof, W, H, D, cx, 0, cz, 4);
    b.box(this.sharedToon('rolldoor', 0x3a3d44), 5, 4.5, 0.1, cx, 0, cz + D / 2 + 0.05);
    b.box(this.sharedToon('stripe', 0xf2c230), 5.4, 0.3, 0.12, cx, 4.5, cz + D / 2 + 0.06);
    // roof skylights + vents
    for (const ox of [-W / 4, W / 4]) b.box(this.sharedToon('vent', 0xb0b4ba), 1.2, 0.8, 1.2, cx + ox, H, cz);
    // relief: door canopy + frame, wall ribs, roof parapet and rooftop kit
    const steel = this.toon(0x3c4452);
    b.box(this.toon(0xd9a21b), 6.4, 0.2, 1.5, cx, 5.0, cz + D / 2 + 0.7, 0, 0.1);
    for (const sx of [-1, 1]) b.box(steel, 0.3, 4.8, 0.3, cx + sx * 3.0, 0, cz + D / 2 + 0.15);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(this.toon(0x6d727a), 0.5, H, 0.5, cx + sx * (W / 2 - 0.1), 0, cz + sz * (D / 2 - 0.1));
    this.ledges(b, this.toon(0x6d727a), this.wallsOf(cx, cz, W / 2, D / 2), 0, H, 8);
    this.rooftop(b, cx, cz, W - 0.2, D - 0.2, H, this.toon(0x6d727a), false);
    b.flush(group);
    this.record(w, group, [], cx, cz, W / 2, D / 2, H, H);
    {
      const coast = this.coastCtx(w);
      const pz = cz + D / 2 + 1.8;
      if (pz < cz + 8.6) {
        for (const bx of [-1.5, 1.5]) this.batches.cyl('docks', cx + bx - 5.2, 0, cz + D / 2 + 0.7, 0.14, 0.9, 0xf2c230);
        if (w.collision.pointBlocked(cx + 7.4, pz, 1.2, 0.1) === false) Coast.addBarrels(coast, 'docks', cx + 7.4, pz);
        if (this.rng2() < 0.6) Coast.addForklift(coast, 'docks', cx, pz + 0.1, Math.PI / 2);
      }
    }
    // loading pallets in front of the door
    for (let i = 0; i < 2; i++) {
      const px = cx - 4 + i * 8;
      const pz = cz + D / 2 + 1.6;
      if (pz > cz + 8.6) continue;
      this.pallets.push(px, 0.65, pz, 1.4, 1.3, 1.2, 0, 0xb08a5a);
      w.collision.add({ x: px - 0.7, y: 0, z: pz - 0.6 }, { x: px + 0.7, y: 1.3, z: pz + 0.6 }, 'kiosk', { blocksSight: false });
    }
  }

  /**
   * Shipping containers in short rows: single stacks are reachable via pallet steps (fish on top),
   * double stacks are walls you hide behind. Near the shore a gantry crane looms over the yard.
   */
  private buildContainerYard(w: World, cx: number, cz: number, crane: boolean): void {
    const colors = [0xc0392b, 0x2471a3, 0x1e8449, 0xd68910, 0x7d3c98, 0x839192, 0xba4a00];
    const L = 6.1;
    const H = 2.6;
    const Wd = 2.45;
    for (let row = 0; row < 3; row++) {
      const z = cz - 6 + row * 6;
      for (let col = 0; col < 2; col++) {
        if (this.rng() < 0.15) continue;
        const x = cx - 4 + col * 8;
        const stack = this.rng() < 0.35 ? 2 : 1;
        for (let s = 0; s < stack; s++) this.containers.push(x, s * H + H / 2, z, L, H, Wd, 0, colors[Math.floor(this.rng() * colors.length)]);
        w.collision.add({ x: x - L / 2, y: 0, z: z - Wd / 2 }, { x: x + L / 2, y: stack * H, z: z + Wd / 2 }, 'building');
        if (stack === 1) {
          // pallet step at the end of the container
          const px = x + (col === 0 ? -L / 2 - 0.7 : L / 2 + 0.7);
          this.pallets.push(px, 0.65, z, 1.3, 1.3, 1.2, 0, 0xb08a5a);
          w.collision.add({ x: px - 0.65, y: 0, z: z - 0.6 }, { x: px + 0.65, y: 1.3, z: z + 0.6 }, 'kiosk', { blocksSight: false });
          if (this.rng() < 0.5) w.fishSpots.push(new THREE.Vector3(x, H, z));
        }
      }
    }
    {
      const coast = this.coastCtx(w);
      const gz = this.rng2() < 0.5 ? -3 : 3;
      const fx = cx + (this.rng2() - 0.5) * 8;
      if (this.rng2() < 0.55 && !w.collision.pointBlocked(fx, cz + gz, 1.7, 0.1)) Coast.addForklift(coast, 'docks', fx, cz + gz, Math.PI / 2);
      if (!w.collision.pointBlocked(cx + 4, cz - gz, 1.4, 0.1)) Coast.addBarrels(coast, 'docks', cx + 4, cz - gz);
    }
    if (crane) {
      const g = new THREE.Group();
      const b = new Bucket();
      const yellow = this.sharedToon('crane', 0xf1c40f);
      for (const [ox, oz] of [[-7, -7], [7, -7], [-7, 7], [7, 7]] as const) {
        b.box(yellow, 0.8, 16, 0.8, cx + ox, 0, cz + oz);
        w.collision.add({ x: cx + ox - 0.45, y: 0, z: cz + oz - 0.45 }, { x: cx + ox + 0.45, y: 16, z: cz + oz + 0.45 }, 'building', { blocksSight: false });
      }
      b.box(yellow, 16, 1.4, 1.2, cx, 16, cz - 7);
      b.box(yellow, 16, 1.4, 1.2, cx, 16, cz + 7);
      b.box(yellow, 2, 1.4, 22, cx + 2, 17.4, cz + 3);
      b.box(this.sharedToon('cab', 0x34495e), 2.4, 2, 2.4, cx + 2, 15.4, cz);
      b.flush(g);
      this.scene.add(g);
    }
  }

  // --------------------------------------------------------------------------------- coast
  /** Sand slab round the whole grid, beach huts, lifeguard towers, tiki bars, palms and umbrellas. */
  private buildCoast(w: World): void {
    const size = ISLAND_HALF * 2;
    const [c, g] = makeCanvas(128, 128);
    g.fillStyle = '#f2d3a0';
    g.fillRect(0, 0, 128, 128);
    const r = mulberry32(5);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.18)' : 'rgba(170,130,80,0.14)';
      g.fillRect(r() * 128, r() * 128, 1 + r() * 2, 1 + r() * 2);
    }
    const sandTex = new THREE.CanvasTexture(c);
    sandTex.wrapS = sandTex.wrapT = THREE.RepeatWrapping;
    sandTex.repeat.set(90, 90);
    sandTex.colorSpace = THREE.SRGBColorSpace;
    // top sits just below the road (0) and lot (0.005) planes so nothing z-fights
    const sand = new THREE.Mesh(new THREE.BoxGeometry(size, 2, size), new THREE.MeshToonMaterial({ color: 0xffffff, map: sandTex, gradientMap: this.gradient }));
    sand.position.set(0, -1.02, 0);
    sand.receiveShadow = true;
    this.scene.add(sand);

    const beachMid = HALF + (ISLAND_HALF - HALF) / 2; // middle of the sand strip
    const umbrellaColors = [0xff4fa3, 0x3de8ff, 0xffcf4a, 0xff8f4f, 0x6bcb77];
    const sides: ((t: number, off: number) => [number, number, number])[] = [
      (t, off) => [t, beachMid + off, Math.PI], // south: face the sea (+z)
      (t, off) => [t, -beachMid - off, 0],
      (t, off) => [beachMid + off, t, -Math.PI / 2],
      (t, off) => [-beachMid - off, t, Math.PI / 2],
    ];
    sides.forEach((at, si) => {
      for (let t = -HALF + 12; t <= HALF - 12; t += 15) {
        const [px, pz] = at(t + (this.rng() - 0.5) * 6, -3 - this.rng() * 2);
        this.addPalm(w, px, pz, 6 + this.rng() * 1.8);
        const [ux, uz] = at(t + 6 + (this.rng() - 0.5) * 3, 2 + this.rng() * 2);
        if (this.rng() < 0.7) w.furniture.add('umbrella', ux, uz, 0, umbrellaColors[Math.floor(this.rng() * umbrellaColors.length)]);
      }
      // two lifeguard towers and a couple of huts per side
      for (const t of [-HALF * 0.45, HALF * 0.55]) {
        const [lx, lz, yaw] = at(t + si * 7, 1);
        this.lifeguardTower(w, lx, lz, yaw);
      }
      for (const t of [-HALF * 0.75, HALF * 0.15]) {
        const [hx, hz] = at(t + si * 11, -1);
        this.beachHut(w, hx, hz);
      }
      const [tx, tz] = at(-HALF * 0.1 + si * 9, 0);
      this.tikiBar(w, tx, tz);
    });
  }

  private beachHut(w: World, x: number, z: number): void {
    const t = randomBuilding('beachHut', this.rng);
    const g = new THREE.Group();
    const b = new Bucket();
    const walls = this.toon(t.color);
    const roof = this.sharedToon('thatch', 0xd4a76a);
    b.box(walls, t.width, t.height * 0.6, t.depth, x, 0, z);
    const cone = new THREE.ConeGeometry(Math.max(t.width, t.depth) * 0.8, t.height * 0.55, 8);
    cone.translate(x, t.height * 0.6 + t.height * 0.275, z);
    b.add(roof, cone);
    b.box(this.toon(t.accent), t.width + 0.15, 0.15, t.depth + 0.15, x, t.height * 0.6, z);
    b.flush(g);
    this.record(w, g, [walls], x, z, t.width / 2, t.depth / 2, t.height, t.height * 0.6);
  }

  private lifeguardTower(w: World, x: number, z: number, yaw: number): void {
    const g = new THREE.Group();
    const b = new Bucket();
    const wood = this.sharedToon('lgwood', 0xf6f2ea);
    for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box(wood, 0.18, 2.6, 0.18, x + ox, 0, z + oz);
    b.box(this.sharedToon('lgred', 0xe74c3c), 2.6, 1.6, 2.6, x, 2.6, z, yaw);
    b.box(wood, 3, 0.2, 3, x, 4.2, z);
    b.box(wood, 0.8, 0.12, 2.2, x, 1.3, z + 2, yaw); // ramp landing (visual)
    b.flush(g);
    this.scene.add(g);
    w.collision.add({ x: x - 1.3, y: 2.55, z: z - 1.3 }, { x: x + 1.3, y: 4.4, z: z + 1.3 }, 'kiosk', { blocksSight: false });
    w.fishSpots.push(new THREE.Vector3(x, 4.4, z));
  }

  private tikiBar(w: World, x: number, z: number): void {
    const g = new THREE.Group();
    const b = new Bucket();
    b.box(this.sharedToon('tikiwood', 0x8b4513), 3.6, 1.1, 1.1, x, 0, z);
    b.box(this.sharedToon('tikitop', 0x654321), 3.9, 0.12, 1.3, x, 1.1, z);
    for (const ox of [-1.7, 1.7]) b.box(this.sharedToon('tikiwood', 0x8b4513), 0.15, 2.6, 0.15, x + ox, 0, z - 0.4);
    const roof = new THREE.ConeGeometry(2.8, 1.4, 4).rotateY(Math.PI / 4);
    roof.translate(x, 3.2, z);
    b.add(this.sharedToon('thatch', 0xd4a76a), roof);
    b.flush(g);
    this.scene.add(g);
    w.collision.add({ x: x - 1.8, y: 0, z: z - 0.55 }, { x: x + 1.8, y: 1.15, z: z + 0.55 }, 'kiosk', { blocksSight: false });
    w.pickups.add('milk', x, z + 1.6);
  }

  /** Invisible walls at the waterline: the beach ring is drivable, the sea is not. */
  private buildBoundaries(w: World): void {
    const big = 60;
    const e = WORLD_MAX_X;
    const wall = (x0: number, z0: number, x1: number, z1: number): void => {
      w.collision.add({ x: x0, y: 0, z: z0 }, { x: x1, y: 80, z: z1 }, 'wall', { blocksSight: false });
    };
    // the pier on the south beach is a walkable gap in the sea wall
    this.pierX = Coast.planPier(this.coastCtx(w));
    const gap = 2.6;
    wall(-e - big, -e - big, -e, e + big);
    wall(e, -e - big, e + big, e + big);
    wall(-e - big, -e - big, e + big, -e);
    wall(-e - big, e, this.pierX - gap, e + big);
    wall(this.pierX + gap, e, e + big, e + big);
  }

  // ------------------------------------------------------------------------ storefronts
  private billboard(key: TexKey, x: number, z: number, height: number): THREE.Sprite {
    const mat = new THREE.SpriteMaterial({ map: this.assets.tex[key], alphaTest: 0.4, color: 0xfff3e6 });
    const s = new THREE.Sprite(mat);
    s.scale.set(height * this.assets.aspect[key], height, 1);
    s.center.set(0.5, 0.03);
    s.position.set(x, 0, z);
    this.scene.add(s);
    return s;
  }

  private buildStorefronts(w: World): void {
    const place = (key: TexKey, x: number, z: number): void => {
      const modelKey: ModelKey = key === 'diner' ? 'fishDiner' : 'pawStore';
      const gltf = this.assets.models[modelKey];
      if (gltf) {
        const inst = instantiate(gltf, modelKey);
        inst.root.position.set(x, 0, key === 'diner' ? z + 2.5 : z - 2.5);
        inst.root.rotation.y = key === 'diner' ? Math.PI : 0;
        this.scene.add(inst.root);
        inst.root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(inst.root);
        const mats: THREE.Material[] = [];
        inst.root.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.material = Array.isArray(mesh.material) ? mesh.material.map((mm) => mm.clone()) : mesh.material.clone();
          mats.push(...(Array.isArray(mesh.material) ? mesh.material : [mesh.material]));
        });
        w.collision.add({ x: box.min.x, y: 0, z: box.min.z }, { x: box.max.x, y: box.max.y, z: box.max.z }, 'storefront');
        w.buildings.push({ group: inst.root, mats, minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, height: box.max.y, opacity: 1 });
        return;
      }
      const h = 8.6;
      const sprite = this.billboard(key, x, z, h);
      const width = h * this.assets.aspect[key];
      w.cards.push({ sprite, minX: x - width / 2, maxX: x + width / 2, minZ: z - 4, maxZ: z + 1, height: h, opacity: 1 });
      new BlobShadow(this.scene, width * 0.85).set(x, 0, z - 0.5, 0);
      w.collision.add({ x: x - 4.2, y: 0, z: z - 3.6 }, { x: x + 4.2, y: 5, z: z + 0.8 }, 'storefront');
    };
    place('diner', tileCenterX(5), tileCenterZ(7) - 6.6); // faces the avenue at row 6
    place('pawStore', tileCenterX(7), tileCenterZ(5) + 6.2); // faces the same avenue from the north
  }

  // --------------------------------------------------------------- landmarks (services)
  /** Rings on the sidewalk in front of the service buildings; the gameplay layer gives them meaning. */
  private buildLandmarks(w: World): void {
    const onSidewalk = (c: number, row: number, dx: number, side: 1 | -1): THREE.Vector3 => new THREE.Vector3(tileCenterX(c) + dx, 0, tileCenterZ(row) + side * SIDEWALK_OFFSET);
    w.landmarks.push(
      { id: 'safehouse', label: "Tim Tim's Box", pos: onSidewalk(4, 6, 2, 1) },
      { id: 'armory', label: 'Claw & Order Arms', pos: onSidewalk(14, 6, 0, -1) },
      { id: 'vet', label: 'Nine Lives Vet', pos: onSidewalk(8, 9, -2, -1) },
      { id: 'garage', label: 'Fresh Coat Garage', pos: onSidewalk(4, 15, 0, 1) },
    );
  }

  // -------------------------------------------------------------- sidewalk placement
  /** A random point on a sidewalk (not on asphalt, not inside anything), or null. */
  private sidewalkSpot(w: World, avoid: THREE.Vector3[], minGap: number, filter?: (d: District) => boolean, rnd: () => number = this.rng): THREE.Vector3 | null {
    const straight = w.roads.tiles.filter((t) => t.type === 'straight');
    for (let tries = 0; tries < 40; tries++) {
      const t = straight[Math.floor(rnd() * straight.length)];
      if (!t) continue;
      const horizontal = t.rotation % 2 === 1;
      const along = (rnd() - 0.5) * 14;
      const lat = (rnd() < 0.5 ? -1 : 1) * (SIDEWALK_OFFSET + (rnd() - 0.5) * 1.2);
      const x = tileCenterX(t.c) + (horizontal ? along : lat);
      const z = tileCenterZ(t.r) + (horizontal ? lat : along);
      if (filter && !filter(w.districtAt(x, z))) continue;
      if (w.roads.onAsphalt(x, z) || !this.sw.onSlab(x, z)) continue;
      if (w.collision.pointBlocked(x, z, 0.9)) continue;
      if (avoid.some((a) => Math.abs(a.x - x) < minGap && Math.abs(a.z - z) < minGap)) continue;
      const v = new THREE.Vector3(x, 0, z);
      avoid.push(v);
      return v;
    }
    return null;
  }

  private buildStreetFurniture(w: World): void {
    const avoid: THREE.Vector3[] = [w.playerSpawn.clone(), ...w.landmarks.map((l) => l.pos)];
    const straight = w.roads.tiles.filter((t) => t.type === 'straight');
    // lamps: one per sidewalk side on most straight tiles, facing the road
    for (const t of straight) {
      const horizontal = t.rotation % 2 === 1;
      for (const side of [-1, 1] as const) {
        if (this.rng() < 0.35) continue;
        const along = (this.rng() - 0.5) * 6;
        const lat = side * (SIDEWALK_OFFSET + 0.9);
        const x = tileCenterX(t.c) + (horizontal ? along : lat);
        const z = tileCenterZ(t.r) + (horizontal ? lat : along);
        if (w.collision.pointBlocked(x, z, 0.6) || avoid.some((a) => Math.abs(a.x - x) < 2.5 && Math.abs(a.z - z) < 2.5)) continue;
        // arm points at the road centre
        const yaw = horizontal ? (side > 0 ? Math.PI : 0) : side > 0 ? -Math.PI / 2 : Math.PI / 2;
        w.furniture.add(w.districtAt(x, z) === 'warrens' ? 'neonLamp' : 'lamp', x, z, yaw);
        avoid.push(new THREE.Vector3(x, 0, z));
      }
    }
    for (let i = 0; i < 46; i++) {
      const s = this.sidewalkSpot(w, avoid, 3);
      if (!s) continue;
      const roll = this.rng();
      w.furniture.add(roll < 0.4 ? 'hydrant' : roll < 0.75 ? 'bin' : 'bench', s.x, s.z, this.benchYaw(w, s));
    }
  }

  /** Traffic lights, zebra crossings, parked cars in kerb bays, bus shelters, news boxes and planter trees. */
  private buildStreetDressing(w: World): void {
    const dc = this.dressCtx(w);
    Dress.addTrafficLights(dc);
    Dress.addCrosswalks(dc, this.sw.bays);
    Dress.addParkedCars(dc, this.sw.bays);
    const avoid: THREE.Vector3[] = [w.playerSpawn.clone(), ...w.landmarks.map((l) => l.pos)];
    const rnd = this.rng2;
    const free = (x: number, z: number): boolean => !w.furniture.near(x, z, 2.2);
    const shelters = Math.round(9 * this.density);
    for (let i = 0, placed = 0; i < 80 && placed < shelters; i++) {
      const s = this.sidewalkSpot(w, avoid, 6, undefined, rnd);
      if (!s || !free(s.x, s.z) || w.collision.pointBlocked(s.x, s.z, 1.9, 0.1)) continue;
      Dress.addBusShelter(dc, s.x, s.z, this.benchYaw(w, s));
      placed++;
    }
    const news = Math.round(16 * this.density);
    const paper = [0xd8323c, 0x2f6bb8, 0xf2c14e, 0x3a9c5a];
    for (let i = 0, placed = 0; i < 80 && placed < news; i++) {
      const s = this.sidewalkSpot(w, avoid, 3, undefined, rnd);
      if (!s || !free(s.x, s.z)) continue;
      Dress.addNewsBox(dc, s.x, s.z, this.benchYaw(w, s), paper[Math.floor(rnd() * paper.length)] as number);
      placed++;
    }
    const trees = Math.round(34 * this.density);
    for (let i = 0, placed = 0; i < 160 && placed < trees; i++) {
      const s = this.sidewalkSpot(w, avoid, 5, undefined, rnd);
      if (!s || !free(s.x, s.z) || w.collision.pointBlocked(s.x, s.z, 1.4, 0.1)) continue;
      Dress.addPlanter(dc, s.x, s.z);
      w.vegetation.addTropical(s.x, s.z, 4.0 + rnd() * 1.2);
      placed++;
    }
  }

  /** Beach dunes/rocks/driftwood, the south pier with moored boats, the quay, ship and dock clutter. */
  private buildCoastDetail(w: World): void {
    const ctx = this.coastCtx(w);
    Coast.buildBeach(ctx, this.pierX);
    if (!this.layoutMode) Coast.buildQuay(ctx); // the layout brings its own ships and boats
  }

  /** Benches face the road they sit beside. */
  private benchYaw(w: World, p: THREE.Vector3): number {
    const c = worldToTile(p.x);
    const r = worldToTile(p.z);
    const t = w.roads.tile(w.roads.id(c, r));
    if (!t) return 0;
    const horizontal = t.rotation % 2 === 1;
    if (horizontal) return p.z > tileCenterZ(r) ? Math.PI : 0;
    return p.x > tileCenterX(c) ? -Math.PI / 2 : Math.PI / 2;
  }

  private addPalm(w: World, x: number, z: number, height: number): void {
    w.palms.add(x, z, height, this.rng() * Math.PI * 2);
    w.collision.add({ x: x - 0.25, y: 0, z: z - 0.25 }, { x: x + 0.25, y: 4, z: z + 0.25 }, 'palm', { blocksSight: false });
  }

  /** The coastal boulevard: a palm line on the sea-side sidewalk. */
  private buildBoulevardPalms(w: World): void {
    const bz = w.boulevardZ + SIDEWALK_OFFSET + 2.1;
    for (let x = -HALF + 12; x <= HALF - 12; x += 9) {
      const px = x + (this.rng() - 0.5) * 2;
      if (!w.collision.pointBlocked(px, bz, 0.6)) this.addPalm(w, px, bz, 6.4 + this.rng() * 1.2);
    }
  }

  // ------------------------------------------------------------------- props & pickups
  private scatterObjects(w: World): void {
    const avoid = [w.playerSpawn.clone()];
    const spots = (n: number): THREE.Vector3[] => {
      const out: THREE.Vector3[] = [];
      for (let i = 0; i < n; i++) {
        const s = this.sidewalkSpot(w, avoid, 4);
        if (s) out.push(s);
      }
      return out;
    };
    for (const s of spots(90)) w.fishSpots.push(s);
    for (const s of spots(48)) w.props.add('crate', s.x, s.z);
    for (const s of spots(30)) w.props.add('can', s.x, s.z);
    for (const s of spots(18)) w.props.add('cone', s.x, s.z);
    for (const s of spots(12)) w.pickups.add('milk', s.x, s.z);
    for (const s of spots(12)) w.pickups.add('yarn', s.x, s.z);
    // ambient golden fish: every rooftop spot plus a share of the sidewalk spots
    const roofs = w.fishSpots.filter((p) => p.y > 0.5);
    const ground = w.fishSpots.filter((p) => p.y <= 0.5).sort(() => this.rng() - 0.5);
    for (const p of roofs) w.pickups.add('fish', p.x, p.z, 'ambient', p.y);
    for (const p of ground.slice(0, 40)) w.pickups.add('fish', p.x, p.z, 'ambient');
  }

  private flushInstances(w: World): void {
    w.furniture.groundAt = w.groundAtXZ;
    w.furniture.build(this.batches, this.scene, w.collision, (x, z) => this.chunkAt(x, z));
    this.kit?.flush();
    this.batches.build(this.scene);
    this.windows.build(this.scene, this.gradient);
    w.grass.build(this.scene, this.gradient);
    const containerMat = new THREE.MeshToonMaterial({ color: 0xffffff, map: this.corrugated, gradientMap: this.gradient });
    this.containers.build(this.scene, new THREE.BoxGeometry(1, 1, 1), containerMat);
    this.pallets.build(this.scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshToonMaterial({ color: 0xffffff, map: this.corrugated, gradientMap: this.gradient }));
    this.puddles.build(this.scene, new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a1c2a, roughness: 0.05, metalness: 0.8, transparent: true, opacity: 0.85 }), false);
    this.bulbs.build(this.scene, new THREE.SphereGeometry(0.09, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), false);
    if (this.cablePts.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(this.cablePts, 3));
      this.scene.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x15151c })));
    }
  }

  // ------------------------------------------------------------------ rings and spawns
  private buildRings(w: World): void {
    w.rings.frenzy = ringAt(this.scene, tileCenterX(5) + 4, tileCenterZ(6) + SIDEWALK_OFFSET, 2.5, 0xff4fa3, 'GOLDEN FISH FRENZY');
    w.rings.getaway = ringAt(this.scene, tileCenterX(7), tileCenterZ(6) - SIDEWALK_OFFSET, 2.5, 0x3de8ff, 'ALLEY CAT GETAWAY');
    w.rings.drift = ringAt(this.scene, tileCenterX(1), w.boulevardZ + SIDEWALK_OFFSET, 3.1, 0xffcf4a, 'COASTAL DRIFT RUN');
    // the rings stand on raised sidewalks now
    for (const ring of Object.values(w.rings)) ring.setGroundY(w.groundAtXZ(ring.x, ring.z));
  }

  private buildSpawns(w: World): void {
    const lane = (row: number, dir: 1 | -1): number => tileCenterZ(row) + 1.5 * dir;
    // heading: forward = (sin h, cos h) -> +X is PI/2, -X is -PI/2
    w.carSpawns.push(
      { x: tileCenterX(4), z: lane(6, 1), heading: Math.PI / 2 }, // loaner convertible beside the diner
      { x: tileCenterX(8), z: lane(6, -1), heading: -Math.PI / 2 },
      { x: tileCenterX(4), z: lane(GRID - 1, 1), heading: Math.PI / 2 }, // boulevard
      { x: tileCenterX(16), z: lane(GRID - 1, -1), heading: -Math.PI / 2 },
      { x: tileCenterX(2), z: lane(3, -1), heading: -Math.PI / 2 },
      { x: tileCenterX(14), z: lane(9, 1), heading: Math.PI / 2 },
      { x: tileCenterX(7), z: lane(15, -1), heading: -Math.PI / 2 },
    );
  }
}

/** A mission ring: neutral RingMarker logic around the three view. */
function ringAt(scene: THREE.Scene, x: number, z: number, radius: number, color: number, label?: string): RingMarker {
  return new RingMarker(new ThreeRingView(scene, x, z, radius, color, label), x, z, radius);
}
