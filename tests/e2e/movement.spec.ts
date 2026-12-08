import { expect, test, type Page } from '@playwright/test';
import { advance, bootGame, dbg, game, input, state, type Booted } from './helpers';

const dist = (a: number[], b: number[]): number => Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!);

test.describe.serial('movement', () => {
	let page: Page;
	let booted: Booted;
	test.beforeAll(async ({ browser }) => {
		test.setTimeout(90_000);
		page = await browser.newPage();
		booted = await bootGame(page);
	});
	test.afterAll(async () => {
		expect(booted.errors).toEqual([]);
		await page.close();
	});
	test.beforeEach(async () => {
		await input(page, {});
		const sp = await game(page, (g) => ({ x: g.world.playerSpawn.x as number, z: g.world.playerSpawn.z as number }));
		await dbg(page, 'teleport', sp.x, sp.z);
		await advance(page, 0.3);
	});

	test('forward (injected) and sprint move the cat', async () => {
		const a = await state(page);
		await input(page, { move: [0, 1], sprint: true });
		await advance(page, 1);
		await input(page, {});
		expect(dist(a.pos, (await state(page)).pos)).toBeGreaterThan(2);
	});

	test('real ArrowRight / ArrowLeft strafe sideways relative to the camera', async () => {
		const right = await game(page, (g) => ({ x: -Math.cos(g.engine.camera.yaw) as number, z: Math.sin(g.engine.camera.yaw) as number }));
		const a = await state(page);
		await page.keyboard.down('ArrowRight');
		await advance(page, 1);
		await page.keyboard.up('ArrowRight');
		const b = await state(page);
		const along = (b.pos[0] - a.pos[0]) * right.x + (b.pos[2] - a.pos[2]) * right.z;
		expect(along).toBeGreaterThan(1.5);
		await page.keyboard.down('ArrowLeft');
		await advance(page, 2);
		await page.keyboard.up('ArrowLeft');
		const c = await state(page);
		expect((c.pos[0] - b.pos[0]) * right.x + (c.pos[2] - b.pos[2]) * right.z).toBeLessThan(-1.5);
	});

	test('jump apex reaches about 1.7 m', async () => {
		await input(page, { press: ['Space'], jumpHeld: true });
		let max = 0;
		for (let i = 0; i < 30; i++) {
			await advance(page, 0.05);
			max = Math.max(max, (await state(page)).pos[1]);
		}
		await input(page, {});
		expect(max).toBeGreaterThan(1.4);
	});
});
