# Asset credits and pipeline

All models are **CC0 (public domain)**. License files were read from each downloaded archive (`License.txt`), except the two Quaternius animal archives, which ship no license file; their OpenGameArt pages state CC0. Credit is not required but given here.
Total shipped: 252 GLB files, about 6.4 MB (budget 25 MB). Rows: `src/data/assets.gen.ts` (generated); types and helpers: `src/data/assets.ts`.

| Pack | Author | URL | License | Models | Size |
|---|---|---|---|---|---|
| City Kit (Commercial) 2.1 | Kenney | https://kenney.nl/assets/city-kit-commercial | CC0 | 23 | 0.60 MB |
| City Kit (Suburban) 2.0 | Kenney | https://kenney.nl/assets/city-kit-suburban | CC0 | 24 | 0.35 MB |
| City Kit (Industrial) 2.0 | Kenney | https://kenney.nl/assets/city-kit-industrial | CC0 | 18 | 0.32 MB |
| City Kit (Roads) 2.2 | Kenney | https://kenney.nl/assets/city-kit-roads | CC0 | 16 | 0.11 MB |
| Car Kit 3.1 | Kenney | https://kenney.nl/assets/car-kit | CC0 | 16 | 0.41 MB |
| Nature Kit 2.1 (recoloured green/brown/grey) | Kenney | https://kenney.nl/assets/nature-kit | CC0 | 55 | 0.25 MB |
| Pirate Kit 2.1 | Kenney | https://kenney.nl/assets/pirate-kit | CC0 | 23 | 0.26 MB |
| Watercraft Kit | Kenney | https://kenney.nl/assets/watercraft-kit | CC0 | 23 | 0.24 MB |
| Retro Urban Kit | Kenney | https://kenney.nl/assets/retro-urban-kit | CC0 | 9 | 0.06 MB |
| City Builder Bits 1.0 | Kay Lousberg (KayKit) | https://github.com/KayKit-Game-Assets/KayKit-City-Builder-Bits-1.0 | CC0 | 25 | 0.59 MB |
| Modular Street Pack | Quaternius | https://opengameart.org/content/lowpoly-modular-street-pack | CC0 | 6 | 0.12 MB |
| Animal Pack Vol.2 (cat, dog, wolf, eagle; palette assigned) | Quaternius | https://opengameart.org/content/animated-animales-low-poly | CC0 (OGA page) | 4 | 1.01 MB |
| Animals Pack (bird, chick, fox; palette assigned) | Quaternius | https://opengameart.org/content/5-low-poly-animals | CC0 (OGA page) | 3 | 0.22 MB |
| Farm Animals (pug) | Quaternius | https://opengameart.org/content/lowpoly-animated-farm-animal-pack | CC0 | 1 | 0.14 MB |
| Animated Robot | Quaternius | https://opengameart.org/content/animated-lowpoly-robot | CC0 | 1 | 0.54 MB |
| Animated Fish Pack | Quaternius | https://opengameart.org/content/animated-fish | CC0 | 5 | 0.75 MB |

Kenney's own site hands out zips through a script-signed link, so Kenney packs are fetched from their official OpenGameArt uploads (same files, CC0).

## Pipeline (`scripts/assets/`)
1. `node scripts/assets/fetch.mjs` downloads each pack into `.asset-cache/<pack>/` and unzips it there (idempotent). Archives are treated as data only.
2. `node scripts/assets/optimize.mjs` picks the models listed in `selection.mjs`, converts FBX to GLB when needed (`fbx2glb.mjs`, three FBXLoader + GLTFExporter in Node), then runs gltf-transform (dedup, flatten, prune, weld, textures to webp max 1024, meshopt) and writes `public/assets/models/<pack>/<name>.glb`. It measures bounds and regenerates the manifest.
3. Hand-tune sizes and yaw in `selection.mjs` (`FITS` table, per-row `yaw`), then `node scripts/assets/optimize.mjs --manifest`. `--pack=<id>` redoes one pack, `--force` redoes all.
4. `scripts/assets/gallery-shot.mjs <out.png> "q=veh.&row=45&pitch=55"` screenshots `/asset-gallery.html` (dev server needed). `q` takes id prefixes, tags or pack ids.

