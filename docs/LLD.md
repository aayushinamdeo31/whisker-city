# Whisker City — Low-Level Design (v2)

Read docs/SPEC.md (what) and docs/HLD.md (architecture) first. **The contracts in §1 already exist as compiled files in `src/core/` (EventBus, events, System, Services, tokens, combat, interact, Persistable, GameContext, DebugApi, Quality, PlayerState) and `src/features/*/index.ts` stubs — import them, do not redefine them.** Note: `GameEvents` is a plain interface (no index signature) so mistyped event names fail to compile. Signatures here are **contracts**: implement them exactly; add private helpers freely; do not change a contract without updating this file.

Conventions: strict TS (`noUnusedLocals`, `noUnusedParameters` re-enabled in WP1a), no `any`, no per-frame allocations in hot loops (module-level scratch vectors), 2-space indent in new files, JSDoc on every exported symbol. Distances in metres, time in seconds, angles in radians, yaw 0 = +Z, forward = (sin yaw, cos yaw).

---------------------------------------------------------------------------------------------------
## 1. Core contracts (WP1a) — `src/core/`

### 1.1 `core/EventBus.ts`
```ts
export type Listener<T> = (payload: T) => void;
export class EventBus<E extends Record<string, unknown>> {
  on<K extends keyof E>(type: K, fn: Listener<E[K]>): () => void;   // returns unsubscribe
  once<K extends keyof E>(type: K, fn: Listener<E[K]>): () => void;
  emit<K extends keyof E>(type: K, payload: E[K]): void;            // sync; a throwing listener is caught + console.error, others still run
  clear(): void;
}
```

### 1.2 `core/events.ts` — the single catalogue of events (append-only)
```ts
import type * as THREE from 'three';
export type Team = 'player' | 'police' | 'citizen' | 'gang' | 'swarm' | 'neutral';
export type CrimeKind = 'gunfire' | 'assault_citizen' | 'assault_cop' | 'ko_cop' | 'carjack' | 'speeding' | 'explosion';
export type District = 'downtown' | 'warrens' | 'heights' | 'docks' | 'beach';   // re-export of world/CityBuilder District
export interface GameEvents extends Record<string, unknown> {
  'game:started': { continued: boolean };
  'game:newGame': Record<string, never>;
  'player:damaged': { amount: number; source: Team; armorAbsorbed: number };
  'player:knockedOut': Record<string, never>;
  'player:busted': Record<string, never>;
  'player:respawned': { at: THREE.Vector3; reason: 'ko' | 'busted' | 'load' | 'new' };
  'currency:changed': { fish: number; delta: number };
  'score:changed': { score: number; delta: number };
  'crime': { kind: CrimeKind; pos: THREE.Vector3; witnessed: boolean };
  'weapon:fired': { weaponId: string; origin: THREE.Vector3; dir: THREE.Vector3 };
  'weapon:changed': { weaponId: string };
  'entity:damaged': { targetId: string; team: Team; amount: number; by: Team };
  'entity:killed': { targetId: string; team: Team; archetype: string; pos: THREE.Vector3; by: Team };
  'explosion': { pos: THREE.Vector3; radius: number; by: Team };
  'mission:completed': { id: string };
  'mission:failed': { id: string; reason: string };
  'district:entered': { district: District; name: string };
  'time:phase': { phase: 'dawn' | 'day' | 'dusk' | 'night'; hour: number };
  'vehicle:entered': { carjacked: boolean };
  'vehicle:exited': Record<string, never>;
  'save:request': { reason: 'auto' | 'manual' | 'mission' | 'hidden' };
  'save:completed': { reason: string; ok: boolean };
  'ui:toast': { text: string; ms?: number };
}
```
The legacy code (Game.ts) must emit: `currency:changed`, `score:changed`, `crime{kind:'speeding'}`, `player:busted`, `mission:completed/failed` (MissionSystem gets `bus` via its host), `vehicle:entered/exited`, `game:started`.

### 1.3 `core/System.ts`
```ts
export interface GameSystem {
  readonly id: string;
  /** Pipeline order band (HLD §4). Lower first. */
  readonly order: number;
  init(ctx: GameContext): void;            // called once after the world + legacy entities exist
  onStart?(ctx: GameContext): void;        // after New Game / Continue resolved (save already applied)
  update(dt: number, ctx: GameContext): void;   // per frame while running && !paused
  fixedUpdate?(step: number, ctx: GameContext): void; // inside the 60 Hz physics loop, before world.step
  dispose?(): void;
}
export type FeatureInstaller = (ctx: GameContext) => GameSystem[];
```

### 1.4 `core/Services.ts`
```ts
export interface ServiceToken<T> { readonly key: string; readonly __t?: T }
export const token = <T>(key: string): ServiceToken<T> => ({ key });
export class ServiceRegistry {
  provide<T>(t: ServiceToken<T>, impl: T): void;   // throws on duplicate
  get<T>(t: ServiceToken<T>): T;                   // throws if missing (programming error)
  tryGet<T>(t: ServiceToken<T>): T | undefined;
}
```
`core/tokens.ts` declares every cross-feature token + the interfaces they expose (so features never import each other):
```ts
export const TARGETS = token<TargetRegistry>('targets');          // provided by combat
export const WEAPONS = token<WeaponService>('weapons');           // combat
export const INTERACT = token<InteractionService>('interact');    // interact
export const CLOCK = token<ClockService>('clock');                // time
export const SAVE = token<SaveService>('save');                   // save
export const NPCS = token<NpcService>('npcs');                    // npc
export interface ClockService { readonly hour: number; /** 0 day .. 1 deep night */ readonly night: number; setHour(h: number): void }
export interface WeaponService { give(id: string, ammo?: number): void; addAmmo(id: string, n: number): void; owned(): readonly string[]; current(): string; ammoOf(id: string): number; stripAmmo(keep: readonly string[]): void }
export interface InteractionService { register(i: Interactable): () => void }
export interface NpcService { count(): number; despawnAll(): void; witnessesNear(pos: THREE.Vector3, r: number): number }
```

### 1.5 `core/combat.ts` (contracts only; implementation in features/combat)
```ts
export interface Damageable {
  readonly id: string;             // unique, stable for the entity lifetime
  readonly team: Team;
  readonly archetype: string;      // 'cop' | 'citizen' | 'tinker' | 'bilge_rat' | 'gloomite' | 'player'
  readonly pos: THREE.Vector3;     // feet position (live reference)
  readonly radius: number;
  readonly height: number;
  hp: number;
  readonly maxHp: number;
  readonly alive: boolean;
  /** Apply damage (already reduced by armor for the player). dir = normalized hit direction. */
  takeDamage(amount: number, by: Team, dir: THREE.Vector3): void;
}
export interface HitResult { target: Damageable | null; point: THREE.Vector3; distance: number }
export interface TargetRegistry {
  add(d: Damageable): () => void;                       // returns remove fn
  /** Nearest living damageable (not of team `exclude`) in a horizontal cone, with LOS. */
  acquire(origin: THREE.Vector3, forward: THREE.Vector3, maxDist: number, halfAngle: number, exclude: Team): Damageable | null;
  /** First damageable hit along the ray before a sight-blocking collider. */
  hitscan(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, exclude: Team, out: HitResult): HitResult;
  inRadius(center: THREE.Vector3, r: number, cb: (d: Damageable) => void): void;
  /** Applies damage + emits entity:damaged / entity:killed + crime events as per SPEC F3. */
  damage(target: Damageable, amount: number, by: Team, dir: THREE.Vector3): void;
}
```

### 1.6 `core/interact.ts`
```ts
export interface Interactable {
  readonly id: string;
  readonly pos: THREE.Vector3;
  readonly radius: number;
  /** Prompt text if usable right now, else null (e.g. "E  Buy weapons"). */
  prompt(ctx: GameContext): string | null;
  activate(ctx: GameContext): void;
}
```

### 1.7 `core/PlayerState.ts` (persisted slice 'player')
```ts
export class PlayerState implements Persistable<PlayerSaveV1> {
  fish: number; score: number; armor: number;  // armor 0..100
  readonly stats: { fishCollected: number; distance: number; kos: number; busts: number; crimes: number; enemiesKOd: number };
  constructor(bus: EventBus<GameEvents>);
  addFish(delta: number): void;   // clamps >= 0, emits currency:changed
  addScore(delta: number): void;  // emits score:changed
  spend(cost: number): boolean;   // false if insufficient
}
interface PlayerSaveV1 { pos: [number, number, number]; yaw: number; health: number; armor: number; fish: number; score: number; stats: PlayerState['stats'] }
```
Game.fish/score become getters delegating to `ctx.player` (keep the public names: tests read `__whisker.fish`).

