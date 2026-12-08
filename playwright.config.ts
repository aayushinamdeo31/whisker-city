import { defineConfig, devices } from '@playwright/test';

// PW_GPU=1 tries the real GPU (docs/LLD.md §12.3); the default stays SwiftShader for portability.
const gpu = process.env['PW_GPU'] === '1';
const args = gpu
	? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=default']
	: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

export default defineConfig({
	testDir: './tests/e2e',
	fullyParallel: false,
	forbidOnly: !!process.env['CI'],
	retries: 0,
	workers: 1,
	reporter: 'list',
	timeout: 60_000,
	expect: { timeout: 10_000 },
	outputDir: 'test-results',
	use: {
		baseURL: 'http://localhost:4173',
		trace: 'off',
		video: 'on',
		screenshot: 'on',
		launchOptions: { args },
	},
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	// e2e runs against a production build served by `vite preview`: no HMR reloads mid-test (WP9).
	webServer: {
		command: 'npx vite build && npx vite preview --port 4173 --strictPort',
		url: 'http://localhost:4173',
		reuseExistingServer: false,
		timeout: 180_000,
	},
});
