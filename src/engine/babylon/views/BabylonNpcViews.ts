import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { SphereBuilder } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { QualityTier } from '../../../core/Quality';
import type { CharacterAnim } from '../../ports/CharacterPort';
import type { NpcView, NpcViewKind, NpcViews, SwarmView } from '../../ports/ViewPort';
import { resolveClip } from '../../shared/clipMap';
import type { ViewContext } from '../BabylonCatView';
import { BabylonModelHandle } from '../BabylonRenderPort';
import { CROWD_CAP, CROWD_CULL_DIST, rankCrowd, type CrowdMember } from './crowdLod';

/** Round-2 / M2b asset ids per NPC archetype (variant picks one; the first existing ids are used). */
export const NPC_ASSETS: Record<NpcViewKind, readonly string[]> = {
  citizen: ['char.cat_ginger', 'char.cat_grey', 'char.cat_black', 'char.cat_cream', 'char.cat_calico', 'char.cat_siamese', 'char.cat_chunky', 'char.cat_chunky_grey'],
  tinker: ['char.tinker_bot', 'char.tinker_bot', 'char.tinker_gunner', 'char.tinker_crawler'],
  bilge_rat: ['char.rat', 'char.rat_dark'],
};
/** The glTF rats are ~0.25 m tall (a rat next to a 0.55 m cat): scale them up so they read from the camera. */
const KIND_SCALE: Record<NpcViewKind, number> = { citizen: 1.1, tinker: 1, bilge_rat: 2.1 };
/** Every id the NPC and swarm views may spawn (preloaded behind the loading bar). */
export const NPC_VIEW_ASSET_IDS: readonly string[] = [...new Set([...Object.values(NPC_ASSETS).flat(), 'char.gloomite_slime', 'char.gloomite_blob'])];

/** Where the camera is (XZ), read by the crowd LOD. */
export type CameraPos = () => { x: number; z: number };

/** One pooled skinned NPC: pose, clip selection and crowd LOD state. */
class GltfNpcView implements NpcView, CrowdMember {
  d2 = 0;
  full = true;
  animTime = -1;
  private x = 0;
  private y = 0;
  private z = 0;
  private yaw = 0;
  private roll = 0;
  private scale = 1;
  private wanted = true;
  private enabled = true;
  private current: CharacterAnim | null = null;
  private want: CharacterAnim = 'idle';
  private paused = false;
  private dead = false;
  private readonly clips: readonly string[] | undefined;
  private readonly xf = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, scale: 1 };

  constructor(
    readonly model: BabylonModelHandle,
    assetId: string,
    private readonly kindScale: number,
    ctx: ViewContext,
    private readonly cam: CameraPos,
    private readonly crowd: Crowd,
  ) {
    this.clips = ctx.port.def(assetId)?.anims;
  }

  /** Reset for reuse from the pool. */
  reset(): void {
    this.current = null;
    this.want = 'idle';
    this.dead = false;
    this.roll = 0;
    this.animTime = -1;
    this.full = true;
    this.wanted = true;
    this.applyEnabled(true);
  }

  setVisible(v: boolean): void {
    this.wanted = v;
    this.applyEnabled(v && this.d2 <= CROWD_CULL_DIST * CROWD_CULL_DIST);
  }

  private applyEnabled(on: boolean): void {
    if (on === this.enabled) return;
    this.enabled = on;
    this.model.setVisible(on);
  }

  setPose(x: number, y: number, z: number, roll: number, scale: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.scale = scale;
    const c = this.cam();
    this.d2 = (x - c.x) ** 2 + (z - c.z) ** 2;
    this.applyEnabled(this.wanted && this.d2 <= CROWD_CULL_DIST * CROWD_CULL_DIST);
    if (roll > 0.01 && !this.dead) {
      // KO: play the Death clip once (it already falls over; the procedural roll would double it)
      this.dead = true;
      this.setPaused(false);
      const clip = resolveClip(this.clips, 'death');
      if (clip) this.model.playAnim(clip, false, 0.05);
      this.current = 'death';
    }
    this.roll = this.dead && this.current === 'death' && resolveClip(this.clips, 'death') ? 0 : roll;
    this.apply();
  }

  animate(_dt: number, time: number, speed: number, yaw: number): void {
    this.yaw = yaw;
    this.apply();
    this.crowd.frame(time);
    this.animTime = time;
    this.want = speed > 4.5 ? 'run' : speed > 0.4 ? 'walk' : 'idle';
    this.setPaused(!this.full);
    if (this.full && this.want !== this.current) {
      this.current = this.want;
      const clip = resolveClip(this.clips, this.want);
      if (clip) this.model.playAnim(clip, true, 0.2);
    }
  }

  private setPaused(p: boolean): void {
    if (p === this.paused) return;
    this.paused = p;
    this.model.setAnimPaused(p);
  }

  private apply(): void {
    const t = this.xf;
    t.pos.x = this.x;
    t.pos.y = this.y;
    t.pos.z = this.z;
    t.yaw = this.yaw;
    t.scale = this.scale * this.kindScale;
    this.model.setTransform(t);
    this.model.root.rotation.z = this.roll;
  }
}

