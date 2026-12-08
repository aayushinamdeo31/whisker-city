# Whisker City — Product & Game Design Spec (v2)

Owner: design (Opus). Implementers: follow docs/HLD.md and docs/LLD.md. This file says WHAT; LLD says HOW.

## 1. Pillars
1. **Open-world crime sandbox, cat-scale.** Third-person, on foot + driving, wanted levels, weapons, missions, shops — the genre loop of classic open-world crime games, in an original setting.
2. **Feline traversal & neon melancholy.** Rooftops are a second street level reachable only by a cat (dumpster → AC unit → balcony → roof). The Neon Warrens district is dense, wet, lit by signs; nights bring a swarm enemy and a lantern-drone companion.
3. **Runs everywhere in a browser.** Desktop keyboard/mouse and phones/tablets with touch. Quality tiers keep ≥ 30 fps on mid-range phones.
4. **Persistence.** Progress survives closing the tab (same browser + device). No accounts.

## 2. Originality rules (hard)
No names, logos, characters, UI copy or art from existing games. Use only the names below.
- Player: **Tim Tim** (unchanged model, always the protagonist).
- City: **Whisker City**. Districts: **Deco Downtown**, **The Neon Warrens**, **Palm Heights**, **Rustwater Docks**, **Sunset Beach**.
- Companion drone: **Lumo** (floating paper-lantern drone).
- Night swarm enemy: **Gloomites**. Dock gang: **Bilge Rats**. Robots: **Tinkers** (friendly vendor/citizen robots).
- Services: **Tim Tim's Box** (safehouse), **Claw & Order Arms** (weapon shop), **Nine Lives Vet** (hospital/respawn), **Fresh Coat Garage** (respray: clears wanted level).
- Fail states: **KNOCKED OUT** (health 0) and **BUSTED** (caught by police). Never "Wasted".

## 3. Core loop
Explore → collect golden fish (currency) → buy weapons/ammo/armor → do missions & side activities → commit crimes → escape the wanted level → save at the safehouse.

## 4. Features & acceptance criteria

### F1 Save system
- Autosave: every 30 s when wanted == 0 and no mission active; on mission complete; on `pagehide` and `visibilitychange(hidden)`.
- Manual save: at Tim Tim's Box (interact) and from the pause menu.
- Persisted: position (last safe position), health, armor, fish, score, owned weapons + ammo + selected weapon, completed missions + best times, time of day, stats (fish collected, distance, KOs, busts, crimes), settings (mute, camera sensitivity, quality tier).
- Never persisted: wanted stars, an in-progress mission, NPC/traffic positions.
- Splash shows **CONTINUE** (when a valid save exists) and **NEW GAME**; `#start-btn` stays the primary action (Continue if save exists, else New Game). Pause menu: Resume / Save / New Game (confirm).
- Corrupt or unknown-version save: back up raw string to a `.bak` key, start fresh, toast "Save couldn't be read — starting fresh".
- Loaded position must be finite, inside the island, not inside a collider; otherwise use the spawn.
- AC: reload page → Continue → same fish, weapons, position (±0.5 m), time of day.

### F2 Weapons & combat
| id | Name | Type | Dmg | Rate/s | Range | Mag/Start ammo | Price (fish) |
|---|---|---|---|---|---|---|---|
| claws | Claws | melee arc | 25 | 2.8 | 1.8 | ∞ | owned |
| pistol | Pea Shooter | hitscan | 18 | 3 | 40 | 12 / 36 | 25 |
| smg | Hairball SMG | hitscan auto | 9 | 10 | 30 | 30 / 90 | 70 |
| shotgun | Scatter-Paw | 8 pellets | 8×8 | 1.1 | 14 | 6 / 18 | 90 |
| bomb | Catnip Bomb | thrown arc, 1.6 s fuse, r=5 | 80 | 1 | 18 | 1 / 3 | 15 each |
- Soft lock-on: nearest hostile/damageable in a 35° forward cone (camera-forward on desktop, cat-forward on touch) within weapon range and with line of sight; reticle drawn over it. No target → fire straight ahead.
- Hitscan stops at the first damageable or a sight-blocking collider. Tracers, muzzle flash, impact sparks, synth SFX.
- Procedural weapon mesh in Tim Tim's paw/back; hidden while boxed or driving. Cannot fire while boxed or driving (drive-by: out of scope v2).
- Armor (0–100) absorbs 60% of incoming damage until depleted; sold at Claw & Order Arms (30 fish for 50).
- Controls — desktop: LMB or J fire (hold for auto), 1–5 select, mouse wheel / Tab cycle, G throw bomb. Touch: FIRE (hold), WPN (cycle).

