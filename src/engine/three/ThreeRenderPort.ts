import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Vec3 } from '../../core/math';
import { ASSETS, type AssetDef } from '../../data/assets';
import type { InstanceBatch, ModelHandle, RenderPort, Transform } from '../ports/RenderPort';
import { boundsOf, placement } from './assetMath';

export interface ThreeRenderPortOptions {
  /** Parent that receives spawned models (usually the world group). */
  parent: THREE.Object3D;
  /** Manifest to resolve ids against (default: the shipped ASSETS). */
  defs?: readonly AssetDef[];
  /** URL prefix for def.url (default Vite BASE_URL). */
  baseUrl?: string;
  /** Convert MeshStandard/Physical to MeshToonMaterial with this gradient (matches the game's art). Omit = keep PBR. */
  toonGradient?: THREE.Texture | null;
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Inject a loader (tests / custom pipelines). */
  loadGLTF?: (url: string) => Promise<GLTF>;
}

interface Entry {
  def: AssetDef;
  state: 'idle' | 'loading' | 'ready' | 'failed';
  promise?: Promise<void>;
  scene?: THREE.Object3D;
  clips: THREE.AnimationClip[];
  skinned: boolean;
  waiters: Array<() => void>;
}

const FALLBACK_COLOR = 0x9aa3ad;

/** three.js implementation of RenderPort (ADR-001). Only this adapter touches scene graphs and materials. */
export class ThreeRenderPort implements RenderPort {
  private readonly defs = new Map<string, AssetDef>();
  private readonly entries = new Map<string, Entry>();
  private readonly mixers = new Set<Handle>();
  private readonly warned = new Set<string>();
  private readonly toonCache = new Map<THREE.Material, THREE.Material>();
  private readonly loader: GLTFLoader;
  private readonly opts: ThreeRenderPortOptions;
  private fallbackGeo: THREE.BoxGeometry | null = null;
  private fallbackMat: THREE.Material | null = null;