### 1.8 `core/GameContext.ts`
```ts
export interface GameContext {
  readonly scene: THREE.Scene; readonly renderer: THREE.WebGLRenderer;
  readonly world: World; readonly physics: Physics; readonly particles: Particles;
  readonly rig: CameraRig; readonly input: InputManager; readonly audio: AudioManager; readonly hud: HUDManager;
  readonly cat: CatPlayer; readonly cars: PlayerCar[]; readonly police: PoliceAI; readonly wanted: WantedSystem;
  readonly missions: MissionSystem; readonly assets: LoadedAssets;
  readonly bus: EventBus<GameEvents>; readonly services: ServiceRegistry; readonly player: PlayerState;
  readonly quality: QualityProfile; readonly debug: DebugApi;
  /** seconds since boot (running time) */ readonly time: number;
  /** Respawn helper owned by Game: teleports cat (+ physics capsule), clears wanted, resets camera. */
  respawnAt(p: THREE.Vector3, reason: 'ko' | 'busted' | 'load' | 'new'): void;
  /** Spawn a drivable car (used by carjack + respray). */
  addPlayerCar(x: number, z: number, heading: number, paint?: number): PlayerCar;
}
```
`Game` implements `GameContext` (time getter etc.).

### 1.9 `core/Persistable.ts` + `features/save/`
```ts
export interface Persistable<T = unknown> {
  readonly saveKey: string;      // unique slice key, e.g. 'player', 'weapons', 'time', 'missions', 'settings'
  readonly saveVersion: number;  // bump when T changes; provide migrate()
  serialize(): T;
  /** Must validate (finite numbers, ranges); ignore bad fields rather than throw. */
  deserialize(data: unknown, version: number): void;
  /** Back to New Game defaults. */
  reset(): void;
}
// features/save/StorageAdapter.ts
export interface StorageAdapter { get(key: string): string | null; set(key: string, v: string): boolean; remove(key: string): void; readonly persistent: boolean }
export function createStorage(): StorageAdapter; // localStorage probe (set/get/remove a test key in try/catch) else Memory adapter
// features/save/SaveService.ts  (implements tokens.SaveService)
export const SAVE_KEY = 'whiskercity.save';      // envelope; SAVE_KEY + '.bak' for corrupt backups
export interface SaveEnvelope { format: 1; savedAt: number; playTime: number; build: string; slices: Record<string, { v: number; d: unknown }> }
export interface SaveService {
  register(p: Persistable): void;
  hasSave(): boolean;               // envelope parses + format ok
  peek(): { savedAt: number; fish: number; playTime: number } | null;   // for the menu
  save(reason: 'auto' | 'manual' | 'mission' | 'hidden'): boolean;
  load(): boolean;                  // applies every registered slice present; missing slices -> reset()
  newGame(): void;                  // reset() all slices + remove SAVE_KEY
  readonly lastSavedAt: number;
}
```
Autosave policy lives in `features/save/AutosaveSystem.ts` (order 500): every 30 s if `wanted.stars === 0 && !missions.active`; on `mission:completed`; on `save:request`; `pagehide` + `visibilitychange(hidden)` save synchronously (reason 'hidden') — skipped when stars > 0 (the slice uses last safe position anyway). The player slice stores `lastSafePos` = cat position sampled every 2 s while on foot, grounded, stars 0, not inside a collider.
Settings slice (`settings`): `{ muted, quality: 'auto'|'low'|'medium'|'high', camSens }` stored under its own key `whiskercity.settings` so New Game doesn't wipe it.

### 1.10 `core/DebugApi.ts`
```ts
export class DebugApi {   // exposed as window.__whisker.debug
  register(name: string, fn: (...args: never[]) => unknown): void;
  call(name: string, ...args: unknown[]): unknown;
  list(): string[];
}
```
WP1a registers: `teleport(x,z)`, `setFish(n)`, `save()`, `load()`, `wipeSave()`, `drawCalls()`, `state()` (→ `{pos, fish, score, health, armor, stars, hour?, weapon?}`). Each feature registers its own (e.g. `giveWeapon(id)`, `setHour(h)`, `spawnNpc(archetype, x, z)`).

### 1.11 `core/Quality.ts` (WP1b)
```ts
export type QualityTier = 'low' | 'medium' | 'high';
export interface QualityProfile { tier: QualityTier; pixelRatio: number; shadows: boolean; shadowMapSize: number; viewDistance: number; npcCap: number; trafficCap: number; antialias: boolean }
export function detectTier(): QualityTier;      // coarse pointer => low unless deviceMemory>=8 && hardwareConcurrency>=8 (then medium); else high (M5). ?quality=low URL param overrides.
export function profileFor(t: QualityTier): QualityProfile;
```

---------------------------------------------------------------------------------------------------
## 2. Game pipeline changes (WP1a) — `core/Game.ts`, `features/index.ts`
- `features/index.ts`: `export const FEATURES: { id: string; install: FeatureInstaller }[]` — WP1a creates it with `save` filled and **stub installers returning []** for `combat`, `npc`, `time`, `districts`, `interact`, `traffic`, `companion` (each in `features/<id>/index.ts`, exporting `install`). Later WPs only edit inside their own folder.
- Game constructor, after existing setup: create bus, services, player, debug; then for each feature `try { systems.push(...install(this)) } catch (e) { console.error }`; sort by order; `init` each (try/catch). Then `rig.idle`.
- `Game.start(mode: 'new' | 'continue')`: continue → `save.load()` → `respawnAt(lastSafePos,'load')`; new → `save.newGame()` → `respawnAt(spawn,'new')`. Then `onStart` for every system, emit `game:started`. Keep `start()` with no arg = smart default (continue if `hasSave()`), so the existing `#start-btn` flow and tests work.
- `simulate()`: keep legacy block; after `missions.update`, run `for (s of systems) s.update(dt, this)`. `stepPhysics` calls `fixedUpdate` per step.
- Replace `this.fish/score` fields with PlayerState; replace direct HUD fish/score calls with bus listeners registered in Game (`currency:changed` → hud.setFish).
- `bust()` emits `player:busted` and applies SPEC F4 penalties via PlayerState/WeaponService.tryGet.
- `respawnAt` = existing respawn code path generalised (cat.respawn, catBody translation, wanted.clear, police.scatter, rig snap).
- `toggleCar()`: emit vehicle events. Carjack hook: `ctx.services.tryGet(TRAFFIC)` is NOT used here — the traffic feature registers an Interactable instead.

## 3. Input & HUD extension (WP1b) — contracts used by WP2/WP3
### 3.1 InputManager
```ts
export type Action = 'jump' | 'swipe' | 'box' | 'car' | 'horn' | 'pause' | 'reset'
  | 'fire' | 'interact' | 'weaponNext' | 'weaponPrev' | 'weapon1' | 'weapon2' | 'weapon3' | 'weapon4' | 'weapon5' | 'throw';
// new members
fireHeld: boolean;          // LMB / J / touch FIRE held
consume(a: Action): boolean; // unchanged semantics
```
Bindings: LMB + `KeyJ` → fire (edge + held); `KeyE` → interact (edge) — **and** legacy `swipe` is no longer bound to E/LMB (claws are fired through `fire`); keep `swipe` action for touch compatibility mapped to fire. `Digit1..5` → weaponN; wheel up/down → weaponPrev/Next; `Tab` → weaponNext; `KeyG` → throw. Touch: add buttons `data-act="fire"` (hold), `data-act="weapon"` (→ weaponNext), `data-act="interact"`. Update `#controls-help` text.
Until WP2 lands, Game maps `fire` edge → `ctl.swipe` so claws still work (WP2 replaces this with WeaponSystem).