Known gaps: no rat, bus stop, beach chair or crane in the CC0 packs found; Kenney kits are pale (use `setTint` or toon palette for neon looks).

## Missing assets (next sourcing round)
No CC0 model found yet for: rat (Bilge Rat is still procedural), bulldog cop, bus stop / bus shelter, gantry crane (docks keep the procedural crane), beach chair / sun lounger, lifeguard tower, tiki bar, fountain, pier boards with bollards, neon signs (still the sign atlas), zebra crossing / road markings, news box, hydrant in the Kenney style. Robot (`char.robot`) is 44 unmerged skinned primitives: re-export it as one merged skinned mesh before using it for more than a couple of NPCs.


## Round 2 (M2): diverse characters, weapons, props, buildings, Tim Tim, HDRI

Rows: `src/data/assets.r2.gen.ts` (generated: `ASSET_ROWS_R2`, `R2_CREDITS`, `TIMTIM_ROW_R2`); concatenate `ASSET_ROWS_R2` with `ASSET_ROWS` when wiring. Tim Tim lives only in `TIMTIM_ROW_R2` and does **not** replace the in-game cat until the user approves the turntable. 99 model rows, all CC0 (no CC-BY was needed, so no in-game attribution is legally required; credit is still given below). Everything shipped in round 2 is about 15.5 MB (models 8.1 MB, Tim Tim 0.5 MB, HDRI 4.1 MB, textures 2.6 MB), budget 20 MB.

Pipeline additions (round-1 scripts untouched):
1. `node scripts/assets/polypizza.mjs search <term> [--cc0]` / `get <id> <pack> <name>` : scrapes the public Poly Pizza pages (no login), refuses NC/ND, records title/author/licence in `.asset-cache/<pack>/meta.json`.
2. `node scripts/assets/make-generated.mjs` : script-generated originals (CC0, this project) into `.asset-cache/gen-props/`: bus stop, 3 billboards, 3 neon signs, yarn ball, beach lounger, beach umbrella.
3. `node scripts/assets/optimize.r2.mjs [--force|--manifest]` : reads `selection.r2.mjs`, optimizes (dedup, meshopt, webp <= 1024) into `public/assets/models/<pack>/`, writes only `assets.r2.gen.ts`. Actor clips are normalised by `clips.mjs` to `Idle/Walk/Run/Attack/Death/Jump/Land/Hit/Shoot` (prefixes stripped, duplicates dropped, Gallop -> Run, Headbutt/Bite/Punch -> Attack; flyers get Idle = Walk). Skinned bounds come from `skinbounds.mjs` (bind-pose, skinning applied). Recolours: `texMul` (atlas) and `mats` (flat materials) in the selection.
4. `node scripts/assets/make-cats.mjs all` / `make-cop.mjs` : smooth rigged cats, Tim Tim and the bulldog cop (see Round 2b). The old `make-timtim.mjs` (voxel) now writes only `tim_tim_voxel.glb`.
5. `node scripts/assets/fetch-env.mjs` : Poly Haven HDRIs and PBR textures.
6. Dev gallery: `/asset-gallery-r2.html?q=<id prefix|tag|pack>&row=&zoom=&yaw=&pitch=&bare=1&fit=1&exact=1`; `gallery-shot.mjs <out> "<qs>" asset-gallery-r2`; `gallery-sheet.mjs` makes close-up contact sheets. `GALLERY_ORIGIN` selects the dev server (a second server: `npx vite --port 5199 --bypass-lock`).

