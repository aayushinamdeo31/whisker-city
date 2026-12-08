import type { AssetContainer } from '@babylonjs/core/assetContainer';
import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Material } from '@babylonjs/core/Materials/material';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { BoxBuilder } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Vec3 } from '../../core/math';
import { ASSETS_ALL, type AssetDef } from '../../data/assets';
import { TIMTIM_ROW_R2 } from '../../data/assets.r2.gen';
import type { InstanceBatch, ModelHandle, RenderPort, Transform } from '../ports/RenderPort';
import { boundsOf, placement } from '../shared/assetMath';
import { glbImageHashes } from './glbInfo';
import './imports';

/** Called for every mesh the port creates so lighting can register shadow casters. `cast` is false for tiny props. */
export type MeshHook = (mesh: AbstractMesh, cast: boolean) => void;

/** Options of the Babylon RenderPort. */
export interface BabylonRenderPortOptions {
  scene: Scene;
  defs?: readonly AssetDef[];
  baseUrl?: string;
}

interface Entry {
  def: AssetDef;
  state: 'idle' | 'loading' | 'ready' | 'failed';
  promise?: Promise<void>;
  container?: AssetContainer;
  clips: string[];
  skinned: boolean;
  /** Hash of the single embedded image (material sharing key), '' when unknown. */
  imageKey: string;
  /** Decoded albedo image of the first textured primitive (buildings only; used to find window panes), else undefined. */
  palette?: { w: number; h: number; data: Uint8ClampedArray };
  waiters: Array<() => void>;
}

const FALLBACK_COLOR = new Color3(0.6, 0.64, 0.68);
const _q = new Quaternion();
const _v = new Vector3();
const _s = new Vector3();
const _p = new Matrix();
const _m = new Matrix();
const ZERO_SCALE = new Vector3(0, 0, 0);
const Y = new Vector3(0, 1, 0);

const hex = (c: Color3): string => c.toHexString();

/**
 * Babylon implementation of RenderPort (ADR-002 M3a). One AssetContainer per manifest id (loaded lazily, GLB parsed
 * once); `spawn` instantiates a clone; `spawnInstanced` builds thin instances per glTF primitive. Materials that embed
 * the same image (Kenney/KayKit colormaps) are shared across assets, so draw-call batching and GPU memory stay low.
 */
export class BabylonRenderPort implements RenderPort {
  /** Receives every created mesh (shadow caster registration). */
  meshHook: MeshHook | null = null;
  private readonly defs = new Map<string, AssetDef>();
  private readonly entries = new Map<string, Entry>();
  private readonly warned = new Set<string>();
  private readonly shared = new Map<string, Material>();
  /** Materials that carry emissive light (windows, neon): their intensity follows the day/night glow. */
  readonly emissiveMaterials = new Set<Material>();
  private fallbackMat: StandardMaterial | null = null;
  readonly scene: Scene;
  private readonly baseUrl: string;

  constructor(opts: BabylonRenderPortOptions) {
    this.scene = opts.scene;
    this.baseUrl = opts.baseUrl ?? (import.meta.env?.BASE_URL as string | undefined) ?? '/';
    for (const d of opts.defs ?? ASSETS_ALL) this.defs.set(d.id, d);
    if (!opts.defs && TIMTIM_ROW_R2) this.defs.set(TIMTIM_ROW_R2.id, TIMTIM_ROW_R2);
  }

  has(assetId: string): boolean {
    return this.defs.has(assetId);
  }

  def(assetId: string): AssetDef | undefined {
    return this.defs.get(assetId);
  }

  /** True once the asset's container is available (instancing can be built synchronously). */
  isReady(assetId: string): boolean {
    return this.entries.get(assetId)?.state === 'ready';
  }

  /** Clip names of a loaded asset (empty before load). */
  clipsOf(assetId: string): readonly string[] {
    return this.entries.get(assetId)?.clips ?? [];
  }