/** Tracks the live skinned NPCs and ranks them once per frame (nearest `cap` animate; the rest freeze). */
class Crowd {
  readonly members = new Set<GltfNpcView>();
  private time = -1;
  private readonly scratch: GltfNpcView[] = [];

  constructor(private readonly cap: number) {}

  /** First animate call of a new frame: rank last frame's animated members. */
  frame(time: number): void {
    if (time === this.time) return;
    const prev = this.time;
    this.time = time;
    this.scratch.length = 0;
    for (const m of this.members) if (m.animTime === prev) this.scratch.push(m);
    rankCrowd(this.scratch, this.cap);
  }
}

/** Pooled glTF NPC visuals with crowd LOD, plus the Gloomite swarm. */
export class BabylonNpcViews implements NpcViews {
  private readonly free = new Map<string, GltfNpcView[]>();
  private readonly crowd: Crowd;
  private readonly gloomCap: number;

  constructor(private readonly ctx: ViewContext, tier: QualityTier, private readonly cam: CameraPos) {
    this.crowd = new Crowd(CROWD_CAP[tier]);
    this.gloomCap = tier === 'high' ? 10 : tier === 'medium' ? 6 : 4;
  }

  acquire(kind: NpcViewKind, variant: number, _hero: boolean): { key: string; view: NpcView } {
    const ids = NPC_ASSETS[kind].filter((i) => this.ctx.port.has(i));
    const id = (ids.length ? ids[variant % ids.length] : NPC_ASSETS[kind][0]) as string;
    const key = `${kind}:${id}`;
    let v = this.free.get(key)?.pop();
    if (!v) {
      const model = this.ctx.port.spawn(id, { pos: { x: 0, y: -50, z: 0 } }) as BabylonModelHandle;
      v = new GltfNpcView(model, id, KIND_SCALE[kind], this.ctx, this.cam, this.crowd);
      this.crowd.members.add(v);
    }
    v.reset();
    return { key, view: v };
  }

  release(key: string, view: NpcView): void {
    const v = view as GltfNpcView;
    v.setVisible(false);
    let list = this.free.get(key);
    if (!list) this.free.set(key, (list = []));
    list.push(v);
  }

  swarm(capacity: number): SwarmView {
    return new GltfSwarm(this.ctx, capacity, this.gloomCap, this.cam);
  }
}

const Y = new Vector3(0, 1, 0);

/**
 * Gloomite swarm: the nearest few swarmlings are animated slime glTFs, the rest are one thin-instanced purple blob so a
 * big swarm costs one extra draw call.
 */
