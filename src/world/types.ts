/** Engine-neutral world vocabulary (moved out of the deleted three CityBuilder in M4). */

/** Mission ids with a ring marker in the world. */
export type MissionId = 'frenzy' | 'getaway' | 'drift';
/** City districts (5 zones, see docs/SPEC.md). */
export type District = 'downtown' | 'warrens' | 'heights' | 'docks' | 'beach';
/** Ids of the named service places. */
export type LandmarkId = 'safehouse' | 'armory' | 'vet' | 'garage';

/** Display names of the districts. */
export const DISTRICT_NAMES: Record<District, string> = {
  downtown: 'Deco Downtown',
  warrens: 'The Neon Warrens',
  heights: 'Palm Heights',
  docks: 'Rustwater Docks',
  beach: 'Sunset Beach',
};

/** Where a parked/ambient car starts. */
export interface CarSpawn {
  x: number;
  z: number;
  heading: number;
}
