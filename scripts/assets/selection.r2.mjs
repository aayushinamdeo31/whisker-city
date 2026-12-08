/**
 * Round-2 (M2) selection. Same row shape as selection.mjs, plus per-row options:
 *   tex: { hue, saturation, brightness }   sharp modulate() applied to base-colour textures (recolour variants)
 *   mats: { <materialName regex source>: [r,g,b] }   linear base-colour overrides for flat-coloured materials
 *   texMul: [r,g,b]   per-channel multiplier (sRGB, may exceed 1) on base-colour textures
 *   tint: [r,g,b]    multiplied into every material's base colour factor
 *   anims: true      actor: clips are renamed/deduped to Idle/Walk/Run/Attack/Death/Jump/Land/Hit/Shoot
 * Sources are Poly Pizza downloads (scripts/assets/polypizza.mjs) in .asset-cache/<pack>/x/<src>.glb, all CC0.
 */
const rows = [];
const A = { anims: true, collider: 'cylinder' };
const row = (pack, src, id, tags, fit, extra = {}) => rows.push({ pack, src, id, tags, fit, yaw: 0, collider: 'box', ...extra });
const actor = (src, id, tags, fit, extra = {}) => row(src.startsWith('@') ? 'pp-creatures' : 'pp-animals', src.replace('@', ''), id, ['character', ...tags], fit, { ...A, ...extra });

// --- Citizens: smooth rigged cats are PREBUILT_R2 below (scripts/assets/make-cats.mjs); the voxel Quaternius cats are retired ---
// --- Police: dogs ---
actor('husky', 'char.cop_husky', ['police', 'dog', 'animal'], { l: 1.1 }, { mats: { Material: [0.02, 0.05, 0.22], 'Material.001': [0.3, 0.32, 0.4] } });
actor('wolf', 'char.cop_wolf', ['police', 'dog', 'animal'], { l: 1.2 }, { mats: { Main: [0.02, 0.05, 0.22] } });
actor('shiba', 'char.shiba', ['citizen', 'dog', 'animal'], { l: 0.9 });
// --- Bilge Rats ---
actor('rat', 'char.rat', ['bilge_rat', 'rat', 'animal'], { l: 0.8 });
actor('rat', 'char.rat_dark', ['bilge_rat', 'rat', 'animal'], { l: 0.8 }, { tint: [0.45, 0.4, 0.4] });
// --- Tinkers (robots) ---
actor('animated_robot', 'char.tinker_bot', ['tinker', 'robot'], { h: 1.5 }, { pack: 'pp-robots' });
actor('enemy_legs_gun', 'char.tinker_gunner', ['tinker', 'robot'], { h: 1.4 }, { pack: 'pp-robots' });
actor('mech', 'char.tinker_mech', ['tinker', 'robot'], { h: 2.2 }, { pack: 'pp-robots' });
actor('enemy', 'char.tinker_crawler', ['tinker', 'robot'], { l: 1.2 }, { pack: 'pp-robots' });
actor('enemy_flying', 'char.tinker_drone', ['tinker', 'robot', 'flying'], { l: 1.4 }, { pack: 'pp-robots' });
// --- Gloomites (small creatures / bugs) ---
actor('@slime', 'char.gloomite_slime', ['gloomite', 'creature'], { l: 0.9 });
actor('@slime_enemy', 'char.gloomite_blob', ['gloomite', 'creature'], { l: 0.9 });
actor('@blob', 'char.gloomite_green', ['gloomite', 'creature'], { l: 0.8 });
actor('@spider', 'char.gloomite_spider', ['gloomite', 'creature', 'bug'], { l: 1.0 });
actor('@wasp', 'char.gloomite_wasp', ['gloomite', 'creature', 'bug', 'flying'], { l: 0.7 });
actor('@bat', 'char.gloomite_bat', ['gloomite', 'creature', 'flying'], { l: 0.9 });
// --- Other animal pedestrians ---
actor('fox', 'char.fox_r2', ['citizen', 'fox', 'animal'], { l: 0.9 });
actor('raccoon', 'char.raccoon', ['citizen', 'raccoon', 'animal'], { l: 0.7 });
actor('wolf', 'char.wolf_r2', ['citizen', 'wolf', 'animal'], { l: 1.3 });
actor('bunny', 'char.bunny', ['citizen', 'rabbit', 'animal'], { h: 1.0 });
actor('frog', 'char.frog', ['citizen', 'frog', 'animal'], { h: 0.9 });

