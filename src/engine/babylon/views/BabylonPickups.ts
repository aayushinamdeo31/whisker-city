import { V3, type Vec2, type Vec3 } from '../../../core/math';
import type { CollisionSystem } from '../../../systems/CollisionSystem';
import type { GamePickups, PickupRecord } from '../../../world/GameWorld';
import type { FxPort } from '../../ports/FxPort';
import type { BabylonBatch, BabylonRenderPort } from '../BabylonRenderPort';

type Kind = PickupRecord['kind'];
type Tag = PickupRecord['tag'];

interface Rec extends PickupRecord {
  base: V3;
}

/** Visual spec per pickup visual: round-2 `pp-food` / props glTFs, scaled up so they read at street distance. */
interface Look {
  id: string;
  /** Spawn-scale multiplier on the asset's own scale. */
  k: number;
  /** Height of the model at spawn scale 1 (centres it on the hover point). */
  h: number;
  slots: number;
}
const LOOKS = {
  fish: { id: 'pickup.fish_gold', k: 1.5, h: 0.208, slots: 128 },
  loot: { id: 'pickup.fish', k: 1.5, h: 0.182, slots: 32 },
  milk: { id: 'pickup.milk', k: 1.7, h: 0.4, slots: 48 },
  yarn: { id: 'pickup.yarn', k: 1.9, h: 0.3, slots: 48 },
} satisfies Record<string, Look>;
type LookKey = keyof typeof LOOKS;
const COLORS: Record<Kind, number> = { fish: 0xffd34a, milk: 0x9ad8ff, yarn: 0xff6fc4 };
const NEAR2 = 85 * 85;
const HIDDEN = { pos: { x: 0, y: -50, z: 0 }, scale: 0 };
const _xf = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, scale: 1 };
const _counts: Record<LookKey, number> = { fish: 0, loot: 0, milk: 0, yarn: 0 };

const lookOf = (p: Rec): LookKey => (p.kind === 'fish' ? (p.tag === 'loot' ? 'loot' : 'fish') : p.kind);

/**
 * Collectible field on Babylon (ADR-002 M3b): the engine-neutral logic of PickupField with each pickup kind drawn as one
 * thin-instanced glTF batch (bob + spin written for the pickups within 85 m, one buffer upload per batch per frame).
 */
export class BabylonPickups implements GamePickups {
  readonly list: Rec[] = [];
  private readonly batches = new Map<LookKey, BabylonBatch>();
  private readonly shown = new Map<LookKey, number>();

  constructor(
    port: BabylonRenderPort,
    private readonly collision: CollisionSystem,
    private readonly fx: FxPort,
  ) {
    for (const key of Object.keys(LOOKS) as LookKey[]) {
      const look = LOOKS[key];
      if (!port.has(look.id)) continue;
      const hidden = Array.from({ length: look.slots }, () => ({ pos: { ...HIDDEN.pos }, scale: 0 }));
      const batch = port.spawnInstancedTinted(look.id, hidden);
      for (const m of batch.meshes) {
        m.alwaysSelectAsActiveMesh = true;
        // collectibles glow a little so a yarn ball is not a dark ball at night
        const mat = m.material as { getClassName(): string; albedoTexture?: unknown; emissiveTexture?: unknown; emissiveColor?: { set(r: number, g: number, b: number): void } } | null;
        if (mat && mat.getClassName() === 'PBRMaterial' && mat.emissiveColor) {
          mat.emissiveTexture = mat.albedoTexture ?? null;
          mat.emissiveColor.set(0.5, 0.5, 0.5);
        }
      }
      this.batches.set(key, batch);
      this.shown.set(key, 0);
    }
  }

  add(kind: Kind, x: number, z: number, tag: Tag = 'ambient', groundOverride?: number): Rec {
    const ground = groundOverride ?? this.collision.groundHeight(x, z, 99, 0);
    const p: Rec = { kind, tag, base: new V3(x, ground + 0.95, z), active: true, respawnIn: 0, attracted: false, phase: Math.random() * 6.28 };
    this.list.push(p);
    return p;
  }

