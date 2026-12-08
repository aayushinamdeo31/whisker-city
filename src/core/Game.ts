import type { LoadedAssets } from '../assets/AssetLoader';
import { CAT, ISLAND_HALF } from './constants';
import { V2, V3, type Vec3 } from './math';
import { clamp } from './util';
import { DebugApi } from './DebugApi';
import { EventBus } from './EventBus';
import type { GameEvents, RespawnReason } from './events';
import type { GameContext } from './GameContext';
import { PlayerState } from './PlayerState';
import { resetPickups } from './pickupReset';
import type { QualityProfile } from './Quality';
import { profileFor, setPreferredTier } from './Quality';
import { ServiceRegistry } from './Services';
import type { GameSystem } from './System';
import { CARJACK, PLAYER_HEALTH, SAVE, WEAPONS } from './tokens';
import { FEATURES } from '../features';
import { SAVE_KEY, SETTINGS_KEY, createStorage, resolveQuality, type QualityChoice, type SettingsSlice } from '../features/save';
import { PlayerCar } from '../entities/PlayerCar';
import { Physics, RAPIER, STEP, type Body } from '../systems/Physics';
import { CatPlayer, type CatControls } from '../entities/CatPlayer';
import { PoliceAI } from '../entities/PoliceAI';
import type { AudioManager } from '../systems/AudioManager';
import type { InputManager } from '../systems/InputManager';
import { MissionSystem } from '../systems/MissionSystem';
import type { EngineAdapter } from '../engine/ports/EngineAdapter';
import type { CatView, CatViewState } from '../engine/ports/ViewPort';
import type { CameraFrame } from '../engine/ports/CameraPort';
import { SkidTrail } from '../systems/SkidTrail';
import { WantedSystem } from '../systems/WantedSystem';
import { HUDManager, type MinimapBlip } from '../ui/HUDManager';
import type { GameWorld } from '../world/GameWorld';
import type { PickupRecord } from '../world/GameWorld';

/** How a run begins. */
export type StartMode = 'new' | 'continue';

/** Owns the simulation: builds the world, wires the systems together and advances them every frame. */
export class Game implements GameContext {
  readonly world: GameWorld;
  readonly cat: CatPlayer;
  readonly catView: CatView;
  private readonly catViewState: CatViewState = { pos: _focus, state: 'idle', facingYaw: 0, speed: 0, vy: 0, swipeT: 0, boxed: false, landed: false, visible: true };
  readonly cars: PlayerCar[] = [];
  readonly physics = new Physics();
  private readonly skidTrail: SkidTrail;
  /** Kinematic capsule that follows Tim Tim on foot so he physically shoves crates, cans and cones. */
  private catBody!: Body;
  private thudCooldown = 0;
  readonly police: PoliceAI;
  readonly wanted = new WantedSystem();
  readonly missions: MissionSystem;
  readonly hud: HUDManager;
  readonly bus = new EventBus<GameEvents>();
  readonly services = new ServiceRegistry();
  readonly player = new PlayerState(this.bus);
  readonly debug = new DebugApi();
  /** Effective quality profile; mutated in place when the player changes the tier. */
  readonly quality: QualityProfile;

  running = false;
  paused = false;
  /** Seconds of game time since boot. */
  time = 0;

  /** Fish in the wallet (delegates to PlayerState). */
  get fish(): number {
    return this.player.fish;
  }

  /** Score (delegates to PlayerState). */
  get score(): number {
    return this.player.score;
  }

  private readonly systems: GameSystem[] = [];
  private fixedSystems: GameSystem[] = [];
  private readonly faulty = new Set<GameSystem>();
  private panelPrev = false;

  private readonly controls: CatControls = { move: new V2(), sprint: false, jump: false, jumpHeld: false, swipe: false, toggleBox: false };
  private readonly camFrame: CameraFrame = { target: _focus, targetVel: _noLook, sprinting: false, driving: false, carHeading: 0, carSpeed: 0, turn: 0, look: _noLook, lookActive: false, moveDir: null };
  private readonly blips: MinimapBlip[] = [];
  private lastSeen = false;
  private acc = 0;
  private smokeTimer = 0;