Role tags for wiring: `citizen` (cats, shiba, fox, raccoon, wolf, bunny, frog), `police` (cop_husky, cop_wolf, cop_dog; navy-tinted), `bilge_rat` (rat, rat_dark), `tinker` (5 robots), `gloomite` (slime, blob, green blob, spider, wasp, bat), `weapon` (barrel along +Z, 0.18-0.4 m; origin at the grip, so a paw socket needs only a small offset), `pickup` (gold fish, fish, milk, yarn, pizza, sushi, ice cream, hot dog, bell), `billboard`, `busstop`, `stall`, `neon`, `warrens`.

Tim Tim (superseded by M2b, see below): the first build, `make-timtim.mjs`, tessellated the blocky Quaternius voxel Cat; that file is kept as `public/assets/models/timtim/tim_tim_voxel.glb` for reference only (the user rejected the blocky look).

Environment (Poly Haven, CC0 1.0, `public/assets/env/CREDITS.json`): `sunny_day_1k.hdr` (Kloofendal 48d Partly Cloudy, Pure Sky; Greg Zaal, Jarod Guest), `sunset_1k.hdr` (Belfast Sunset, Pure Sky; Greg Zaal, Dimitrios Savva, Jarod Guest), `night_city_1k.hdr` (Shanghai Bund; Greg Zaal). PBR textures at 1k webp in `public/assets/texture/ph/{asphalt,concrete,sand,grass}_{diff,nor_gl,rough}.webp` (asphalt_02, brushed_concrete_03, coast_sand_01, grass_path_2; normals are the OpenGL `nor_gl` variant; no AO/displacement shipped). Convert the `.hdr` files to prefiltered `.env` in M3.