### F3 Crime & police (extends existing WantedSystem/PoliceAI)
- Crimes raise stars when witnessed (a cop within 40 m with LOS, or a citizen within 25 m — citizens "report" after 2 s if not KO'd): firing a gun +1 (once per 10 s), hitting a citizen +1, hitting a cop +1, KO'ing a cop +2, carjacking +1, speeding past patrol (existing) +1. Max 5.
- Cops get 60 hp, can be KO'd (lie down 8 s, then despawn). At ≥ 2 stars foot cops shoot (6 dmg, 1 shot/s, accuracy falls with player speed and distance). At ≥ 4 stars spawn caps double.
- Fresh Coat Garage: drive a car in while no cop has LOS → stars cleared, car recolored, costs 20 fish.

### F4 Death & arrest
- KNOCKED OUT (hp ≤ 0): fade, respawn at Nine Lives Vet with full hp, lose 10% fish (rounded down), wanted cleared, mission failed.
- BUSTED (existing bust flow): respawn at spawn, lose 15% fish and all ammo except pistol, wanted cleared.

### F5 Living city (NPCs) — spawned in a ring 30–90 m around the player, despawned > 120 m, capped per quality tier
- **Citizens** (cats in varied colors + Tinker robots): wander sidewalks, flee from gunfire/explosions within 25 m, witnesses for F3, 30 hp.
- **Bilge Rats** (Rustwater Docks only): groups of 2–4 guarding container yards, aggro at 18 m or when shot, pistols (5 dmg/shot, 0.8/s), 40 hp, drop fish + ammo. Hostile but do not raise wanted.
- **Gloomites** (Neon Warrens, night only 20:00–05:00): swarms of 5–8 tiny glowing-eyed critters, nibble 3 dmg/0.6 s, 10 hp, flee from Lumo's light cone.
- **Traffic**: ambient cars drive lanes (right-hand traffic) on the road graph; stop for the player in front; carjack (F next to a car) → becomes a drivable player car of the same color.

### F6 World & level design
- 20×20 tiles (400 m) island + beach ring; districts by quadrant split on avenue 12: Downtown (NW), Neon Warrens (NE), Palm Heights (SW), Rustwater Docks (SE), Sunset Beach (ring).
- District-name banner when entering a district; minimap blips for services.
- Rooftop route network in the Warrens with golden fish on top; containers + crane in the Docks; houses/pools/parks in Palm Heights.

### F7 Day/night cycle
- 1 in-game day = 16 real minutes; starts 09:00 on New Game. HUD clock (HH:MM).
- Night drives: sun/hemi intensity + color, fog/sky colors, building window glow, neon, street lamps, ocean darkening. Lumo's light turns on 19:00–06:00.
- Safehouse save sets time to 08:00 if it's night (sleep).

### F8 Companion — Lumo
- Floats beside Tim Tim's shoulder with bob + lag; at night emits a warm light cone (one shared PointLight). Shows a pointer toward the active mission objective; idle chatter toasts on district entry (max 1 / 60 s).

### F9 Performance & devices
- Quality tiers `low | medium | high`, auto-detected, overridable in pause menu, persisted. Budgets at 1280×720: high ≤ 300 draw calls, medium ≤ 220, low ≤ 160; low tier: no shadows, pixel ratio 1, NPC cap 12, view distance 160 m.
- No console errors; no per-frame allocations in hot paths (reuse vectors).

## 5. Out of scope (v2)
Accounts/cloud saves, multiplayer, drive-by shooting, swimming, interiors, voice acting.

## 6. v2.1 additions (user feedback 2026-12-06)
### F10 Third-person camera (proper over-the-shoulder)
- On foot: camera ~4.2 m behind and ~1.7 m above Tim Tim, looking at a point ~0.9 m above him and slightly ahead; default pitch ≈ 12° down (never top-down; pitch clamp −10°…+55°). Driving: ~8 m behind, 3 m up, pitch ≈ 10°.
- Mouse look: click the canvas → Pointer Lock; mouse X = yaw, Y = pitch (sensitivity from settings, invert-Y option). Esc releases lock (also pauses). Touch: drag on the right half of the screen orbits.
- Auto-follow: when there is no mouse/touch look input for 1.2 s and the player moves, yaw eases behind the movement direction (on foot, speed > 1 m/s) / behind the car heading (driving).
- Keyboard-only players: ←/→ (and A/D) move left/right relative to the camera; with auto-follow the camera swings round behind, so arrow keys "steer". Q/E-style orbit stays on Q/R.
- Collision: sphere-cast from the look point to the desired position against building/storefront/wall/kiosk/furniture colliders; pull camera in (min 1.2 m), never through walls, smooth recovery (no pops). Fade small occluders (existing occlusion fade).
- AC: on spawn screenshot the horizon is visible in the top third; buildings read as vertical walls, not roofs.

### F11 Environment depth (nothing important is a flat decal)
- Raised sidewalks: 0.15 m kerbs along every road edge (instanced kerb segments, cat steps up automatically, cars bump), sidewalk slabs as extruded geometry.
- Facades: real window frames/sills (instanced boxes protruding 0.1–0.2 m), ledges every floor, balconies on some Deco/Warrens buildings, entrance recesses with steps + awnings, rooftop parapets, water towers, AC units, antennas.
- Streets: traffic lights at intersections, crosswalk stripes, bus shelters, newspaper boxes, parked cars along kerbs (static instanced variants of CarModel), street trees in raised planters with 3D canopies, overhead cables between poles in the Warrens and Heights.
- Greens: instanced grass tufts on lawns/parks/plazas (cross-quad blades, wind sway in vertex shader), flower beds, hedges as boxes with leafy material.
- Beach: dunes (low displaced mounds), rocks, driftwood, a wooden pier with posts into the sea and a moored boat or two, beach volleyball net.
- Docks: bollards, rope coils, stacked barrels, forklift, ship hull alongside the quay.
- Budget: everything repeated is instanced; per-tier density multiplier from QualityProfile (low 0.4, medium 0.7, high 1). Total draw calls ≤ tier budget.
