import { CAT } from '../../core/constants';
import type { HitResult, WeaponService } from '../../core/combat';
import { V3, type Vec3 } from '../../core/math';
import type { GameContext } from '../../core/GameContext';
import type { GameSystem } from '../../core/System';
import { MELEE, PLAYER_HEALTH, SAVE, TARGETS, WEAPONS as WEAPONS_TOKEN, NPCS } from '../../core/tokens';
import { weaponById, WEAPONS, type WeaponDef } from '../../data/weapons';
import type { WeaponView } from '../../engine/ports/ViewPort';
import { RAPIER } from '../../systems/Physics';
import { Bombs } from './Bombs';
import { runDeath } from './DeathFlow';
import { CombatFx } from './Effects';
import { Melee } from './MeleeService';
import { PlayerDamageable, PlayerHealthCore } from './PlayerHealth';
import { PoliceCombatBridge } from './PoliceCombatBridge';
import { TargetRegistryImpl } from './TargetRegistryImpl';
import { WantedBridge } from './WantedBridge';
import { Loadout, wantsClawSwipe } from './WeaponRules';
import { WITNESS } from './WantedRules';

/** Soft lock-on cone half-angle (SPEC F2: a 35 degree cone either side of the aim line). */
const LOCK_HALF_ANGLE = (35 * Math.PI) / 180;
const MUZZLE_HEIGHT = 0.5;

const _aim = new V3();
const _origin = new V3();
const _dir = new V3();
const _pellet = new V3();
const _end = new V3();
const _proj = { x: 0, y: 0, z: 0 };
const _screen = { x: 0, y: 0 };
const _tmp = new V3();
const _hit: HitResult = { target: null, point: new V3(), distance: 0 };

interface PelletHit {
  target: import('../../core/combat').Damageable;
  dmg: number;
  dir: V3;
}

/**
 * Player combat: weapon selection + firing (order 100), lock-on + reticle, claws damage, bombs,
 * armor/death routing, HUD weapon panel. Provides TARGETS, WEAPONS and PLAYER_HEALTH.
 */
export class WeaponSystem implements GameSystem {
  readonly id = 'combat';
  readonly order = 100;

  readonly loadout = new Loadout();
  readonly registry: TargetRegistryImpl;
  readonly health: PlayerHealthCore;
  private readonly fx: CombatFx;
  private readonly bombs: Bombs;
  private readonly wanted: WantedBridge;
  private readonly policeBridge: PoliceCombatBridge;
  private readonly model: WeaponView;
  private readonly rayObj = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  private readonly hits: PelletHit[] = [];
  private hitCount = 0;
  private readonly melee: Melee;
  private lockedId = '';
  private offs: (() => void)[] = [];

