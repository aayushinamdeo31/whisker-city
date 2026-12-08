/**
 * Which models to ship. One row per model:
 *   [pack, sourceName, id, tags, fit, extra?]
 * fit: { h } target height m | { l } target longest horizontal edge m | { k } fixed scale factor
 * extra: { yaw, collider ('box'|'cylinder'|'none'), anims: true, name }
 * Hand-tune fits/yaw here, then re-run `node scripts/assets/optimize.mjs --manifest` (no re-conversion needed).
 */
const rows = [];
const add = (pack, srcs, mk) => srcs.forEach((s, i) => rows.push(mk(s, i)));

// --- Downtown commercial (Kenney) ---
const KC = { k: 4 };
add('kenney-commercial', 'abcdefghijklmn'.split(''), (s) => ['kenney-commercial', `building-${s}`, `city.building.downtown_${s}`, ['downtown', 'building', 'commercial'], KC]);
add('kenney-commercial', 'abcde'.split(''), (s) => ['kenney-commercial', `building-skyscraper-${s}`, `city.building.skyscraper_${s}`, ['downtown', 'neon', 'building', 'skyscraper'], KC]);
add('kenney-commercial', ['detail-awning', 'detail-awning-wide', 'detail-parasol-a', 'detail-parasol-b'], (s) => ['kenney-commercial', s, `city.detail.${s.replace('detail-', '').replace(/-/g, '_')}`, ['downtown', 'beach', 'detail'], KC, { collider: 'none' }]);
// --- Neon / dense (KayKit colourful blocks + Quaternius shops) ---
const KKC = { k: 4 };
add('kaykit-city', 'ABCDEFGH'.split(''), (s) => ['kaykit-city', `building_${s}`, `city.building.neon_${s.toLowerCase()}`, ['neon', 'building', 'dense'], KKC]);
// --- Suburban houses (Kenney) ---
const KS = { k: 4 };
add('kenney-suburban', 'abcdefghijklmnopqrstu'.split('').slice(0, 14), (s) => ['kenney-suburban', `building-type-${s}`, `city.building.suburb_${s}`, ['suburban', 'building', 'house'], KS]);
add('kenney-suburban', ['fence', 'fence-low', 'fence-2x2', 'fence-3x3', 'planter', 'driveway-short', 'path-short', 'path-stones-short'], (s) => ['kenney-suburban', s, `prop.suburb_${s.replace(/-/g, '_')}`, ['suburban', 'prop'], KS, { collider: s.startsWith('fence') ? 'box' : 'none' }]);
add('kenney-suburban', ['tree-large', 'tree-small'], (s) => ['kenney-suburban', s, `nature.suburb_${s.replace(/-/g, '_')}`, ['suburban', 'nature', 'tree'], KS, { collider: 'cylinder' }]);
// --- Docks / industrial ---
const KI = { k: 4 };
add('kenney-industrial', 'abcdefghij'.split(''), (s) => ['kenney-industrial', `building-${s}`, `city.building.industrial_${s}`, ['docks', 'industrial', 'building'], KI]);
add('kenney-industrial', ['chimney-large', 'detail-tank-large', 'water-tower', 'shipping-container-a', 'shipping-container-b', 'shipping-container-c', 'windmill', 'solar-panel-flat'], (s) => ['kenney-industrial', s, `dock.${s.replace(/-/g, '_')}`, ['docks', 'industrial', 'prop'], KI]);
add('kenney-pirate', ['crate', 'crate-bottles', 'barrel', 'chest', 'platform-planks', 'structure-platform-dock', 'structure-platform-dock-small', 'structure-fence', 'mast', 'bottle-large', 'cannon-ball'], (s) => ['kenney-pirate', s, `dock.${s.replace(/-/g, '_')}`, ['docks', 'beach', 'prop'], { k: 3 }]);
add('kenney-watercraft', ['cargo-container-a', 'cargo-container-b', 'cargo-container-c', 'cargo-pile-a', 'cargo-pile-b', 'buoy', 'buoy-flag', 'boat-house-a', 'boat-house-b', 'ramp'], (s) => ['kenney-watercraft', s, `dock.${s.replace(/-/g, '_')}`, ['docks', 'prop'], { k: 3 }]);
// --- Boats ---
add('kenney-watercraft', ['boat-row-small', 'boat-row-large', 'boat-sail-a', 'boat-sail-b', 'boat-speed-a', 'boat-speed-c', 'boat-speed-e', 'boat-fishing-small', 'boat-tug-a', 'boat-tow-a', 'ship-small', 'ship-cargo-a', 'ship-large'], (s) => ['kenney-watercraft', s, `boat.${s.replace(/^boat-/, '').replace(/-/g, '_')}`, ['beach', 'docks', 'boat', 'vehicle'], { k: 3 }, { collider: 'none' }]);
add('kenney-pirate', ['ship-pirate-medium', 'ship-medium', 'boat-row-large'], (s) => ['kenney-pirate', s, `boat.pirate_${s.replace(/-/g, '_')}`, ['beach', 'docks', 'boat'], { k: 3 }, { collider: 'none' }]);
// --- Road props ---
add('kenney-roads', ['light-curved', 'light-curved-double', 'light-square', 'light-square-double', 'traffic-light', 'traffic-light-hanging', 'road-sign-stop', 'road-sign-street', 'road-sign-warning', 'construction-barrier', 'construction-cone', 'construction-light', 'construction-fence', 'electricity-pole', 'dumpster', 'sign-highway'], (s) => ['kenney-roads', s, `prop.${s.replace(/-/g, '_')}`, ['road', 'prop', 'downtown', 'suburban'], { k: 3 }, { collider: 'cylinder' }]);
add('kaykit-city', ['bench', 'streetlight', 'firehydrant', 'trash_A', 'trash_B', 'dumpster', 'trafficlight_A', 'trafficlight_B', 'trafficlight_C', 'watertower', 'box_A', 'box_B'], (s) => ['kaykit-city', s, `prop.kk_${s.toLowerCase()}`, ['road', 'prop', 'neon', 'downtown'], { k: 3 }]);
add('kenney-retro-urban', ['detail-bench', 'detail-light-single', 'detail-light-double', 'detail-light-traffic', 'detail-dumpster-closed', 'detail-barrier-type-a', 'pallet', 'tree-park-large', 'tree-shrub'], (s) => ['kenney-retro-urban', s, `prop.retro_${s.replace(/^detail-/, '').replace(/-/g, '_')}`, ['road', 'prop', 'neon'], { k: 3 }]);
add('quaternius-street', ['Streetlight_Single', 'Streetlight_Double', 'TrafficLight', 'Sign_Stop', 'Sign_NoParking', 'Sign_Triangle'], (s) => ['quaternius-street', s, `prop.q_${s.toLowerCase()}`, ['road', 'prop', 'neon'], { k: 1 }]);
// --- Vehicles ---
add('kenney-car', ['sedan', 'sedan-sports', 'hatchback-sports', 'suv', 'suv-luxury', 'taxi', 'police', 'van', 'truck', 'delivery', 'ambulance', 'firetruck', 'garbage-truck', 'race', 'truck-flat', 'tractor'], (s) => ['kenney-car', s, `veh.${s.replace(/-/g, '_')}`, ['vehicle', 'road'], { l: s === 'firetruck' || s === 'garbage-truck' || s === 'truck' ? 6.5 : 4.2 }, { collider: 'box', yaw: Math.PI }]);
add('kaykit-city', ['car_hatchback', 'car_police', 'car_sedan', 'car_stationwagon', 'car_taxi'], (s) => ['kaykit-city', s, `veh.kk_${s.replace('car_', '')}`, ['vehicle', 'road', 'neon'], { l: 4.2 }, { collider: 'box' }]);
// --- Nature ---
add('kenney-nature', ['tree_palm', 'tree_palmBend', 'tree_palmDetailedShort', 'tree_palmDetailedTall', 'tree_palmShort', 'tree_palmTall'], (s) => ['kenney-nature', s, `nature.${s.replace(/([A-Z])/g, '_$1').toLowerCase()}`, ['beach', 'nature', 'tree', 'palm', 'downtown'], { k: 3 }, { collider: 'cylinder' }]);
add('kenney-nature', ['tree_default', 'tree_oak', 'tree_fat', 'tree_small', 'tree_simple', 'tree_tall', 'tree_pineTallA', 'tree_pineRoundA', 'tree_thin', 'tree_blocks'], (s) => ['kenney-nature', s, `nature.${s.replace(/([A-Z])/g, '_$1').toLowerCase()}`, ['park', 'suburban', 'nature', 'tree'], { k: 3 }, { collider: 'cylinder' }]);
add('kenney-pirate', ['palm-bend', 'palm-detailed-bend', 'palm-detailed-straight', 'palm-straight'], (s) => ['kenney-pirate', s, `nature.pirate_${s.replace(/-/g, '_')}`, ['beach', 'nature', 'tree', 'palm'], { k: 3 }, { collider: 'cylinder' }]);
add('kenney-nature', ['plant_bush', 'plant_bushDetailed', 'plant_bushLarge', 'plant_bushSmall', 'plant_bushTriangle', 'flower_purpleA', 'flower_redA', 'flower_yellowA', 'flower_yellowB', 'flower_redB', 'grass', 'grass_large', 'grass_leafs', 'plant_flatTall', 'mushroom_redGroup'], (s) => ['kenney-nature', s, `nature.${s.replace(/([A-Z])/g, '_$1').toLowerCase()}`, ['park', 'suburban', 'beach', 'nature', 'scatter'], { k: 3 }, { collider: 'none' }]);
add('kenney-nature', ['rock_largeA', 'rock_largeB', 'rock_largeC', 'rock_smallA', 'rock_smallB', 'rock_tallA', 'rock_tallD', 'stone_largeA', 'stone_smallA', 'log', 'log_large', 'stump_old', 'cactus_tall', 'cactus_short', 'campfire_logs', 'tent_smallOpen', 'tent_detailedClosed', 'canoe', 'sign', 'statue_obelisk', 'pot_large', 'platform_beach', 'bridge_wood', 'path_wood'], (s) => ['kenney-nature', s, `nature.${s.replace(/([A-Z])/g, '_$1').toLowerCase()}`, [/rock|stone|cliff/.test(s) ? 'rock' : 'park', 'beach', 'nature', 'scatter'], { k: 3 }, { collider: /rock|stone|cliff|statue|stump|log|cactus/.test(s) ? 'box' : 'none' }]);
add('kenney-pirate', ['rocks-a', 'rocks-b', 'rocks-sand-a', 'patch-sand', 'grass-patch'], (s) => ['kenney-pirate', s, `nature.pirate_${s.replace(/-/g, '_')}`, ['beach', 'nature', 'scatter'], { k: 3 }, { collider: 'none' }]);
// --- Characters / animals (animated, FBX -> GLB) ---
add('quaternius-robot', ['Robot'], () => ['quaternius-robot', '*', 'char.robot', ['character', 'robot', 'neon'], { h: 1.6 }, { anims: true, collider: 'cylinder' }]);
const PAL = { Cat: [0x8f8f8f, 0xf2f2f2, 0xf0a0b8], Dog: [0xb98a5a], Wolf: [0x8d9299], Eagle: [0x5b4636, 0xf0b43c, 0xf2f2f2, 0xf0b43c] };
add('quaternius-animals', ['Cat', 'Dog', 'Wolf', 'Eagle'], (s) => ['quaternius-animals', s, `char.${s.toLowerCase()}`, ['character', 'animal'], { l: { Cat: 0.7, Dog: 1.0, Wolf: 1.3, Eagle: 1.5 }[s] }, { anims: true, collider: 'cylinder', palette: PAL[s], yaw: ['Cat', 'Dog', 'Wolf'].includes(s) ? -Math.PI / 2 : 0 }]);
add('quaternius-animals1', ['bird', 'Chick', 'Red Fox'], (s) => ['quaternius-animals1', s, `char.${s.toLowerCase().replace(' ', '_')}`, ['character', 'animal'], { l: s === 'Red Fox' ? 0.9 : 0.4 }, { anims: true, collider: 'cylinder', palette: { bird: [0x5aa0e0, 0xf2b640], Chick: [0xffd84a, 0xf2903a], 'Red Fox': [0xe0702a, 0xf5f0e6] }[s] }]);
add('quaternius-farm', ['Pug'], (s) => ['quaternius-farm', s, `char.${s.toLowerCase()}`, ['character', 'animal', 'park'], { h: s === 'Horse' ? 2.1 : s === 'Llama' ? 1.8 : s === 'Pig' ? 0.8 : 0.6 }, { anims: true, collider: 'cylinder', yaw: s === 'Pig' ? Math.PI : 0 }]);
add('quaternius-fish', ['Dolphin', 'Fish1', 'Fish2', 'Shark', 'Manta ray'], (s) => ['quaternius-fish', s, `char.${s.toLowerCase().replace(' ', '_')}`, ['animal', 'sea', 'beach'], { l: s === 'Shark' ? 3 : s.startsWith('Fish') ? 0.6 : 2 }, { anims: true, collider: 'none' }]);

