import { closeSync, openSync, readSync, readdirSync, rmSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

function stripFakeMedia(): Plugin {
	const media = new Set(['.mp3', '.mpeg', '.mp4', '.wav', '.ogg', '.png', '.jpg', '.jpeg', '.gif', '.webp']);
	const looksLikeHtml = (file: string): boolean => {
		const fd = openSync(file, 'r');
		const buf = Buffer.alloc(64);
		readSync(fd, buf, 0, 64, 0);
		closeSync(fd);
		return /^\s*<(!doctype html|html)/i.test(buf.toString('latin1'));
	};
	const walk = (dir: string, out: string[] = []): string[] => {
		for (const name of readdirSync(dir)) {
			const full = join(dir, name);
			if (statSync(full).isDirectory()) walk(full, out);
			else out.push(full);
		}
		return out;
	};
	return {
		name: 'strip-fake-media',
		apply: 'build',
		closeBundle() {
			for (const f of walk('dist')) {
				if (media.has(extname(f).toLowerCase()) && looksLikeHtml(f)) {
					rmSync(f);
					console.warn(`[strip-fake-media] removed ${f}: it is an HTML page, not media`);
				}
			}
		},
	};
}

function manualChunks(id: string): string | undefined {
	if (/@babylonjs\/core\/(Shaders|ShadersWGSL)\//.test(id)) return undefined; // GLSL stays lazily loaded per material/effect
	if (id.includes('node_modules/@babylonjs/loaders') || id.includes('node_modules/@babylonjs/materials')) return 'babylon-loaders';
	if (id.includes('node_modules/@babylonjs/core')) return 'babylon-core';
	if (id.includes('node_modules/@dimforge/rapier3d-compat')) return 'rapier';
	return undefined;
}

export default defineConfig({
	base: './',
	plugins: [stripFakeMedia()],
	server: { host: true, port: 5173 },
	build: {
		target: 'es2022',
		chunkSizeWarningLimit: 5000,
		rollupOptions: {
			output: {
				manualChunks,
			},
		},
	},
});
