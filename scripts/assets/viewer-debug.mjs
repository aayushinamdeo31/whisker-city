// Dev tool: prints console output and viewer info for one GLB. Usage: node scripts/assets/viewer-debug.mjs <file.glb>
import { chromium } from '@playwright/test';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage();
p.on('console', (m) => console.log('console:', m.text()));
p.on('pageerror', (e) => console.log('pageerror:', e.message));
await p.goto(`http://localhost:5173/scripts/assets/viewer/viewer.html?glb=/${process.argv[2]}`);
await p.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
console.log(JSON.stringify(await p.evaluate(() => ({ info: window.__info, err: window.__err }))));
console.log(JSON.stringify(await p.evaluate(() => { const o = []; window.__sc.traverse((n) => { if (n.isMesh) o.push({ n: n.name, skinned: !!n.isSkinnedMesh, vis: n.visible, mat: n.material.type + ' ' + n.material.color.getHexString() + ' vc=' + n.material.vertexColors, bs: n.geometry.boundingSphere && n.geometry.boundingSphere.radius, bone0: n.skeleton ? n.skeleton.boneMatrices.slice(0, 16).map((v) => +v.toFixed(2)).join(',') : null, idx: n.geometry.index && n.geometry.index.count }); }); return { cam: window.__cam.position.toArray(), meshes: o }; })));
await b.close();