  constructor(private readonly ctx: GameContext) {
    const { world, physics, bus, audio } = ctx;
    this.fx = new CombatFx(ctx.engine.fx, audio);
    const blockerDistance = (o: V3, d: V3, max: number): number => {
      this.rayObj.origin.x = o.x;
      this.rayObj.origin.y = o.y;
      this.rayObj.origin.z = o.z;
      this.rayObj.dir.x = d.x;
      this.rayObj.dir.y = d.y;
      this.rayObj.dir.z = d.z;
      const hit = physics.world.castRay(this.rayObj, max, true, RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC | RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC);
      return hit ? hit.timeOfImpact : Infinity;
    };
    this.registry = new TargetRegistryImpl({
      bus,
      sightBlocked: (ax, az, bx, bz) => world.collision.sightBlocked(ax, az, bx, bz),
      blockerDistance,
    });
    this.health = new PlayerHealthCore({
      cat: ctx.cat,
      player: ctx.player,
      stars: () => ctx.wanted.stars,
      damaged: (amount, by, absorbed) => {
        bus.emit('player:damaged', { amount, source: by, armorAbsorbed: absorbed });
        // police damage already gets its flash/shake/sfx in Game; everything else gets it here
        if (by !== 'police') {
          ctx.hud.flashHit();
          ctx.engine.camera.addShake(0.2);
          audio.blip(150, 0.18, 'sawtooth', 0.2, 60);
        }
      },
      died: (outcome) => runDeath(ctx, outcome, () => (this.health.dying = false)),
    });
    this.bombs = new Bombs(ctx.engine.views, {
      targets: this.registry,
      bus,
      fx: this.fx,
      blockerDistance,
      pushProps: (c, r) => this.pushProps(c, r),
      shake: (a, at) => ctx.engine.camera.addShake(a * Math.max(0.15, 1 - at.distanceTo(ctx.cat.pos) / 40)),
      noise: (d, v, hp) => audio.noise(d, v, hp),
      burst: (at, n, color, speed) => ctx.engine.fx.burst(at, n, color, speed, true, 8),
    });
    this.wanted = new WantedBridge({
      now: () => ctx.time,
      copSees: (pos) => this.copSees(pos),
      citizensSee: (pos) => ctx.services.tryGet(NPCS)?.witnessesNear(pos, WITNESS.citizenRange) ?? 0,
      addStars: (n, pos) => {
        ctx.wanted.add(n);
        ctx.police.alert(pos, 55);
      },
    });
    this.policeBridge = new PoliceCombatBridge(ctx.police, this.registry);
    this.model = ctx.catView.weapon;
    this.melee = new Melee({
      swingSfx: () => {
        audio.play('meow', 0.75, 0.9 + Math.random() * 0.25);
        audio.noise(0.14, 0.14, 1800);
      },
      propSfx: (broken, tipped) => {
        if (broken) audio.noise(0.28, 0.3, 350);
        else if (tipped) audio.noise(0.2, 0.18, 500);
      },
      props: (o, f, r) => world.props.swipe(o, f, r),
      dropLoot: (p) => ctx.dropLoot(p),
      swatPickups: (o, f, r) => world.pickups.swat(o, f, r),
      police: (o, f, r) => ctx.police.swipe(o, f, r),
      policeHit: (cop) => {
        ctx.wanted.add(1);
        ctx.police.alert(ctx.cat.pos, 55);
        ctx.hud.toast(cop ? 'You swatted a Bulldog cop!\n+1 WANTED' : 'You clawed a cruiser!\n+1 WANTED', 1800);
      },
    });

    // services
    const svc: WeaponService = {
      give: (id, ammo) => this.loadout.give(id, ammo),
      addAmmo: (id, n) => this.loadout.addAmmo(id, n),
      owned: () => this.loadout.owned(),
      current: () => this.loadout.current,
      ammoOf: (id) => this.loadout.ammoOf(id),
      stripAmmo: (keep) => this.loadout.stripAmmo(keep),
    };
    ctx.services.provide(TARGETS, this.registry);
    ctx.services.provide(WEAPONS_TOKEN, svc);
    ctx.services.provide(PLAYER_HEALTH, this.health);
    ctx.services.provide(MELEE, this.melee);
    ctx.services.tryGet(SAVE)?.register(this.loadout);
    this.registry.add(new PlayerDamageable(ctx.cat, this.health));
    this.loadout.onChange = (id) => bus.emit('weapon:changed', { weaponId: id });

    // police shots at the player (hit damage is already in the PoliceReport)
    ctx.police.onShot = (u, hit) => {
      const p = ctx.cat.pos;
      _origin.set(u.pos.x, 1.2, u.pos.z);
      _end.set(p.x, p.y + 0.4, p.z);
      if (!hit) _end.add(_tmp.set(Math.random() - 0.5, Math.random() * 0.4, Math.random() - 0.5).multiplyScalar(2.2));
      this.fx.tracer(_origin, _end, 0xff8a70);
      this.fx.muzzleFlash(_origin, 0.4);
      if (_origin.distanceToSquared(p) < 45 * 45) this.fx.gunSfx(300, 0.14, 0.7);
      if (hit) this.fx.impact(_end, true);
    };
    this.offs.push(bus.on('crime', (e) => this.wanted.onCrime(e.kind, e.pos, e.witnessed)));
  }

