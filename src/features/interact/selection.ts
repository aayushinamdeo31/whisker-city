/** Anything with a spot on the ground and a reach. */
export interface Spot {
  readonly pos: { readonly x: number; readonly z: number };
  readonly radius: number;
}

/** Result slot reused every frame. */
export interface Selection<T> {
  item: T | null;
  prompt: string | null;
}

/**
 * Nearest item whose reach covers (x, z) and whose prompt is currently non-null. Distances are
 * horizontal. Writes the winner into `out` (no allocation) and returns it.
 */
export function selectNearest<T extends Spot>(items: readonly T[], x: number, z: number, promptOf: (t: T) => string | null, out: Selection<T>): Selection<T> {
  out.item = null;
  out.prompt = null;
  let best = Infinity;
  for (let i = 0; i < items.length; i++) {
    const it = items[i] as T;
    const dx = it.pos.x - x;
    const dz = it.pos.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 > it.radius * it.radius || d2 >= best) continue;
    const p = promptOf(it);
    if (p === null) continue;
    best = d2;
    out.item = it;
    out.prompt = p;
  }
  return out;
}
