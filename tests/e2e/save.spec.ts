import { test, expect } from '@playwright/test';
import { advance, bootGame, dbg, startFromSplash, state, waitReady } from './helpers';

test('save, reload, Continue restores fish and position', async ({ page }) => {
	const { errors } = await bootGame(page);

	// find a free spot ~12 m from the spawn
	const spot = await page.evaluate(() => {
		const g = (window as any).__whisker;
		const s = g.world.playerSpawn;
		for (let a = 0; a < 6.28; a += 0.4) {
			const x = s.x + Math.cos(a) * 12;
			const z = s.z + Math.sin(a) * 12;
			if (!g.world.collision.pointBlocked(x, z, 1.2)) return { x, z };
		}
		return { x: s.x, z: s.z };
	});
	await dbg(page, 'setFish', 77);
	await dbg(page, 'teleport', spot.x, spot.z);
	expect(await dbg(page, 'save')).toBe(true);

	await page.reload();
	await waitReady(page);
	await expect(page.locator('#start-btn')).toHaveText('CONTINUE');
	await startFromSplash(page);
	await page.waitForTimeout(500);

	const s = await state(page);
	expect(s.fish).toBe(77);
	expect(Math.hypot(s.pos[0] - spot.x, s.pos[2] - spot.z)).toBeLessThan(0.5);
	expect(errors).toEqual([]);
});

test('corrupt save is backed up and the game starts fresh', async ({ page }) => {
	const CORRUPT = '{"format":1,"slices":';
	await page.addInitScript((c) => {
		if (!sessionStorage.getItem('__seeded')) {
			localStorage.clear();
			localStorage.setItem('whiskercity.save', c);
			sessionStorage.setItem('__seeded', '1');
		}
	}, CORRUPT);
	const { errors } = await bootGame(page, { fresh: false, start: false });
	await expect(page.locator('#start-btn')).toHaveText('NEW GAME');
	await startFromSplash(page);

	const bak = await page.evaluate(() => localStorage.getItem('whiskercity.save.bak'));
	expect(bak).toBe(CORRUPT);
	expect((await state(page)).fish).toBe(0);
	await expect(page.locator('#toast')).toContainText("starting fresh");
	expect(errors).toEqual([]);
});

test('New Game from the pause menu resets without reload', async ({ page }) => {
	await bootGame(page);
	await dbg(page, 'setFish', 40);
	expect((await state(page)).fish).toBe(40);
	await page.keyboard.press('KeyP');
	await advance(page, 0.1); // step=fixed: input is processed on advance
	await expect(page.locator('#pause')).toBeVisible();
	await page.locator('[data-pause="new"]').click();
	await page.locator('[data-pause="new-yes"]').click();
	await expect(page.locator('#pause')).toHaveClass(/hidden/);
	expect((await state(page)).fish).toBe(0);
});