### 3.2 HUDManager additions
```ts
setArmor(frac: number): void;                         // thin grey bar under health, hidden at 0
setWeapon(name: string, ammo: string | null, icon: string): void;   // panel top-right under counters; icon = emoji/char
setReticle(x: number | null, y: number, locked: boolean): void;     // screen px; null hides
setClock(text: string | null): void;                  // "21:40" near minimap; null hides
showDistrict(name: string): void;                     // big centered-top banner, fades after 2.5 s
prompt(text: string | null): void;                    // contextual bottom-center prompt ("E  Save game")
openPanel(spec: PanelSpec): void; closePanel(): void; readonly panelOpen: boolean;  // modal list (shops)
showMainMenu(opts: { hasSave: boolean; summary: string | null; onContinue(): void; onNewGame(): void }): void; // on splash, replaces single button text; #start-btn = primary
setPauseHandlers(h: { onResume(): void; onSave(): void; onNewGame(): void; onQuality(t: QualityTier | 'auto'): void }): void;
showDeath(kind: 'ko' | 'busted', detail: string): Promise<void>;  // full-screen fade + title, resolves after ~2 s
export interface PanelSpec { title: string; items: { id: string; label: string; price?: number; disabled?: boolean; note?: string }[]; onPick(id: string): void; onClose(): void }
```
`MinimapBlip.kind` extends to `'fish' | 'cop' | 'ring' | 'target' | 'hostile' | 'npc' | 'shop' | 'safe' | 'vet' | 'garage' | 'car'`.
While `panelOpen`, Game skips simulation (like pause) but keeps rendering.

