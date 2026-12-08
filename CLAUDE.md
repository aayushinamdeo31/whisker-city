# CLAUDE.md — Whisker City (resume point)

@AGENTS.md

## How we work (user decisions, 2026-12-06)
- **Opus designs, Sonnet codes.** The main session (Opus) owns the SPEC, HLD, LLD, ADRs and the compiled contracts. Implementation goes to Sonnet sub-agents, one work package (WP) each, in owned files only. The main session verifies every WP (tsc, vitest, build, smoke, screenshots) before starting dependent WPs.
- Design must be enterprise-grade, scalable and extensible, with **no rewrites**: new features are new modules.
- **Show screenshots after every workstream.** Copy them to `docs/screenshots/<wp>/`, run `node scripts/gallery.mjs`, then give the user the absolute paths and the gallery `docs/screenshots/index.html`.
- **Testing pyramid** (LLD §12): Vitest first, a thin Playwright layer, one boot per file, hard timeouts.
- **Engine (2026-12-07): migrate COMPLETELY to Babylon.js, all models from diverse open-source assets, proper lighting.** Plan and phases M0–M4 in `docs/ADR-002-babylon-migration.md` (supersedes WP10–WP12). Tim Tim keeps his look; his new glTF needs user approval via screenshot.
- Keep all changes inside this folder. Test in Chromium. The game must work in desktop and mobile browsers.

## Publishing (user decision 2026-12-09)
- Public repo https://github.com/aayushinamdeo31/whisker-city (`origin`). Every push to `main` runs `.github/workflows/pages.yml` (tsc, vitest, build) and deploys to **https://aayushi.dev/whisker-city/**.
- Listed on aayushi.dev in `~/Projects/aayushinamdeo31.github.io/data/games.js` next to Kitty Come Home.
- Push after each verified milestone (main session only; agents commit locally, never push).

## Status (update this table whenever a WP changes state)
| WP | Scope | Status |
|---|---|---|
| WP0 | Boot crash fix, world v2 (20×20 tiles, 5 districts) | ✅ done |
| WP1b | Input actions, HUD widgets, menus, touch buttons | ✅ done, verified |
| WP1a | GameContext pipeline, SaveService (localStorage), PlayerState, DebugApi, strict tsconfig | ✅ done, verified |
| WP6 | Third-person camera, pointer lock / touch look, auto-follow | ✅ done, verified. Real mouse lock and touch look are untested headless |
| WP8 | Vitest (116+ tests, ~3 s), `?test=1&step=fixed`, e2e in tests/e2e (15 tests, ~62 s) | ✅ done, verified |
| WP2 | Weapons, combat, armor, police hp/ranged fire, KO vs BUSTED | ✅ done, verified |
| WP3 | Day/night, districts, shops/safehouse/vet/garage, traffic + carjack, Lumo drone | ✅ done, verified |
| WP4 | NPCs: citizens, Tinkers, Bilge Rats, Gloomites | ✅ done, verified (197 unit tests) |
| WP7 | Environment depth: kerbs, facades, street dressing, grass, coast | ✅ done, verified (spawn ~280–290 calls high; warrens/heights ~330–344 over budget, mostly NPCs/cars) |
| WP7b-A | CC0 asset pipeline (252 GLB, 6.2 MB), `src/data/assets.ts`, ThreeRenderPort, /asset-gallery.html, docs/ASSETS.md | ✅ done, build verified |
| WP7b-B | Engine-neutral `CityLayout` (src/world/layout, 9 tests) + three adapter `?layout=assets` | ✅ done, verified (high-tier draw calls 295–490 — to be solved in Babylon with thin instances/freezing) |
| WP9 | Hardening: no monkey-patching (MeleeService, blip providers), Lumo off camera line, spawn yaw, traffic bodies, e2e on vite preview (19 tests) | ✅ done, verified. Pistol mesh not visible on cat (defer to Babylon CharacterPort sockets) |
| M1a | Contracts → Vec3, EngineAdapter (ThreeEngine), Camera/Fx/Lighting ports, import-ban test | ✅ done, verified (LEGACY_ALLOW = 50 files; e2e low-tier draw-call test red 241 vs 220, pre-existing) |
| M1b | Entity logic/view split (ViewPort.ts views), Game takes EngineAdapter, createEngine factory | ✅ done, verified (LEGACY_ALLOW = 14, all src/world procedural; traffic/pickup/ring visuals still three-side) |
| M2 | Assets round 2: 99 rows in assets.r2.gen.ts, HDRIs, PBR textures, voxel Tim Tim (REJECTED) | ✅ done |
| M2b | Smooth rigged cats (J-Toastie CC-BY 3.0, re-rigged + painted): Tim Tim glTF, 8 citizen cats, bulldog cop | ✅ done, verified — Tim Tim glTF APPROVED by user 2026-12-07 (polish pass running: ears, finer stripes, whiskers, shorter neck); Babylon uses it |
| M3a | Babylon boot behind `?engine=babylon`: city from CityLayout, camera, lighting/HDRI/shadows/post, ocean, glTF Tim Tim | ✅ done, verified (babylon e2e 17/19 — traffic stub; draw calls high 220–419, low 95–220 over budget; looks flat: brown ground, black buildings at night, no neon) |
| M3c | Babylon art + perf: ground/kerbs/crosswalks, roadside dressing, night glow/neon/lamp pools, clustered lights, .env IBL, per-chunk merges | ✅ done, verified (draw calls high 140–250, low 79–142 — all within budget; e2e 20/20) |
| M5 | Polish: Lumo lantern (was the 'floating box'), industrial docks, kerbside parked cars, impostor skyline LOD, window glow 40–70%, convertible with visible driver, phones default to low | ✅ done, verified (e2e 20/20; high 139–274 day, warrens night up to ~303; low 83–147; throttled Pixel 7 low 44–50 fps) |
| Backlog | Real-phone test; Heights sparse at night; docks spawn slabs pink at sunset; impostors are plain boxes; no forklift asset; bake glTF cars into fewer meshes; Lumo still sometimes between camera and cat | ⏳ |
| M3b | Babylon views: traffic (TrafficFleet, carjack), cars, bulldog cops, cat citizens + crowd LOD, Tinkers, rats, Gloomites, Lumo, bombs, weapons, pickups, props; GameWorld interface | ✅ done, verified (babylon e2e 20/20; three 19/19 excl. draw-call; high draw calls 528–637 → M3c) |
| M4 | Cut-over: Babylon only, three + legacy world deleted (62 files, ~8.5k LOC), Credits panel, Vite chunks | ✅ done, verified (e2e 20/20 babylon; tsc/vitest green; no `three` in src or deps) |