  constructor(
    /** Engine adapter (ADR-002); main.ts creates it from `?engine=`. */
    readonly engine: EngineAdapter,
    readonly assets: LoadedAssets,
    readonly audio: AudioManager,
    readonly input: InputManager,
    /** Persisted preferences (already loaded by main.ts). */
    readonly settings: SettingsSlice,
  ) {
    this.quality = resolveQuality(settings);
    if (settings.muted && !audio.muted) audio.toggleMute();
    this.world = engine.buildWorld(this.physics);
    this.skidTrail = new SkidTrail(engine.fx);
    this.physics.onImpact = (force, x, y, z, h1, h2) => this.onImpact(force, x, y, z, h1, h2);
    this.hud = new HUDManager(assets, this.world.roads);
    this.physics.mirrorStatic(this.world.collision.all);
    this.input.onLockLost = () => {
      if (this.running && !this.paused && !this.hud.panelOpen && !this.panelPrev) this.setPaused(true);
    };

    this.cat = new CatPlayer(engine.fx);
    this.catView = engine.views.cat();
    this.cat.teleport(this.world.playerSpawn);
    const sp = this.world.playerSpawn;
    this.catBody = this.physics.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(sp.x, sp.y + 0.55, sp.z));
    this.physics.world.createCollider(RAPIER.ColliderDesc.capsule(0.2, 0.35).setFriction(0.4), this.catBody);

    for (const s of this.world.carSpawns) this.addPlayerCar(s.x, s.z, s.heading);

    this.police = new PoliceAI(engine.views, this.world, engine.fx);
    this.police.populate(this.world.playerSpawn);

    this.wanted.onChange = (stars, prev) => this.onWantedChange(stars, prev);
    this.missions = new MissionSystem({
      world: this.world,
      views: engine.views,
      wanted: this.wanted,
      police: this.police,
      cat: this.cat,
      hud: this.hud,
      audio,
      loaner: this.cars[0] as PlayerCar,
      addScore: (n) => this.player.addScore(n),
      bus: this.bus,
    });

    this.player.spawn.copy(this.world.playerSpawn);
    this.player.lastSafePos.copy(this.world.playerSpawn);
    this.player.bind({ health: () => this.cat.health, yaw: () => Math.atan2(this.cat.facing.x, this.cat.facing.y) });
    this.bus.on('currency:changed', ({ fish }) => this.hud.setFish(fish));
    this.bus.on('score:changed', ({ score }) => this.hud.setScore(score));
    this.bus.on('ui:toast', ({ text, ms }) => this.hud.toast(text, ms));
    this.bus.on('crime', () => this.player.stats.crimes++);
    this.hud.setFish(0);
    this.hud.setScore(0);
    this.registerDebug();

    for (const f of FEATURES) {
      try {
        this.systems.push(...f.install(this));
      } catch (e) {
        console.error(`[feature ${f.id}] install failed`, e);
      }
    }
    this.systems.sort((a, b) => a.order - b.order);
    for (const s of this.systems) {
      try {
        s.init(this);
      } catch (e) {
        console.error(`[system ${s.id}] init failed`, e);
        this.faulty.add(s);
      }
    }
    this.fixedSystems = this.systems.filter((s) => s.fixedUpdate);

