import type { PlayerCar as Car } from '../entities/PlayerCar';
import { V3 } from '../core/math';
import type { CatPlayer } from '../entities/CatPlayer';
import type { PoliceAI } from '../entities/PoliceAI';
import type { EventBus } from '../core/EventBus';
import type { GameEvents } from '../core/events';
import type { Persistable } from '../core/Persistable';
import type { HUDManager, MinimapBlip } from '../ui/HUDManager';
import type { MissionId } from '../world/CityBuilder';
import type { GameWorld, PickupRecord } from '../world/GameWorld';
import type { ViewPort } from '../engine/ports/ViewPort';
import { RingMarker } from '../world/RingMarker';
import type { AudioManager } from './AudioManager';
import type { WantedSystem } from './WantedSystem';

export interface MissionHost {
  world: GameWorld;
  views: ViewPort;
  wanted: WantedSystem;
  police: PoliceAI;
  cat: CatPlayer;
  hud: HUDManager;
  audio: AudioManager;
  /** The red convertible that is brought to the start line for the drift run. */
  loaner: Car;
  addScore(n: number): void;
  /** Event bus (mission:completed / mission:failed). */
  bus: EventBus<GameEvents>;
}

/** Serialized 'missions' slice. */
export interface MissionSave {
  completed: string[];
  /** Best completion time per mission id, seconds. */
  best: Record<string, number>;
}

const MISSION_IDS: readonly MissionId[] = ['frenzy', 'getaway', 'drift'];

const FRENZY = { count: 15, time: 70, reward: 500, title: 'Golden Fish Frenzy' };
const GETAWAY = { survive: 45, hideTime: 50, stars: 3, reward: 600, title: 'Alley Cat Getaway' };
const DRIFT = { count: 10, time: 60, reward: 700, title: 'Coastal Drift Run', radius: 3.5 };

