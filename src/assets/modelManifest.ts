
/**
 * Drop-in 3D models. Put any of these files in public/assets/models/ and the game uses them instead of
 * its built-in placeholders; missing files are skipped silently. Scale does not matter (every model is
 * normalised to the size the game needs), but orientation cannot be detected: models should face +Z.
 * If one faces another way, set its yaw (radians) in MODEL_YAW below.
 */
export const MODEL_FILES = {
  timTim: 'assets/models/tim_tim.glb',
  bulldogCop: 'assets/models/bulldog_cop.glb',
  carRed: 'assets/models/car_convertible_red.glb',
  carPolice: 'assets/models/car_police_cruiser.glb',
  fishDiner: 'assets/models/building_fish_diner.glb',
  pawStore: 'assets/models/building_paw_store.glb',
  palm: 'assets/models/prop_palm_tree.glb',
  goldenFish: 'assets/models/item_golden_fish.glb',
  yarn: 'assets/models/item_yarn_ball.glb',
  milk: 'assets/models/item_milk_carton.glb',
} as const;
export type ModelKey = keyof typeof MODEL_FILES;

/** Per-model rotation fix-up (radians about Y) for models that do not face +Z. */
export const MODEL_YAW: Partial<Record<ModelKey, number>> = {};

/** The size each model is normalised to (world units). */
export const MODEL_SIZE: Record<ModelKey, { height?: number; length?: number; width?: number }> = {
  timTim: { height: 1.0 },
  bulldogCop: { height: 1.9 },
  carRed: { length: 3.7 },
  carPolice: { length: 3.75 },
  fishDiner: { width: 10 },
  pawStore: { width: 10 },
  palm: { height: 7 },
  goldenFish: { length: 1.1 },
  yarn: { height: 0.9 },
  milk: { height: 1.2 },
};

/** True if the bytes are a binary glTF (the dev server answers missing files with index.html). */
export const isGlb = (buf: ArrayBuffer): boolean => {
  if (buf.byteLength < 12) return false;
  const v = new DataView(buf);
  return v.getUint32(0, true) === 0x46546c67; // 'glTF'
};

