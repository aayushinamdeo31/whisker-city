# ADR-002: Full migration to Babylon.js, all models from open-source assets

Status: accepted (2026-12-07, user: "move to babylon completely and use open source assets (diverse) for all models in the game with proper lighting"). Supersedes the WP10/WP11 split in ADR-001 (the ports/assets principles of ADR-001 still apply). **Update 2026-12-08 (M4): implemented. Babylon is the only engine; `src/engine/three`, the legacy `src/world` procedural builders and the `three` dependency are deleted; the in-game Credits screen ships.**

## Scope
- Rendering, cameras, lights, shadows, materials, particles, post-processing → **Babylon.js 8** (`@babylonjs/core`, `@babylonjs/loaders`, `@babylonjs/materials`), ES module imports (tree-shakable).
- **Every visible model is a glTF asset** listed in `src/data/assets.ts`: buildings, props, vehicles, characters (citizens, cops, rats, robots, gloomites), weapons, nature, boats. Procedural geometry only for ground/road surfaces, ocean plane, particles, tracers and debug.
- **Tim Tim** stays the same character (tan tabby, white blaze/muzzle/chest/socks, huge yellow-green eyes, lime collar + gold bell, tail up with dark tip — `public/assets/extra/model_sheet.jpeg`), rebuilt as a rigged glTF on an open-source rigged cat base, retextured + collar/bell attachments, clips Idle/Walk/Run/Jump/Swipe/Land. **User approves a turntable screenshot before it ships.**
- Physics stays **Rapier** + `CollisionSystem` (engine-neutral). Input, HUD (DOM), audio (WebAudio), save, all gameplay rules unchanged.
- three.js is removed from `dependencies` at the end.

## Architecture
```
src/core, src/features, src/data, src/systems(non-render)   engine-neutral (Vec3, ports)
src/world/layout/        buildCityLayout(seed,tier) → CityLayout (pure data: placements, colliders, roads, spawns)
src/engine/ports/        RenderPort, CameraPort, FxPort (tracers/muzzle/sparks/explosions/skids), LightingPort (time-of-day), CharacterPort (animated actors)
src/engine/babylon/      BabylonApp (engine/scene/boot), BabylonRenderPort, CityRenderer(CityLayout), Lighting, Sky, Ocean, Fx, Characters, Post
src/engine/three/        legacy, deleted in M4
```
Game no longer owns a THREE.Scene: it receives an `EngineAdapter { render: RenderPort; camera: CameraPort; fx: FxPort; lighting: LightingPort; characters: CharacterPort; frame(dt) }` created in main.ts by `?engine=babylon|three` (default flips in M4).

## Lighting & look (Babylon)
- Physically based: `PBRMaterial` from glTF; toon look dropped in favour of stylized PBR (assets are stylized already).
- Sun: `DirectionalLight` + `CascadedShadowGenerator` (3 cascades high, 2 medium, off low; PCF). Sky: Poly Haven HDRI → prefiltered `.env` for IBL + `SkyMaterial`/HDRI skybox blended by time of day.
- Fill: `HemisphericLight` driven by the time-of-day palette; street lamps/neon emissive + `GlowLayer` (night), up to 8 clustered point lights near the camera at night.
- Post: `DefaultRenderingPipeline` — ACES tone mapping, bloom (neon), FXAA, sharpen; SSAO2 on high only. Fog exponential per time of day.
- Ocean: `WaterMaterial` (@babylonjs/materials) or NodeMaterial port of the current shader; shore foam.
- Wet streets in the Warrens: reflection via PBR roughness map + `ReflectionProbe` (high tier only).

## Performance gates (unchanged budgets)
Draw calls high ≤ 300 / medium ≤ 220 / low ≤ 160 (use `thinInstances` for scatter, `mergeMeshes` for static per-district batches, `freezeWorldMatrix`, `freezeActiveMeshes` on static city, material sharing). Phones ≥ 30 fps on low tier. First-load ≤ 15 MB, districts streamed after.

## Asset sourcing (diverse, open-source)
Kenney, KayKit, Quaternius (Ultimate Animated Animals, Ultimate Modular City, Cyberpunk/Sci-fi packs, Animated Robots), Poly Pizza (CC0/CC-BY, credit), Poly Haven (HDRI, PBR textures), ambientCG (textures), Sketchfab CC-BY downloadable (credit). Every asset recorded in `docs/ASSETS.md` with license + attribution; CC-BY credits also shown in an in-game Credits screen. Missing today: rat, bulldog cop, crane, bus stop, beach chair, varied cats for citizens, weapons (pistol/SMG/shotgun/bomb).

## Migration phases (each ends with tsc + vitest + build + e2e green and screenshots)
- **M0** (running): WP9 hardening; WP7b-B produces `CityLayout` data.
- **M1 Engine-neutral core**: contracts → Vec3; Game takes `EngineAdapter`; ports (Camera/Fx/Lighting/Character) with a three implementation wrapping current code so nothing breaks; lint ban on `three` outside `src/engine/three`.
- **M2 Assets round 2**: source missing + diverse models (characters, weapons, more buildings/props), Tim Tim glTF (approval gate), HDRI/env.
- **M3 Babylon renderer**: `src/engine/babylon/*` implements all ports; city from CityLayout; lighting/post/ocean/day-night; `?engine=babylon` reaches feature parity (all e2e green on both).
- **M4 Cut-over**: default `babylon`, delete `src/engine/three` + three dependency + procedural model code; Credits screen; final perf pass on phones.
