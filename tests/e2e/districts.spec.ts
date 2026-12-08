import { expect, test, type Page } from '@playwright/test';
import { advance, bootGame, dbg, type Booted } from './helpers';

const DISTRICTS = ['downtown', 'warrens', 'heights', 'docks', 'beach'] as const;

// Visual record for a human: one screenshot per district in test-results/districts/.
test.describe.serial('district screenshots', () => {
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

	for (const d of DISTRICTS) {
		test(`screenshot: ${d}`, async () => {
			const spot = await page.evaluate((name) => {
				const g = (window as any).__whisker;
				const pts: { x: number; z: number }[] = [];
				for (let x = -215; x <= 215; x += 5) {
					for (let z = -215; z <= 215; z += 5) {
						if (g.world.districtAt(x, z) === name && Math.abs(x) < 225 && Math.abs(z) < 225 && !g.world.collision.pointBlocked(x, z, 1.2)) pts.push({ x, z });
					}
				}
				if (!pts.length) return null;
				const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
				const cz = pts.reduce((s, p) => s + p.z, 0) / pts.length;
				pts.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
				return pts[0]!;
			}, d);
			expect(spot, `a free spot in ${d}`).not.toBeNull();
			await dbg(page, 'teleport', spot!.x, spot!.z);
			await advance(page, 1.5); // camera follows, fog/streaming settle
			await page.screenshot({ path: `test-results/districts/${d}.png` });
		});
	}
});