## Known issues (WP9 backlog — resolved 2026-12-07; remaining items carried into M-phases)
- **Monkey-patching to remove:**
  - WP2 wraps `input.consume`. Replace it with an input-routing API and a `MeleeService`.
  - WP3 wraps `hud.drawMinimap`. Replace it with a minimap blip-provider registry.
- **Gameplay gaps:**
  - A carjack raised no wanted star in testing even though `WantedRules` handles 'carjack'. Check `witnessed` and the bridge.
  - Traffic cars and player cars pass through each other; they have no mutual colliders.
- **Visual problems:**
  - The weapon mesh floats and is oversized. Attach it to the paw at about 0.35 scale.
  - At spawn, Tim Tim faces the camera. Set `rig.yaw` behind the cat in `Game.start`.
- **Spec and doc mismatches:**
  - `core/combat.ts` armor comments don't match the as-built code: `hurt()` takes raw damage and applies armor itself.
  - Bust uses a toast; check that WP2's `showDeath('busted')` path covers every bust.
- **Over draw-call budget:** medium tier measured 236–326 calls against a budget of 220.
- **Test and boot gaps:**
  - e2e tests flake under HMR when files change. Run e2e against `vite build && vite preview`.
  - `AssetLoader` should skip the promo video and audio decode when `?test=1`.
  - New Game without a reload doesn't repopulate the fish pickups.
- **Asset to never touch:** `public/assets/audio/soundtrack.mpeg` is a saved HTML login page, not audio. Never fetch or publish it.

## Resume checklist
1. Read this file, `docs/HLD.md` §9 (WP table), and the newest LLD sections (§13 onward).
2. `npm run dev` (background), then `npx tsc --noEmit -p .`, `npx vitest run`, and `timeout -s KILL 200 node scripts/smoke.mjs /tmp/shot.png`.
3. `git log --oneline | head` shows the last verified milestones. Check which 🔄 WPs actually finished by looking at file mtimes and the as-built notes in the LLD. Re-launch unfinished ones with the same ownership and the rules in AGENTS.md.
4. Shared agent rules for prompts are in AGENTS.md. Paste the relevant sections into each sub-agent prompt.
