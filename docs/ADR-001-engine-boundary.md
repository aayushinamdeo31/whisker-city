# ADR-001: Engine boundary — stay on three.js now, be Babylon.js-ready

Status: accepted (2026-12-06, user decision). Owner: design (Opus). Updated 2026-12-08: fully realised by M4 (three.js removed; `LEGACY_ALLOW` is empty and the boundary test bans `three` everywhere).

## Context
- The game runs on three.js (renderer only) + Rapier (physics) + our own engine layer (systems pipeline, input, HUD, audio, save).
- The user wants a rich environment and, eventually, a full engine. Babylon.js (Apache-2.0, WebGPU, Havok, inspector, strong mobile support) is the chosen target.
- A big-bang rewrite is not acceptable. Today ~all modules import `three` directly, including core contracts (`THREE.Vector3` in events/combat/interact).

## Decision
Ports & adapters. Gameplay never imports an engine; only adapters do. Migration = writing `engine/babylon/*` adapters and switching one factory, feature by feature behind a flag.

```
src/
  game/        (future home of features/, data/, core contracts) — NO 'three', NO '@babylonjs/*'
  engine/
    ports/     RenderPort, ModelHandle, CameraPort, LightPort, ParticlePort, DebugDrawPort (interfaces only)
    three/     current implementation (CityBuilder, Vegetation, Ocean, CatModel, CameraRig, Particles…)
    babylon/   later
  platform/    DOM input, WebAudio, HUD, storage — engine-independent already
  physics/     Rapier wrapper (engine-independent; Babylon can keep Rapier — no Havok dependency required)
```

### Rules (binding for every new WP from now on)
1. **Math types:** new contracts and gameplay code use `core/math.ts` (`Vec2`, `Vec3` plain interfaces + small pure helpers), never `THREE.Vector3`. Adapters convert at the boundary. Existing contracts migrate in WP10.
2. **Assets are data, not code:** every visible thing is a glTF/GLB referenced by id in `src/data/assets.ts` (`AssetDef { id; url; scale; pivotY; yawOffset; collider: 'box'|'cylinder'|'none'; lods? ; tags }`). glTF loads natively in both engines. Procedural geometry only as fallback when an asset is missing.
3. **Spawning goes through `RenderPort`:** `spawn(assetId, transform) → ModelHandle { setTransform; setVisible; playAnim(name, loop); setTint?; dispose }`, `spawnInstanced(assetId, transforms[])` for scatter. Features never touch scene graphs or materials.
4. **No engine-specific shader hacks in gameplay:** `onBeforeCompile` effects (ocean, fur, grass sway, fades) live in `engine/three/` behind named material presets (`'ocean' | 'grassSway' | 'toon' | 'fadeable'`); Babylon will implement the same presets with NodeMaterial.
5. **Physics stays Rapier**, owned by `physics/` and fed by the collision data built from asset colliders — identical under both engines.
6. **Animation by clip name** (glTF animation names: Idle, Walk, Run, Jump, Attack, Death…) — both engines play glTF clips by name.
7. **Asset pipeline:** source packs → `scripts/assets/` (download, unzip into an isolated folder, convert/rename, optimize with `@gltf-transform/cli` meshopt + texture resize/webp) → `public/assets/models/<pack>/…glb` → `src/data/assets.ts` manifest → `docs/ASSETS.md` credits (pack, author, URL, license).

## Consequences
+ Swapping to Babylon touches only `engine/` + main.ts boot; save data, rules, tests, HUD survive unchanged.
+ Rich environment comes from curated asset packs instead of hand-written geometry.
− One-time refactor (WP10) to move existing three code under `engine/three` and convert contracts to `Vec3`.
− Download size grows: budget ≤ 25 MB total assets on first load for high tier, streamed per district later; low tier uses LOD/decimated versions.

## Asset sources (CC0 only, so no license risk)
Kenney (city, car, nature, furniture kits), Quaternius (animated animals/characters, city, nature, vehicles), KayKit (city builder, characters), Poly Haven + ambientCG (PBR textures, HDRI skies), Poly Pizza (CC0-filtered gap fillers). Tim Tim's model is never replaced.

## Work packages
- **WP7b Asset integration** (now): pipeline + manifest + RenderPort (three impl) + replace procedural city pieces district by district.
- **WP10 Engine boundary refactor** (after WP4/WP7/WP7b): move three code under `engine/three`, `Vec3` contracts, ESLint `no-restricted-imports` banning `three` outside `engine/three` (and `@babylonjs/*` outside `engine/babylon`).
- **WP11 Babylon spike** (later): Babylon adapter for RenderPort + camera + lights, one district behind `?engine=babylon`, compare perf on phones; go/no-go.

## Update 2026-12-06 — migration committed
User decision: once WP4, WP7, WP7b, WP9 and WP10 are done, **migrate fully to Babylon.js** (not only a spike) and make the game look rich with ready-made, high-quality assets.
- **WP11 Babylon migration** (replaces "spike"): Babylon adapters for RenderPort, camera, lights/shadows (CascadedShadowGenerator), sky/IBL (HDRI from Poly Haven), ocean (NodeMaterial preset), post-processing (DefaultRenderingPipeline: bloom for neon, FXAA, tone mapping, SSAO on high tier), particles, debug draw. Boot under `?engine=babylon` first, all e2e tests green on both engines, then flip the default and delete `engine/three` + the `three` dependency.
- **WP12 Visual quality pass**: upgrade the asset set to the highest-quality stylized CC0/permissive packs available (PBR textures, LODs), district art direction (Deco Downtown pastel art-deco, Neon Warrens wet neon at night, Palm Heights suburban tropical, Rustwater Docks industrial, Sunset Beach), lighting/fog per time of day, reflections on wet streets, tier-based quality so phones stay ≥ 30 fps.