  constructor(opts: ThreeRenderPortOptions) {
    this.opts = opts;
    for (const d of opts.defs ?? ASSETS) this.defs.set(d.id, d);
    this.loader = new GLTFLoader();
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  has(assetId: string): boolean { return this.defs.has(assetId); }

  def(assetId: string): AssetDef | undefined { return this.defs.get(assetId); }

  async preload(assetIds: readonly string[], onProgress?: (f: number) => void): Promise<void> {
    let done = 0;
    const total = assetIds.length || 1;
    await Promise.all(assetIds.map(async (id) => {
      await this.ensure(id);
      onProgress?.(++done / total);
    }));
  }

  bounds(assetId: string): { min: Vec3; max: Vec3 } | null {
    const d = this.defs.get(assetId);
    return d ? boundsOf(d) : null;
  }

  spawn(assetId: string, t: Transform): ModelHandle {
    const h = new Handle(this, assetId, this.defs.get(assetId));
    this.opts.parent.add(h.root);
    h.setTransform(t);
    const e = this.entry(assetId);
    if (!e) this.warnOnce(assetId, `[assets] unknown asset id "${assetId}", showing fallback box`);
    if (!e || e.state === 'failed') h.attach(null);
    else if (e.state === 'ready') h.attach(e);
    else { e.waiters.push(() => h.attach(e.state === 'ready' ? e : null)); void this.ensure(assetId); }
    return h;
  }

  spawnInstanced(assetId: string, transforms: readonly Transform[]): InstanceBatch {
    const batch = new Batch(this, assetId, this.defs.get(assetId), transforms);
    this.opts.parent.add(batch.root);
    const e = this.entry(assetId);
    if (!e || e.state === 'failed') { this.warnOnce(assetId, `[assets] cannot instance "${assetId}", using fallback boxes`); batch.build(null); }
    else if (e.state === 'ready') batch.build(e);
    else { e.waiters.push(() => batch.build(e.state === 'ready' ? e : null)); void this.ensure(assetId); }
    return batch;
  }

  update(dt: number): void {
    for (const h of this.mixers) if (h.visible) h.mixer?.update(dt);
  }

  // --- internals (package-private to Handle/Batch) ---
  /** @internal */ registerMixer(h: Handle): void { this.mixers.add(h); }
  /** @internal */ unregisterMixer(h: Handle): void { this.mixers.delete(h); }

  /** @internal */
  fallback(def: AssetDef | undefined): THREE.Mesh {
    this.fallbackGeo ??= new THREE.BoxGeometry(1, 1, 1);
    this.fallbackMat ??= new THREE.MeshLambertMaterial({ color: FALLBACK_COLOR });
    const m = new THREE.Mesh(this.fallbackGeo, this.fallbackMat);
    const b = def?.box;
    // The wrapper applies def.scale, so size the box in raw units: box is already at def.scale -> divide back.
    const k = def?.scale || 1;
    if (b) { m.scale.set((b[3] - b[0]) / k, (b[4] - b[1]) / k, (b[5] - b[2]) / k); m.position.set((b[0] + b[3]) / 2 / k, (b[1] + b[4]) / 2 / k - (def?.pivotY ?? 0) / k, (b[2] + b[5]) / 2 / k); }
    else m.position.y = 0.5 / k;
    m.castShadow = true;
    return m;
  }

  /** @internal */
  warnOnce(key: string, msg: string): void {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    console.warn(msg);
  }

  /** @internal */
  entry(assetId: string): Entry | undefined {
    let e = this.entries.get(assetId);
    if (!e) {
      const def = this.defs.get(assetId);
      if (!def) return undefined;
      e = { def, state: 'idle', clips: [], skinned: false, waiters: [] };
      this.entries.set(assetId, e);
    }
    return e;
  }

  private ensure(assetId: string): Promise<void> {
    const e = this.entry(assetId);
    if (!e) { this.warnOnce(assetId, `[assets] unknown asset id "${assetId}"`); return Promise.resolve(); }
    if (e.promise) return e.promise;
    e.state = 'loading';
    const url = `${this.opts.baseUrl ?? import.meta.env?.BASE_URL ?? '/'}${e.def.url}`;
    const load = this.opts.loadGLTF ?? ((u: string) => this.loader.loadAsync(u));
    e.promise = load(url).then((gltf) => {
      this.prepare(e, gltf);
      e.state = 'ready';
    }).catch((err: unknown) => {
      e.state = 'failed';
      this.warnOnce(assetId, `[assets] failed to load "${assetId}" (${url}): ${(err as Error)?.message ?? err}. Using fallback box.`);
    }).finally(() => {
      const w = e.waiters.splice(0);
      for (const f of w) f();
    });
    return e.promise;
  }

  private prepare(e: Entry, gltf: GLTF): void {
    const { castShadow = true, receiveShadow = true } = this.opts;
    e.scene = gltf.scene;
    e.clips = gltf.animations;
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = castShadow;
      m.receiveShadow = receiveShadow;
      if ((m as THREE.SkinnedMesh).isSkinnedMesh) { e.skinned = true; m.frustumCulled = false; }
      if (this.opts.toonGradient) m.material = Array.isArray(m.material) ? m.material.map((x) => this.toon(x)) : this.toon(m.material);
    });
    gltf.scene.updateMatrixWorld(true);
  }

  private toon(m: THREE.Material): THREE.Material {
    const std = m as THREE.MeshStandardMaterial;
    if (!std.isMeshStandardMaterial) return m;
    let t = this.toonCache.get(m);
    if (!t) {
      t = new THREE.MeshToonMaterial({
        name: std.name, color: std.color, map: std.map, vertexColors: std.vertexColors, transparent: std.transparent, opacity: std.opacity,
        alphaTest: std.alphaTest, side: std.side, emissive: std.emissive, emissiveMap: std.emissiveMap, emissiveIntensity: std.emissiveIntensity,
        gradientMap: this.opts.toonGradient ?? null,
      });
      this.toonCache.set(m, t);
    }
    return t;
  }
}

