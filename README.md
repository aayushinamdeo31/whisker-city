# Whisker City

A stylised, Vice-City-inspired open-world cat game. You are **Tim Tim**: claw crates, grab golden fish,
steal a red convertible, and shake off the Bulldog Police with a cardboard box.
Three.js + Vite + strict TypeScript, no other runtime dependencies.

```bash
# Node 20.19+ (or 22.12+) is required by Vite 8.   Fedora: sudo dnf install nodejs
npm install
npm run dev          # http://localhost:5173
npm run build        # tsc --noEmit + vite build  ->  dist/
npm run check:assets # every asset path used by the loader exists and is the right kind of file
```

## Controls

| Key | Action |
| --- | --- |
| WASD / arrows | Move (camera relative). In a car: W/S gas & brake, A/D steer |
| Shift | Sprint (drains stamina) |
| Space | Jump / pounce. In a car: handbrake drift |
| E / left click | Claw swipe: breaks crates, tips cans, swats collectibles to you, **+1 star near a cop** |
| C | Cardboard box stealth (-75 % speed). Hidden and unseen for 4 s => stars drain quickly |
| F | Enter / exit the nearest red convertible |
| R (driving) | Flip the car back onto its wheels |
| Q / R | Rotate camera. H horn (meow on foot). M mute. P pause |
| Touch | Virtual joystick + JUMP / SWIPE / SPRINT / BOX / CAR / HORN buttons |

## Missions (walk into a glowing ring; step out and back in to repeat)

1. **Golden Fish Frenzy** (Fish Diner, pink ring) - 15 fish across sidewalks and low rooftops in 70 s.
   Terraces are 1.35 units high: one jump gets Tim Tim up.
2. **Alley Cat Getaway** (Paw Store, cyan ring) - locked 3-star chase for 45 s, then lose the cops in the box.
3. **Coastal Drift Run** (beach start, gold ring) - 10 checkpoints along the beachfront boulevard in 60 s.
   A loaner convertible is parked at the start.

## Island, ocean and physics (Rapier)