/** Per-id fits (first match wins) that override the row default. Targets are metres: car 4.2 m long, door 2.2 m, cat 0.6 m. */
const FITS = [
  [/^city\.building\.downtown_|skyscraper_/, { k: 10 }],
  [/^city\.detail\./, { k: 10 }],
  [/^city\.building\.neon_/, { k: 6 }],
  [/^city\.building\.suburb_/, { k: 7 }],
  [/^city\.building\.industrial_/, { k: 6 }],
  [/prop\.suburb_(fence|fence_low|fence_2x2|fence_3x3)$/, { k: 7 }],
  [/prop\.suburb_/, { k: 7 }],
  [/nature\.suburb_tree_large/, { h: 9 }], [/nature\.suburb_tree_small/, { h: 5 }],
  [/dock\.(shipping_container_.|cargo_container_.)$/, { l: 6.1 }],
  [/dock\.cargo_pile_/, { l: 5 }],
  [/dock\.chimney_large/, { h: 16 }], [/dock\.detail_tank_large/, { h: 9 }], [/dock\.water_tower/, { h: 14 }], [/dock\.windmill/, { h: 14 }], [/dock\.solar_panel_flat/, { l: 4 }],
  [/dock\.crate_bottles|dock\.crate$/, { l: 1.1 }], [/dock\.barrel/, { h: 1.0 }], [/dock\.chest/, { l: 0.9 }], [/dock\.platform_planks/, { l: 4 }],
  [/dock\.structure_platform_dock$/, { l: 8 }], [/dock\.structure_platform_dock_small/, { l: 5 }], [/dock\.structure_fence/, { l: 3 }], [/dock\.mast/, { h: 9 }],
  [/dock\.bottle_large/, { h: 0.5 }], [/dock\.cannon_ball/, { h: 0.25 }],
  [/dock\.buoy/, { h: 1.3 }], [/dock\.boat_house_/, { l: 12 }], [/dock\.ramp/, { l: 7 }],
  [/boat\.(row_small)/, { l: 3.5 }], [/boat\.(row_large)/, { l: 5 }], [/boat\.sail_/, { l: 9 }], [/boat\.speed_/, { l: 7 }], [/boat\.fishing/, { l: 8 }],
  [/boat\.tug_/, { l: 12 }], [/boat\.tow_/, { l: 10 }], [/boat\.ship_small$/, { l: 18 }], [/boat\.ship_cargo/, { l: 40 }], [/boat\.ship_large/, { l: 55 }], [/boat\.pirate_ship/, { l: 24 }], [/boat\.pirate_boat/, { l: 5 }],
  [/prop\.light_/, { h: 5.5 }], [/prop\.traffic_light/, { h: 5 }], [/prop\.road_sign_/, { h: 3 }], [/prop\.construction_barrier/, { l: 1.8 }], [/prop\.construction_cone/, { h: 0.7 }],
  [/prop\.construction_light/, { h: 1.2 }], [/prop\.construction_fence/, { l: 2.5 }], [/prop\.electricity_pole/, { h: 9 }], [/prop\.dumpster/, { l: 2 }], [/prop\.sign_highway/, { h: 6 }],
  [/prop\.kk_bench/, { l: 1.8 }], [/prop\.kk_streetlight/, { h: 5.5 }], [/prop\.kk_firehydrant/, { h: 0.8 }], [/prop\.kk_trash_/, { h: 1.0 }], [/prop\.kk_dumpster/, { l: 2 }],
  [/prop\.kk_trafficlight/, { h: 5 }], [/prop\.kk_watertower/, { h: 9 }], [/prop\.kk_box_/, { h: 1.0 }],
  [/prop\.retro_bench/, { l: 1.8 }], [/prop\.retro_light_(single|double)/, { h: 5.5 }], [/prop\.retro_light_traffic/, { h: 5 }], [/prop\.retro_dumpster/, { l: 2 }], [/prop\.retro_barrier/, { l: 2 }], [/prop\.retro_pallet/, { l: 1.2 }],
  [/prop\.retro_tree_park_large/, { h: 9 }], [/prop\.retro_tree_shrub/, { l: 1.6 }],
  [/prop\.q_streetlight/, { h: 5.5 }], [/prop\.q_trafficlight/, { h: 5 }], [/prop\.q_sign_/, { h: 3 }],
  [/nature\.tree_palm_(short|detailed_short)/, { h: 6 }], [/nature\.tree_palm_(tall|detailed_tall)/, { h: 11 }], [/nature\.tree_palm/, { h: 8 }],
  [/nature\.pirate_palm/, { h: 8 }],
  [/nature\.tree_(default|oak|simple|blocks)/, { h: 7 }], [/nature\.tree_fat/, { h: 6 }], [/nature\.tree_small/, { h: 4 }], [/nature\.tree_tall/, { h: 10 }], [/nature\.tree_pine/, { h: 10 }], [/nature\.tree_thin/, { h: 8 }],
  [/nature\.plant_bush_large/, { l: 2.2 }], [/nature\.plant_bush_small/, { l: 0.8 }], [/nature\.plant_bush/, { l: 1.4 }],
  [/nature\.flower_/, { h: 0.5 }], [/nature\.grass/, { h: 0.5 }], [/nature\.plant_flat_tall/, { h: 0.7 }], [/nature\.mushroom/, { h: 0.5 }],
  [/nature\.rock_large/, { l: 3.2 }], [/nature\.rock_small/, { l: 1.0 }], [/nature\.rock_tall/, { h: 3 }], [/nature\.stone_large/, { l: 2 }], [/nature\.stone_small/, { l: 0.6 }],
  [/nature\.cliff_large_rock/, { l: 14 }], [/nature\.cliff_rock/, { l: 7 }], [/nature\.log_large/, { l: 4 }], [/nature\.log$/, { l: 3 }], [/nature\.stump_old/, { h: 1 }],
  [/nature\.cactus_tall/, { h: 2.5 }], [/nature\.cactus_short/, { h: 1 }], [/nature\.campfire/, { l: 1.2 }], [/nature\.tent_/, { l: 4 }], [/nature\.canoe$/, { l: 3.5 }],
  [/nature\.sign$/, { h: 1.5 }], [/nature\.statue_obelisk/, { h: 4 }], [/nature\.pot_large/, { h: 1 }], [/nature\.platform_beach/, { l: 5 }], [/nature\.bridge_wood/, { l: 6 }], [/nature\.path_wood/, { l: 3 }],
  [/nature\.pirate_rocks/, { l: 3 }], [/nature\.pirate_patch_sand/, { l: 4 }], [/nature\.pirate_grass_patch/, { l: 3 }], [/nature\.pirate_tower_watch/, { h: 7 }],
  [/char\.(dolphin)/, { l: 2.2 }], [/char\.(shark)/, { l: 3.5 }], [/char\.manta_ray/, { l: 2.5 }], [/char\.pig/, { l: 1.1 }],
];
export const SELECTION = rows.map(([pack, src, id, tags, fit, extra = {}]) => ({ pack, src, id, tags, fit: FITS.find(([re]) => re.test(id))?.[1] ?? fit, yaw: 0, collider: 'box', anims: false, ...extra }));