class Handle implements ModelHandle {
  readonly root = new THREE.Group();
  mixer: THREE.AnimationMixer | null = null;
  visible = true;
  private clips: THREE.AnimationClip[] = [];
  private current: THREE.AnimationAction | null = null;
  private pendingAnim: { name: string; loop: boolean; fade: number } | null = null;
  private tint: number | null = null;
  private ownMats: THREE.Material[] = [];
  private disposed = false;
  private def: AssetDef | undefined;

  constructor(private readonly port: ThreeRenderPort, readonly assetId: string, def: AssetDef | undefined) {
    this.def = def;
    this.root.name = `asset:${assetId}`;
  }

  attach(e: Entry | null): void {
    if (this.disposed) return;
    if (!e || !e.scene) { this.root.add(this.port.fallback(this.def)); return; }
    const content = e.skinned ? SkeletonUtils.clone(e.scene) : e.scene.clone(true);
    this.root.add(content);
    this.clips = e.clips;
    if (e.clips.length) { this.mixer = new THREE.AnimationMixer(content); this.port.registerMixer(this); }
    if (this.tint !== null) this.applyTint();
    if (this.pendingAnim) this.playAnim(this.pendingAnim.name, this.pendingAnim.loop, this.pendingAnim.fade);
  }

  setTransform(t: Transform): void {
    const p = placement(this.def ?? { scale: 1, pivotY: 0, yawOffset: 0 }, t);
    this.root.position.set(p.x, p.y, p.z);
    this.root.rotation.y = p.yaw;
    this.root.scale.setScalar(p.scale);
  }

  setVisible(v: boolean): void { this.visible = v; this.root.visible = v; }

  playAnim(name: string, loop = true, fade = 0.2): boolean {
    this.pendingAnim = { name, loop, fade };
    if (!this.mixer) return this.def?.anims?.some((a) => a.toLowerCase() === name.toLowerCase()) ?? false;
    const lc = name.toLowerCase();
    const clip = this.clips.find((c) => c.name === name) ?? this.clips.find((c) => c.name.toLowerCase() === lc);
    if (!clip) return false;
    const next = this.mixer.clipAction(clip);
    if (next === this.current) return true;
    next.reset();
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    next.clampWhenFinished = !loop;
    next.play();
    if (this.current) next.crossFadeFrom(this.current, fade, false);
    this.current = next;
    return true;
  }

  setTint(hex: number): void {
    this.tint = hex;
    this.applyTint();
  }

  private applyTint(): void {
    if (this.tint === null) return;
    const c = new THREE.Color(this.tint);
    const map = new Map<THREE.Material, THREE.Material>();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData.__fallback) return;
      const swap = (src: THREE.Material): THREE.Material => {
        let own = map.get(src);
        if (!own) {
          own = src.clone();
          const col = (own as THREE.MeshStandardMaterial).color;
          const base = (src.userData.__baseColor as THREE.Color | undefined) ?? (src as THREE.MeshStandardMaterial).color?.clone();
          if (col && base) { own.userData.__baseColor = base; col.copy(base).multiply(c); }
          map.set(src, own); this.ownMats.push(own);
        }
        return own;
      };
      // second call: materials are already our own clones -> only recolour
      if (this.ownMats.length && (Array.isArray(m.material) ? m.material : [m.material]).every((x) => this.ownMats.includes(x))) {
        for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
          const base = x.userData.__baseColor as THREE.Color | undefined;
          if (base) (x as THREE.MeshStandardMaterial).color.copy(base).multiply(c);
        }
        return;
      }
      m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.port.unregisterMixer(this);
    this.mixer?.stopAllAction();
    this.root.removeFromParent();
    for (const m of this.ownMats) m.dispose();
    this.ownMats = [];
  }
}