Whisker City is an island: a beach ring surrounds the grid on all sides, then an animated ocean to the horizon
(turquoise shallows, surf line). The world runs on a [Rapier](https://rapier.rs) rigid-body simulation at a fixed 60 Hz, with render interpolation so motion
stays smooth at any refresh rate. The convertibles are ray-cast vehicles with real suspension, grip, weight transfer and a
handbrake that unloads the rear tyres for drifts. Crates, cans and cones are rigid bodies: the car shoves them at low speed,
and a hit of roughly 9 m/s or more (or a claw swipe) smashes crates into loot. Collisions make sounds scaled to the contact force,
and sliding tyres leave skid marks and smoke. The car is a procedural 3D model with Tim Tim at the wheel.

On foot, Tim Tim is a low-poly 3D tabby (`src/entities/CatModel.ts`) with procedural animation: diagonal-pair walk,
gallop when sprinting, tucked jump pose, paw-raise swipe, idle breathing and tail sway, and a real cardboard box for stealth.
A kinematic physics capsule follows him, so walking into crates, cans and cones pushes them. Buildings, storefront cards and palms
fade out whenever they come between the camera and Tim Tim. (The original cat sprite art is still in `public/` but is no longer
used on foot.)
Measured tuning: 0 to 25 m/s in about 2.1 s, about 26 m to stop from top speed, stays flat at full lock at top speed.

## 3D models (drop-in)

Put any of these binary glTF files in `public/assets/models/` and the game uses them automatically on the next load;
anything missing falls back to the built-in model or card. Scale does not matter (each model is normalised), but models
should face +Z. If one faces another way, set its yaw in `MODEL_YAW` in `src/assets/Models.ts`.

| File | Replaces | Notes |
| --- | --- | --- |
| `tim_tim.glb` | built-in 3D cat (on foot and at the wheel) | rigged; clips named like Idle, Walk, Run, Jump, Attack (Sit optional) |
| `bulldog_cop.glb` | foot cop card | rigged; Idle, Walk, Run |
| `car_convertible_red.glb` | built-in convertible | wheels as separate nodes named `wheel...` / `tire...` |
| `car_police_cruiser.glb` | built-in cruiser | same wheel naming |
| `building_fish_diner.glb`, `building_paw_store.glb` | storefront cards | footprint about 10 x 6 units after normalising |
| `prop_palm_tree.glb` | built-in palms | instanced across every palm |
| `item_golden_fish.glb`, `item_yarn_ball.glb`, `item_milk_carton.glb` | collectible cards | spin and bob in place |

Animation clip names are matched loosely (for example `Armature|Walk_Cycle` counts as Walk).

## Architecture

```
index.html                    splash + HUD + touch DOM
src/main.ts                   boot flow: loading bar -> GAME START (unlocks AudioContext)
src/core/Game.ts              per-frame orchestration of every system
src/core/constants.ts         tuning (grid, speeds, police, camera...)
src/assets/AssetLoader.ts     ONE THREE.LoadingManager for textures, images, video, audio decode, JSON
src/world/CityBuilder.ts      12x12 grid, autotiled roads (InstancedMesh), Art-Deco blocks, coast, palms, rings
src/world/RoadGraph.ts        tile classification/rotation + A* over the road graph
src/world/WorldObjects.ts     breakable crates / tip-able props, collectibles
src/entities/CatPlayer.ts     state machine, camera-relative sprite selection, jump/stamina/box
src/entities/PlayerCar.ts     Rapier ray-cast vehicle (the drivable convertibles)
src/entities/CarModel.ts      procedural 3D car + low-poly Tim Tim driver
src/entities/CatModel.ts      built-in 3D Tim Tim (procedural, fur shader) with procedural animation
src/entities/GltfCat.ts       Tim Tim from tim_tim.glb, clips mapped to game states
src/assets/Models.ts          drop-in GLB list, normalisation, clip and wheel lookup
src/world/PalmTrees.ts        instanced 3D palms (or prop_palm_tree.glb)
src/entities/Car.ts           arcade body still used by the police cruisers
src/systems/Physics.ts        fixed-step Rapier world, interpolation, contact-force events
src/systems/SkidMarks.ts      instanced tyre marks
src/entities/PoliceAI.ts      cruisers + foot cops: patrol / chase / search, real line of sight, sirens
src/systems/CollisionSystem.ts spatial hash + circle-vs-Box3 sweep with vertical extent
src/systems/AudioManager.ts   two looping sections of one buffer, crossfade, lowpass while driving, SFX
src/systems/WantedSystem.ts, MissionSystem.ts, CameraRig.ts, InputManager.ts, Particles.ts
src/ui/HUDManager.ts          stars, bars, counters, live cat-ear radar
scripts/prepare_assets.py     offline art clean-up (see below)
scripts/check_assets.mjs      asset path/type verification
```

## About the shipped art (important)

The files in `public/assets` do **not** match the brief, so the game reads processed copies from `public/game-assets`:

* The "transparent PNGs" are **JPEGs with a baked black background** and a sparkle watermark in the bottom-right corner.
  `scripts/prepare_assets.py` flood-fills the background (so pupils and dark outlines survive), removes the watermark,
  crops, downsizes to 512 px (buildings 768 px) and writes real RGBA PNGs. Road tiles get the watermark patched.
  Re-run it with `pip install -r scripts/requirements.txt && python3 scripts/prepare_assets.py`. Originals are untouched.
* `hud_atlas.png` is sliced by connected-component analysis (stars, cat-ear bezel, heart, bolt, fish and bone counters).
  The baked-in bars are partly full, so only the icons and frames are used and the **fills are drawn live in CSS**.
* Folder names have typos (`npcs_veicles`, `world_colectibles`, `texture/`); the clean output uses the names from the brief.
* `promo_banner` is an **.mp4** (not a GIF) and is shown in a `<video muted loop playsinline>` card.
* **`audio/soundtrack.mpeg` is a saved Google sign-in HTML page, not audio**, and `soundtrack.mp3` does not exist.
  **Delete `public/assets/audio/soundtrack.mpeg`** (it can contain account details). The loader never fetches it and
  `vite build` strips it from `dist/`, but it should not sit in the project.
  `AudioManager` is written for the real thing (one buffer, `loopStart/loopEnd` 0-48 s roam and 48-112 s chase, gain crossfade);
  until you drop in a real `public/assets/audio/soundtrack.mp3` it falls back to `traffic-in-city.mp3` (roam) and
  `upbeat-opener.mp3` (chase), and the splash screen says so.
* Missing frames: `walk_front_2`, `walk_side_3`, `walk_34_1`, `walk_34_2` do not exist. (Moot now: on-foot Tim Tim is a 3D model.)

## Notes

* `PCFSoftShadowMap` no longer exists in three r187; `PCFShadowMap` is its soft replacement and is what is used.
* Sprites cannot cast shadows, so every billboard gets a soft blob shadow. Buildings between the camera and Tim Tim fade out.
* `window.__whisker` exposes the running `Game` for debugging in the console.