// --- Weapons (cat-sized: longest edge 0.25-0.4 m, barrel along +Z) ---
const W = (src, id, l, extra = {}) => row('pp-weapons', src, id, ['weapon', 'prop'], { l }, { collider: 'none', yaw: -Math.PI / 2, ...extra }); // source barrels point +X
W('pistol', 'wpn.pistol', 0.26);
W('revolver', 'wpn.revolver', 0.28);
W('smg', 'wpn.smg', 0.36);
W('shotgun', 'wpn.shotgun', 0.4);
W('shotgun_sawed', 'wpn.shotgun_sawed', 0.34);
W('bomb', 'wpn.bomb', 0.25);
W('grenade', 'wpn.grenade', 0.18);
W('scifi_pistol', 'wpn.scifi_pistol', 0.26);
W('scifi_smg', 'wpn.scifi_smg', 0.36);

// --- Pickups ---
const P = (pack, src, id, fit, tags, extra = {}) => row(pack, src, id, ['pickup', ...tags], fit, { collider: 'none', ...extra });
P('pp-food', 'fish_k', 'pickup.fish_gold', { l: 0.4 }, ['fish'], { mats: { '.*': [1.0, 0.62, 0.05] } });
P('pp-food', 'fish_k', 'pickup.fish', { l: 0.35 }, ['fish']);
P('pp-food', 'carton_small', 'pickup.milk', { h: 0.4 }, ['milk']);
P('pp-food', 'pizza', 'pickup.pizza', { l: 0.4 }, ['food']);
P('pp-food', 'sushi', 'pickup.sushi', { l: 0.3 }, ['food']);
P('pp-food', 'icecream', 'pickup.icecream', { h: 0.4 }, ['food']);
P('pp-food', 'hotdog', 'pickup.hotdog', { l: 0.4 }, ['food']);

// --- World props ---
const PR = (pack, src, id, fit, tags, extra = {}) => row(pack, src, id, ['prop', ...tags], fit, extra);
PR('pp-props', 'crane', 'dock.crane', { h: 32 }, ['docks']);
PR('pp-props', 'cyber_signs', 'prop.neon_signs', { l: 4 }, ['neon', 'warrens'], { collider: 'none' });
PR('pp-props', 'ad_board', 'prop.sandwich_board', { h: 1.2 }, ['downtown', 'stall'], { collider: 'none' });
PR('pp-props', 'sign_cg', 'prop.arrow_sign', { h: 3.2 }, ['road', 'beach']);
PR('pp-props', 'bell', 'prop.bell', { h: 0.2 }, ['pickup'], { collider: 'none' });
PR('pp-props', 'sign_q', 'prop.sign_board', { h: 2.4 }, ['road']);
PR('pp-props', 'menu_board', 'prop.menu_board', { h: 1.1 }, ['downtown', 'stall'], { collider: 'none' });
PR('pp-props', 'market_stalls', 'prop.food_stall_a', { l: 4 }, ['downtown', 'stall', 'food']);
PR('pp-props', 'market_stand', 'prop.food_stall_b', { l: 2.8 }, ['downtown', 'beach', 'stall', 'food']);
PR('pp-props', 'market_stand_b', 'prop.food_stall_c', { l: 2.4 }, ['downtown', 'beach', 'stall', 'food']);
PR('pp-props', 'market_compact', 'prop.food_stall_d', { l: 3.5 }, ['downtown', 'stall', 'food']);
PR('pp-props', 'cart', 'prop.food_cart', { l: 2.2 }, ['downtown', 'beach', 'stall', 'food']);
PR('pp-props', 'gazebo', 'prop.shelter', { l: 4 }, ['downtown', 'park', 'busstop']);
PR('pp-props', 'lounge_chair', 'prop.lounge_chair', { l: 1.0 }, ['park'], { collider: 'none' });
PR('pp-props', 'bench_q', 'prop.bench_q', { l: 1.8 }, ['road', 'park'], { collider: 'none' });
PR('pp-props', 'roof_radar', 'prop.roof_radar', { h: 3 }, ['neon', 'roof'], { collider: 'none' });
PR('pp-props', 'roof_antenna', 'prop.roof_antenna', { h: 4 }, ['neon', 'roof'], { collider: 'none' });
PR('pp-props', 'vent', 'prop.vent', { l: 1.2 }, ['neon', 'roof'], { collider: 'none' });
PR('pp-props', 'scifi_crate', 'prop.scifi_crate', { h: 1 }, ['neon', 'warrens']);
PR('pp-props', 'container_q', 'dock.container_q', { l: 6.1 }, ['docks']);
PR('pp-props', 'container_red', 'dock.container_red', { l: 6.1 }, ['docks']);
PR('pp-props', 'lighthouse', 'dock.lighthouse', { h: 20 }, ['docks', 'beach']);