| Model | Author | Source page | Licence | Pack folder | Ids |
|---|---|---|---|---|---|
| Husky | Quaternius | https://poly.pizza/m/wcWiuEqwzq | CC0 1.0 | pp-animals | char.cop_husky |
| Wolf | Quaternius | https://poly.pizza/m/P1gU3Qkr9r | CC0 1.0 | pp-animals | char.cop_wolf, char.wolf_r2 |
| Shiba Inu | Quaternius | https://poly.pizza/m/y4wdQpg767 | CC0 1.0 | pp-animals | char.shiba |
| Rat | Quaternius | https://poly.pizza/m/iltq5bVNaV | CC0 1.0 | pp-animals | char.rat, char.rat_dark |
| Animated Robot | Quaternius | https://poly.pizza/m/QCm7qe9uNJ | CC0 1.0 | pp-robots | char.tinker_bot |
| Robot Enemy Legs Gun | Quaternius | https://poly.pizza/m/lFZfDh2hzP | CC0 1.0 | pp-robots | char.tinker_gunner |
| Mech | Quaternius | https://poly.pizza/m/D5wW2jDO42 | CC0 1.0 | pp-robots | char.tinker_mech |
| Robot Enemy | Quaternius | https://poly.pizza/m/1gNo5ezvmr | CC0 1.0 | pp-robots | char.tinker_crawler |
| Robot Enemy Flying | Quaternius | https://poly.pizza/m/lF3jeRJwiH | CC0 1.0 | pp-robots | char.tinker_drone |
| Slime | Quaternius | https://poly.pizza/m/LyjSUKHKnh | CC0 1.0 | pp-creatures | char.gloomite_slime |
| Slime Enemy | Quaternius | https://poly.pizza/m/eSLKTsbl7F | CC0 1.0 | pp-creatures | char.gloomite_blob |
| Green Blob | Quaternius | https://poly.pizza/m/y4kJh8EeYS | CC0 1.0 | pp-creatures | char.gloomite_green |
| Spider | Quaternius | https://poly.pizza/m/yRYJiAJyiM | CC0 1.0 | pp-creatures | char.gloomite_spider |
| Wasp | Quaternius | https://poly.pizza/m/3aQgc75sUR | CC0 1.0 | pp-creatures | char.gloomite_wasp |
| Bat | Quaternius | https://poly.pizza/m/hNO9XvjlKa | CC0 1.0 | pp-creatures | char.gloomite_bat |
| Fox | Quaternius | https://poly.pizza/m/Bc97C66HKi | CC0 1.0 | pp-animals | char.fox_r2 |
| Raccoon | Quaternius | https://poly.pizza/m/xMmx6VQP3r | CC0 1.0 | pp-animals | char.raccoon |
| Bunny | Quaternius | https://poly.pizza/m/irZjWFARyl | CC0 1.0 | pp-animals | char.bunny |
| Frog | Quaternius | https://poly.pizza/m/37wofOCOzG | CC0 1.0 | pp-animals | char.frog |
| Pistol | Quaternius | https://poly.pizza/m/J3i9KDQ3kt | CC0 1.0 | pp-weapons | wpn.pistol |
| Revolver | Quaternius | https://poly.pizza/m/E7IaG9TptR | CC0 1.0 | pp-weapons | wpn.revolver |
| Submachine Gun | Quaternius | https://poly.pizza/m/7ehatxr7FY | CC0 1.0 | pp-weapons | wpn.smg |
| Shotgun | Quaternius | https://poly.pizza/m/ZmPTnh7njL | CC0 1.0 | pp-weapons | wpn.shotgun |
| Shotgun Sawed Off | Quaternius | https://poly.pizza/m/29FXKu7G91 | CC0 1.0 | pp-weapons | wpn.shotgun_sawed |
| Bomb | Quaternius | https://poly.pizza/m/qGUAks6IHQ | CC0 1.0 | pp-weapons | wpn.bomb |
| Grenade | Quaternius | https://poly.pizza/m/xnuUzBTsUg | CC0 1.0 | pp-weapons | wpn.grenade |
| Scifi Pistol | Quaternius | https://poly.pizza/m/uw4B33Mm0d | CC0 1.0 | pp-weapons | wpn.scifi_pistol |
| Scifi Smg | Quaternius | https://poly.pizza/m/NHYaHnTNIM | CC0 1.0 | pp-weapons | wpn.scifi_smg |
| Fish | Kenney | https://poly.pizza/m/HkUAXudvBt | CC0 1.0 | pp-food | pickup.fish_gold, pickup.fish |
| Carton Small | Kenney | https://poly.pizza/m/9upNan7f8q | CC0 1.0 | pp-food | pickup.milk |
| Pizza | Quaternius | https://poly.pizza/m/XmmG0uImLL | CC0 1.0 | pp-food | pickup.pizza |
| Sushi | Quaternius | https://poly.pizza/m/zuyXw1xgeE | CC0 1.0 | pp-food | pickup.sushi |
| Ice Cream | Quaternius | https://poly.pizza/m/iZiAPq7Sne | CC0 1.0 | pp-food | pickup.icecream |
| Hotdog | Quaternius | https://poly.pizza/m/OsWdy3VWFS | CC0 1.0 | pp-food | pickup.hotdog |
| Crane | cg_world | https://poly.pizza/m/17aBNzIsVg | CC0 1.0 | pp-props | dock.crane |
| Cyberpunk Signs | Quaternius | https://poly.pizza/m/rsZJjigt1X | CC0 1.0 | pp-props | prop.neon_signs |
| Ad Board | Uykucukoala | https://poly.pizza/m/8G0qJ84VDS | CC0 1.0 | pp-props | prop.sandwich_board |
| sign | cg_world | https://poly.pizza/m/V1FJoPTP4z | CC0 1.0 | pp-props | prop.arrow_sign |
| Bell | Quaternius | https://poly.pizza/m/cILuaO115Y | CC0 1.0 | pp-props | prop.bell |
| Sign | Quaternius | https://poly.pizza/m/Kg1kxfrItG | CC0 1.0 | pp-props | prop.sign_board |
| Menu | Kay Lousberg | https://poly.pizza/m/94k5VptZZx | CC0 1.0 | pp-props | prop.menu_board |
| Market Stalls | Quaternius | https://poly.pizza/m/PUZZ5F91OE | CC0 1.0 | pp-props | prop.food_stall_a |
| Market Stand | Quaternius | https://poly.pizza/m/DGIM5HGISb | CC0 1.0 | pp-props | prop.food_stall_b |
| Market Stand | Quaternius | https://poly.pizza/m/hts7l0NZxW | CC0 1.0 | pp-props | prop.food_stall_c |
| Market Stalls Compact | Quaternius | https://poly.pizza/m/fmHUuX9AS3 | CC0 1.0 | pp-props | prop.food_stall_d |
| Cart | Quaternius | https://poly.pizza/m/l7bDe7ak6j | CC0 1.0 | pp-props | prop.food_cart |
| Gazebo | Quaternius | https://poly.pizza/m/xYZB1TmGMv | CC0 1.0 | pp-props | prop.shelter |
| Lounge Chair | Kenney | https://poly.pizza/m/RY93lbAIFg | CC0 1.0 | pp-props | prop.lounge_chair |
| Bench | Quaternius | https://poly.pizza/m/nARUaxtRHA | CC0 1.0 | pp-props | prop.bench_q |
| Roof Radar | Quaternius | https://poly.pizza/m/V7XQDxF8JC | CC0 1.0 | pp-props | prop.roof_radar |
| Roof Antenna | Quaternius | https://poly.pizza/m/Fbdg52kqJ6 | CC0 1.0 | pp-props | prop.roof_antenna |
| Vent | Quaternius | https://poly.pizza/m/UDFcnJ0U73 | CC0 1.0 | pp-props | prop.vent |
| Scifi Crate | Quaternius | https://poly.pizza/m/bPeXlVjwCH | CC0 1.0 | pp-props | prop.scifi_crate |
| Shipping Container | Quaternius | https://poly.pizza/m/dQXRtm5GbO | CC0 1.0 | pp-props | dock.container_q |
| Container Red | Quaternius | https://poly.pizza/m/vzzCNUB6Zn | CC0 1.0 | pp-props | dock.container_red |
| Light House | MaverickFX | https://poly.pizza/m/KRebJXIRb8 | CC0 1.0 | pp-props | dock.lighthouse |
| billboard a | Whisker City project (script-generated) | scripts/assets/make-generated.mjs | CC0 1.0 | gen-props | prop.billboard_a |
| billboard b | Whisker City project (script-generated) | scripts/assets/make-generated.mjs | CC0 1.0 | gen-props | prop.billboard_b |
| billboard c | Whisker City project (script-generated) | scripts/assets/make-generated.mjs | CC0 1.0 | gen-props | prop.billboard_c |
| neon bar | Whisker City project (script-generated) | scripts/assets/make-generated.mjs | CC0 1.0 | gen-props | prop.neon_bar |
| neon open | Whisker City project (script-generated) | scripts/assets/make-generated.mjs | CC0 1.0 | gen-props | prop.neon_open |
| neon fish | Whisker City project (script-generated) | scripts/assets/make-generated.mjs | CC0 1.0 | gen-props | prop.neon_fish |
| bus stop | Whisker City project (script-generated) | scripts/assets/make-generated.mjs | CC0 1.0 | gen-props | prop.bus_stop |
| beach chair | Whisker City project (script-generated) | scripts/assets/make-generated.mjs | CC0 1.0 | gen-props | prop.beach_chair |
| beach umbrella | Whisker City project (script-generated) | scripts/assets/make-generated.mjs | CC0 1.0 | gen-props | prop.beach_umbrella |
| yarn ball | Whisker City project (script-generated) | scripts/assets/make-generated.mjs | CC0 1.0 | gen-props | pickup.yarn |
| Police Car | Quaternius | https://poly.pizza/m/BwwnUrWGmV | CC0 1.0 | pp-vehicles | veh.police_q |
| Taxi | Quaternius | https://poly.pizza/m/x43lOScTpN | CC0 1.0 | pp-vehicles | veh.taxi_q |
| Car | Quaternius | https://poly.pizza/m/unqqkULtRU | CC0 1.0 | pp-vehicles | veh.car_q |
| Car | Quaternius | https://poly.pizza/m/Cz6yDaUcM9 | CC0 1.0 | pp-vehicles | veh.car_q2 |
| Sports Car | Quaternius | https://poly.pizza/m/1mkmFkAz5v | CC0 1.0 | pp-vehicles | veh.sports_a |
| Sports Car | Quaternius | https://poly.pizza/m/OyqKvX9xNh | CC0 1.0 | pp-vehicles | veh.sports_b |
| SUV | Quaternius | https://poly.pizza/m/xsMtZhBkxL | CC0 1.0 | pp-vehicles | veh.suv_q |
| Pickup Truck | Quaternius | https://poly.pizza/m/qn4grQgHm8 | CC0 1.0 | pp-vehicles | veh.pickup |
| Truck | Quaternius | https://poly.pizza/m/cXw6oiFtZ8 | CC0 1.0 | pp-vehicles | veh.truck_q |
| Sushi Truck | Quaternius | https://poly.pizza/m/OgrROxABGT | CC0 1.0 | pp-vehicles | veh.food_truck |
| Cartoony Purple Motorcycle | AliceCassie | https://poly.pizza/m/j20srJUjpB | CC0 1.0 | pp-vehicles | veh.scooter |
| Helicopter | kazuma | https://poly.pizza/m/EQJ2MECUbx | CC0 1.0 | pp-vehicles | veh.helicopter |
| Big Building | Quaternius | https://poly.pizza/m/AVCS8jUd2l | CC0 1.0 | pp-buildings | city.building.q_big |
| Building | Quaternius | https://poly.pizza/m/ZSYgIuHfYb | CC0 1.0 | pp-buildings | city.building.q_block |
| Town House | Quaternius | https://poly.pizza/m/imVkxz7oZD | CC0 1.0 | pp-buildings | city.building.q_townhouse |
| Large Town House | Quaternius | https://poly.pizza/m/Sl3ZTrWRwn | CC0 1.0 | pp-buildings | city.building.q_townhouse_l |
| Base Large | Quaternius | https://poly.pizza/m/UyH95ZAeJ2 | CC0 1.0 | pp-buildings | city.building.dome_hall |
| Geodesic Dome | Quaternius | https://poly.pizza/m/T7Ge6maWq4 | CC0 1.0 | pp-buildings | city.building.geodome |
| Structure | Quaternius | https://poly.pizza/m/ilWoURnbZW | CC0 1.0 | pp-buildings | city.building.factory_q |
| Building | Kay Lousberg | https://poly.pizza/m/EL3ePInr1N | CC0 1.0 | pp-buildings | city.building.kk_factory |
| Silo | Quaternius | https://poly.pizza/m/5GhLrv5Ce3 | CC0 1.0 | pp-buildings | dock.silo |
| Scifi Pod | Quaternius | https://poly.pizza/m/hedSWVZx9E | CC0 1.0 | pp-buildings | prop.scifi_pod |
| TV Tower | Quaternius | https://poly.pizza/m/R8DtfW6Nx5 | CC0 1.0 | pp-buildings | prop.tv_tower |

