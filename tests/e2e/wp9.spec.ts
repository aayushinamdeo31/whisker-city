import { expect, test, type Page } from '@playwright/test';
import { advance, bootGame, dbg, game, input, state, type Booted } from './helpers';

// WP9: combat routing, carjack crime, traffic bodies, New Game pickups. One boot for the whole file.
test.describe.serial('wp9 integration', () => {
	let page: Page;
	let booted: Booted;
	let spawn: { x: number; z: number };

	test.beforeAll(async ({ browser }) => {
		test.setTimeout(90_000);
		page = await browser.newPage();
		booted = await bootGame(page);
		spawn = await game(page, (g) => ({ x: g.world.playerSpawn.x as number, z: g.world.playerSpawn.z as number }));
		await dbg(page, 'npcSpawning', false);
	});
	test.afterAll(async () => {
		expect(booted.errors).toEqual([]);
		await page.close();
	});
	test.beforeEach(async () => {
		await input(page, {});
		await dbg(page, 'killAllNpcs');
		await dbg(page, 'teleport', spawn.x, spawn.z);
		await game(page, (g) => {
			g.cat.facing.set(0, 1);
			g.wanted.clear();
		});
		await advance(page, 0.3);
	});

	test('firing a pistol damages a target in front', async () => {
		await dbg(page, 'giveWeapon', 'pistol');
		await input(page, { press: ['Digit2'] });
		await advance(page, 0.2);
		const id = await dbg(page, 'spawnNpc', 'citizen', spawn.x, spawn.z + 6);
		expect(id).toBeTruthy();
		const before = ((await dbg(page, 'targets')) as { id: string; hp: number }[]).find((t) => t.id === id)!.hp;
		await dbg(page, 'fire');
		await advance(page, 0.1);
		const after = ((await dbg(page, 'targets')) as { id: string; hp: number }[]).find((t) => t.id === id)?.hp ?? 0;
		expect(after).toBeLessThan(before);
	});

	test('E with nothing to use swings the claws (input routing, no monkey-patch)', async () => {
		const swings = await game(page, (g) => Object.prototype.hasOwnProperty.call(g.input, 'consume') === false);
		expect(swings).toBe(true); // consume is the prototype method, not an instance override
		await input(page, { press: ['KeyE'] });
		await advance(page, 0.1);
		const swiped = await game(page, (g) => g.cat.state === 'swipe' || g.cat.events.swiped);
		expect(swiped).toBe(true);
	});

	test('a witnessed carjack raises a wanted star; an unwitnessed one does not', async () => {
		// nobody around: move every cop far away first
		await game(page, (g) => g.police.units.forEach((u: any) => u.pos.set(300, 0, 300)));
		await dbg(page, 'trafficNear', 3);
		await input(page, { press: ['KeyF'] });
		await advance(page, 0.3);
		expect(await game(page, (g) => !!g.cat.car)).toBe(true);
		expect((await state(page)).stars).toBe(0);
		await game(page, (g) => g.toggleCar());
		await advance(page, 0.5);
		expect(await game(page, (g) => !!g.cat.car)).toBe(false);
		// the first car is parked here now: carjack another one elsewhere with a cop in view
		const cars = (await dbg(page, 'trafficCars')) as { x: number; z: number }[];
		await dbg(page, 'teleport', cars[1]!.x, cars[1]!.z);
		await advance(page, 0.2);
		await game(page, (g) => {
			const u = g.police.units[0];
			const c = g.cat.pos;
			for (const [dx, dz] of [[8, 0], [-8, 0], [0, 8], [0, -8]]) {
				if (!g.world.collision.sightBlocked(c.x, c.z, c.x + dx, c.z + dz)) {
					u.pos.set(c.x + dx, 0, c.z + dz);
					break;
				}
			}
		});
		await dbg(page, 'trafficNear', 3);
		await input(page, { press: ['KeyF'] });
		await advance(page, 0.3);
		expect((await state(page)).stars).toBeGreaterThanOrEqual(1);
	});

	test('the cat cannot stand inside a traffic car', async () => {
		await dbg(page, 'trafficNear', 5);
		const c = (await dbg(page, 'trafficCars')) as { x: number; z: number }[];
		const car = c[0]!;
		await dbg(page, 'teleport', car.x, car.z);
		await advance(page, 0.1);
		const s = await state(page);
		const cars = (await dbg(page, 'trafficCars')) as { x: number; z: number }[];
		const near = Math.min(...cars.map((k) => Math.hypot(k.x - s.pos[0], k.z - s.pos[2])));
		expect(near).toBeGreaterThan(0.9);
	});

	test('New Game brings collected fish pickups back', async () => {
		await game(page, (g) =>
			g.world.pickups.list.forEach((p: any) => {
				if (p.tag === 'ambient') {
					p.active = false;
					p.respawnIn = 50;
				}
			}),
		);
		await game(page, (g) => g.start('new'));
		await advance(page, 0.3);
		const alive = await game(page, (g) => g.world.pickups.list.filter((p: any) => p.tag === 'ambient' && p.active).length as number);
		expect(alive).toBeGreaterThan(20);
	});
});
