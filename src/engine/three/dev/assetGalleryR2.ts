/** Round-2 (M2) dev asset gallery (served at /asset-gallery.html). Lays out manifest assets on a labelled grid. */
import * as THREE from 'three';
import type { AssetDef } from '../../../data/assets';
import { ASSET_ROWS_R2, TIMTIM_ROW_R2 } from '../../../data/assets.r2.gen';

const ASSETS: readonly AssetDef[] = TIMTIM_ROW_R2 ? [...ASSET_ROWS_R2, TIMTIM_ROW_R2] : ASSET_ROWS_R2;
import { ThreeRenderPort } from '../ThreeRenderPort';

const params = new URLSearchParams(location.search);
const q = params.get('q') ?? '';
const toon = params.get('toon') !== '0';
const rowWidth = Number(params.get('row') ?? 90);
const pitch = THREE.MathUtils.degToRad(Number(params.get('pitch') ?? 35));
const camYaw = THREE.MathUtils.degToRad(Number(params.get('yaw') ?? 0));
const zoom = Number(params.get('zoom') ?? 1);
const hud = document.getElementById('hud')!;

const list: AssetDef[] = ASSETS.filter((a) => !q || q.split(',').some((p) => (params.get('exact') ? a.id === p : a.id.startsWith(p)) || a.tags.includes(p) || a.pack === p));

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9ec9e8);
scene.add(new THREE.HemisphereLight(0xffffff, 0x556070, 1.6));
const sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
sun.position.set(30, 60, 40);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshLambertMaterial({ color: 0x6c8a5c }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

let gradient: THREE.DataTexture | null = null;
if (toon) { gradient = new THREE.DataTexture(new Uint8Array([90, 170, 255, 255]), 4, 1, THREE.RedFormat); gradient.minFilter = gradient.magFilter = THREE.NearestFilter; gradient.needsUpdate = true; }

const world = new THREE.Group();
scene.add(world);
const port = new ThreeRenderPort({ parent: world, toonGradient: gradient, defs: ASSETS });

function label(text: string, size: number): THREE.Sprite {
  const c = document.createElement('canvas'); c.width = 512; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000a'; g.fillRect(0, 0, 512, 64); g.fillStyle = '#fff'; g.font = '30px monospace'; g.textAlign = 'center'; g.fillText(text, 256, 42);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  s.scale.set(size, size / 8, 1);
  return s;
}

const markerGeo = new THREE.ConeGeometry(0.25, 0.8, 8);
markerGeo.rotateX(Math.PI / 2); // tip points +Z
const markerMat = new THREE.MeshBasicMaterial({ color: 0xff3030 });

await port.preload(list.map((a) => a.id), (f) => { hud.textContent = `loading ${(f * 100).toFixed(0)}%`; });

// shelf packing in the XZ plane
let x = 0, z = 0, rowDepth = 0, maxX = 0;
const items: Array<{ def: AssetDef; w: number; d: number }> = list.map((def) => {
  const b = port.bounds(def.id)!;
  return { def, w: Math.max(b.max.x - b.min.x, 1.5) + 2, d: Math.max(b.max.z - b.min.z, 1.5) + 2.5 };
});
for (const it of items) {
  if (x + it.w > rowWidth) { x = 0; z += rowDepth; rowDepth = 0; }
  const b = port.bounds(it.def.id)!;
  const cx = x + it.w / 2 - (b.min.x + b.max.x) / 2, cz = z + it.d / 2 - (b.min.z + b.max.z) / 2;
  port.spawn(it.def.id, { pos: { x: cx, y: 0, z: cz } });
  const bare = !!params.get('bare');
  const m = new THREE.Mesh(markerGeo, markerMat);
  m.position.set(cx, 0.15, z + it.d / 2 + (b.max.z - b.min.z) / 2 + 0.6);
  if (!bare) scene.add(m);
  const l = label(it.def.id.replace(/^[a-z]+\./, ''), Math.max(it.w * 1.2, 6));
  l.position.set(x + it.w / 2, 0.4, z + it.d - 0.3 + 0.6); if (!bare) scene.add(l);
  x += it.w; maxX = Math.max(maxX, x); rowDepth = Math.max(rowDepth, it.d + 1.2);
}
const depth = z + rowDepth;
const cy = params.get('fit') ? Math.max(...items.map((it) => port.bounds(it.def.id)!.max.y)) / 2 : 2;
const centre = new THREE.Vector3(maxX / 2, cy, params.get('fit') ? items[0].d / 2 : depth / 2);
const span = Math.max(maxX, depth * 1.4, 10) / zoom;

const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.5, 5000);
const dist = (span / 2) / Math.tan(THREE.MathUtils.degToRad(40) / 2) * (innerHeight / innerWidth > 0.6 ? 1 : 0.85);
camera.position.set(centre.x + Math.sin(camYaw) * Math.cos(pitch) * dist, centre.y + Math.sin(pitch) * dist, centre.z + Math.cos(camYaw) * Math.cos(pitch) * dist);
camera.lookAt(centre);
const dirs = new THREE.Group(); scene.add(dirs);
void dirs;

if (params.get('bare')) hud.style.display = 'none';
hud.textContent = `${list.length} assets  q="${q}"  (red cone = +Z front)`;
let last = performance.now();
const loop = (): void => {
  const t = performance.now(); port.update(Math.min((t - last) / 1000, 0.1)); last = t;
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
};
loop();
(window as unknown as { __galleryReady: boolean }).__galleryReady = true;