    this.engine.camera.idle(0.016, this.world.playerSpawn);
    this.hud.setHealth(1);
    this.hud.setStamina(1, false);
    this.hud.setQualityChoice(settings.quality);
    this.hud.setPauseHandlers({
      onResume: () => this.setPaused(false),
      onSave: () => {
        this.services.tryGet(SAVE)?.save('manual');
      },
      onNewGame: () => {
        this.start('new');
        this.setPaused(false);
      },
      onQuality: (t) => this.applyQuality(t),
    });
  }

  /** Spawn a drivable (parked) car; used for the street cars, carjacking and the garage respray. */
  addPlayerCar(x: number, z: number, heading: number, paint?: number): PlayerCar {
    const car = new PlayerCar(this.physics, this.engine.views.car('convertible', paint), x, z, heading);
    car.setParked(true, this.world.collision);
    this.cars.push(car);
    return car;
  }

  /**
   * Teleport cat + physics capsule, clear wanted, scatter police, snap the camera, emit
   * `player:respawned`. Leaves a car first if driving.
   */
  respawnAt(p: Vec3, reason: RespawnReason): void {
    const { cat, world } = this;
    if (cat.car) {
      const car = cat.car;
      cat.exitCar(world.collision, this.engine.camera.yaw);
      car.setDriver(false);
      car.setParked(true, world.collision);
      this.audio.setDriving(false);
    }
    this.wanted.clear();
    cat.respawn(p);
    this.catBody.setTranslation({ x: p.x, y: p.y + 0.55, z: p.z }, true);
    this.police.scatter(p);
    // camera behind the cat's facing, so Tim Tim looks away from the lens after (re)spawning (WP9)
    this.engine.camera.setYaw(Math.atan2(cat.facing.x, cat.facing.y));
    const f = this.camFrame;
    f.target = cat.pos;
    f.targetVel = cat.velXZ;
    f.sprinting = false;
    f.driving = false;
    f.carHeading = 0;
    f.carSpeed = 0;
    f.turn = 0;
    f.look = _noLook;
    f.lookActive = false;
    f.moveDir = null;
    this.engine.camera.update(1, f);
    this.bus.emit('player:respawned', { at: { x: p.x, y: p.y, z: p.z }, reason });
  }

  /** Splash menu: Continue / New Game. `begin` is called with the chosen mode (one owner of the start flow). */
  showMenu(begin: (mode: StartMode) => void): void {
    const save = this.services.tryGet(SAVE);
    const info = save?.hasSave() ? save.peek() : null;
    this.hud.showMainMenu({
      hasSave: !!info,
      summary: info ? `🐟 ${info.fish} · saved ${ago(info.savedAt)}` : null,
      onContinue: () => begin('continue'),
      onNewGame: () => begin('new'),
    });
  }

  /** What Enter / Space on the splash does: Continue if a save exists, else New Game. */
  get defaultStartMode(): StartMode {
    return this.services.tryGet(SAVE)?.hasSave() ? 'continue' : 'new';
  }

  /** Write the settings slice (call after changing muted / quality / camSens). */
  persistSettings(): void {
    this.settings.muted = this.audio.muted;
    this.settings.write();
  }

  private applyQuality(choice: QualityChoice): void {
    this.settings.quality = choice;
    setPreferredTier(choice);
    this.persistSettings();
    const next = choice === 'auto' ? resolveQuality(this.settings) : profileFor(choice);
    Object.assign(this.quality, next);
    const shadowsChanged = this.engine.applyQuality(next);
    this.engine.resize(window.innerWidth, window.innerHeight);
    if (shadowsChanged) this.hud.toast('Shadow setting applies after reload', 2400);
  }

  private registerDebug(): void {
    const d = this.debug;
    d.register('teleport', (x: number, z: number) => {
      this.cat.teleport({ x, y: 0, z });
      this.player.lastSafePos.set(x, 0, z);
    });
    d.register('setFish', (n: number) => this.player.addFish(n - this.player.fish));
    d.register('save', () => this.services.tryGet(SAVE)?.save('manual') ?? false);
    d.register('load', () => {
      const ok = this.services.tryGet(SAVE)?.load() ?? false;
      if (ok) this.applyLoaded();
      return ok;
    });
    d.register('wipeSave', () => {
      const st = createStorage();
      st.remove(SAVE_KEY);
      st.remove(SAVE_KEY + '.bak');
      st.remove(SETTINGS_KEY);
    });
    d.register('drawCalls', () => this.engine.drawCalls);
    // ---- WP8 test hooks (LLD §12.2): deterministic stepping + input injection for ?step=fixed runs
    let injected: { move?: [number, number]; sprint?: boolean; fireHeld?: boolean; jumpHeld?: boolean } = {};
    let tapped: string[] = [];
    d.register('input', (s: { move?: [number, number]; sprint?: boolean; fireHeld?: boolean; jumpHeld?: boolean; press?: string[] }) => {
      const { press, ...held } = s ?? {};
      injected = held; // held state persists until the next input() call (input({}) releases everything)
      tapped.push(...(press ?? [])); // key codes tapped once (edge actions), e.g. 'Space', 'KeyE', 'KeyJ'
    });
    d.register('advance', (seconds: number) => {
      const steps = Math.max(1, Math.round(seconds * 60));
      for (let i = 0; i < steps; i++) {
        for (const code of tapped) {
          window.dispatchEvent(new KeyboardEvent('keydown', { code }));
          window.dispatchEvent(new KeyboardEvent('keyup', { code }));
        }
        tapped = [];
        if (!this.running) {
          this.frame(1 / 60);
          continue;
        }
        this.input.poll();
        if (injected.move) this.input.move.set(injected.move[0], injected.move[1]);
        if (injected.sprint) this.input.sprint = true;
        if (injected.fireHeld) this.input.fireHeld = true;
        if (injected.jumpHeld) this.input.jumpHeld = true;
        if (this.input.consume('pause') && !this.hud.panelOpen) this.setPaused(!this.paused);
        if (this.paused || this.hud.panelOpen) {
          this.input.clearEdges();
          continue;
        }
        this.time += 1 / 60;
        this.simulate(1 / 60);
      }
      this.engine.frame(0);
      return this.time;
    });
    d.register('state', () => ({
      pos: [this.cat.pos.x, this.cat.pos.y, this.cat.pos.z],
      fish: this.player.fish,
      score: this.player.score,
      health: this.cat.health,
      armor: this.player.armor,
      stars: this.wanted.stars,
      quality: this.quality.tier,
    }));
  }

  resize(w: number, h: number): void {
    this.engine.resize(w, h);
  }

  /**
   * Begin (or restart) a run. `continue` applies the save (falls back to New Game if it cannot be
   * read); no argument = Continue when a save exists. Also used by the pause menu's New Game.
   */
  start(mode?: StartMode): void {
    const save = this.services.tryGet(SAVE);
    const wasRunning = this.running;
    const want = mode ?? (save?.hasSave() ? 'continue' : 'new');
    this.running = true;
    this.hud.show();
    let continued = false;
    if (want === 'continue' && save?.load()) {
      this.applyLoaded();
      continued = true;
    } else {
      save?.newGame();
      resetPickups(this.world.pickups);
      this.bus.emit('game:newGame', {});
      this.respawnAt(this.world.playerSpawn, 'new');
    }
    if (!wasRunning) this.hud.toast(continued ? 'Welcome back, Tim Tim!' : 'Welcome to Whisker City, Tim Tim!', 2800);
    for (const s of this.systems) {
      if (this.faulty.has(s)) continue;
      try {
        s.onStart?.(this);
      } catch (e) {
        console.error(`[system ${s.id}] onStart failed`, e);
      }
    }
    this.bus.emit('game:started', { continued });
  }

  /** Put Tim Tim where the save says (validated), else at the spawn. */
  private applyLoaded(): void {
    const l = this.player.loaded;
    this.player.loaded = null;
    const spawn = this.world.playerSpawn;
    const pos = new V3().copy(spawn);
    if (l && this.validSpot(l.pos[0], l.pos[2])) pos.set(l.pos[0], Number.isFinite(l.pos[1]) ? clamp(l.pos[1], 0, 40) : 0, l.pos[2]);
    this.respawnAt(pos, 'load');
    this.player.lastSafePos.copy(pos);
    if (l) {
      this.cat.health = l.health;
      this.cat.facing.set(Math.sin(l.yaw), Math.cos(l.yaw));
      this.engine.camera.setYaw(l.yaw);
    }
  }

  /** Finite, on the island and not inside a collider. */
  private validSpot(x: number, z: number): boolean {
    return Number.isFinite(x) && Number.isFinite(z) && Math.abs(x) < ISLAND_HALF - 1 && Math.abs(z) < ISLAND_HALF - 1 && !this.world.collision.pointBlocked(x, z, CAT.radius);
  }

  setPaused(p: boolean): void {
    if (!this.running || p === this.paused) return;
    this.paused = p;
    this.hud.showPause(p);
    this.audio.setPaused(p);
  }

  // ------------------------------------------------------------------------------ frame
  frame(dt: number): void {
    if (!this.running) {
      this.time += dt;
      this.engine.camera.idle(dt, this.world.playerSpawn);
      this.stepPhysics(dt, null);
      this.world.update(dt, this.time, this.world.playerSpawn, this.engine.camera.position, null);
      this.engine.fx.update(dt);
      this.engine.frame(0);
      return;
    }

    this.input.poll();
    this.input.lookSensitivity = this.settings.camSens;
    if (this.hud.panelOpen) this.input.releaseLock();
    // Escape/P also closes a shop panel: swallow that press so it does not open the pause menu too
    const swallow = this.hud.panelOpen || this.panelPrev;
    this.panelPrev = this.hud.panelOpen;
    if (this.input.consume('pause') && !swallow) this.setPaused(!this.paused);
    if (this.paused || this.hud.panelOpen) {
      this.input.clearEdges();
      this.engine.frame(0);
      return;
    }
    this.time += dt;
    this.simulate(dt);
    this.engine.frame(0);
  }

  private simulate(dt: number): void {
    const { cat, world, input, wanted, audio, hud } = this;
    const rig = this.engine.camera;
    const driving = cat.car;

    // ---- discrete actions
    if (input.consume('car')) this.toggleCar();
    if (input.consume('horn')) {
      if (cat.car) {
        audio.play('horn', 0.8);
        // a honk next to a patrol is a crime-adjacent annoyance: they look up
      } else audio.play('meow', 0.7, 0.85 + Math.random() * 0.3);
    }

    // ---- player / vehicle
    const ctl = this.controls;
    ctl.move.copy(input.move);
    ctl.sprint = input.sprint;
    ctl.jump = input.consume('jump');
    ctl.jumpHeld = input.jumpHeld;
    // Claws are fired by combat (WeaponSystem -> cat.trySwipe + MELEE service); Game consumes no fire/interact/swipe (WP9).
    ctl.swipe = false;
    ctl.toggleBox = input.consume('box');

    if (cat.car && input.consume('reset')) {
      cat.car.reset();
      audio.play('meow', 0.6);
    }
    const impact = this.stepPhysics(dt, cat.car ? { throttle: input.move.y, steer: input.move.x, handbrake: input.handbrake } : null);
    if (impact > 0) {
      rig.addShake(clamp(impact / 14, 0.1, 0.7));
      audio.noise(0.25, clamp(impact / 16, 0.12, 0.45), 220);
    }
    if (cat.car) audio.setEngine(true, clamp(Math.abs(cat.car.speed) / cat.car.maxSpeed, 0, 1));
    else if (driving) audio.setEngine(false, 0);
    cat.update(dt, ctl, rig.yaw, world.collision, this.time);
    if (!cat.car) {
      audio.setEngine(false, 0);
      this.catView.update(cat.viewState(this.catViewState), dt, this.time);
    } else this.catView.update(cat.viewState(this.catViewState), 0, this.time);

    // ---- cat events
    const ev = cat.events;
    if (ev.jumped) audio.blip(320, 0.14, 'square', 0.08, 640);
    if (ev.landed) audio.noise(0.07, 0.1, 900);
    if (ev.boxToggled) {
      audio.blip(cat.boxed ? 260 : 420, 0.1, 'triangle', 0.1);
      hud.toast(cat.boxed ? 'Cardboard box stealth ON' : 'Box stealth off', 1200);
    }
    if (ev.exhausted) hud.toast('Out of breath!', 900);

    // ---- pickups
    for (const p of world.pickups.collect(cat.pos)) this.onPickup(p);

    // ---- police + wanted
    const speed = cat.car ? Math.abs(cat.car.speed) : cat.speedXZ;
    const rep = this.police.update(dt, {
      playerPos: cat.pos,
      playerVel: speed,
      inCar: cat.car,
      boxed: cat.boxed,
      stars: wanted.stars,
      camYaw: rig.yaw,
      time: this.time,
    });
    if (rep.speeding) {
      this.bus.emit('crime', { kind: 'speeding', pos: cat.pos.clone(), witnessed: true });
      wanted.add(1);
      this.police.alert(cat.pos, 55);
      hud.toast('SPEEDING PAST A PATROL!\n+1 WANTED', 1800);
    }
    // all damage to Tim Tim goes through PLAYER_HEALTH once combat is installed (armor, death routing)
    const health = this.services.tryGet(PLAYER_HEALTH);
    const dealt = rep.damage > 0 && cat.invulnerable <= 0 && cat.health > 0;
    if (dealt && health) health.hurt(rep.damage, 'police');
    if (dealt && (health ? true : cat.hurt(rep.damage))) {
      hud.flashHit();
      rig.addShake(0.3);
      audio.blip(150, 0.18, 'sawtooth', 0.2, 60);
      audio.play('meow', 0.6, 1.4);
    }
    wanted.update(dt, rep.seen, cat.boxed);
    this.lastSeen = rep.seen;
    this.player.stats.distance += speed * dt;
    if (!health && cat.health <= 0 && !this.bustPending) this.legacyBust();
    else if (wanted.stars === 0 && cat.invulnerable <= 0 && cat.health < CAT.healthMax) cat.heal(dt * 0.8);

    // ---- missions
    this.missions.update(dt);
    this.runSystems(dt);

    // ---- camera, world, fx
    const focus = cat.car ? _focus.set(cat.car.view.x, 0, cat.car.view.z) : cat.pos;
    const f = this.camFrame;
    f.target = focus;
    f.targetVel = cat.car ? cat.car.vel : cat.velXZ;
    f.sprinting = cat.state === 'sprint';
    f.driving = !!cat.car;
    f.carHeading = cat.car?.visualHeading ?? 0;
    f.carSpeed = cat.car?.speed ?? 0;
    f.turn = input.cameraTurn;
    f.look = input.look;
    f.lookActive = input.lookActive;
    f.moveDir = input.move.lengthSq() > 0.01 ? input.move : null;
    rig.update(dt, f);
    world.update(dt, this.time, focus, this.engine.camera.position, cat.pos);
    this.engine.fx.update(dt);

    // ---- audio state follows the wanted level
    audio.setSiren(wanted.stars > 0 ? clamp(1 - rep.nearestChase / 70, 0, 1) : 0);

    this.updateHud(rep.seen);
    input.clearEdges();
  }

  private runSystems(dt: number): void {
    for (const s of this.systems) {
      if (this.faulty.has(s)) continue;
      try {
        s.update(dt, this);
      } catch (e) {
        console.error(`[system ${s.id}] update failed; disabled`, e);
        this.faulty.add(s);
      }
    }
  }

  /**
   * Fixed 60 Hz physics with render interpolation: the simulation is deterministic and the
   * on-screen motion stays perfectly smooth at 30, 60, 120 or 144 fps.
   */
  private stepPhysics(dt: number, drive: { throttle: number; steer: number; handbrake: boolean } | null): number {
    let impact = 0;
    this.acc = Math.min(this.acc + dt, STEP * 6);
    // the cat's capsule follows the (frame-rate) cat simulation; big jumps (respawn, exiting a car) teleport it
    const onFoot = !this.cat.car;
    if (this.catBody.isEnabled() !== onFoot) this.catBody.setEnabled(onFoot);
    if (onFoot) {
      const cp = this.catBody.translation();
      const target = { x: this.cat.pos.x, y: this.cat.pos.y + 0.55, z: this.cat.pos.z };
      if (Math.hypot(cp.x - target.x, cp.z - target.z) > 3) this.catBody.setTranslation(target, true);
      else this.catBody.setNextKinematicTranslation(target);
    }
    while (this.acc >= STEP) {
      for (const s of this.fixedSystems) {
        if (this.faulty.has(s)) continue;
        try {
          s.fixedUpdate?.(STEP, this);
        } catch (e) {
          console.error(`[system ${s.id}] fixedUpdate failed; disabled`, e);
          this.faulty.add(s);
        }
      }
      for (const c of this.cars) c.fixedUpdate(c === this.cat.car ? drive : null);
      this.physics.step();
      for (const c of this.cars) {
        const hit = c.afterStep();
        if (c === this.cat.car) impact = Math.max(impact, hit);
      }
      this.acc -= STEP;
    }
    this.physics.interpolate(this.acc / STEP);
    for (const c of this.cars) c.syncVisual(this.world.collision);

    // crates the car smashed become loot
    for (const pos of this.world.props.smashed) this.dropLoot(pos);
    this.world.props.smashed.length = 0;
    this.thudCooldown = Math.max(0, this.thudCooldown - dt);

    // skid marks + tyre smoke from sliding wheels
    const car = this.cat.car;
    if (car) car.contacts.forEach((w, i) => this.skidTrail.add(i, w.x, w.z, w.inContact && w.slip > 1.0));
    this.smokeTimer -= dt;
    if (car && this.smokeTimer <= 0) {
      this.smokeTimer = 0.03;
      for (const w of car.contacts) {
        if (!w.inContact || w.slip < 0.9) continue;
        this.engine.fx.puff({
          pos: { x: w.x, y: w.y + 0.15, z: w.z },
          vel: { x: (Math.random() - 0.5) * 0.8, y: 0.7 + Math.random() * 0.5, z: (Math.random() - 0.5) * 0.8 },
          life: 0.9,
          size0: 0.5,
          size1: 2.2,
          color: 0xe8e4ee,
          opacity: Math.min(0.55, 0.2 + w.slip * 0.12),
        });
      }
    }
    return impact;
  }

  // ----------------------------------------------------------------------------- actions
  dropLoot(pos: Vec3): void {
    const roll = Math.random();
    if (roll < 0.4) this.world.pickups.add('fish', pos.x, pos.z, 'loot');
    else if (roll < 0.52) this.world.pickups.add('milk', pos.x, pos.z, 'loot');
    else if (roll < 0.62) this.world.pickups.add('yarn', pos.x, pos.z, 'loot');
    this.player.addScore(5);
    this.audio.noise(0.3, 0.32, 320);
  }

  /** Physics contact forces: smash crates, and make every collision audible in proportion to how hard it was. */
  private onImpact(force: number, x: number, _y: number, z: number, h1: number, h2: number): void {
    this.world.props.onImpact(h1, h2, force);
    if (this.thudCooldown > 0) return;
    const d = Math.hypot(x - this.cat.pos.x, z - this.cat.pos.z);
    const vol = Math.min(0.4, (force / 40000) * Math.max(0, 1 - d / 40));
    if (vol < 0.03) return;
    this.thudCooldown = 0.06;
    this.audio.noise(0.12 + vol * 0.3, vol, 180 + Math.random() * 200);
  }

  private onPickup(p: PickupRecord): void {
    const { cat, audio, hud } = this;
    if (p.kind === 'fish') {
      this.player.addFish(1);
      this.player.addScore(10);
      audio.play('fish', 0.9);
      this.missions.onFish(p);
    } else if (p.kind === 'milk') {
      cat.heal(35);
      this.player.addScore(5);
      audio.play('bonus', 0.5, 1.15);
      hud.toast('Milk! +HEALTH', 1100);
    } else {
      cat.addYarnBoost();
      this.player.addScore(5);
      audio.play('bonus', 0.5, 1.4);
      hud.toast('Yarn boost! Unlimited stamina', 1500);
    }
    if (p.tag !== 'ambient') this.world.pickups.remove(p);
  }

  private toggleCar(): void {
    const { cat, world, audio, hud } = this;
    const rig = this.engine.camera;
    if (cat.car) {
      const car = cat.car;
      if (Math.abs(car.speed) > 9) {
        hud.toast('Too fast to bail out!', 900);
        return;
      }
      cat.exitCar(world.collision, rig.yaw);
      car.setDriver(false);
      car.setParked(true, world.collision);
      audio.setDriving(false);
      this.bus.emit('vehicle:exited', {});
      return;
    }
    let best: PlayerCar | null = null;
    let bd = 4.4;
    for (const c of this.cars) {
      if (c.occupied) continue;
      const d = Math.hypot(c.pos.x - cat.pos.x, c.pos.z - cat.pos.z);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    if (!best) {
      if (this.services.tryGet(CARJACK)?.tryCarjack(cat.pos)) return;
      hud.toast('No car nearby', 900);
      return;
    }
    best.setParked(false, world.collision);
    best.setDriver(true);
    cat.enterCar(best);
    audio.setDriving(true);
    this.bus.emit('vehicle:entered', { carjacked: false });
    audio.play('horn', 0.35);
    hud.toast('Tim Tim takes the wheel!', 1300);
  }

  private onWantedChange(stars: number, prev: number): void {
    this.audio.setMode(stars >= 1 ? 'chase' : 'roam');
    this.hud.setStars(stars, this.lastSeen);
    if (stars > prev) {
      this.hud.toast(`WANTED  ${'★'.repeat(stars)}`, 1500);
      this.police.alert(this.cat.pos, 60);
    } else if (stars === 0) {
      this.hud.toast('Lost them!\nWanted level cleared', 2200);
      this.audio.play('bonus', 0.4);
    }
  }

  /**
   * Public entry for combat's death router (PLAYER_HEALTH): applies the BUSTED penalties and respawns.
   * The caller (DeathFlow) has already shown `hud.showDeath('busted')`, so there is no toast here.
   */
  busted(): void {
    this.bust();
  }

  private bustPending = false;

  /** Fallback when combat is not installed: show the busted screen once, then bust. */
  private legacyBust(): void {
    this.bustPending = true;
    this.cat.invulnerable = 60;
    void this.hud.showDeath('busted', 'Caught by the Bulldogs').then(() => {
      this.bustPending = false;
      this.bust();
    });
  }

  /** Arrested: SPEC F4 BUSTED (respawn at spawn, -15 % fish, all ammo but the pistol). */
  private bust(): void {
    const { audio, player } = this;
    this.bus.emit('player:busted', {});
    this.missions.fail('Busted!');
    player.addFish(-Math.floor(player.fish * 0.15));
    this.services.tryGet(WEAPONS)?.stripAmmo(['pistol']);
    player.stats.busts++;
    this.respawnAt(this.world.playerSpawn, 'busted');
    player.addScore(-Math.min(50, player.score));
    audio.blip(180, 0.5, 'sawtooth', 0.2, 60);
    this.engine.camera.addShake(0.5);
  }

  // -------------------------------------------------------------------------------- HUD
  private updateHud(seen: boolean): void {
    const { cat, hud, wanted, world } = this;
    hud.setHealth(cat.health / CAT.healthMax);
    hud.setStamina(cat.stamina / CAT.staminaMax, cat.boost > 0);
    hud.setStars(wanted.stars, seen);

    // contextual hint
    let hint: string | null = null;
    if (cat.car) {
      hint = 'F exit  ·  Space drift  ·  R flip  ·  H horn  ·  W/S gas & brake';
    } else if (cat.boxed && wanted.stars > 0) {
      hint = wanted.hidden > 0 ? `Hiding… ${Math.min(4, wanted.hidden).toFixed(0)}s` : 'Stay out of sight, then wait in the box';
    } else if (this.cars.some((c) => !c.occupied && Math.hypot(c.pos.x - cat.pos.x, c.pos.z - cat.pos.z) < 4.4)) {
      hint = 'F  Drive the convertible';
    }
    hud.hint(hint);

    // minimap
    const b = this.blips;
    b.length = 0;
    for (const p of world.pickups.list) if (p.active && p.kind === 'fish') b.push({ x: p.base.x, z: p.base.z, kind: 'fish' });
    this.police.forEachUnit((u) => b.push({ x: u.pos.x, z: u.pos.z, kind: 'cop', flashing: u.state === 'chase' && wanted.stars > 0 }));
    for (const m of this.missions.blips()) b.push(m);
    const face = cat.car ? _carFace.set(Math.sin(cat.car.heading), Math.cos(cat.car.heading)) : cat.facing;
    hud.drawMinimap({
      playerX: cat.pos.x,
      playerZ: cat.pos.z,
      facingX: face.x,
      facingZ: face.y,
      camYaw: this.engine.camera.yaw,
      time: this.time,
      blips: b,
    });
  }
}

const _carFace = new V2();
const _focus = new V3();
const _noLook = { x: 0, y: 0 };

/** "just now" / "5 min ago" / "3 h ago" / "2 d ago". */
function ago(t: number): string {
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
}
