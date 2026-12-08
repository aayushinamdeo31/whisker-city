/**
 * Dev-only Babylon asset gallery (served at /asset-gallery.html). Lays out manifest assets (rounds 1 + 2) on a labelled
 * grid. Query: ?q=<id prefix|tag|pack,...>&row=&zoom=&yaw=&pitch=&exact=1. Sets `window.__galleryReady` when drawn.
 */
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { CylinderBuilder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { GroundBuilder } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { PlaneBuilder } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { ASSETS_ALL, type AssetDef } from '../../../data/assets';
import { TIMTIM_ROW_R2 } from '../../../data/assets.r2.gen';
import { BabylonRenderPort } from '../BabylonRenderPort';

const params = new URLSearchParams(location.search);
const q = params.get('q') ?? '';
const rowWidth = Number(params.get('row') ?? 90);
const pitch = (Number(params.get('pitch') ?? 35) * Math.PI) / 180;
const camYaw = (Number(params.get('yaw') ?? 0) * Math.PI) / 180;
const zoom = Number(params.get('zoom') ?? 1);
const exact = params.get('exact') === '1';
const hud = document.getElementById('hud') as HTMLElement;

const defs: readonly AssetDef[] = TIMTIM_ROW_R2 && !ASSETS_ALL.some((a) => a.id === TIMTIM_ROW_R2?.id) ? [...ASSETS_ALL, TIMTIM_ROW_R2] : ASSETS_ALL;
const list = defs.filter((a) => !q || q.split(',').some((p) => (exact ? a.id === p : a.id.startsWith(p)) || a.tags.includes(p) || a.pack === p));

const canvas = document.createElement('canvas');
canvas.width = innerWidth;
canvas.height = innerHeight;
document.body.appendChild(canvas);
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true }, false);
const scene = new Scene(engine);
scene.useRightHandedSystem = true;
scene.clearColor = new Color4(0.62, 0.79, 0.91, 1);
const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
hemi.intensity = 1.1;
hemi.groundColor = new Color3(0.33, 0.38, 0.44);
const sun = new DirectionalLight('sun', new Vector3(-0.4, -1, -0.6), scene);
sun.intensity = 1.6;
const ground = GroundBuilder.CreateGround('ground', { width: 2000, height: 2000 }, scene);
const gm = new StandardMaterial('gm', scene);
gm.diffuseColor = new Color3(0.42, 0.54, 0.36);
gm.specularColor = Color3.Black();
ground.material = gm;

const port = new BabylonRenderPort({ scene, defs });

function label(text: string, size: number): Mesh {
  const tex = new DynamicTexture('lbl', { width: 512, height: 64 }, scene, false);
  tex.hasAlpha = true;
  const g = tex.getContext() as CanvasRenderingContext2D;
  g.fillStyle = 'rgba(0,0,0,0.65)';
  g.fillRect(0, 0, 512, 64);
  g.fillStyle = '#fff';
  g.font = '30px monospace';
  g.textAlign = 'center';
  g.fillText(text, 256, 42);
  tex.update();
  const m = new StandardMaterial('lblm', scene);
  m.diffuseTexture = tex;
  m.emissiveColor = Color3.White();
  m.disableLighting = true;
  const p = PlaneBuilder.CreatePlane('lbl', { width: size, height: size / 8 }, scene);
  p.material = m;
  p.rotation.x = -Math.PI / 2 + 0.6; // lies on the ground, tilted toward the camera
  return p;
}

const markerMat = new StandardMaterial('marker', scene);
markerMat.emissiveColor = new Color3(1, 0.19, 0.19);
markerMat.disableLighting = true;

await port.preload(list.map((a) => a.id), (f) => { hud.textContent = `loading ${(f * 100).toFixed(0)}%`; });

// shelf packing in the XZ plane
let x = 0, z = 0, rowDepth = 0, maxX = 0;
const items = list.map((def) => {
  const b = port.bounds(def.id);
  const w = b ? b.max.x - b.min.x : 0;
  const d = b ? b.max.z - b.min.z : 0;
  return { def, b, w: Math.max(w, 1.5) + 2, d: Math.max(d, 1.5) + 2.5 };
});
for (const it of items) {
  if (x + it.w > rowWidth) { x = 0; z += rowDepth; rowDepth = 0; }
  const b = it.b ?? { min: { x: -0.5, y: 0, z: -0.5 }, max: { x: 0.5, y: 1, z: 0.5 } };
  const cx = x + it.w / 2 - (b.min.x + b.max.x) / 2;
  const cz = z + it.d / 2 - (b.min.z + b.max.z) / 2;
  port.spawn(it.def.id, { pos: { x: cx, y: 0, z: cz } });
  const cone = CylinderBuilder.CreateCylinder('front', { diameterTop: 0, diameterBottom: 0.5, height: 0.8, tessellation: 8 }, scene);
  cone.material = markerMat;
  cone.rotation.x = Math.PI / 2; // tip points +Z
  cone.position.set(cx, 0.15, z + it.d / 2 + (b.max.z - b.min.z) / 2 + 0.6);
  const l = label(it.def.id.replace(/^[a-z]+\./, ''), Math.max(it.w * 1.2, 6));
  l.position.set(x + it.w / 2, 0.4, z + it.d - 0.3 + 0.6);
  x += it.w; maxX = Math.max(maxX, x); rowDepth = Math.max(rowDepth, it.d + 1.2);
}
const depth = z + rowDepth;
const centre = new Vector3(maxX / 2, 2, depth / 2);
const span = Math.max(maxX, depth * 1.4, 10) / zoom;
const fov = (40 * Math.PI) / 180;
const dist = (span / 2) / Math.tan(fov / 2) * (innerHeight / innerWidth > 0.6 ? 1 : 0.85);
const cam = new UniversalCamera('cam', new Vector3(
  centre.x + Math.sin(camYaw) * Math.cos(pitch) * dist,
  centre.y + Math.sin(pitch) * dist,
  centre.z + Math.cos(camYaw) * Math.cos(pitch) * dist,
), scene);
cam.fov = fov;
cam.minZ = 0.5;
cam.maxZ = 5000;
cam.setTarget(centre);
scene.activeCamera = cam;

hud.textContent = `${list.length} assets  q="${q}"  (red cone = +Z front)`;
let last = performance.now();
engine.runRenderLoop(() => {
  const t = performance.now();
  port.update(Math.min((t - last) / 1000, 0.1));
  last = t;
  scene.render();
});
window.addEventListener('resize', () => engine.resize());
(window as unknown as { __galleryReady: boolean }).__galleryReady = true;
