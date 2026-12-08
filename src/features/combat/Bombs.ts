import { V3 } from '../../core/math';
import type { BombView, ViewPort } from '../../engine/ports/ViewPort';
import type { Damageable, TargetRegistry } from '../../core/combat';
import type { EventBus } from '../../core/EventBus';
import type { GameEvents, Team } from '../../core/events';
import { BOMB } from '../../data/weapons';
import type { CombatFx } from './Effects';

/** Engine hooks for the bombs (injected). */
export interface BombPorts {
  targets: TargetRegistry;
  bus: EventBus<GameEvents>;
  fx: CombatFx;
  /** Distance to the first static blocker along the ray (Infinity when none). */
  blockerDistance(origin: V3, dir: V3, maxDist: number): number;
  /** Push dynamic props away from a blast. */
  pushProps(center: V3, radius: number): void;
  shake(amount: number, at: V3): void;
  noise(dur: number, volume: number, highpass: number): void;
  burst(at: V3, count: number, color: number, speed: number): void;
}

interface Bomb {
  view: BombView;
  pos: V3;
  vel: V3;
  fuse: number;
  by: Team;
  active: boolean;
}

const GRAVITY = 18;
const BALL_R = 0.2;
const POOL = 4;
const _d = new V3();
const _step = new V3();
const _hit: Damageable[] = [];

/** Thrown catnip bombs: arc, bounce, 1.6 s fuse, blast radius 5 m (SPEC F2). */
export class Bombs {
  private readonly pool: Bomb[] = [];

  constructor(views: ViewPort, private readonly ports: BombPorts) {
    for (let i = 0; i < POOL; i++) {
      const view = views.bomb();
      view.setVisible(false);
      this.pool.push({ view, pos: new V3(), vel: new V3(), fuse: 0, by: 'player', active: false });
    }
  }

  /** Lob a bomb from `origin` along the horizontal heading of `dir`, landing roughly `dist` m away. */
  throwBomb(origin: V3, dir: V3, dist: number, by: Team): void {
    let b = this.pool.find((p) => !p.active);
    if (!b) {
      // pool exhausted: detonate the oldest now to free a slot
      b = this.pool[0] as Bomb;
      this.explode(b);
    }
    b.active = true;
    b.by = by;
    b.fuse = BOMB.fuse;
    b.view.setVisible(true);
    b.pos.copy(origin);
    b.view.setPosition(b.pos.x, b.pos.y, b.pos.z);
    const h = Math.hypot(dir.x, dir.z) || 1;
    const speed = Math.min(14, Math.max(5, dist * 0.8));
    const up = 6.5;
    b.vel.set((dir.x / h) * speed, up, (dir.z / h) * speed);
  }

  update(dt: number): void {
    for (const b of this.pool) {
      if (!b.active) continue;
      b.fuse -= dt;
      const m = b;
      // hot-wire blink that speeds up towards the end
      const blink = Math.sin((BOMB.fuse - b.fuse) * (10 + (BOMB.fuse - b.fuse) * 14)) > 0;
      b.view.setBlink(blink);
      b.vel.y -= GRAVITY * dt;
      _step.copy(b.vel).multiplyScalar(dt);
      const len = _step.length();
      if (len > 1e-4) {
        _d.copy(_step).divideScalar(len);
        const wall = this.ports.blockerDistance(m.pos, _d, len + BALL_R);
        if (wall < len + BALL_R) {
          // bounce off the blocker: reflect the dominant axis crudely
          b.vel.x *= -0.35;
          b.vel.z *= -0.35;
          b.vel.y *= 0.5;
          _step.multiplyScalar(0);
        }
      }
      m.pos.add(_step);
      if (m.pos.y <= BALL_R) {
        m.pos.y = BALL_R;
        if (b.vel.y < 0) b.vel.y *= -0.35;
        b.vel.x *= 0.6;
        b.vel.z *= 0.6;
        if (Math.abs(b.vel.y) < 0.8) b.vel.y = 0;
      }
      b.view.setPosition(m.pos.x, m.pos.y, m.pos.z);
      if (b.fuse <= 0) this.explode(b);
    }
  }

  private explode(b: Bomb): void {
    b.active = false;
    b.view.setVisible(false);
    const p = b.pos.clone();
    const { targets, bus, fx } = this.ports;
    _hit.length = 0;
    targets.inRadius(p, BOMB.radius, (d) => {
      if (d.team !== b.by) _hit.push(d);
    });
    for (const d of _hit) {
      const dist = Math.hypot(d.pos.x - p.x, d.pos.z - p.z);
      const dmg = Math.round(BOMB.damage * (1 - 0.55 * Math.min(1, Math.max(0, dist - d.radius) / BOMB.radius)));
      _d.set(d.pos.x - p.x, 0.3, d.pos.z - p.z).normalize();
      targets.damage(d, dmg, b.by, _d);
    }
    bus.emit('explosion', { pos: p, radius: BOMB.radius, by: b.by });
    if (b.by === 'player') bus.emit('crime', { kind: 'explosion', pos: p.clone(), witnessed: false });
    fx.blast(p.clone().setY(Math.max(0.6, p.y)), BOMB.radius);
    this.ports.burst(p, 18, 0xffa030, 6);
    this.ports.burst(p, 10, 0x888888, 3);
    this.ports.pushProps(p, BOMB.radius);
    this.ports.shake(0.7, p);
    this.ports.noise(0.6, 0.55, 120);
  }
}