class Batch implements InstanceBatch {
  readonly root = new THREE.Group();
  readonly count: number;
  private readonly xf: Transform[];
  private readonly vis: boolean[];
  private meshes: Array<{ im: THREE.InstancedMesh; local: THREE.Matrix4 }> = [];
  private fallbackMeshes: THREE.Mesh[] = [];
  private singles: ModelHandle[] = [];
  private disposed = false;
  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly yAxis = new THREE.Vector3(0, 1, 0);
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor(private readonly port: ThreeRenderPort, readonly assetId: string, private readonly def: AssetDef | undefined, transforms: readonly Transform[]) {
    this.count = transforms.length;
    this.xf = transforms.map((t) => ({ ...t, pos: { ...t.pos } }));
    this.vis = transforms.map(() => true);
    this.root.name = `batch:${assetId}`;
  }

  build(e: Entry | null): void {
    if (this.disposed) return;
    if (!e || !e.scene) {
      for (let i = 0; i < this.count; i++) { const f = this.port.fallback(this.def); const g = new THREE.Group(); g.add(f); this.root.add(g); this.fallbackMeshes.push(g as unknown as THREE.Mesh); }
      for (let i = 0; i < this.count; i++) this.writeGroup(i);
      return;
    }
    if (e.skinned) {
      // Skinned meshes cannot be instanced: fall back to individual clones.
      for (const t of this.xf) this.singles.push(this.port.spawn(this.assetId, t));
      return;
    }
    e.scene.updateMatrixWorld(true);
    e.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const im = new THREE.InstancedMesh(m.geometry, m.material, this.count);
      im.castShadow = m.castShadow; im.receiveShadow = m.receiveShadow; im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      this.root.add(im);
      this.meshes.push({ im, local: m.matrixWorld.clone() });
    });
    for (let i = 0; i < this.count; i++) this.write(i);
  }

  private compose(i: number, out: THREE.Matrix4): THREE.Matrix4 {
    const p = placement(this.def ?? { scale: 1, pivotY: 0, yawOffset: 0 }, this.xf[i]);
    this.q.setFromAxisAngle(this.yAxis, p.yaw);
    this.v.set(p.x, p.y, p.z);
    this.s.setScalar(this.vis[i] ? p.scale : 0);
    return out.compose(this.v, this.q, this.s);
  }

  private write(i: number): void {
    this.compose(i, this.m4);
    for (const { im, local } of this.meshes) {
      im.setMatrixAt(i, this.tmp.multiplyMatrices(this.m4, local));
      im.instanceMatrix.needsUpdate = true;
    }
  }
  private readonly tmp = new THREE.Matrix4();

  private writeGroup(i: number): void {
    const g = this.fallbackMeshes[i] as unknown as THREE.Group;
    if (!g) return;
    const p = placement(this.def ?? { scale: 1, pivotY: 0, yawOffset: 0 }, this.xf[i]);
    g.position.set(p.x, p.y, p.z); g.rotation.y = p.yaw; g.scale.setScalar(p.scale); g.visible = this.vis[i];
  }

  setTransform(i: number, t: Transform): void {
    this.xf[i] = { ...t, pos: { ...t.pos } };
    if (this.singles[i]) this.singles[i].setTransform(t); else if (this.meshes.length) this.write(i); else this.writeGroup(i);
  }

  setVisible(i: number, v: boolean): void {
    this.vis[i] = v;
    if (this.singles[i]) this.singles[i].setVisible(v); else if (this.meshes.length) this.write(i); else this.writeGroup(i);
  }

  dispose(): void {
    this.disposed = true;
    for (const s of this.singles) s.dispose();
    for (const { im } of this.meshes) im.dispose(); // geometry/material are shared with the cached asset
    this.root.removeFromParent();
  }
}