class GltfSwarm implements SwarmView {
  private readonly px: Float32Array;
  private readonly handles: BabylonModelHandle[] = [];
  private readonly blob;
  private readonly buf: Float32Array;
  private n = 0;
  private readonly order: number[] = [];
  private readonly m = new Matrix();
  private readonly q = new Quaternion();
  private readonly s = new Vector3();
  private readonly p = new Vector3();
  private readonly xf = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, scale: 1 };

  constructor(ctx: ViewContext, private readonly capacity: number, handleCap: number, private readonly cam: CameraPos) {
    this.px = new Float32Array(capacity * 6);
    const id = ctx.port.has('char.gloomite_slime') ? 'char.gloomite_slime' : null;
    if (id) {
      for (let i = 0; i < Math.min(handleCap, capacity); i++) {
        const h = ctx.port.spawn(id, { pos: { x: 0, y: -50, z: 0 } }) as BabylonModelHandle;
        h.setVisible(false);
        h.playAnim('Walk', true, 0);
        this.handles.push(h);
      }
    }
    this.blob = SphereBuilder.CreateSphere('gloomite', { diameter: 0.5, segments: 6 }, ctx.scene);
    // far swarmlings: flat slime-green, unlit (an emissive StandardMaterial rendered black under the M3c lighting)
    const mat = new PBRMaterial('gloomite', ctx.scene);
    mat.unlit = true;
    mat.albedoColor = new Color3(0.28, 0.72, 0.3).toLinearSpace();
    this.blob.material = mat;
    this.blob.alwaysSelectAsActiveMesh = true;
    this.blob.isPickable = false;
    this.buf = new Float32Array(capacity * 16);
    this.blob.thinInstanceSetBuffer('matrix', this.buf, 16, false);
    this.blob.thinInstanceCount = 0;
  }

  begin(): void {
    this.n = 0;
  }

  push(x: number, y: number, z: number, yaw: number, scale: number, bob: number): void {
    if (this.n >= this.capacity) return;
    const o = this.n * 6;
    this.px[o] = x;
    this.px[o + 1] = y;
    this.px[o + 2] = z;
    this.px[o + 3] = yaw;
    this.px[o + 4] = scale;
    this.px[o + 5] = bob;
    this.n++;
  }

  end(): void {
    const c = this.cam();
    const px = this.px;
    this.order.length = 0;
    for (let i = 0; i < this.n; i++) this.order.push(i);
    this.order.sort((a, b) => (px[a * 6] as number - c.x) ** 2 + (px[a * 6 + 2] as number - c.z) ** 2 - ((px[b * 6] as number - c.x) ** 2 + (px[b * 6 + 2] as number - c.z) ** 2));
    let blobs = 0;
    const hn = this.handles.length;
    for (let k = 0; k < this.order.length; k++) {
      const o = (this.order[k] as number) * 6;
      const x = px[o] as number, y = px[o + 1] as number, z = px[o + 2] as number;
      const yaw = px[o + 3] as number, sc = px[o + 4] as number, bob = px[o + 5] as number;
      const near = (x - c.x) ** 2 + (z - c.z) ** 2 < 45 * 45;
      if (k < hn && near) {
        const h = this.handles[k] as BabylonModelHandle;
        h.setVisible(true);
        this.xf.pos.x = x;
        this.xf.pos.y = y;
        this.xf.pos.z = z;
        this.xf.yaw = yaw;
        this.xf.scale = sc;
        h.setTransform(this.xf);
      } else {
        Quaternion.RotationAxisToRef(Y, yaw, this.q);
        this.s.setAll(sc);
        this.p.set(x, y + 0.25 + bob * 0.2, z);
        Matrix.ComposeToRef(this.s, this.q, this.p, this.m);
        this.m.copyToArray(this.buf, blobs * 16);
        blobs++;
      }
    }
    for (let k = Math.min(this.order.length, hn); k < hn; k++) (this.handles[k] as BabylonModelHandle).setVisible(false);
    this.blob.thinInstanceCount = blobs;
    this.blob.thinInstanceBufferUpdated('matrix');
  }
}
