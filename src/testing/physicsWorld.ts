import RAPIER from '@dimforge/rapier3d-compat';
import { Physics } from '../systems/Physics';
import type { CollisionSystem } from '../systems/CollisionSystem';

let ready: Promise<void> | null = null;

/** RAPIER.init() once per process (the wasm is embedded in rapier3d-compat, so it works in Node). */
export function initRapier(): Promise<void> {
	return (ready ??= RAPIER.init());
}

/** A Physics world with the ground slab and (optionally) the static colliders of a CollisionSystem. */
export async function makePhysicsWorld(collision?: CollisionSystem): Promise<Physics> {
	await initRapier();
	const p = new Physics();
	p.mirrorStatic(collision ? collision.all : []);
	return p;
}