Script-generated originals (`gen-props`): author "Whisker City project", CC0 1.0, source `scripts/assets/make-generated.mjs`.

Gaps still unfilled after round 2 (bulldog and cats are solved by M2b below): no police caps on husky/wolf; no real cyberpunk building set (Warrens use sci-fi domes/factory, neon signs, billboards, plus round-1 KayKit blocks); no Walk/Death clips on the Poly Pizza pug (dropped); crane is a single hook-and-cable crane (check scale in situ); no scooter beyond one toy motorcycle; weapons have no hand/grip socket data; HDRIs are 1k (use 2k only if sky quality needs it).


## Round 2b (M2b): smooth rigged characters

User decision (2026-12-07): replace the blocky voxel cats with a smooth, properly rigged cat textured to `public/assets/extra/model_sheet.jpeg`.

**Sourcing (what was tried).** No rigged-and-animated smooth cat with a free download exists in the open libraries checked:
- Sketchfab: search API lists many rigged CC-BY cats, but `/v3/models/<uid>/download` returns HTTP 401 without an account token, so none could be fetched (no credentials were entered).
- Poly Pizza: about 20 cat candidates downloaded and inspected. Only the two J-Toastie cats are skinned (one with a single idle clip, the other with a clean 24-joint rig and no clips); every other cat is static.
- OpenGameArt: search shows only humanoid or cube cats ("Cat Pilot rigged animated", "Toon cat humanoid"); not suitable.
- Quaternius Animal Pack Vol.2 and the Poly Pizza Quaternius cats (CC0): voxel/blocky, the style the user rejected.
- Mixamo: not allowed (licence).

