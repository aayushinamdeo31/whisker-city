import { DISTRICT_SPLIT, GRID } from '../core/constants';
import type { District } from './CityBuilder';

/** District of a road-grid tile (engine-neutral; CityBuilder re-exports it). */
export function districtOf(c: number, r: number): District {
  if (c < 0 || r < 0 || c >= GRID || r >= GRID) return 'beach';
  if (c < DISTRICT_SPLIT && r < DISTRICT_SPLIT) return 'downtown';
  if (c > DISTRICT_SPLIT && r < DISTRICT_SPLIT) return 'warrens';
  if (c < DISTRICT_SPLIT && r > DISTRICT_SPLIT) return 'heights';
  if (c > DISTRICT_SPLIT && r > DISTRICT_SPLIT) return 'docks';
  // the dividing avenue belongs to whichever side is nearer the centre of the tile's run
  return c === DISTRICT_SPLIT ? (r < DISTRICT_SPLIT ? 'downtown' : 'heights') : c < DISTRICT_SPLIT ? 'downtown' : 'warrens';
}