  update(dt: number, t: number, target: Vec3 | null): void {
    const counts = _counts;
    counts.fish = counts.loot = counts.milk = counts.yarn = 0;
    for (const p of this.list) {
      if (!p.active) {
        if (p.tag === 'ambient' && p.respawnIn > 0) {
          p.respawnIn -= dt;
          if (p.respawnIn <= 0) this.setActive(p, true);
        }
        continue;
      }
      if (target && !p.attracted && (p.base.x - target.x) ** 2 + (p.base.z - target.z) ** 2 > NEAR2) continue;
      if (p.attracted && target) {
        const dx = target.x - p.base.x;
        const dz = target.z - p.base.z;
        const dy = target.y + 0.8 - p.base.y;
        const d = Math.hypot(dx, dy, dz) || 1;
        const s = Math.min(d, 16 * dt);
        p.base.x += (dx / d) * s;
        p.base.y += (dy / d) * s;
        p.base.z += (dz / d) * s;
      }
      const key = lookOf(p);
      const batch = this.batches.get(key);
      if (!batch) continue;
      const look: Look = LOOKS[key];
      const i = counts[key];
      if (i >= look.slots) continue;
      counts[key] = i + 1;
      const bob = p.attracted ? 0 : Math.sin(t * 2.6 + p.phase) * 0.14;
      _xf.pos.x = p.base.x;
      _xf.pos.y = p.base.y + bob - (look.h * look.k) / 2;
      _xf.pos.z = p.base.z;
      _xf.yaw = t * 1.6 + p.phase;
      _xf.scale = look.k;
      batch.setTransformDeferred(i, _xf);
    }
    for (const [key, batch] of this.batches) {
      const n = counts[key];
      const prev = this.shown.get(key) ?? 0;
      for (let i = n; i < prev; i++) batch.setTransformDeferred(i, HIDDEN);
      this.shown.set(key, n);
      if (n > 0 || prev > 0) batch.commit();
    }
  }

  private setActive(p: Rec, on: boolean): void {
    p.active = on;
    p.attracted = false;
  }

  collect(pos: Vec3, radius = 1.35): Rec[] {
    const got: Rec[] = [];
    for (const p of this.list) {
      if (!p.active) continue;
      const near = Math.hypot(p.base.x - pos.x, p.base.z - pos.z) <= (p.attracted ? 1.6 : radius);
      const dy = Math.abs(p.base.y - (pos.y + 0.9));
      if (near && (dy < 1.9 || p.attracted)) {
        this.setActive(p, false);
        p.respawnIn = 55;
        this.fx.burst({ x: p.base.x, y: p.base.y, z: p.base.z }, 9, COLORS[p.kind], 3, true, 4);
        got.push(p);
      }
    }
    return got;
  }

  swat(origin: Vec3, facing: Vec2, reach: number): number {
    let n = 0;
    for (const p of this.list) {
      if (!p.active || p.attracted) continue;
      const dx = p.base.x - origin.x;
      const dz = p.base.z - origin.z;
      const d = Math.hypot(dx, dz);
      if (d > reach * 1.6 || Math.abs(p.base.y - origin.y - 0.9) > 2.2) continue;
      if (d < 1.2 || (dx * facing.x + dz * facing.y) / (d || 1) > 0.2) {
        p.attracted = true;
        n++;
      }
    }
    return n;
  }

  remove(p: PickupRecord): void {
    const i = this.list.indexOf(p as Rec);
    if (i >= 0) this.list.splice(i, 1);
  }

  removeByTag(tag: Tag): void {
    for (const p of [...this.list]) if (p.tag === tag) this.remove(p);
  }

  count(tag: Tag): number {
    return this.list.reduce((n, p) => n + (p.tag === tag && p.active ? 1 : 0), 0);
  }
}