  init(ctx: GameContext): void {
    const d = ctx.debug;
    d.register('giveWeapon', ((id: string) => {
      this.loadout.give(id);
      return this.loadout.serialize();
    }) as (...a: never[]) => unknown);
    d.register('fire', (() => this.fireNow()) as (...a: never[]) => unknown);
    d.register('targets', (() =>
      this.registry.list().map((t) => ({ id: t.id, team: t.team, hp: t.hp, pos: [t.pos.x, t.pos.y, t.pos.z] }))) as (...a: never[]) => unknown);
    d.register('setArmor', ((n: number) => {
      this.health.setArmor(Number(n));
      return this.health.armor;
    }) as (...a: never[]) => unknown);
    this.refreshHud(ctx);
  }

  onStart(ctx: GameContext): void {
    this.refreshHud(ctx);
  }

  update(dt: number, ctx: GameContext): void {
    const { cat, input, hud } = ctx;
    this.registry.refresh();
    this.loadout.tick(dt);
    this.wanted.update();

    // ---- selection
    for (let i = 1; i <= 5; i++) if (input.consume(`weapon${i}` as 'weapon1')) this.loadout.selectSlot(i);
    if (input.consume('weaponNext')) this.loadout.cycle(1);
    if (input.consume('weaponPrev')) this.loadout.cycle(-1);

    const canUse = !cat.car && !cat.boxed && !this.health.dying;
    const def = this.loadout.def;

    // ---- aim + lock-on
    const aimYaw = input.isTouch ? Math.atan2(cat.facing.x, cat.facing.y) : ctx.engine.camera.yaw;
    _aim.set(Math.sin(aimYaw), 0, Math.cos(aimYaw));
    let target: import('../../core/combat').Damageable | null = null;
    if (canUse && def.kind !== 'melee') {
      _origin.set(cat.pos.x, cat.pos.y + MUZZLE_HEIGHT, cat.pos.z);
      target = this.registry.acquire(_origin, _aim, def.range, LOCK_HALF_ANGLE, 'player');
    }
    this.updateReticle(ctx, target);

    // ---- firing + claws. Input routing (WP9, no monkey-patching): the interact system runs first (order 90)
    // and consumes 'interact' only while it has a prompt; whatever is left of 'interact' is a claw swipe.
    const fireEdge = input.consume('fire');
    const throwEdge = input.consume('throw');
    const swipeEdge = input.consume('swipe');
    const interactEdge = input.consume('interact');
    if (canUse) {
      if (def.kind !== 'melee') {
        const r = this.loadout.trigger(fireEdge, input.fireHeld);
        if (r === 'fired') this.shoot(ctx, def, target);
        else if (r === 'empty') this.fx.clickSfx();
      }
      if (throwEdge && this.loadout.tryThrow()) this.throwBomb(ctx, target);
      if (wantsClawSwipe({ swipeEdge, interactEdge, fireEdge, fireHeld: input.fireHeld, clawsOut: def.kind === 'melee' })) cat.trySwipe();
    }
    if (cat.events.swiped) {
      this.melee.swing(cat.swipeOrigin, cat.facing, CAT.swipeReach);
      this.clawHit(ctx);
    }

    this.bombs.update(dt);
    this.model.show(this.loadout.current, !cat.car && !cat.boxed && ctx.catView.visible);
    this.refreshHud(ctx);
    void hud;
  }

  /** Debug / test hook: fire the current weapon once (ignores input, respects ammo + cadence). */
  fireNow(): string {
    const { cat } = this.ctx;
    const def = this.loadout.def;
    if (cat.car || cat.boxed || def.kind === 'melee') return 'none';
    const yaw = Math.atan2(cat.facing.x, cat.facing.y);
    _aim.set(Math.sin(yaw), 0, Math.cos(yaw));
    _origin.set(cat.pos.x, cat.pos.y + MUZZLE_HEIGHT, cat.pos.z);
    const target = this.registry.acquire(_origin, _aim, def.range, LOCK_HALF_ANGLE, 'player');
    const r = this.loadout.trigger(true, false);
    if (r === 'fired') this.shoot(this.ctx, def, target);
    return r;
  }