**Chosen pipeline** (`scripts/assets/rigkit.mjs`, `gait.mjs`, `coats.mjs`, `make-cats.mjs`, `make-cop.mjs`): take the CC-BY J-Toastie cat mesh and rig, weld and Loop-subdivide it (weights follow the stencils) for a smooth silhouette, reshape it (shorter legs, wider body, thicker neck, larger head, big cartoon eyes), re-rig it onto a canonical quadruped skeleton (identity rest rotations, `root > hips/chest > neck > head`, 5 tail bones, 4 legs of `up/lo/ft`), paint the coat procedurally into `COLOR_0` vertex colours, add the lime collar band and gold bell as geometry rigidly weighted to the Neck joint, and author the clips procedurally (`Idle, Walk, Run, Jump, Land, Swipe|Attack, Death, Hit`). Jump and Land are in place (no root lift beyond a small tuck) so physics can drive height. Citizens use subdivision 1 (4.7k triangles, one primitive, about 90 KB each); Tim Tim uses subdivision 2 (13k triangles, two primitives: fur and glossy eyes/bell, about 160 KB). Run `node scripts/assets/make-cats.mjs all`, `node scripts/assets/make-cop.mjs`, then `node scripts/assets/optimize.r2.mjs --manifest`.

Dev viewer tools: `scripts/assets/viewer/viewer.html` (+ `viewer-shot.mjs` contact sheets, `viewer-debug.mjs`), `skel.mjs`, `prims.mjs`, `joints-world.mjs`, `weights-hist.mjs`, `checkglb.mjs`, `dump-tex.mjs`. `node scripts/assets/timtim-turntable.mjs <prefix>` renders front, 3/4, side (facing right), back and a walk frame beside `model_sheet.jpeg`.