const _target = new V3();
const fmt = (s: number): string => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.ceil(Math.max(0, s) % 60) % 60).padStart(2, '0')}`;

/**
 * Three repeatable arcade missions, started by walking into the glowing rings:
 *   1. Golden Fish Frenzy (Fish Diner)  - collect 15 fish across rooftops and sidewalks before time runs out
 *   2. Alley Cat Getaway (Paw Store)    - survive a 3-star chase for 45 s, then lose the cops in the cardboard box
 *   3. Coastal Drift Run (beach start)  - drive the red convertible through 10 boulevard checkpoints
 */
export class MissionSystem implements Persistable<MissionSave> {
  readonly saveKey = 'missions';
  readonly saveVersion = 1;
  active: MissionId | null = null;
  /** Missions completed at least once. */
  readonly completed = new Set<MissionId>();
  /** Best completion times (seconds). */
  readonly best: Partial<Record<MissionId, number>> = {};

  private elapsed = 0;

  private timeLeft = 0;
  private phase: 'survive' | 'hide' | 'run' = 'run';
  private collected = 0;
  private cp: RingMarker[] = [];
  private cpIndex = 0;
  private dwell = 0;
  private readonly armed: Record<MissionId, boolean> = { frenzy: true, getaway: true, drift: true };

  constructor(private readonly host: MissionHost) {}

  // -------------------------------------------------------------------------- lifecycle
  update(dt: number): void {
    const { cat, world } = this.host;
    if (!this.active) {
      this.host.hud.setMission(null);
      let inside: MissionId | null = null;
      for (const id of Object.keys(world.rings) as MissionId[]) {
        const ring = world.rings[id];
        const hit = ring.contains(cat.pos.x, cat.pos.z);
        if (!hit) this.armed[id] = true; // must step out of a ring before it can fire again
        else if (this.armed[id]) inside = id;
      }
      this.dwell = inside ? this.dwell + dt : 0;
      if (inside && this.dwell > 0.7) this.start(inside);
      return;
    }

    this.elapsed += dt;
    switch (this.active) {
      case 'frenzy': this.updateFrenzy(dt); break;
      case 'getaway': this.updateGetaway(dt); break;
      case 'drift': this.updateDrift(dt); break;
    }
  }

  private start(id: MissionId): void {
    const h = this.host;
    this.active = id;
    this.elapsed = 0;
    this.dwell = 0;
    this.armed[id] = false;
    h.audio.play('bonus', 0.55);
    if (id === 'frenzy') {
      this.timeLeft = FRENZY.time;
      this.collected = 0;
      this.spawnFrenzyFish();
      h.hud.toast(`${FRENZY.title}!\nGrab ${FRENZY.count} golden fish`);
    } else if (id === 'getaway') {
      this.phase = 'survive';
      this.timeLeft = GETAWAY.survive;
      h.wanted.minStars = GETAWAY.stars;
      h.wanted.set(GETAWAY.stars);
      h.police.alert(h.cat.pos, 90);
      h.hud.toast(`${GETAWAY.title}!\nSurvive the chase`);
    } else {
      this.timeLeft = DRIFT.time;
      this.cpIndex = 0;
      this.buildCheckpoints();
      this.fetchLoaner();
      h.hud.toast(`${DRIFT.title}!\nJump in the red convertible (F)`);
    }
  }

  private finish(success: boolean, why = ''): void {
    const h = this.host;
    const id = this.active;
    if (!id) return;
    const reward = id === 'frenzy' ? FRENZY.reward : id === 'getaway' ? GETAWAY.reward : DRIFT.reward;
    if (success) {
      h.addScore(reward);
      h.audio.play('bonus', 1);
      h.hud.toast(`MISSION COMPLETE!\n+${reward}`, 3200);
      h.cat.heal(30);
      this.completed.add(id);
      const prev = this.best[id];
      if (prev === undefined || this.elapsed < prev) this.best[id] = this.elapsed;
    } else {
      h.hud.toast(`MISSION FAILED\n${why}`, 3000);
      h.audio.blip(220, 0.4, 'sawtooth', 0.15, 90);
    }
    h.world.pickups.removeByTag('frenzy');
    for (const c of this.cp) c.dispose();
    this.cp = [];
    h.wanted.minStars = 0;
    this.active = null;
    h.hud.setMission(null);
    if (success) h.bus.emit('mission:completed', { id });
    else h.bus.emit('mission:failed', { id, reason: why });
  }

  /** Position of the current objective (fish, next checkpoint, loaner car) or null. Scratch vector: copy it. */
  target(): V3 | null {
    const h = this.host;
    switch (this.active) {
      case 'frenzy': {
        let bd = Infinity;
        let found = false;
        for (const p of h.world.pickups.list) {
          if (!p.active || p.tag !== 'frenzy') continue;
          const d = (p.base.x - h.cat.pos.x) ** 2 + (p.base.z - h.cat.pos.z) ** 2;
          if (d < bd) {
            bd = d;
            _target.set(p.base.x, 0, p.base.z);
            found = true;
          }
        }
        return found ? _target : null;
      }
      case 'drift': {
        if (!h.cat.car) return _target.set(h.loaner.pos.x, 0, h.loaner.pos.z);
        const n = this.cp[this.cpIndex];
        return n ? _target.set(n.x, 0, n.z) : null;
      }
      default:
        return null;
    }
  }

  // ------------------------------------------------------------------------ Persistable
  serialize(): MissionSave {
    return { completed: [...this.completed], best: { ...this.best } };
  }

  deserialize(data: unknown): void {
    this.reset();
    if (typeof data !== 'object' || data === null) return;
    const d = data as Record<string, unknown>;
    if (Array.isArray(d['completed'])) for (const id of d['completed']) if (MISSION_IDS.includes(id as MissionId)) this.completed.add(id as MissionId);
    const best = d['best'];
    if (typeof best === 'object' && best !== null) {
      for (const id of MISSION_IDS) {
        const v = (best as Record<string, unknown>)[id];
        if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e5) this.best[id] = v;
      }
    }
  }

  reset(): void {
    this.fail('New game');
    this.completed.clear();
    for (const id of MISSION_IDS) delete this.best[id];
  }

  /** The cat was busted / died mid-mission. */
  fail(reason: string): void {
    if (this.active) this.finish(false, reason);
  }

  // ----------------------------------------------------------------------------- frenzy
  private spawnFrenzyFish(): void {
    const spots = [...this.host.world.fishSpots].sort(() => Math.random() - 0.5);
    const chosen: V3[] = [];
    for (const s of spots) {
      if (chosen.every((c) => Math.hypot(c.x - s.x, c.z - s.z) > 9)) chosen.push(s);
      if (chosen.length === FRENZY.count) break;
    }
    for (const s of spots) {
      if (chosen.length >= FRENZY.count) break;
      if (!chosen.includes(s)) chosen.push(s);
    }
    for (const s of chosen) this.host.world.pickups.add('fish', s.x, s.z, 'frenzy');
  }

  /** Called by the game when a fish is picked up. */
  onFish(p: PickupRecord): void {
    if (this.active !== 'frenzy' || p.tag !== 'frenzy') return;
    this.collected++;
    if (this.collected >= FRENZY.count) this.finish(true);
  }

  private updateFrenzy(dt: number): void {
    this.timeLeft -= dt;
    this.host.hud.setMission(FRENZY.title, `Golden fish: ${this.collected} / ${FRENZY.count}`, fmt(this.timeLeft), this.timeLeft < 10);
    if (this.timeLeft <= 0) this.finish(false, 'Time is up');
  }

  // ---------------------------------------------------------------------------- getaway
  private updateGetaway(dt: number): void {
    const h = this.host;
    this.timeLeft -= dt;
    if (this.phase === 'survive') {
      h.hud.setMission(GETAWAY.title, 'Survive the 3-star chase!', fmt(this.timeLeft), false);
      if (this.timeLeft <= 0) {
        this.phase = 'hide';
        this.timeLeft = GETAWAY.hideTime;
        h.wanted.minStars = 0; // stars may fall again now
        h.audio.play('meow', 0.8);
        h.hud.toast('Now lose them!\nHide in the cardboard box (C)', 3200);
      }
    } else {
      const hidden = h.wanted.hidden;
      const text = h.cat.boxed
        ? hidden < 4
          ? `Stay hidden… ${Math.ceil(4 - hidden)}s`
          : 'They are losing you!'
        : 'Break line of sight, then press C';
      h.hud.setMission(GETAWAY.title, text, fmt(this.timeLeft), this.timeLeft < 10);
      if (h.wanted.stars === 0) this.finish(true);
      else if (this.timeLeft <= 0) this.finish(false, 'The bulldogs found you');
    }
  }

  // -------------------------------------------------------------------------------- drift
  private buildCheckpoints(): void {
    const { world, views } = this.host;
    const z0 = world.boulevardZ;
    for (let i = 0; i < DRIFT.count; i++) {
      const x = -80 + i * 18;
      const z = z0 + (i % 2 === 0 ? -1.8 : 1.8);
      const ring = new RingMarker(views.ring(x, z, DRIFT.radius, 0xffcf4a), x, z, DRIFT.radius);
      this.cp.push(ring);
    }
    this.refreshCheckpointVisibility();
  }

  private refreshCheckpointVisibility(): void {
    this.cp.forEach((c, i) => c.setVisible(i >= this.cpIndex && i <= this.cpIndex + 2));
  }

  private fetchLoaner(): void {
    const { cat, loaner, world } = this.host;
    if (cat.car) return; // already driving something
    const start = world.rings.drift;
    loaner.teleport(start.x + 5, world.boulevardZ + 1.4, Math.PI / 2);
    loaner.syncVisual(world.collision);
  }

  private updateDrift(dt: number): void {
    const h = this.host;
    this.timeLeft -= dt;
    const car = h.cat.car;
    const next = this.cp[this.cpIndex];
    if (car && next && next.contains(car.pos.x, car.pos.z)) {
      this.cpIndex++;
      h.audio.blip(660 + this.cpIndex * 55, 0.16, 'triangle', 0.16);
      h.audio.blip(990 + this.cpIndex * 55, 0.2, 'triangle', 0.1);
      next.setVisible(false);
      this.refreshCheckpointVisibility();
      if (this.cpIndex >= DRIFT.count) {
        this.finish(true);
        return;
      }
    }
    const text = car ? `Checkpoint ${this.cpIndex + 1} / ${DRIFT.count}` : 'Get in the red convertible (F)';
    h.hud.setMission(DRIFT.title, text, fmt(this.timeLeft), this.timeLeft < 10);
    if (this.timeLeft <= 0) this.finish(false, 'Time is up');
  }

  // ---------------------------------------------------------------------------- minimap
  blips(): MinimapBlip[] {
    const out: MinimapBlip[] = [];
    if (!this.active) {
      const c: Record<MissionId, string> = { frenzy: '#ff4fa3', getaway: '#3de8ff', drift: '#ffcf4a' };
      for (const id of Object.keys(this.host.world.rings) as MissionId[]) {
        const r = this.host.world.rings[id];
        out.push({ x: r.x, z: r.z, kind: 'ring', color: c[id] });
      }
    } else if (this.active === 'drift') {
      const n = this.cp[this.cpIndex];
      if (n) out.push({ x: n.x, z: n.z, kind: 'target', color: '#ffcf4a' });
    }
    return out;
  }
}