  // ------------------------------------------------------------------------------ shooting
  private shoot(ctx: GameContext, def: WeaponDef, target: import('../../core/combat').Damageable | null): void {
    if (def.kind === 'thrown') {
      this.throwBomb(ctx, target);
      return;
    }
    const { cat } = ctx;
    this.muzzle(ctx, _origin);
    // base direction: at the locked target's chest, else along the aim line
    if (target) {
      _dir.set(target.pos.x, target.pos.y + target.height * 0.6, target.pos.z).sub(_origin).normalize();
    } else {
      _dir.copy(_aim);
    }
    // face the shot so the model matches the tracer
    cat.facing.set(_dir.x, _dir.z).normalize();
    this.hitCount = 0;
    for (let i = 0; i < def.pellets; i++) {
      _pellet.copy(_dir);
      if (def.spread > 0) {
        _pellet.x += (Math.random() * 2 - 1) * def.spread;
        _pellet.y += (Math.random() * 2 - 1) * def.spread * 0.6;
        _pellet.z += (Math.random() * 2 - 1) * def.spread;
        _pellet.normalize();
      }
      this.registry.hitscan(_origin, _pellet, def.range, 'player', _hit);
      if (_hit.target) this.accumulate(_hit.target, def.damage, _pellet);
      const hitSomething = _hit.target !== null || _hit.distance < def.range - 0.01;
      this.fx.tracer(_origin, hitSomething ? _hit.point : _end.copy(_pellet).multiplyScalar(def.range).add(_origin));
      if (hitSomething) this.fx.impact(_hit.point, _hit.target !== null);
    }
    for (let i = 0; i < this.hitCount; i++) {
      const h = this.hits[i] as PelletHit;
      this.registry.damage(h.target, h.dmg, 'player', h.dir);
    }
    this.fx.muzzleFlash(_origin, def.pellets > 1 ? 0.8 : 0.55);
    this.fx.gunSfx(def.sfx.freq, def.sfx.noise);
    ctx.engine.camera.addShake(def.pellets > 1 ? 0.12 : 0.05);
    _tmp.copy(_dir);
    ctx.bus.emit('weapon:fired', { weaponId: def.id, origin: _origin.clone(), dir: _tmp.clone() });
    ctx.bus.emit('crime', { kind: 'gunfire', pos: cat.pos.clone(), witnessed: false });
  }

  private accumulate(t: import('../../core/combat').Damageable, dmg: number, dir: V3): void {
    for (let i = 0; i < this.hitCount; i++) {
      const h = this.hits[i] as PelletHit;
      if (h.target === t) {
        h.dmg += dmg;
        return;
      }
    }
    const slot = this.hits[this.hitCount];
    if (slot) {
      slot.target = t;
      slot.dmg = dmg;
      slot.dir.copy(dir);
    } else {
      this.hits[this.hitCount] = { target: t, dmg, dir: dir.clone() };
    }
    this.hitCount++;
  }

  private throwBomb(ctx: GameContext, target: import('../../core/combat').Damageable | null): void {
    const { cat } = ctx;
    this.muzzle(ctx, _origin);
    _origin.y += 0.2;
    if (target) _dir.set(target.pos.x - _origin.x, 0, target.pos.z - _origin.z);
    else _dir.copy(_aim);
    const dist = target ? Math.min(18, Math.hypot(_dir.x, _dir.z)) : 12;
    cat.facing.set(_dir.x, _dir.z).normalize();
    this.bombs.throwBomb(_origin, _dir, dist, 'player');
    ctx.audio.blip(260, 0.12, 'triangle', 0.1, 520);
  }

