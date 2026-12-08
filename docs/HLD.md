# Whisker City — High-Level Design (v2)

## 1. Goals
- Add features without rewriting existing code: **open for extension, closed for modification**.
- Every gameplay feature is a self-contained **feature module** that plugs into a stable core via contracts.
- Deterministic-ish 60 Hz fixed physics (existing), variable-rate render/update.
- Runs in browsers on desktop and touch devices; no server.

## 2. Layering
```
┌──────────────────────────────────────────────────────────────────┐
│ main.ts  (boot: renderer, asset load, splash/menu, frame loop)   │
├──────────────────────────────────────────────────────────────────┤
│ core/Game.ts  — orchestrator: owns GameContext, runs the system   │
│                  pipeline in order, nothing feature-specific new  │
├──────────────────────────────────────────────────────────────────┤
│ features/*    — combat, npc, time, districts, interact, traffic,  │
│                 companion, save … each = installer + systems +    │
│                 data; talk to each other ONLY via EventBus or     │
│                 service tokens                                    │
├──────────────────────────────────────────────────────────────────┤
│ core contracts — EventBus, GameSystem, Persistable, ServiceToken, │
│                  Damageable, Interactable, PlayerState, Quality    │
├──────────────────────────────────────────────────────────────────┤
│ engine services (existing) — Physics(Rapier), CollisionSystem,    │
│   InputManager, AudioManager, HUDManager, Particles, CameraRig    │
├──────────────────────────────────────────────────────────────────┤
│ world (static content) — CityLayout + GroundPlan rendered by the Babylon adapter│
│ entities (existing) — CatPlayer, PlayerCar, PoliceAI, CatModel    │
└──────────────────────────────────────────────────────────────────┘
```
Dependency rule: arrows point down only. Features never import other features' internals; they import `core/*` contracts and resolve other features' public services through `ctx.services.get(TOKEN)` (token definitions live in `core/tokens.ts`, so there are no feature↔feature imports).

## 3. Key mechanisms
| Concern | Mechanism | Why |
|---|---|---|
| Cross-feature communication | Typed `EventBus<GameEvents>` (sync, in-frame) | Wanted system reacts to `crime`, HUD to `currency:changed`, save to `mission:completed` — no hard wiring |
| Feature lifecycle | `GameSystem { id, order, init, update, fixedUpdate?, onStart?, dispose? }` registered by `FeatureInstaller`s listed in `features/index.ts` | Adding a feature = 1 folder + 1 line |
| Shared services | `ServiceRegistry` with typed tokens | Combat exposes `TargetRegistry`, NPC uses it without importing combat code |
| Persistence | `Persistable` slices collected by `SaveService`; versioned envelope + per-slice versions + migrations; `StorageAdapter` (localStorage → in-memory fallback) | New feature adds a slice, old saves still load |
| Content | Data tables in `src/data/*.ts` (weapons, npc archetypes, shops, districts) | Balance changes without code changes |
| Damage | `Damageable` interface + `TargetRegistry` (spatial query + hitscan) | Police, NPCs, props share one combat path |
| Interaction | `Interactable` registry + one contextual prompt | Shops, safehouse, vet, garage, carjack share UI/input |
| Device scaling | `Quality` tier object read by renderer setup and spawners | One knob for phones |
| Debug/test | `window.__whisker.debug` API assembled from features | Playwright drives features deterministically |

## 4. Frame pipeline (Game.frame)
1. `input.poll()`; pause toggle.
2. Legacy simulate block (existing cat/car/police/missions code — kept, migrated piecemeal later).
3. `for sys of systems (sorted by order)`: `sys.update(dt, ctx)`.
4. Camera/world update, particles, HUD refresh, render.
5. `input.clearEdges()`.
Order bands: 100 input-derived (weapons), 200 AI (npc), 300 combat resolution, 400 world-state (time, districts, traffic), 500 meta (save, companion), 900 HUD presenters.

## 5. Data flow examples
- **Shooting:** WeaponSystem (input) → `TargetRegistry.hitscan` → `Damageable.takeDamage` → emits `entity:damaged/killed` + `crime{kind:'gunfire'}` → WantedSystem bridge adds stars if witnessed → HUD.
- **Save:** SaveService on timer/event → each `Persistable.serialize()` → JSON envelope → StorageAdapter. Load on Continue → `deserialize()` per slice (validates) → `game.start()`.

## 6. Failure handling
- Storage unavailable/quota → in-memory adapter + one toast; game never crashes on save errors.
- Feature `init` throws → logged, feature disabled, game continues (Game wraps each installer in try/catch).
- Asset missing → existing procedural fallbacks.

## 7. Performance strategy
- Instancing for repeated static meshes; shared materials per palette with a cached transparent twin for occlusion fades (WP5).
- NPC pools with ring spawn/despawn; skip animation > 60 m; AI tick at 10 Hz for far NPCs.
- Distance culling of building groups (exists, 270 m; tier-driven).

## 8. Testing
**See LLD §12 (WP8): Vitest unit/integration in Node for rules (seconds), `?test=1` low-cost browser mode with deterministic stepping, and a thin Playwright E2E layer (5–8 tests, one boot per file).** Previous plan below is kept for reference.
Playwright (Chromium, swiftshader): boot with zero console errors, movement, jump apex, save round-trip via reload, weapon fire reduces target hp, draw-call budget, touch viewport smoke. Each feature WP adds its own spec file under `tests/`.

## 9. Work packages
| WP | Scope | Depends | Owns (files) |
|---|---|---|---|
| WP0 | Boot fixes, world v2 (done) | — | world/* |
| WP1a | Core contracts, Game pipeline, SaveService, PlayerState, DebugApi, feature stubs, test harness | — | core/*, features/index.ts, features/save/*, Game.ts, main.ts, tests/* , tsconfig |
| WP1b | Input actions, HUD widgets, splash/pause menus DOM, touch buttons, Quality tiers | — | systems/InputManager.ts, ui/*, index.html, style.css, core/Quality.ts |
| WP2 | Weapons, combat, police upgrades, armor, KO/respawn | WP1 | features/combat/*, data/weapons.ts, entities/PoliceAI.ts, entities/WeaponModel.ts |
| WP3 | Time of day, districts, interactables/shops/vet/safehouse/garage, traffic+carjack, Lumo | WP1 | features/{time,districts,interact,traffic,companion}/*, data/shops.ts |
| WP4 | NPCs: citizens, Tinkers, Bilge Rats, Gloomites | WP2 | features/npc/*, data/npcs.ts |
| WP5 | (merged into WP7) | — | — |
| WP6 | Third-person camera + mouse/touch look (SPEC F10) | WP1a | systems/CameraRig.ts, InputManager look, Game rig call |
| WP7 | Environment depth + draw-call budget (SPEC F11) | — | world/* |
| WP8 | Test pyramid: Vitest + test mode + thin Playwright | WP1a | package.json, vitest.config.ts, src/testing/*, *.test.ts, tests/* |