Role tags: citizens `char.cat_ginger, cat_grey, cat_black, cat_cream, cat_calico, cat_siamese, cat_chunky, cat_chunky_grey`; police bulldog `char.cop_dog` (id kept; now the bulldog; `cop_husky`/`cop_wolf` remain as variants); rats keep the round-2 CC0 Quaternius Rat (no smooth rigged CC rat was found).

### Credits (in-game)

Table for the M4 Credits screen. Source of truth for code: `R2_CREDITS` in `src/data/assets.r2.gen.ts` (fields `title`, `author`, `licence`, `page`, `changes`). Every CC-BY entry needs author, page and a change note; CC0 entries are courtesy credits.

| Title | Author | URL | Licence | Changes made | Used for |
|---|---|---|---|---|---|
| Cat | J-Toastie | https://poly.pizza/m/8GJbfM8R1A | CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/) | Re-rigged to a shared quadruped skeleton, Loop-subdivided for smooth shading, proportions reshaped, procedural coat painted as vertex colours, eyes, collar and bell added, procedural animation clips authored | Tim Tim (`char.tim_tim`), citizen cats (`char.cat_ginger`, `cat_grey`, `cat_black`, `cat_cream`, `cat_calico`, `cat_siamese`, `cat_chunky`, `cat_chunky_grey`) |
| Pug | Quaternius | https://poly.pizza/m/1gXKv15ik8 | CC0 1.0 | Re-rigged, subdivided, bulldog coat, police cap and badge added, procedural clips authored | Bulldog cop (`char.cop_dog`) |
| (all other round-1 and round-2 models) | see tables above | see tables above | CC0 1.0 | optimisation only | world, props, vehicles, other characters |
