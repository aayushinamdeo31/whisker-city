import { devices, expect, test, type Page } from '@playwright/test';
import { advance, bootGame, input, state, type Booted } from './helpers';

test.use({ ...devices['Pixel 7'] });

test.describe.serial('phone layout', () => {
	let page: Page;
	let booted: Booted;
	test.beforeAll(async ({ browser }) => {
		test.setTimeout(90_000);
		const ctx = await browser.newContext({ ...devices['Pixel 7'] });
		page = await ctx.newPage();
		booted = await bootGame(page);
	});
	test.afterAll(async () => {
		expect(booted.errors).toEqual([]);
		await page.context().close();
	});

	test('touch controls are shown and the layout screenshot is saved', async () => {
		await expect(page.locator('body')).toHaveClass(/touch/);
		await expect(page.locator('#joystick')).toBeVisible();
		await expect(page.locator('#touch-buttons')).toBeVisible();
		await input(page, { move: [0, 1] });
		const a = await state(page);
		await advance(page, 1);
		await input(page, {});
		const b = await state(page);
		expect(Math.hypot(b.pos[0] - a.pos[0], b.pos[2] - a.pos[2])).toBeGreaterThan(1);
		await page.screenshot({ path: 'test-results/phone-layout.png' });
	});
});