  async preload(assetIds: readonly string[], onProgress?: (f: number) => void): Promise<void> {
    let done = 0;
    const total = assetIds.length || 1;
    // modest concurrency keeps the loading bar moving without 100 simultaneous decodes
    const queue = [...assetIds];
    const worker = async (): Promise<void> => {
      for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
        await this.ensure(id);
        onProgress?.(++done / total);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
  }

  bounds(assetId: string): { min: Vec3; max: Vec3 } | null {
    const d = this.defs.get(assetId);
    return d ? boundsOf(d) : null;
  }

  spawn(assetId: string, t: Transform): ModelHandle {
    const h = new BabylonModelHandle(this, assetId, this.defs.get(assetId));
    h.setTransform(t);
    const e = this.entry(assetId);
    if (!e) this.warnOnce(assetId, `[assets] unknown asset id "${assetId}", showing fallback box`);
    if (!e || e.state === 'failed') h.attach(null);
    else if (e.state === 'ready') h.attach(e);
    else {
      e.waiters.push(() => h.attach(e.state === 'ready' ? e : null));
      void this.ensure(assetId);
    }
    return h;
  }

  spawnInstanced(assetId: string, transforms: readonly Transform[]): InstanceBatch {
    return this.spawnInstancedTinted(assetId, transforms);
  }

  /** Thin-instanced batch with an optional per-instance colour multiplier (hex). Engine-internal extension of RenderPort. */
  spawnInstancedTinted(assetId: string, transforms: readonly Transform[], tints?: readonly (number | undefined)[], isStatic = false): BabylonBatch {
    const batch = new BabylonBatch(this, assetId, this.defs.get(assetId), transforms, tints, isStatic);
    const e = this.entry(assetId);
    if (!e || e.state === 'failed') {
      this.warnOnce(assetId, `[assets] cannot instance "${assetId}", using fallback boxes`);
      batch.build(null);
    } else if (e.state === 'ready') batch.build(e);
    else {
      e.waiters.push(() => batch.build(e.state === 'ready' ? e : null));
      void this.ensure(assetId);
    }
    return batch;
  }

  update(_dt: number): void {
    // AnimationGroups run on the scene's animation loop
  }

  // ----------------------------------------------------------------------------------------- internals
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
      e = { def, state: 'idle', clips: [], skinned: false, imageKey: '', waiters: [] };
      this.entries.set(assetId, e);
    }
    return e;
  }

  /** @internal */
  fallbackMaterial(): StandardMaterial {
    if (!this.fallbackMat) {
      this.fallbackMat = new StandardMaterial('fallback', this.scene);
      this.fallbackMat.diffuseColor = FALLBACK_COLOR;
      this.fallbackMat.specularColor = Color3.Black();
    }
    return this.fallbackMat;
  }

  /** @internal Unit box sized and placed from the manifest AABB (local space of the asset, at def.scale). */
  fallbackBox(def: AssetDef | undefined): { mesh: Mesh; local: Matrix } {
    const mesh = BoxBuilder.CreateBox('fallback', { size: 1 }, this.scene);
    mesh.material = this.fallbackMaterial();
    mesh.isPickable = false;
    const b = def?.box;
    const local = Matrix.Identity();
    if (b) {
      Matrix.ComposeToRef(new Vector3(b[3] - b[0], b[4] - b[1], b[5] - b[2]), Quaternion.Identity(), new Vector3((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2), local);
    } else Matrix.TranslationToRef(0, 0.5, 0, local);
    // Handle/Batch apply def.scale themselves: express the box in raw units
    const k = def?.scale || 1;
    local.multiplyToRef(Matrix.Scaling(1 / k, 1 / k, 1 / k), local);
    local.addTranslationFromFloats(0, -(def?.pivotY ?? 0) / k, 0);
    return { mesh, local };
  }

  private ensure(assetId: string): Promise<void> {
    const e = this.entry(assetId);
    if (!e) {
      this.warnOnce(assetId, `[assets] unknown asset id "${assetId}"`);
      return Promise.resolve();
    }
    if (e.promise) return e.promise;
    e.state = 'loading';
    const url = `${this.baseUrl}${e.def.url}`;
    e.promise = (async () => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      const hashes = glbImageHashes(buf);
      e.imageKey = hashes.length === 1 ? (hashes[0] as string) : '';
      const container = await LoadAssetContainerAsync(new Uint8Array(buf), this.scene, {
        pluginExtension: '.glb',
        name: e.def.id,
        pluginOptions: { gltf: { animationStartMode: 0 } },
      });
      this.prepare(e, container);
      if (e.def.id.startsWith('city.building')) e.palette = await decodeAlbedo(container);
      e.state = 'ready';
    })()
      .catch((err: unknown) => {
        e.state = 'failed';
        this.warnOnce(assetId, `[assets] failed to load "${assetId}" (${url}): ${(err as Error)?.message ?? err}. Using fallback box.`);
      })
      .finally(() => {
        const w = e.waiters.splice(0);
        for (const f of w) f();
      });
    return e.promise;
  }

  private prepare(e: Entry, container: AssetContainer): void {
    e.container = container;
    e.skinned = container.skeletons.length > 0;
    e.clips = container.animationGroups.map((g) => g.name);
    for (const g of container.animationGroups) g.stop();
    for (const m of container.meshes) {
      m.isPickable = false;
      m.receiveShadows = true;
      m.doNotSyncBoundingInfo = false;
      if (e.skinned) m.alwaysSelectAsActiveMesh = true; // skinned bounds are not tracked per frame
      if (m.material) m.material = this.canonical(e, m.material);
    }
    for (const n of container.transformNodes) n.computeWorldMatrix(true);
    for (const m of container.meshes) m.computeWorldMatrix(true);
  }

  /** Normalise a glTF PBR material for the stylised look and share identical ones across assets. */
  private canonical(e: Entry, mat: Material): Material {
    if (mat.getClassName() !== 'PBRMaterial') return mat;
    const m = mat as PBRMaterial;
    const hasMR = !!m.metallicTexture || !!m.reflectivityTexture;
    if (!hasMR) {
      // glTF without metallicFactor defaults to fully metallic, which renders near-black under soft IBL
      if ((m.metallic ?? 1) > 0.4) m.metallic = 0;
      if (m.roughness === null || m.roughness < 0.55) m.roughness = 0.75;
    }
    if (m.emissiveTexture || m.emissiveColor.r + m.emissiveColor.g + m.emissiveColor.b > 0.01) this.emissiveMaterials.add(m);
    // near-black flat colours (dark wood, dark red, dumpsters) read as holes at night: lift them to a minimum albedo
    const peak = Math.max(m.albedoColor.r, m.albedoColor.g, m.albedoColor.b);
    if (!m.albedoTexture && peak > 0 && peak < 0.24) m.albedoColor.scaleInPlace(0.24 / peak);
    m.environmentIntensity = 1;
    m.maxSimultaneousLights = 10;
    m.useRadianceOverAlpha = false;
    m.useSpecularOverAlpha = false;
    const img = e.imageKey;
    if (!img && m.albedoTexture) return m;
    const key = [e.def.pack ?? '', img, hex(m.albedoColor), m.metallic, m.roughness, hex(m.emissiveColor), m.alpha, m.transparencyMode, m.backFaceCulling, m.twoSidedLighting].join('|');
    const hit = this.shared.get(key);
    if (hit && hit !== m) {
      m.dispose(false, true);
      return hit;
    }
    this.shared.set(key, m);
    return m;
  }
}