// --- Script-generated originals (scripts/assets/make-generated.mjs, CC0) ---
for (const k of ['a', 'b', 'c']) PR('gen-props', `billboard_${k}`, `prop.billboard_${k}`, { k: 1 }, ['downtown', 'neon', 'billboard']);
for (const k of ['bar', 'open', 'fish']) PR('gen-props', `neon_${k}`, `prop.neon_${k}`, { k: 1 }, ['neon', 'warrens', 'downtown'], { collider: 'none' });
PR('gen-props', 'bus_stop', 'prop.bus_stop', { k: 1 }, ['downtown', 'busstop', 'road']);
PR('gen-props', 'beach_chair', 'prop.beach_chair', { k: 1 }, ['beach'], { collider: 'none' });
PR('gen-props', 'beach_umbrella', 'prop.beach_umbrella', { k: 1 }, ['beach'], { collider: 'none' });
row('gen-props', 'yarn_ball', 'pickup.yarn', ['pickup', 'yarn'], { h: 0.3 }, { collider: 'none' });

// --- Vehicles (front = +Z after yaw) ---
const V = (src, id, l, extra = {}) => row('pp-vehicles', src, id, ['vehicle', 'road'], { l }, extra);
V('police_car', 'veh.police_q', 4.2);
V('taxi_q', 'veh.taxi_q', 4.2);
V('car_q', 'veh.car_q', 3.8);
V('car_q2', 'veh.car_q2', 4.2);
V('sports_car_a', 'veh.sports_a', 4.2);
V('sports_car_b', 'veh.sports_b', 4.2);
V('suv_q', 'veh.suv_q', 4.4);
V('pickup', 'veh.pickup', 5.2);
V('truck_q', 'veh.truck_q', 6.0);
V('sushi_truck', 'veh.food_truck', 6.5);
V('scooter', 'veh.scooter', 1.8, { collider: 'cylinder' });
V('helicopter', 'veh.helicopter', 9, { collider: 'none' });

// --- Buildings ---
const B = (src, id, fit, tags) => row('pp-buildings', src, id, [id.startsWith('city.') ? 'building' : 'prop', ...tags], fit, {});
B('big_building', 'city.building.q_big', { h: 16 }, ['downtown']);
B('building_q', 'city.building.q_block', { h: 13 }, ['downtown', 'dense']);
B('town_house', 'city.building.q_townhouse', { l: 16 }, ['suburban', 'dense']);
B('large_town_house', 'city.building.q_townhouse_l', { l: 14 }, ['suburban']);

B('base_large', 'city.building.dome_hall', { l: 14 }, ['neon', 'warrens']);
B('dome', 'city.building.geodome', { l: 12 }, ['neon', 'warrens', 'beach']);
B('structure', 'city.building.factory_q', { h: 12 }, ['neon', 'warrens', 'docks']);
B('kk_factory', 'city.building.kk_factory', { l: 12 }, ['docks', 'neon']);
B('silo', 'dock.silo', { h: 12 }, ['docks']);
B('scifi_pod', 'prop.scifi_pod', { h: 3.2 }, ['neon', 'warrens']);
B('tv_tower', 'prop.tv_tower', { h: 14 }, ['neon', 'roof', 'downtown']);

export const SELECTION_R2 = rows;

/**
 * Smooth rigged characters built by scripts/assets/make-cats.mjs and make-cop.mjs (already optimised, metres, feet on y = 0).
 * Measured bounds/clips come from .asset-cache/cats.json; credits are the SOURCE meshes that were modified.
 */
const CAT_CREDIT = {
  title: 'Cat', author: 'J-Toastie', licence: 'CC-BY 3.0', page: 'https://poly.pizza/m/8GJbfM8R1A',
  changes: 'Re-rigged to a shared quadruped skeleton, Loop-subdivided for smooth shading, proportions reshaped, procedural coat painted as vertex colours, eyes/collar added, procedural clips authored.',
};
const COP_CREDIT = { title: 'Pug', author: 'Quaternius', licence: 'CC0 1.0', page: 'https://poly.pizza/m/1gXKv15ik8', changes: 'Re-rigged, subdivided, bulldog coat, police cap and badge added, procedural clips authored.' };
const cat = (id, file, extra = []) => ({ id, url: `assets/models/cats/${file}.glb`, tags: ['character', 'citizen', 'cat', 'animal', ...extra], collider: 'cylinder', yaw: 0, pack: 'cats', credit: CAT_CREDIT });
export const PREBUILT_R2 = [
  cat('char.cat_ginger', 'cat_ginger'), cat('char.cat_grey', 'cat_grey'), cat('char.cat_black', 'cat_black'), cat('char.cat_cream', 'cat_cream'),
  cat('char.cat_calico', 'cat_calico'), cat('char.cat_siamese', 'cat_siamese'), cat('char.cat_chunky', 'cat_chunky'), cat('char.cat_chunky_grey', 'cat_chunky_grey'),
  { id: 'char.cop_dog', url: 'assets/models/cats/cop_bulldog.glb', tags: ['character', 'police', 'dog', 'animal'], collider: 'cylinder', yaw: 0, pack: 'cats', credit: COP_CREDIT },
];
/** Tim Tim's source credit (the glTF itself ships outside ASSET_ROWS_R2). */
export const TIMTIM_CREDIT_R2 = CAT_CREDIT;