---------------------------------------------------------------------------------------------------
## 4. Combat (WP2) — `features/combat/`, `data/weapons.ts`
```ts
// data/weapons.ts
export type WeaponKind = 'melee' | 'hitscan' | 'thrown';
export interface WeaponDef { id: string; name: string; kind: WeaponKind; damage: number; rate: number; range: number; pellets: number; spread: number; mag: number; startAmmo: number; maxAmmo: number; price: number; ammoPrice: number; ammoPack: number; auto: boolean; icon: string; sfx: { freq: number; noise: number } }
export const WEAPONS: readonly WeaponDef[];   // values from SPEC F2
```
Files: `TargetRegistryImpl.ts` (spatial bucket grid 8 m, rebuilt incrementally on add/remove, `acquire` via cone + `world.collision.sightBlocked`), `WeaponSystem.ts` (order 100; Persistable 'weapons' `{owned, ammo, current}`; fire cadence; lock-on; tracers via a pooled `LineSegments` buffer of 32 tracers; muzzle flash = pooled sprite; impacts via particles.burst), `PlayerDamageable.ts` (adapts CatPlayer + armor; routes police contact damage and enemy fire; on hp ≤ 0 → KO flow: hud.showDeath('ko') → respawnAt(vet) → penalties), `PoliceCombatBridge.ts` (wraps each PoliceUnit as Damageable: add `hp`, `maxHp`, `ko` timer to PoliceUnit; at ≥2 stars foot cops in LOS ≤ 30 m call `fireAt(player)`; registers/unregisters as units spawn/despawn via a new `PoliceAI.onUnitAdded/onUnitRemoved` callback pair), `WantedBridge.ts` (listens to `crime`; applies SPEC F3 witness rules using police LOS + `NPCS.witnessesNear`), `Bombs.ts` (thrown arc, fuse, explosion event, pushes Rapier props via physics impulses), `entities/WeaponModel.ts` (procedural low-poly meshes per weapon, attached to the cat model's right-paw/back bone or root offset; hidden when boxed/driving). Provides tokens TARGETS + WEAPONS. Debug: `giveWeapon(id)`, `fire()`, `targets()`.
Shooting cadence: `fire` edge fires one shot; `fireHeld` repeats for `auto` weapons. Firing when ammo 0 → click sfx + auto-switch to claws after 0.5 s.

## 5. World-life features (WP3)
- `features/time/TimeOfDaySystem.ts` (order 400; Persistable 'time' `{hour}`; provides CLOCK): 16 min/day; keyframed palette (sun color/intensity, hemi, ambient, fog color, sky gradient top/mid/bottom) at hours 0,5,7,12,17,19,21; updates `world.windowMats` emissiveIntensity (0.15 day → 1.6 night), `world.neonMats` (color multiplier), `world.furniture.setNight(n)`, `world.ocean.setNight(n)`, renderer exposure; emits `time:phase`; `hud.setClock`. Debug `setHour(h)`.
- `features/districts/DistrictSystem.ts` (order 410): every 0.5 s `world.districtAt(cat.pos)`; on change → `hud.showDistrict(DISTRICT_NAMES[d])` + event.
- `features/interact/` (order 420; provides INTERACT): nearest usable Interactable within radius → `hud.prompt`; `interact` edge → activate. Registers landmark interactables from `world.landmarks`: safehouse (save + heal; if night set hour 8), armory (openPanel with WEAPONS + ammo + armor, uses PlayerState.spend + WEAPONS service), vet (heal to full for 10 fish), garage (in car, no cop LOS → clear stars, repaint, 20 fish). Rename landmark 'garage' label to "Fresh Coat Garage" in CityBuilder. Minimap blips for landmarks.
- `features/traffic/` (order 430): wraps `world/AmbientTraffic.ts` (fix: right-lane offset 1.5 m like police patrol, use palettes, no per-car driver model allocation — share one), cap from quality; registers carjack Interactable per nearby car (radius 2.5, prompt "F  Carjack") — on activate: remove traffic car, `ctx.addPlayerCar(x,z,heading,paint)`, enter it, emit `crime{carjack}` + `vehicle:entered{carjacked:true}`. Note: `F` (car action) near a traffic car and no parked player car within 3 m also triggers carjack.
- `features/companion/Lumo.ts` (order 510): lantern mesh (emissive paper cube + small rotor), spring-follow at shoulder offset, one PointLight (intensity by CLOCK.night, disabled on low tier), arrow toward active mission target (`missions.target()` — add a public getter in MissionSystem returning `THREE.Vector3 | null`), district chatter toasts.

## 6. NPCs (WP4) — `features/npc/`, `data/npcs.ts`
```ts
export interface NpcArchetype { id: 'citizen' | 'tinker' | 'bilge_rat' | 'gloomite'; team: Team; hp: number; speed: number; radius: number; height: number;
  districts: District[] | 'any'; hours?: [number, number]; groupSize: [number, number]; density: number /* per tile */; attack?: { damage: number; interval: number; range: number; ranged: boolean };
  loot?: { fish: [number, number]; ammo?: { weapon: string; n: number } } }
export interface Brain { update(npc: Npc, dt: number, ctx: GameContext): void }   // wander | flee | guard | swarm
```
`NpcSystem` (order 200; provides NPCS): pooled `Npc` objects; spawn ring 30–90 m on sidewalks/lots (use `world.roads.onAsphalt` false + `collision.pointBlocked` false), despawn > 120 m, cap = quality.npcCap; each Npc is a Damageable registered with TARGETS; KO → fall anim, loot via `world.pickups.add`, fade after 6 s. Visuals: citizens reuse `CatModel` builder with tinted fur (check its API; add an optional color param if missing), Tinkers = procedural boxy robot, Bilge Rats = procedural rat (capsule body, ears, tail) holding the pistol mesh from WeaponModel, Gloomites = tiny dark sphere + 2 emissive eyes, instanced if > 20. Far NPCs (> 60 m) tick at 10 Hz and skip animation. Flee on `weapon:fired`/`explosion` within 25 m. Gloomites flee Lumo light (cone 50°, 9 m).

## 7. Performance (WP5)
- Building materials: share per (palette color, district) instead of per building; occlusion fade swaps a building's meshes to a cached transparent twin material and back (instead of mutating shared mats). Target ≤ 300 calls high tier at spawn view.
- Apply QualityProfile in main.ts renderer setup (pixel ratio, shadows, shadow map size) and World cull distance.

## 8. Test plan (each WP adds tests in its own file)
- `tests/smoke.spec.ts` (WP1a): boot → zero `pageerror`/console errors (ignore known missing-soundtrack warning), start, W moves cat ≥ 2 m, jump apex ≥ 1.6, draw calls ≤ budget+60 (report value).
- `tests/save.spec.ts` (WP1a): start new → `debug.call('setFish', 77)` + teleport → `debug.call('save')` → reload → Continue → fish 77, pos within 0.5; corrupt save string → fresh start + `.bak` exists.
- `tests/combat.spec.ts` (WP2): giveWeapon pistol, spawn/teleport near a cop, fire until cop hp drops; stars increase.
- `tests/world.spec.ts` (WP3): setHour(22) → clock shows 22:xx; enter district banner; safehouse interact saves.
- `tests/npc.spec.ts` (WP4): npc count > 0 after 3 s; gloomites only at night in warrens.
Test helper `tests/helpers.ts` (WP1a): `bootGame(page, {fresh?: boolean})` waits for Ready OR Failed (throws on Failed), collects errors, force-clicks `#start-btn`.
Run: `npx playwright test --max-failures=1 --reporter=line > <scratch>/pw.log 2>&1`.

---------------------------------------------------------------------------------------------------
## 9. Binding rules added after design review
1. **Death routing (single authority).** Once WP2 lands, every damage to Tim Tim goes through `PLAYER_HEALTH.hurt()` (core/combat.ts). On hp ≤ 0: if the last damage came from team `police` while `wanted.stars > 0` → BUSTED flow, else KNOCKED OUT flow. Until WP2, Game keeps the legacy `if (cat.health <= 0) this.bust()`; WP2 deletes that line and routes PoliceReport.damage through `PLAYER_HEALTH.hurt(dmg,'police')`.
2. **E key.** `interact` edge: if `INTERACT.hasPrompt` → interact, else it acts as a melee/claws attack (same as `fire` with claws). LMB/J = fire. Existing tests in `tests/game.spec.ts` must keep passing (update hard-coded coordinates for the 20×20 grid where needed, not the behaviour).
3. **Hitscan blockers.** `collision.sightBlocked` is boolean; for the wall distance use `physics.world.castRay` (static colliders are mirrored into Rapier) so tracers stop at walls.
4. **Draw-call budget** reads `renderer.info.render.calls` after a full frame, which includes the shadow pass; budgets in core/Quality.ts are main + shadow.
5. **File ownership** (only edit files you own; ignore tsc errors in files you don't own and report them):
   - WP1b: systems/InputManager.ts, ui/*, index.html, style.css.
   - WP1a: core/Game.ts, main.ts, core/PlayerState.ts (extend), features/save/*, features/index.ts, systems/MissionSystem.ts (add `bus` to host, `target(): THREE.Vector3 | null`, Persistable 'missions' {completed, best}), entities/PlayerCar.ts + entities/CarModel.ts (optional paint color param), tests/*, playwright.config.ts, tsconfig.json (re-enable noUnusedLocals/noUnusedParameters as the LAST step).
   - WP2: features/combat/*, data/weapons.ts, entities/PoliceAI.ts, entities/WeaponModel.ts, tests/combat.spec.ts.
   - WP3: features/{time,districts,interact,traffic,companion}/*, data/shops.ts, world/AmbientTraffic.ts, tests/world.spec.ts.
   - WP4: features/npc/*, data/npcs.ts, entities/CatModel.ts (optional tint param — Tim Tim's look must not change), tests/npc.spec.ts.
   - WP5: world/CityBuilder.ts, world/StreetFurniture.ts, main.ts renderer block only.

---------------------------------------------------------------------------------------------------
## 10. WP1a implementation notes (as built)
- `new Game(renderer, assets, audio, input, settings)` — `settings` is the `SettingsSlice` main.ts loaded to configure the renderer from the quality profile. `GameContext.quality` is mutated in place when the pause menu changes the tier (pixel ratio live; shadows/shadow-map size apply after reload, toast shown). Building cull distance is NOT wired to `quality.viewDistance` yet (CityBuilder `CULL_DIST` is WP5's).
- Start flow has one owner: `main.ts begin(mode)`; the menu buttons (`game.showMenu`) and Enter/Space (`game.defaultStartMode`) call it, then `game.start(mode)`. `game.start('new')` is also what the pause menu's New Game calls (no reload).
- `PlayerState` is the persisted 'player' slice (`saveKey 'player'`, v1): extra members `spawn`, `lastSafePos` (sampled by AutosaveSystem), `loaded` (consumed by `Game.applyLoaded`), `bind()`. `armor` is stored but nothing sets it until combat lands.
- `MissionSystem` is the 'missions' slice (`completed`, `best`), emits `mission:completed/failed` through `host.bus`, and `target()` returns a scratch vector (copy it). Mission slice `reset()` fails any active mission.
- Settings slice (`features/save/Settings.ts`) lives under `whiskercity.settings`, is not registered with SaveService (New Game keeps it). `camSens` is persisted but no system reads it yet.
- Fire/interact routing: while no `WEAPONS` service exists, Game turns `fire` (and `interact` when `INTERACT.hasPrompt` is false) into the claw swipe. Once `WEAPONS` is provided Game stops consuming `fire`/`interact`: the weapon system must consume `fire`, and `interact` when `!INTERACT.hasPrompt`; the interact feature consumes `interact` when it has a prompt. Edges are cleared at the end of `simulate`, after all systems ran.
- Legacy `speeding` now emits `crime{kind:'speeding'}` AND still calls `wanted.add(1)`; WP2's WantedBridge must not add a second star for it (or remove the direct call in Game.simulate when it takes over).
- A system that throws in init/onStart/update/fixedUpdate is logged once and disabled; the rest keep running.
- Corrupt save: `SaveServiceImpl.read()` moves the raw string to `whiskercity.save.bak`, removes the save and AutosaveSystem shows the toast on the next `onStart`.

---------------------------------------------------------------------------------------------------
## 10. WP6 — Camera & controls (SPEC F10)
Owns: src/systems/CameraRig.ts, src/systems/InputManager.ts (pointer lock + look deltas), plus the single `rig.update(...)` call site in Game.ts.
```ts
// InputManager additions
readonly look: THREE.Vector2;      // accumulated mouse/touch look delta this frame in pixels (x right, y down); reset in clearEdges()
readonly lookActive: boolean;      // pointer locked or a look-touch is down
lookSensitivity: number;           // set from settings
invertY: boolean;
// CameraRig
yaw: number; pitch: number;        // pitch radians, + = looking down
update(dt, target, vel, opts: { sprinting; driving; carHeading; carSpeed; turn; look: THREE.Vector2; lookActive: boolean; moveDir: THREE.Vector2 | null }): void;
```
Pointer lock requested on canvas pointerdown (desktop, not when a HUD panel is open); `pointerlockchange` released → Game pauses (existing pause path). Collision via physics.world.castShape (ball r=0.3) or `castRay` against mirrored statics; keep the existing occlusion-fade for buildings.

## 11. WP7 — Environment depth + draw-call budget (SPEC F9, F11; replaces WP5)
Owns: src/world/* (CityBuilder.ts, StreetFurniture.ts, VegetationSystem.ts, new files like world/Kerbs.ts, world/FacadeDetail.ts, world/Grass.ts, world/Coast.ts, world/ParkedCars.ts). Must not change World's public members used elsewhere (fields listed in the World class) — only add.
- Kerbs: sidewalk = extruded slab 0.15 m high on non-road tiles' road-facing edges → add collider kind 'kiosk' height 0.15 so groundHeight steps the cat up; PlayerCar drives over via Rapier (mirrored, 0.15 is below wheel radius step).
- Facade details: per building, instanced `windowFrame` boxes laid out on a grid matching WINDOW_CELL; ONE InstancedMesh per detail type for the whole city (not per building). Occlusion fade then only affects the building shell (acceptable).
- Materials: share building shell materials per (district, palette color); for occlusion fade swap mesh.material to a cached transparent twin and back.
- Grass: one InstancedMesh of crossed quads, custom ShaderMaterial or onBeforeCompile sway; density × tier.
- Verify draw calls via __whisker.renderer.info.render.calls at spawn and in each district (teleport via __whisker.cat.teleport or debug.teleport when present). Target high ≤ 300.

---------------------------------------------------------------------------------------------------
## 12. WP8 — Test pyramid (supersedes §8 run strategy; decided with user 2026-12-06)
Layers (fast → slow). Agents run layer 1 continuously, layer 3 once per work package.

### 12.1 Unit/integration — Vitest (Node, no browser) — target: whole suite < 20 s
- `npm i -D vitest`; `vitest.config.ts` (environment `node`; `jsdom` only for files that need DOM, opt-in per file via `// @vitest-environment jsdom`). Scripts: `test:unit` = `vitest run`, `test:watch`.
- Location: `src/**/*.test.ts` next to the code.
- Rule for testability (binding for all WPs): game rules live in pure modules (no `THREE.WebGLRenderer`, no DOM, no `window`) that take their dependencies through constructor params/interfaces — e.g. `WeaponRules`, `WantedRules`, `DeathRouter`, `ShopRules`, `ClockModel`, `SaveService(StorageAdapter)`. Systems are thin adapters around them.
- `src/testing/fakes.ts`: `MemoryStorage`, `FakeBus` (records emits), `makeTestContext(partial)` building a minimal GameContext with stubs (no renderer); `FakeTargets` for TargetRegistry.
- Physics: `@dimforge/rapier3d-compat` runs in Node — `src/testing/physicsWorld.ts` creates a world with the city statics from a `CollisionSystem` for movement/collision tests.
- Required suites (each WP adds its own): EventBus, ServiceRegistry, SaveService (round-trip, missing slice → reset, corrupt → .bak, unknown format, quota failure → memory fallback), PlayerState, weapons table sanity + fire cadence + ammo, wanted/witness rules, KO vs BUSTED routing, shop purchases, clock phases, NPC spawn rules, CatPlayer movement (strafe/forward axes — regression for the move.x bug).

### 12.2 Browser test mode
- `?test=1` URL flag read in main.ts: quality `low`, shadows off, antialias off, no promo video/poster/audio decode, fixed RNG seed, skip splash animations, `window.__whisker.ready` Promise resolving when the world is built.
- `?step=fixed`: frame loop paused; `__whisker.debug.call('advance', seconds)` steps the simulation deterministically at 1/60 (input can be injected via `debug.call('input', {...})`). Tests use this instead of real-time waits.

### 12.3 E2E — Playwright (thin, 5–8 tests, one boot per file)
- `tests/e2e/*.spec.ts`, `test.describe.serial` + shared page in `beforeAll`; global timeout per test 60 s; `--max-failures=1`.
- Keep only: boot with zero console errors; move + jump (incl. ←/→ strafe); save → reload → Continue; fire a weapon damages a target (after WP2); phone viewport touch layout screenshot; one screenshot per district (visual record for the user, saved to `test-results/`), video on.
- GPU: config tries real GPU first (`--use-angle=default`, `--enable-gpu`, `--ignore-gpu-blocklist`) when env `PW_GPU=1`; default stays SwiftShader for portability.
- All runs wrapped: `timeout -s KILL 300 npx playwright test ...` — nothing may block longer.
- Delete/merge the old per-key tests in tests/game.spec.ts into unit tests (InputManager mapping can be tested with jsdom KeyboardEvents).

Owns: package.json (devDeps + scripts), vitest.config.ts, src/testing/*, src/**/*.test.ts, tests/*, playwright.config.ts, main.ts (test-mode block only), core/Game.ts (advance/input debug hooks only).

### 10.1 WP6 as built (2026-12-06)
- `InputManager.look` is already scaled by `lookSensitivity` and `invertY` (not raw pixels). Also: `locked`, `releaseLock()`, `onLockLost` callback.
- Camera min distance `MIN_DIST = 0.5` m (1.2 m put the camera inside walls when the cat hugs one). Collision uses CollisionSystem boxes, not Rapier.
- Pure math in `systems/cameraMath.ts` (unit-tested).
- TODO (integration): set `rig.yaw` from the cat's facing on `Game.start` so Tim Tim doesn't face the camera at spawn.

---------------------------------------------------------------------------------------------------
## 13. WP2 implementation notes (as built: combat)
- Pure rule modules (unit-tested): `features/combat/WeaponRules.ts` (`Loadout`: inventory, cadence, dry-fire -> claws after 0.5 s, 'weapons' slice), `DeathRouter.ts` (`routeDeath`, `applyArmor`, KO 10 % / BUSTED 15 % penalties), `WantedRules.ts` (`CrimeLedger`: gunfire/explosion once per 10 s, melee crimes 1/s), `WantedBridge.ts` (witness rules via injected ports), `PlayerHealth.ts` (`PlayerHealthCore`), `TargetRegistryImpl.ts` (8 m bucket grid, `rayCylinder`). `WeaponSystem.ts` (order 100) is the adapter; it provides TARGETS, WEAPONS, PLAYER_HEALTH.
- `PLAYER_HEALTH.hurt(amount, by)` takes RAW damage; armor (60 %) is applied inside. The player's registered Damageable (`id 'player'`, team 'player') forwards `takeDamage` to `hurt`, i.e. armor is applied there too (contract comment in core/combat.ts says "armor already applied": callers going through TARGETS.damage get armor for free; do not pre-reduce). Armor itself lives in `PlayerState.armor` (player slice).
- Crimes: `TargetRegistry.damage` emits `crime` for player hits (cop non-lethal `assault_cop`, lethal `ko_cop` instead of assault, citizen `assault_citizen`); WeaponSystem emits `gunfire` per shot, Bombs emit `explosion`. WantedBridge turns them into stars (cop within 40 m with LOS = immediate; citizen within 25 m via `NPCS.witnessesNear` = after 2 s if still around; `witnessed:true` payloads count immediately; `speeding` ignored).
- Claws: WeaponSystem wraps `input.consume` so Game's `consume('swipe')` also answers `fire` (while claws are selected, held = repeat) and `interact` when `!INTERACT.hasPrompt`. Damage (25, range 1.8, 120 degree front arc) is applied in the system update when `cat.events.swiped`. `PoliceAI.combatManaged` makes `swipe()` stun only (no knockback, no star) so combat scores the hit.
- Police: `PoliceUnit.hp/maxHp/ko/shootCd`, `PoliceAI.onUnitAdded/onUnitRemoved/onShot`, `hurtUnit()`. KO'd cops lie down 8 s then despawn. From 2 stars foot cops in chase with sight shoot within 30 m (6 dmg/s, accuracy 0.8 - 0.015*dist - 0.025*speed, min 0.1); hits add to `PoliceReport.damage` which Game routes through `PLAYER_HEALTH.hurt(dmg,'police')`. At >= 4 stars unit caps double.
- Game.ts edits: PoliceReport damage -> PLAYER_HEALTH (legacy `cat.hurt` + `cat.health<=0 -> bust()` remain only as a fallback when the service is absent); public `busted()` runs the BUSTED flow.
- Aim: desktop = camera yaw, touch = cat facing; lock-on cone half-angle 35 degrees; shooting turns the cat to face the shot. Debug fns: `giveWeapon(id)`, `fire()`, `targets()`, `setArmor(n)`.

---------------------------------------------------------------------------------------------------
## 14. WP9 — Integration & hardening (after WP3/WP4/WP7 land)
1. **Input routing API** (replaces WP2's runtime wrap of `input.consume`): InputManager gets `claim(action, owner, priority)`-free design → simple `ActionRouter`: systems call `input.consume(a)`; Game no longer consumes `fire`/`interact`/`swipe` itself; claws = a weapon in WeaponSystem that calls a public `CatPlayer.swipe()` + `PoliceAI.swipe()`/`world.props.swipe()` path extracted from Game.onSwipe into a reusable `MeleeService`. No monkey-patching anywhere (lint rule: grep for `.consume =` must be empty).
2. `core/combat.ts`: fix the `takeDamage`/`hurt` armor comments to match as-built (hurt takes raw damage, applies armor).
3. Weapon mesh: attach to the right fore-paw (scale ~0.35 of current), pistol held forward when aiming, holstered on back when claws selected.
4. Spawn: `rig.yaw` behind cat facing on `Game.start`.
5. New Game without reload repopulates pickups.
6. E2E against `vite build && vite preview` (no HMR reload flakiness).
7. AssetLoader `?test=1` skips promo video + audio decode.

---------------------------------------------------------------------------------------------------
## 15b. WP7b — Asset integration (ADR-001). Phase A runs now; Phase B after WP7 lands.
Contracts: `src/core/math.ts` (Vec3), `src/engine/ports/RenderPort.ts` (RenderPort, ModelHandle, InstanceBatch, Transform).
**Phase A (no edits to src/world/*):**
- `scripts/assets/fetch.mjs`: downloads the chosen CC0 packs into `.asset-cache/<pack>/` (gitignored-style; never executed), unzips, picks the needed models, converts to GLB if needed (FBX/OBJ → prefer packs that ship glTF), optimizes with `@gltf-transform/cli` (dedup, prune, weld, meshopt, textures → webp ≤ 1024px), writes `public/assets/models/<pack>/<name>.glb`. Idempotent; prints sizes.
- `src/data/assets.ts`: `AssetDef { id; url; scale; pivotY; yawOffset; collider: 'box' | 'cylinder' | 'none'; tags: string[]; anims?: string[] }` + `ASSETS: readonly AssetDef[]` + `assetsByTag(tag)`. Ids are namespaced: `city.building.deco_a`, `prop.bench`, `veh.sedan`, `nature.palm_a`, `char.rat`, `char.robot` …
- `src/engine/three/ThreeRenderPort.ts`: implements RenderPort with GLTFLoader + MeshoptDecoder, clone per spawn (SkeletonUtils for skinned), InstancedMesh per (asset, primitive, material) for `spawnInstanced`, AnimationMixer per animated handle, toon-ify option (convert MeshStandard → MeshToon with the shared gradient to match the art style), shadows flags, a fallback box when an asset is missing (console.warn once).
- `docs/ASSETS.md`: table of every pack (name, author, URL, license, files used, size).
- Budget: ≤ 25 MB of GLB for all districts at high tier; report actual.
**Phase B (after WP7):** CityBuilder places assets by district via the manifest (buildings, kerbside props, vehicles parked, nature, beach, docks), keeping colliders from asset bounds; NPC/traffic visuals switch to asset ids (char.*, veh.*). Procedural builders remain as fallbacks.

---------------------------------------------------------------------------------------------------
## 15a. WP4 implementation notes (as built: NPCs)
- Files: `data/npcs.ts` (archetypes, cat palettes, Tinker paints), `features/npc/NpcRules.ts` (pure: hour/district filters, `pickArchetype`, `budgetsFor(npcCap)`, ring/despawn, brain `stepBrain`, `inLightCone`, `rollLoot`, `hitChance`), `GeoBuilder.ts` (vertex-coloured merged geometry + `mergeByMaterial`), `NpcModels.ts` (visuals), `NpcSystem.ts` (order 200, provides NPCS; `install` in index.ts). Tests: `NpcRules.test.ts`, `NpcSystem.test.ts` (jsdom, fake world).
- Budgets per tier (cap 12/22/32): citizens 3/5/8, tinkers 2/3/4, rats 4/6/8, gloomites 8/12/16, plus the global `quality.npcCap`. Spawn attempts every 0.4 s, 2 groups per attempt, ring 30-90 m, not on asphalt, not `pointBlocked`, inside the island; despawn > 120 m; Gloomites also despawn at dawn when > 20 m away. Clock absent = day.
- **New optional token `LIGHT_SOURCES`** (`core/tokens.ts`, `LightSourceService {lit, pos, dir}`): provided by the companion (Lumo) if it wants Gloomites to flee its lantern; read with `tryGet` each tick. `dir` of zero length = omnidirectional. Cone half-angle 25 deg (50 deg total), range 9 m are npc constants. Not provided yet by Lumo; debug `npcLight(on, x?, z?)` installs a fake source.
- Visuals: citizens = `SimpleCat` (3 draw calls, vertex-coloured, same palette) at range and the real tinted `CatModel` (`new CatModel(false, tint)`, meshes merged per material, no shadow casting) for at most ONE citizen within 16 m (none on the low tier): a full CatModel is ~37 draw calls. Tinkers/rats are 4 meshes each (legs and shadows trimmed), Gloomites are 2 InstancedMeshes. `WeaponModel` has no pistol builder export, so rats carry their own small pistol baked into the rat mesh.
- Ammo: no ammo pickup kind exists, so a rat's loot is fish pickups (`tag 'loot'`); the first one carries 6 pistol rounds, granted via `WEAPONS.addAmmo` when Game removes the collected pickup (toast "+6 AMMO"). Loot expires after 90 s.
- Rat shots use a local pooled tracer (CombatFx is not exposed); damage via `PLAYER_HEALTH.hurt(5, 'gang', dir)` (armor applied inside), Gloomite nibbles `hurt(3, 'swarm')`. A rat shot by the player alerts its whole gang.
- Debug fns: `spawnNpc(id,x,z)`, `npcs()`, `killAllNpcs()`, `npcSpawning(on)`, `npcLight(on,x?,z?)`.
- Minimap: `NpcSystem.blips(out)` fills `{x,z,kind:'npc'|'hostile'}` but registered with `hud.addBlipProvider` in WP9 (see §16).

---------------------------------------------------------------------------------------------------
## 17. Babylon migration contracts (ADR-002)
Compiled ports in `src/engine/ports/`: RenderPort (static/instanced models), CameraPort (follow camera; math stays in systems/cameraMath.ts), FxPort (tracers, muzzle, sparks, explosion, dust, skids, bursts — pooled), LightingPort (applies the engine-neutral `LightingState` from features/time; lantern light; quality), CharacterPort (skinned actors with generic `CharacterAnim` states mapped to clip names, sockets for weapons/collar), EngineAdapter (bundle + frame/resize/drawCalls). M1 implements them for three by wrapping current code; M3 implements them for Babylon. Gameplay code must only talk to these ports.


**M1a as built (engine-neutral core).**
- **Contracts:** `core/{events,combat,interact,tokens}.ts` use `Vec3`/`Vec2` (`core/math.ts`); `TargetRegistryImpl` and `WantedBridge` are now three-free. `GameContext` gains `readonly engine: EngineAdapter` and loses `rig` (use `ctx.engine.camera`: `yaw`, `setYaw`, `update`, `idle`, `addShake`, `project`, `position`). `scene`, `renderer`, `particles` stay until M1b.
- **`engine/three/ThreeEngine`** (created in `main.ts`; `?engine=` other than `three` logs a warning and falls back). Constructed with `{renderer, scene}`; `Game` calls `engine.bindWorld(world)` once the world exists. `render` = the world's `ThreeRenderPort` (`world.kit.port`, valid only after `bindWorld`), `camera` = `CameraRig` (moved from `systems/`, now implements `CameraPort`; `systems/cameraMath.ts` stays pure), `fx` = `ThreeFx` (owns `Particles`, `SkidMarks`, pooled tracers, muzzle flashes, blasts; `update(dt)` also steps particles), `lighting` = `ThreeLighting`, `characters` = `ThreeCharacters` (minimal: spawns AssetDef models via RenderPort, clip names resolved by `clipMap.resolveClip`, sockets approximated by a following model; Tim Tim stays on `CatModel`). `Particles` and `SkidMarks` moved to `engine/three/`.
- **Lighting:** `features/time/lightingState.ts` (`computeLighting(hour, night, out)`, pure, tested) fills a `LightingState`; `TimeOfDaySystem` only calls `engine.lighting.apply(state)`. `ThreeLighting` applies sun / hemi / ambient / fog / sky canvas / window + neon materials / furniture / ocean / exposure. Colours are 0xRRGGBB (sub-1/255 rounding vs the old float path).
- **Port additions (additive):** `LightingState` += `neon`, `hemiSky`, `hemiGround`, `hemiIntensity`, `skyMid`, `skyBottom`; `FxPort.muzzleFlash(at, dirYaw, size?)`; `FxPort.skid(..., length?)`. `systems/SkidTrail.ts` holds the per-wheel trail rule and calls `fx.skid`.
- **Combat:** `CombatFx(fx: FxPort, audio)` is audio + a thin FxPort wrapper (no scene access); Game steps `engine.fx.update(dt)` in place of `particles.update`. Reticle uses `engine.camera.project`.
- **Import ban:** `core/engineBoundary.test.ts` fails for any `three` import outside `src/engine/three/` unless listed in `LEGACY_ALLOW` (50 files at M1a; list may only shrink) and for `@babylonjs/*` outside `src/engine/babylon/`.
- **Known stubs:** `LightingPort.setLantern/setQuality` are no-ops on three (Lumo keeps its own light; Game applies quality). `world.update` still receives `engine.camera.camera.position` (THREE) until M1b.

**M1b as built (entity logic/view split).**
- **Boundary:** only `src/engine/three/**` and 14 world procedural builders (`src/world/{AmbientTraffic,AssetKit,Batches,CityBuilder,Coast,Grass,OceanSystem,PalmTrees,RoadGraph,Sidewalks,StreetFurniture,VegetationSystem,WindowFrames,WorldObjects}.ts`) import `three` (= `LEGACY_ALLOW`, 14 entries). Core, features, systems, ui, entities and `main.ts` are three-free; `main.ts` only calls `createEngine(id, canvas, quality)` (`src/engine/index.ts`; `babylon` warns and falls back).
- **Math:** `core/math.ts` gains `V2`, `V3` (mutable, THREE-like method subset) and `Aabb`; `Collider.box` is an `Aabb`; `core/util` lost its texture helpers (now `engine/three/textures.ts`).
- **View contract = `engine/ports/ViewPort.ts`** (chosen over extending CharacterPort: these actors have gameplay-specific per-frame state, glTF characters stay on CharacterPort). `EngineAdapter.views: ViewPort` creates `CatView` (state `CatViewState`: pos, state, facingYaw, speed, vy, swipeT, boxed, landed, visible; owns the paw `WeaponView`), `CarView` (is also a `PoseTarget` for `Physics.sync`; arcade pose, wheels, driver, paint, siren), `CopView` (`CopViewState`), `NpcViews` (pooled `NpcView` + `SwarmView`), `LumoView`, `BombView`, `RingView`. three implementations live in `engine/three/views/` (CatModel, GltfCat, CarModel, NpcModels, GeoBuilder, WeaponModel, BlobShadow moved there; the procedural look is unchanged).
- **Logic classes:** `CatPlayer(fx)` fills a `CatViewState` via `viewState()`; Game feeds `catView.update` after `cat.update` (not while driving) and exposes `GameContext.catView`. `PlayerCar(physics, view, ...)`, arcade `Car({view})`, `PoliceAI(views, world, fx)`, `NpcSystem` (views from `ctx.engine.views.npcs`, rat tracers through `FxPort.tracer`), `Lumo`, `Bombs(views, ports)`, `MissionSystem` (`host.views`), `RingMarker(view, x, z, r)` (neutral logic in `world/RingMarker.ts`). `Physics.sync(body, PoseTarget)` interpolates with its own slerp; `object3dTarget` (engine/three/physicsSync.ts) adapts meshes.
- **Port additions:** `EngineAdapter` += `views`, `loadAssets(task)`, `buildWorld(physics)`, `createTraffic(world)`, `applyQuality(q)`, `setAnimationLoop(cb)`; `FxPort.burst(..., gravity?)` and `FxPort.puff(PuffSpec)`; `ViewPort` (new). `GameContext` lost `scene`, `renderer`, `particles` and gained `catView`. `Game(engine: EngineAdapter, assets, audio, input, settings)`.
- **Assets:** `LoadedAssets` is engine-neutral (ui, media, audio, minimap). Textures/glTF models moved to `engine/three/ThreeAssets` (`loadThreeAssets`, queued by `engine.loadAssets`); `assets/modelManifest.ts` holds `MODEL_FILES/ModelKey`; `assets/Models.ts` became `engine/three/Models.ts`. `AssetLoader` uses its own `LoadTracker` instead of `THREE.LoadingManager`; dev galleries moved to `engine/three/dev/`.
- **Deviations / left for M3:** `AmbientTraffic`, `WorldObjects` (pickups/props meshes) and `RingMarker` creation inside `CityBuilder` remain three-side world code (reached through `engine.createTraffic` / `engine.buildWorld`); their visuals are not yet behind RenderPort. NPC rat tracers now use the shared FxPort tracer look. `VehicleFleet.ts` was dead code and was deleted.

**M3b as built (Babylon gameplay views + traffic).**
- **`GameWorld` (`src/world/GameWorld.ts`)** is what `Game`, `GameContext.world`, `MissionSystem`, `PoliceAI`, `InteractionSystem` and `EngineAdapter.buildWorld/createTraffic` are typed against: `collision, roads, fishSpots, carSpawns, landmarks, playerSpawn, rings, boulevardZ, groundAtXZ, props: GameProps, pickups: GamePickups, districtAt, update`. Neutral records `PickupRecord`, `PropRecord`, `GameLandmark`; positions are core `V3` (THREE.Vector3 satisfies it structurally, so three `World` is unchanged). `BabylonWorld` no longer extends `World` (no casts/stubs). `districtOf` moved to `src/world/districts.ts` (CityBuilder re-exports it).
- **Traffic:** `src/world/TrafficFleet.ts` = the driving logic of `AmbientTraffic` (lane, corner slow-down, gap stop, recycle) with visuals injected as `TrafficViewFactory`; exports `TrafficHandle` (now `AmbientTrafficHandle`), `TrafficUnit`, `Obstacle`. `AmbientTraffic` (three) keeps its code and re-exports the two types (duplicated logic is deleted with it in M4). `engine/babylon/traffic/BabylonTraffic.ts`: one thin-instanced batch per vehicle model (taxi, car_q/q2, sports a/b, suv, pickup, truck, food truck), 14 slots each, fixed tint per slot (TRAFFIC_PAINTS, atlas/taxi untinted), one buffer upload per model per frame. Rapier bodies, bump, carjack and "cannot stand inside" stay in `TrafficSystem` (engine-free). Tests: `TrafficFleet.test.ts`.
- **Views (`engine/babylon/views/`):** `BabylonCarView` (individual glTF per car: sports_a player car with Tim Tim driver slot (closed roof: the driver is mostly hidden), police_q with per-car cloned `BlueLights` for the siren; paint recolours only body-paint materials; the pp-vehicles `*BackWheels` node is ONE merged mesh holding all wheels with its origin at the car centre, so it cannot spin about an axle; wheels are body-only), `BabylonCopView` (bulldog; Run/Walk/Idle, Hit on stun, Death on KO), `BabylonNpcViews` (pooled glTF cats/tinkers/rats + `GltfSwarm`: nearest 4-10 gloomites are animated slimes, the rest one thin-instanced blob), `BabylonLumoView`, `BabylonBombView` (wpn.bomb + blinking spark), `BabylonPickups` (fish_gold/fish/milk/yarn thin instances, bob+spin), `BabylonProps` (Rapier crates/cans/cones; kk_box_a, dock.barrel, procedural cone), weapons in `BabylonGltfCat` (wpn.pistol/smg/shotgun/bomb glTFs on the front-paw joint).
- **Crowd LOD (`views/crowdLod.ts`, tested):** skinned NPCs animate only when among the `CROWD_CAP` nearest (high 14 / medium 9 / low 5) AND within 35 m; others get `ModelHandle.setAnimPaused(true)`; beyond 80 m the model is disabled (NpcSystem already stops animating at FAR_DIST and hides at VISIBLE_DIST).
- **RenderPort edits (BabylonRenderPort.ts, minimal, additive):** `BabylonModelHandle.setAnimPaused`, `instanceMeshes`, `whenAttached`; `BabylonBatch.setTransformDeferred` + `commit` (bulk thin-instance updates without a buffer upload per write).
- **Engine wiring:** `BabylonEngine.buildWorld(physics)` calls `BabylonWorld.attachPhysics` (props need Rapier; the world itself is built earlier behind the loading bar); `createTraffic` returns `BabylonTraffic`; `BabylonViews(ctx, lighting, camera, tier)`.
- **Known gaps:** glTF vehicles have 6-8 primitives each (individual player/police cars cost that many draws plus shadow draws; baking to 2 vertex-coloured meshes would save ~50 calls); draw calls on high are dominated by the city (M3c). Screenshot gotcha: `?step=fixed` runs frames synchronously, so async shader compilation never finishes inside `advance`; wait real time (`waitForTimeout`) before screenshots of freshly spawned models.

**M4 as built (cut-over: Babylon is the only engine).**
- **Engine:** `createEngine(legacyParam, canvas, quality)` returns the Babylon adapter; a stale `?engine=` value only logs a warning. `EngineId = 'babylon'`.
- **Deleted:** `src/engine/three/**` (adapter, views, CatModel/CarModel/NpcModels/WeaponModel, Models, dev galleries), the world procedural builders (`CityBuilder, AmbientTraffic, AssetKit, Batches, Coast, Grass, OceanSystem, PalmTrees, Sidewalks, StreetFurniture, StreetDressing, VegetationSystem, WindowFrames, WorldObjects, RenderHub, Buildings`), `world/layout/LayoutRenderer.ts`, `assets/modelManifest.ts`, `asset-gallery-r2.html`; the `three` and `@types/three` packages. 62 files / about 8.5k lines removed.
- **Moved first (engine-neutral):** `world/types.ts` (`MissionId, District, LandmarkId, DISTRICT_NAMES, CarSpawn`), `engine/shared/{assetMath,clipMap}.ts`, `engine/babylon/BabylonCharacters.ts` (was ThreeCharacters), `RoadGraph` now uses core `V3`. Unit tests use `V3` instead of `THREE.Vector3`.
- **Boundary test:** `LEGACY_ALLOW` is empty; no file under `src/` may import `three`; `@babylonjs/*` stays confined to `src/engine/babylon/`.
- **Tooling:** `tests/e2e/helpers.ts` has no ENGINE switch (`ENGINE` is a constant kept only for `boot.spec.ts`); `scripts/smoke.mjs` runs Babylon (`--engine` removed). The asset gallery (`/asset-gallery.html`, rounds 1+2) is `src/engine/babylon/dev/assetGallery.ts`. Offline tools `scripts/assets/fbx2glb.mjs` and `viewer/` still need `npm i --no-save three`.
- **Bundle (vite build):** manualChunks `babylon-core` 2.15 MB (517 kB gz), `babylon-loaders` 214 kB, `rapier` 4.3 MB, game `index` 442 kB; GLSL shaders stay as lazy per-effect chunks. Before: `index` 2.27 MB (game + Babylon) + `three` 684 kB. Lazy post-processing / water were not split (code lives in M3c-owned files).
- **Credits:** `ui/credits.ts` (`buildCredits()` collapses `R2_CREDITS` into unique sources, CC-BY first; `GROUP_CREDITS` for the CC0 packs, tested), `HUDManager.showCredits/closeCredits/creditsOpen`, `#credits` overlay in index.html (z 70), buttons `#credits-btn` (splash) and `data-pause="credits"`. Keyboard: Esc/P closes, Tab toggles BACK/list, arrows/PageUp/PageDown scroll; capture-phase handler keeps Esc from toggling pause and Enter/Space from starting the game; focus returns to the opener. Touch: 44 px BACK button, tap on the backdrop closes, list scrolls with touch.

**M5 as built (polish).**
- **Floating orange box = Lumo** (the companion drone, `BabylonLumoView`): now a smaller rounded lantern (scale 0.55, sphere body, disc caps) hovering nearer Tim Tim (`Lumo.ts` shoulder offsets 0.95 / 1.75 m). Layout guard: `Placement.hanging` marks wall-mounted neon signs; `buildCityLayout.test.ts` fails any placement more than 0.5 m above ground that is neither `hanging` on a building collider nor resting on another placement. Roadside neon signs are only emitted where a building wall stands behind them.
- **Docks:** ground kind `yard` (docks lots and the east quay, procedural oil-stained concrete, `BabylonGround.yardTexture`; no lawn rule); `QUAY_Z0/Z1` in `core/constants.ts`; quay face + seabed instead of the sand skirt; `CityLayout.quay: QuayFitting[]` (bollards, cleats, plank piers) is drawn procedurally by `city/quayFittings.ts` into the shared flat bucket; 1-3 high mixed-colour container stacks (7 models, tinted), warehouses with pallets/crates/barrels, trucks, two cranes (scale 0.6), harbour lamps, moored fishing boats. No forklift asset exists in the manifest (not added).
- **Parked cars:** `buildCityLayout` places painted `veh.car_q/car_q2/sports_a/sports_b/suv_q` (docks also `truck_q`/`pickup`) wholly on the pavement beside straight road tiles (lateral ROAD_HALF_W+1.0), with furniture colliders, skipping spawn, props and tiles beside junctions. Only flat-material models are used so they merge into the chunk's flat bucket (textured models cost one extra draw per chunk).
- **Far LOD:** `city/impostors.ts` builds one always-on mesh of inset collider boxes with averaged albedo colours (one draw call). Detail chunk radius `CITY_VIEW_RADIUS` low 85 / medium 100 / high 115 m (chunk granularity makes the effective hide distance larger); impostors carry the skyline beyond.
- **Windows:** per-building lit share 40-70 %; `fallbackWindows` lays emissive quads on the footprint faces when palette glass detection yields fewer than perimeter x height / 25 panes.
- **Driver:** `BabylonCarView.openRoof` drops body triangles higher than 0.93 m above the ground on the player car (own geometry + two-sided clone materials) so Tim Tim at the wheel is visible.
- **Phone tier:** `detectTier`: coarse pointer is `low` unless deviceMemory >= 8 and cores >= 8 (then `medium`). Throttled Pixel 7 profile (4x CPU, desktop GPU): low 44-50 fps, medium 24-27 fps; real devices untested.

---------------------------------------------------------------------------------------------------
## 16. WP9 implementation notes (as built: integration and hardening)
- **No monkey-patching.** `grep -rn "\.consume = \|\.drawMinimap = " src` is empty (enforced by `core/noMonkeyPatch.test.ts`).
  - Input routing: Game consumes no `fire`/`interact`/`swipe`. `InteractionSystem` now has **order 90** (before combat 100): it picks the prompt, sets `hasPrompt`, and consumes `interact` only when it has a prompt. `WeaponSystem` then consumes `fire`, `swipe` and the *leftover* `interact` edge; `wantsClawSwipe()` (WeaponRules) decides, and it calls the new `CatPlayer.trySwipe()` (zero latency, same frame).
  - `MELEE` token (`core/tokens.ts`, `MeleeService.swing(origin, facing, reach)`), implemented by `features/combat/MeleeService.ts` (`Melee`, ports-injected): swipe sfx, props/crates (+loot via new `GameContext.dropLoot`), pickup swat, `police.swipe`, +1 star for a clawed cruiser. Damage to Damageables stays in WeaponSystem.clawHit.
  - Minimap: `hud.addBlipProvider(fn(out: MinimapBlip[])) -> unsubscribe`, run inside `drawMinimap`. Providers: interact (landmarks), npc (`NpcSystem.blips`), traffic (`kind 'car'`).
- **GameContext additions:** `dropLoot(pos)`, `busted()`. Bust: DeathFlow shows `hud.showDeath('busted')` once, then `ctx.busted()` (penalties + respawn, no toast). Without combat, Game.legacyBust shows the same screen once.
- **Carjack star:** the rule worked; no star appears when nobody witnesses it (cop within 40 m, or a citizen within 25 m, or a cop with line of sight via WantedBridge), as SPEC F3 says. Verified in e2e (witnessed: 1 star, unwitnessed: 0). `carjackWitnessed()` is now a tested pure rule in TrafficRules.
- **Traffic bodies:** each ambient car has a kinematic Rapier cuboid body (TrafficSystem) so player cars bump it; a car touched by a moving player car is held still for 1.6 s; the cat on foot is pushed out of the car footprint (`pushOutOfCar`, pure, tested).
- **Lumo:** hovers in camera axes (`shoulderTarget`: right of the camera, above the cat), fades to 12 % when within 0.6 m of the camera-to-cat line, and provides `LIGHT_SOURCES` (lit once its glow > 0.5 at night; omnidirectional).
- **Weapon mesh:** `findRightPaw()` locates a right-paw bone or (procedural CatModel) the front-right leg pivot; scale 0.35 of the old shoulder mount, counter-rotated against the gait so the barrel stays level; hidden for claws, boxed and driving.
- **Spawn:** `Game.respawnAt` sets `rig.yaw = atan2(cat.facing)` so the camera is behind the cat. New Game calls `resetPickups` (core/pickupReset.ts, public PickupField API only).
- **Ground height:** police foot units use `world.groundAtXZ` for model, sprite and blob shadow. NPCs already used `collision.groundHeight`.
- **Misc:** `CollisionSystem.moveCircle(..., out?)` reuses a scratch result (read it immediately); `AssetLoader` skips promo video and audio decode with `?test=1`; `setPreferredTier()` (core/Quality.ts) makes `detectTier()` honour the saved choice at boot (URL still wins); NPC hero CatModel only on the high tier (`heroMax`).
- **E2E:** `playwright.config.ts` builds and serves `vite preview` on port 4173 (`reuseExistingServer: false`); new `tests/e2e/wp9.spec.ts` (fire damages a target, E swings claws, carjack stars, traffic body, New Game pickups).
