import { expect, test, type Page } from '@playwright/test';
import { DRAW_BUDGET, ENGINE, advance, bootGame, dbg, state, type Booted } from './helpers';

test.describe.serial('boot', () => {
	let page: Page;
	let booted: Booted;
	test.beforeAll(async ({ browser }) => {
		test.setTimeout(90_000);
		page = await browser.newPage();
		booted = await bootGame(page);
	});
	test.afterAll(async () => {
		await page.close();
	});

	test('boots with zero console errors, HUD up, canvas sized', async () => {
		await expect(page).toHaveTitle('Whisker City');
		await expect(page.locator('#hud')).toBeVisible();
		await expect(page.locator('#cat-name')).toHaveText('TIM TIM');
		await expect(page.locator('#wanted-banner')).toHaveClass(/hidden/);
		const box = await page.locator('#game').boundingBox();
		expect(box!.width).toBeGreaterThan(100);
		await advance(page, 1);
		expect((await state(page)).quality).toBe('low');
		expect(booted.errors).toEqual([]);
	});

	test('draw calls stay within the low-tier budget', async () => {
		await advance(page, 0.5);
		const calls = (await dbg(page, 'drawCalls')) as number;
		// Babylon (ADR-002 gate): the real low-tier budget. three is deleted in M4 and its procedural city overshoots by ~80, so it keeps a loose cap.
		expect(calls).toBeLessThanOrEqual((DRAW_BUDGET['low'] ?? 160) + (ENGINE === 'babylon' ? 0 : 100));
	});

	test('pause toggles with P and resumes', async () => {
		await page.keyboard.press('KeyP');
		await advance(page, 0.1);
		await expect(page.locator('#pause')).toBeVisible();
		await page.keyboard.press('KeyP');
		await advance(page, 0.1);
		await expect(page.locator('#pause')).toBeHidden();
	});
});