/** Decodes the albedo image of the first textured mesh (the glTF loader keeps the encoded bytes on the internal texture). */
async function decodeAlbedo(container: AssetContainer): Promise<{ w: number; h: number; data: Uint8ClampedArray } | undefined> {
  try {
    for (const m of container.meshes) {
      const tex = (m.material as PBRMaterial | null)?.albedoTexture;
      const bytes = (tex?.getInternalTexture() as unknown as { _buffer?: unknown } | null)?._buffer;
      if (!(bytes instanceof Uint8Array)) continue;
      const bmp = await createImageBitmap(new Blob([bytes as BlobPart]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const cv = document.createElement('canvas');
      cv.width = bmp.width;
      cv.height = bmp.height;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      if (!ctx) return undefined;
      ctx.drawImage(bmp, 0, 0);
      bmp.close();
      return { w: cv.width, h: cv.height, data: ctx.getImageData(0, 0, cv.width, cv.height).data };
    }
  } catch {
    // no palette: windows are simply not detected
  }
  return undefined;
}

// =================================================================================================== handle
export class BabylonModelHandle implements ModelHandle {
  readonly root: TransformNode;
  private visible = true;
  private nodes: TransformNode[] = [];
  private groups: AnimationGroup[] = [];
  private meshes: AbstractMesh[] = [];
  private current: AnimationGroup | null = null;
  private pendingAnim: { name: string; loop: boolean; fade: number } | null = null;
  private tint: number | null = null;
  private ownMats: Material[] = [];
  private disposed = false;
  private paused = false;
  private attached = false;
  private attachCbs: Array<() => void> = [];
  private fallback: Mesh | null = null;
  private clips: string[] = [];

  constructor(private readonly port: BabylonRenderPort, readonly assetId: string, private readonly def: AssetDef | undefined) {
    this.root = new TransformNode(`asset:${assetId}`, port.scene);
  }

  /** Meshes of this instance (empty until attached). */
  get instanceMeshes(): readonly AbstractMesh[] {
    return this.meshes;
  }

  /** Runs `cb` once the model is attached (immediately when it already is). */
  whenAttached(cb: () => void): void {
    if (this.attached) cb();
    else this.attachCbs.push(cb);
  }

  attach(e: Entry | null): void {
    if (this.disposed) return;
    try {
      this.attachInner(e);
    } finally {
      this.attached = true;
      const cbs = this.attachCbs.splice(0);
      for (const f of cbs) f();
    }
  }

  private attachInner(e: Entry | null): void {
    if (!e || !e.container) {
      const fb = this.port.fallbackBox(this.def);
      fb.mesh.parent = this.root;
      fb.local.decompose(fb.mesh.scaling, undefined, fb.mesh.position);
      this.fallback = fb.mesh;
      this.port.meshHook?.(fb.mesh, true);
      return;
    }
    const inst = e.container.instantiateModelsToScene((n) => n, false, { doNotInstantiate: true });
    this.clips = e.clips;
    for (const n of inst.rootNodes) {
      n.parent = this.root;
      this.nodes.push(n as TransformNode);
      for (const m of n.getChildMeshes(false)) this.meshes.push(m);
      if (n instanceof AbstractMesh) this.meshes.push(n);
    }
    this.groups = inst.animationGroups;
    const tags = this.def?.tags ?? [];
    // skinned crowd characters skip the shadow pass (each primitive would be re-drawn per cascade); Tim Tim and vehicles cast
    const cast = tags.includes('player') || (!tags.includes('character') && (this.def?.box?.[4] ?? 9) >= 1.2);
    for (const m of this.meshes) {
      m.isPickable = false;
      m.receiveShadows = true;
      this.port.meshHook?.(m, cast);
    }
    if (!this.visible) this.root.setEnabled(false);
    if (this.tint !== null) this.applyTint();
    if (this.pendingAnim) this.playAnim(this.pendingAnim.name, this.pendingAnim.loop, this.pendingAnim.fade);
  }

  /** Finds a node (e.g. a skeleton joint) of this instance by name; null before the model is attached. */
  findNode(name: string): TransformNode | null {
    return this.root.getChildTransformNodes(false, (n) => n.name === name)[0] ?? null;
  }

  setTransform(t: Transform): void {
    const p = placement(this.def ?? { scale: 1, pivotY: 0, yawOffset: 0 }, t);
    this.root.position.set(p.x, p.y, p.z);
    this.root.rotation.y = p.yaw;
    this.root.scaling.setAll(p.scale);
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.root.setEnabled(v);
  }

  /** Freeze / resume the current clip (crowd LOD: far skinned characters stop paying for skeleton updates). */
  setAnimPaused(paused: boolean): void {
    if (paused === this.paused) return;
    this.paused = paused;
    if (paused) this.current?.pause();
    else {
      const p = this.pendingAnim;
      this.current?.stop();
      this.current = null;
      if (p) this.playAnim(p.name, p.loop, 0.1);
    }
  }

  playAnim(name: string, loop = true, fade = 0.2): boolean {
    this.pendingAnim = { name, loop, fade };
    if (this.paused && this.groups.length) return true;
    if (!this.groups.length) return this.def?.anims?.some((a) => a.toLowerCase() === name.toLowerCase()) ?? this.clips.some((c) => c.toLowerCase() === name.toLowerCase());
    const lc = name.toLowerCase();
    // instantiated groups keep the source name (possibly suffixed by the loader), so match case-insensitively
    const next = this.groups.find((g) => g.name === name) ?? this.groups.find((g) => g.name.toLowerCase() === lc) ?? this.groups.find((g) => g.name.toLowerCase().includes(lc));
    if (!next) return false;
    if (next === this.current) return true;
    next.enableBlending = true;
    next.blendingSpeed = Math.min(0.5, 1 / Math.max(3, fade * 60));
    if (this.current) this.current.stop();
    next.start(loop, 1, next.from, next.to, false);
    this.current = next;
    return true;
  }

  setTint(hexColor: number): void {
    this.tint = hexColor;
    this.applyTint();
  }

  private applyTint(): void {
    if (this.tint === null || !this.meshes.length) return;
    const c = Color3.FromHexString('#' + this.tint.toString(16).padStart(6, '0')).toLinearSpace();
    const done = new Map<Material, PBRMaterial>();
    for (const m of this.meshes) {
      const src = m.material;
      if (!src || src.getClassName() !== 'PBRMaterial') continue;
      let own = done.get(src) ?? (this.ownMats.includes(src) ? (src as PBRMaterial) : undefined);
      if (!own) {
        own = (src as PBRMaterial).clone(`${src.name}:tint`);
        own.metadata = { baseColor: (src as PBRMaterial).albedoColor.clone() };
        done.set(src, own);
        this.ownMats.push(own);
      }
      m.material = own;
      const base = (own.metadata as { baseColor: Color3 }).baseColor;
      own.albedoColor = base.multiply(c);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const g of this.groups) g.dispose();
    this.root.dispose(false, false);
    for (const m of this.ownMats) m.dispose(false, false);
    this.ownMats = [];
    this.fallback?.dispose();
  }
}

// =================================================================================================== batch
interface Carrier {
  mesh: Mesh;
  local: Matrix;
}

/** Thin-instanced batch: one carrier mesh per glTF primitive, instance matrix = primitive-local x placement. */
export class BabylonBatch implements InstanceBatch {
  readonly count: number;
  /** Carrier meshes (for chunk hiding / culling control). */
  readonly meshes: Mesh[] = [];
  private carriers: Carrier[] = [];
  private readonly xf: Transform[];
  private readonly vis: boolean[];
  private disposed = false;
  private enabled = true;

  constructor(
    private readonly port: BabylonRenderPort,
    readonly assetId: string,
    private readonly def: AssetDef | undefined,
    transforms: readonly Transform[],
    private readonly tints?: readonly (number | undefined)[],
    private readonly isStatic = false,
  ) {
    this.count = transforms.length;
    this.xf = transforms.map((t) => ({ ...t, pos: { ...t.pos } }));
    this.vis = transforms.map(() => true);
  }

  /** Create the carriers from a loaded entry (or fallback boxes). */
  build(e: Entry | null): void {
    if (this.disposed || this.count === 0) return;
    const scene = this.port.scene;
    if (!e || !e.container) {
      const fb = this.port.fallbackBox(this.def);
      this.carriers.push({ mesh: fb.mesh, local: fb.local });
    } else if (e.skinned) {
      // skinned meshes cannot be thin-instanced: nothing static should use them
      this.port.warnOnce(this.assetId, `[assets] "${this.assetId}" is skinned, cannot thin-instance`);
      return;
    } else {
      for (const src of e.container.meshes) {
        if (!(src instanceof Mesh) || src.getTotalVertices() === 0 || !src.material) continue;
        const carrier = src.clone(`${this.assetId}:${src.name}`, null, true);
        carrier.parent = null;
        carrier.position.setAll(0);
        carrier.rotationQuaternion = Quaternion.Identity();
        carrier.scaling.setAll(1);
        src.computeWorldMatrix(true);
        this.carriers.push({ mesh: carrier, local: src.getWorldMatrix().clone() });
      }
    }
    void scene;
    const casts = (this.def?.box?.[4] ?? 0) >= 2.8 && !/^(nature|city\.detail)\./.test(this.assetId);
    for (const c of this.carriers) {
      const buf = new Float32Array(this.count * 16);
      for (let i = 0; i < this.count; i++) this.compose(i, c.local).copyToArray(buf, i * 16);
      c.mesh.thinInstanceSetBuffer('matrix', buf, 16, false);
      if (this.tints && this.tints.some((t) => t !== undefined)) {
        const col = new Float32Array(this.count * 4);
        for (let i = 0; i < this.count; i++) {
          const t = this.tints[i];
          const k = t === undefined ? Color3.White() : Color3.FromHexString('#' + t.toString(16).padStart(6, '0')).toLinearSpace();
          col[i * 4] = k.r;
          col[i * 4 + 1] = k.g;
          col[i * 4 + 2] = k.b;
          col[i * 4 + 3] = 1;
        }
        c.mesh.thinInstanceSetBuffer('color', col, 4, true);
      }
      c.mesh.thinInstanceRefreshBoundingInfo(true);
      c.mesh.isPickable = false;
      c.mesh.receiveShadows = true;
      c.mesh.alwaysSelectAsActiveMesh = false;
      c.mesh.setEnabled(this.enabled);
      if (this.isStatic) {
        c.mesh.freezeWorldMatrix();
        c.mesh.doNotSyncBoundingInfo = true;
      }
      this.meshes.push(c.mesh);
      // only landmark-sized statics (buildings, big props, vehicles) cast: trees/furniture shadows cost 1-3 draws each
      this.port.meshHook?.(c.mesh, casts);
    }
  }

  private compose(i: number, local: Matrix): Matrix {
    const p = placement(this.def ?? { scale: 1, pivotY: 0, yawOffset: 0 }, this.xf[i] as Transform);
    Quaternion.RotationAxisToRef(Y, p.yaw, _q);
    _v.set(p.x, p.y, p.z);
    if (this.vis[i]) _s.setAll(p.scale);
    else _s.copyFrom(ZERO_SCALE);
    Matrix.ComposeToRef(_s, _q, _v, _p);
    return local.multiplyToRef(_p, _m);
  }

  /** Show/hide the whole batch (chunk culling by distance). */
  setEnabled(on: boolean): void {
    this.enabled = on;
    for (const m of this.meshes) m.setEnabled(on);
  }

  setTransform(i: number, t: Transform): void {
    this.xf[i] = { ...t, pos: { ...t.pos } };
    this.write(i);
  }

  setVisible(i: number, v: boolean): void {
    this.vis[i] = v;
    this.write(i);
  }

  /** Like setTransform but without uploading the buffer: call `commit()` once after a bulk update (pickups, crowds). */
  setTransformDeferred(i: number, t: Transform): void {
    this.xf[i] = { ...t, pos: { ...t.pos } };
    for (const c of this.carriers) c.mesh.thinInstanceSetMatrixAt(i, this.compose(i, c.local), false);
  }

  /** Upload the matrices written with `setTransformDeferred`. */
  commit(): void {
    for (const c of this.carriers) c.mesh.thinInstanceBufferUpdated('matrix');
  }

  private write(i: number): void {
    for (const c of this.carriers) c.mesh.thinInstanceSetMatrixAt(i, this.compose(i, c.local), true);
  }

  dispose(): void {
    this.disposed = true;
    for (const m of this.meshes) m.dispose(false, false);
    this.meshes.length = 0;
    this.carriers = [];
  }
}
