import { expect, type Page } from '@playwright/test';

/** vite preview of a production build (playwright.config.ts webServer). */
export const DEV_URL = 'http://localhost:4173';

/** Draw-call budget per quality tier (main + shadow pass), see core/Quality.ts. */
export const DRAW_BUDGET: Record<string, number> = { low: 160, medium: 220, high: 300 };

export interface Booted {
	/** pageerror + console.error messages seen so far (live array). */
	errors: string[];
}

export interface BootOptions {
	/** Wipe localStorage once (first load of this tab only, so reloads keep the save). Default true. */
	fresh?: boolean;
	/** Click #start-btn and wait for the HUD. Default true. */
	start?: boolean;
	/** Extra query string, e.g. '?quality=low'. */
	query?: string;
}

/** Wait for the loader to say Ready (throws on Failed). */
export async function waitReady(page: Page): Promise<void> {
	await page.waitForFunction(
		() => {
			const t = document.getElementById('load-text')?.textContent ?? '';
			return /Ready|Failed/i.test(t);
		},
		undefined,
		{ timeout: 45_000 },
	);
	const text = (await page.locator('#load-text').textContent()) ?? '';
	if (/Failed/i.test(text)) throw new Error(`game failed to boot: ${text}`);
	await page.waitForFunction(() => !!(window as any).__whisker?.ready, undefined, { timeout: 10_000 });
	// main.ts enables the button right after "Ready!"
	await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 10_000 });
}

/** Force-click the (pulsing) primary button and wait for the HUD. */
export async function startFromSplash(page: Page): Promise<void> {
	await page.locator('#start-btn').click({ force: true });
	await page.waitForFunction(() => {
		const hud = document.getElementById('hud');
		return !!hud && !hud.classList.contains('hidden');
	}, undefined, { timeout: 30_000 });
	await advance(page, 0.5);
}

/** Query string for fast deterministic runs (LLD §12.2): low quality, seeded RNG, loop paused (use advance()). */
/** ENGINE=babylon runs the whole suite on the Babylon adapter (adds `engine=babylon` to every URL). */
export const ENGINE = process.env.ENGINE ?? 'three';
const ENGINE_QS = ENGINE === 'three' ? '' : `&engine=${ENGINE}`;
export const TEST_QS = `?test=1&step=fixed${ENGINE_QS}`;

/** Step the simulation `seconds` of game time at 1/60 and render once. Returns game time. */
export function advance(page: Page, seconds: number): Promise<number> {
	return dbg(page, 'advance', seconds) as Promise<number>;
}

/** Hold/release injected input (move vector, sprint, fireHeld, jumpHeld) and/or tap key codes once. */
export function input(page: Page, s: Record<string, unknown>): Promise<unknown> {
	return dbg(page, 'input', s);
}

/** Navigate, collect errors, wait for Ready and (by default) start the game. */
export async function bootGame(page: Page, opts: BootOptions = {}): Promise<Booted> {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
	page.on('console', (m) => {
		if (m.type() !== 'error') return;
		const text = m.text();
		if (text.includes('soundtrack') || m.location().url.includes('soundtrack')) return;
		errors.push(`console: ${text}`);
	});
	if (opts.fresh !== false) {
		await page.addInitScript(() => {
			if (!sessionStorage.getItem('__wiped')) {
				localStorage.clear();
				sessionStorage.setItem('__wiped', '1');
			}
		});
	}
	await page.goto(DEV_URL + (opts.query ? opts.query + ENGINE_QS : TEST_QS));
	await waitReady(page);
	if (opts.start !== false) await startFromSplash(page);
	return { errors };
}

/** Run a function against window.__whisker (the Game). */
export function game<T>(page: Page, fn: (g: any) => T): Promise<T> {
	return page.evaluate(`(${fn.toString()})(window.__whisker)`) as Promise<T>;
}

export interface DebugState {
	pos: [number, number, number];
	fish: number;
	score: number;
	health: number;
	armor: number;
	stars: number;
	quality: string;
}

/** debug.call('state'). */
export function state(page: Page): Promise<DebugState> {
	return page.evaluate(() => (window as any).__whisker.debug.call('state'));
}

/** debug.call(name, ...args). */
export function dbg(page: Page, name: string, ...args: unknown[]): Promise<unknown> {
	return page.evaluate(([n, a]) => (window as any).__whisker.debug.call(n as string, ...(a as unknown[])), [name, args] as const);
}