  private clawHit(ctx: GameContext): void {
    const { cat } = ctx;
    const def = weaponById('claws') as WeaponDef;
    const fx = cat.facing.x;
    const fz = cat.facing.y;
    _origin.set(cat.pos.x, cat.pos.y + 0.4, cat.pos.z);
    this.hitCount = 0;
    this.registry.inRadius(_origin, def.range + 0.6, (d) => {
      if (d.team === 'player') return;
      const dx = d.pos.x - cat.pos.x;
      const dz = d.pos.z - cat.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist - d.radius > def.range) return;
      if (dist > 0.9 && (dx * fx + dz * fz) / dist < 0.25) return;
      _tmp.set(dx, 0.2, dz).normalize();
      this.accumulate(d, def.damage, _tmp);
    });
    for (let i = 0; i < this.hitCount; i++) {
      const h = this.hits[i] as PelletHit;
      this.registry.damage(h.target, h.dmg, 'player', h.dir);
      ctx.engine.fx.burst({ x: h.target.pos.x, y: h.target.pos.y + h.target.height * 0.5, z: h.target.pos.z }, 5, 0xffe9a8, 3, true, 6);
    }
  }

  private muzzle(ctx: GameContext, out: V3): V3 {
    const { cat } = ctx;
    // a point just ahead of the cat at paw height along the facing it will have when the shot leaves
    return out.set(cat.pos.x + _aim.x * 0.5, cat.pos.y + MUZZLE_HEIGHT, cat.pos.z + _aim.z * 0.5);
  }

  // ---------------------------------------------------------------------------------- helpers
  private copSees(pos: Vec3): boolean {
    const { police, world } = this.ctx;
    for (const u of police.units) {
      if (u.ko > 0 || u.state === 'retire') continue;
      if (Math.hypot(u.pos.x - pos.x, u.pos.z - pos.z) > WITNESS.copRange) continue;
      if (!world.collision.sightBlocked(u.pos.x, u.pos.z, pos.x, pos.z)) return true;
    }
    return false;
  }

  private pushProps(center: V3, radius: number): void {
    const props = this.ctx.world.props;
    for (const p of props.list) {
      if (p.broken) continue;
      const t = p.body.translation();
      const dx = t.x - center.x;
      const dz = t.z - center.z;
      const d = Math.hypot(dx, dz);
      if (d > radius * 1.5) continue;
      if (p.kind === 'crate' && d < radius * 0.6) {
        props.onImpact(p.colliderHandle, -1, 1e6);
        continue;
      }
      const k = (1 - d / (radius * 1.5)) * p.body.mass() * 7;
      const n = d || 1;
      p.body.applyImpulse({ x: (dx / n) * k, y: k * 0.6, z: (dz / n) * k }, true);
    }
  }

  private updateReticle(ctx: GameContext, target: import('../../core/combat').Damageable | null): void {
    if (!target) {
      if (this.lockedId) {
        this.lockedId = '';
        ctx.hud.setReticle(null, 0, false);
      }
      return;
    }
    this.lockedId = target.id;
    _proj.x = target.pos.x;
    _proj.y = target.pos.y + target.height * 0.6;
    _proj.z = target.pos.z;
    if (!ctx.engine.camera.project(_proj, _screen)) {
      ctx.hud.setReticle(null, 0, false);
      return;
    }
    ctx.hud.setReticle(_screen.x, _screen.y, true);
  }

  private refreshHud(ctx: GameContext): void {
    const def = this.loadout.def;
    ctx.hud.setWeapon(def.name, def.kind === 'melee' ? null : String(this.loadout.ammoOf(def.id)), def.icon);
    ctx.hud.setArmor(ctx.player.armor / 100);
  }

  dispose(): void {
    for (const o of this.offs) o();
    this.policeBridge.dispose();
  }
}

/** Table order for UI that wants slots 1..5. */
export const WEAPON_SLOTS = WEAPONS.map((w) => w.id);
