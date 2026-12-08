import { describe, expect, it } from 'vitest';
import { RAPIER } from '../systems/Physics';
import { CollisionSystem } from '../systems/CollisionSystem';
import { makePhysicsWorld } from './physicsWorld';

describe('Rapier in Node', () => {
	it('a dropped ball comes to rest on a static wall top', async () => {
		const cs = new CollisionSystem();
		cs.add({ x: -5, y: 0, z: -5 }, { x: 5, y: 2, z: 5 }, 'building');
		const p = await makePhysicsWorld(cs);
		const body = p.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 6, 0));
		p.world.createCollider(RAPIER.ColliderDesc.ball(0.3), body);
		for (let i = 0; i < 240; i++) p.step();
		expect(body.translation().y).toBeGreaterThan(2.2);
		expect(body.translation().y).toBeLessThan(2.4);
	});
});
