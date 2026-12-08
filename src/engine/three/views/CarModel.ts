import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { findWheels, instantiate } from '../Models';
import { GROUND_Y, WHEEL_POS, WHEEL_RADIUS } from '../../../entities/carSpec';
import { CatModel } from './CatModel';
import { GltfCat } from './GltfCat';

/**
 * Procedural low-poly cars. Parts are merged per material, so a whole car costs ~6 draw calls
 * plus its wheels. Car space: +Z forward, +X = driver's (left) side, ground at y = GROUND_Y.
 */
export { GROUND_Y, WHEEL_RADIUS, WHEEL_POS };

type Part = { geo: THREE.BufferGeometry; pos: [number, number, number]; rot?: [number, number, number]; scale?: [number, number, number] };

function merge(parts: Part[]): THREE.BufferGeometry {
  const geos = parts.map((p) => {
    const g = (p.geo.index ? p.geo.toNonIndexed() : p.geo.clone()) as THREE.BufferGeometry;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...p.pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rot ?? [0, 0, 0]))),
      new THREE.Vector3(...(p.scale ?? [1, 1, 1])),
    );
    g.applyMatrix4(m);
    return g;
  });
  const out = mergeGeometries(geos, false);
  if (!out) throw new Error('car geometry merge failed');
  out.computeBoundingSphere();
  return out;
}

const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
const rbox = (w: number, h: number, d: number, r = 0.12): THREE.BufferGeometry => new RoundedBoxGeometry(w, h, d, 3, r);

interface CarGeometry {
  paint: THREE.BufferGeometry;
  accent: THREE.BufferGeometry;
  chrome: THREE.BufferGeometry;
  dark: THREE.BufferGeometry;
  cream: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  lights: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
}

let convertible: CarGeometry | null = null;
let cruiser: CarGeometry | null = null;

function commonParts(): Omit<CarGeometry, 'paint' | 'accent' | 'glass' | 'cream'> {
  const cyl = (r: number, l: number): THREE.BufferGeometry => new THREE.CylinderGeometry(r, r, l, 14);
  return {
    chrome: merge([
      { geo: rbox(1.86, 0.16, 0.2, 0.06), pos: [0, -0.36, 1.86] },
      { geo: rbox(1.86, 0.16, 0.2, 0.06), pos: [0, -0.36, -1.86] },
      { geo: box(0.06, 0.06, 0.9), pos: [0.92, -0.05, 0.1] },
      { geo: box(0.06, 0.06, 0.9), pos: [-0.92, -0.05, 0.1] },
    ]),
    dark: merge([
      { geo: box(0.85, 0.2, 0.06), pos: [0, -0.2, 1.83] }, // grille
      { geo: box(1.5, 0.06, 1.5), pos: [0, 0.1, -0.35] }, // cabin floor
      { geo: cyl(0.16, 0.05), pos: [0.4, 0.42, 0.18], rot: [-1.0, 0, 0] }, // steering wheel
    ]),
    lights: merge([
      { geo: cyl(0.14, 0.1), pos: [0.6, -0.08, 1.83], rot: [Math.PI / 2, 0, 0] },
      { geo: cyl(0.14, 0.1), pos: [-0.6, -0.08, 1.83], rot: [Math.PI / 2, 0, 0] },
    ]),
    tail: merge([
      { geo: box(0.32, 0.12, 0.06), pos: [0.62, -0.08, -1.84] },
      { geo: box(0.32, 0.12, 0.06), pos: [-0.62, -0.08, -1.84] },
    ]),
  };
}

function convertibleGeometry(): CarGeometry {
  if (convertible) return convertible;
  convertible = {
    ...commonParts(),
    paint: merge([
      { geo: rbox(1.8, 0.56, 3.65, 0.2), pos: [0, -0.2, 0] }, // tub
      { geo: rbox(1.55, 0.2, 1.25, 0.1), pos: [0, 0.12, 1.15] }, // hood bulge
      { geo: rbox(1.62, 0.22, 0.95, 0.1), pos: [0, 0.12, -1.3] }, // rear deck
      { geo: rbox(0.36, 0.42, 0.95, 0.14), pos: [0.82, -0.28, 1.3] }, // front fenders
      { geo: rbox(0.36, 0.42, 0.95, 0.14), pos: [-0.82, -0.28, 1.3] },
      { geo: rbox(0.36, 0.42, 0.95, 0.14), pos: [0.82, -0.28, -1.3] },
      { geo: rbox(0.36, 0.42, 0.95, 0.14), pos: [-0.82, -0.28, -1.3] },
    ]),
    accent: merge([{ geo: box(1.82, 0.05, 3.2), pos: [0, -0.02, 0] }]), // white side stripe
    cream: merge([
      { geo: rbox(0.56, 0.55, 0.16, 0.06), pos: [0.4, 0.38, -0.72], rot: [-0.18, 0, 0] },
      { geo: rbox(0.56, 0.55, 0.16, 0.06), pos: [-0.4, 0.38, -0.72], rot: [-0.18, 0, 0] },
      { geo: rbox(0.56, 0.14, 0.52, 0.05), pos: [0.4, 0.17, -0.46] },
      { geo: rbox(0.56, 0.14, 0.52, 0.05), pos: [-0.4, 0.17, -0.46] },
    ]),
    glass: merge([{ geo: box(1.5, 0.48, 0.04), pos: [0, 0.42, 0.5], rot: [-0.5, 0, 0] }]),
  };
  return convertible;
}

function cruiserGeometry(): CarGeometry {
  if (cruiser) return cruiser;
  cruiser = {
    ...commonParts(),
    paint: merge([
      { geo: rbox(1.82, 0.58, 3.7, 0.18), pos: [0, -0.2, 0] },
      { geo: rbox(1.5, 0.5, 1.7, 0.14), pos: [0, 0.32, -0.2] }, // cabin roof block
    ]),
    accent: merge([
      { geo: box(1.84, 0.34, 1.6), pos: [0, -0.24, -0.1] }, // white doors band
      { geo: box(0.7, 0.12, 0.3), pos: [0, 0.63, -0.2] }, // light bar base
    ]),
    cream: merge([{ geo: box(0.01, 0.01, 0.01), pos: [0, 0, 0] }]),
    glass: merge([
      { geo: box(1.42, 0.38, 0.04), pos: [0, 0.34, 0.67], rot: [-0.45, 0, 0] },
      { geo: box(1.52, 0.3, 1.2), pos: [0, 0.34, -0.25] },
    ]),
  };
  return cruiser;
}

const matCache = new Map<string, THREE.Material>();
function mat(key: string, make: () => THREE.Material): THREE.Material {
  let m = matCache.get(key);
  if (!m) {
    m = make();
    matCache.set(key, m);
  }
  return m;
}

export interface CarVisual {
  root: THREE.Group;
  /** `rest`: wheel centre at suspension rest (car space). Null for drop-in models: their wheels only spin and steer. */
  wheels: { mount: THREE.Group; spin: THREE.Group; rest: THREE.Vector3 | null }[];
  driver: THREE.Group | null;
  /** police only: the two light-bar lamps (emissive) */
  lamps: THREE.Mesh[];
}


let wheelGeo: { tire: THREE.BufferGeometry; hub: THREE.BufferGeometry } | null = null;

/** Optional drop-in models: the car body and (for the convertible) the driver. */
export interface CarModels {
  car?: GLTF;
  driver?: GLTF;
  /** Optional body paint (hex) for the convertible; default is the showroom red. */
  paint?: number;
}

export function buildCar(kind: 'convertible' | 'cruiser', models: CarModels = {}): CarVisual {
  if (models.car) return buildFromGltf(kind, models);
  const g = kind === 'convertible' ? convertibleGeometry() : cruiserGeometry();
  const root = new THREE.Group();
  const paintColor = models.paint ?? (kind === 'convertible' ? 0xe8283c : 0x1d1f2a);
  const parts: [THREE.BufferGeometry, THREE.Material][] = [
    [g.paint, mat(`paint-${kind}-${paintColor}`, () => new THREE.MeshStandardMaterial({ color: paintColor, roughness: 0.32, metalness: 0.25 }))],
    [g.accent, mat('accent', () => new THREE.MeshStandardMaterial({ color: 0xf7f4ee, roughness: 0.4 }))],
    [g.chrome, mat('chrome', () => new THREE.MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.22, metalness: 0.9 }))],
    [g.dark, mat('dark', () => new THREE.MeshStandardMaterial({ color: 0x24242c, roughness: 0.8 }))],
    [g.cream, mat('cream', () => new THREE.MeshStandardMaterial({ color: 0xf4e3c3, roughness: 0.7 }))],
    [g.glass, mat('glass', () => new THREE.MeshStandardMaterial({ color: 0xbfe8ff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.4 }))],
    [g.lights, mat('lights', () => new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xfff1b0, emissiveIntensity: 1.2 }))],
    [g.tail, mat('tail', () => new THREE.MeshStandardMaterial({ color: 0xff3048, emissive: 0xff2040, emissiveIntensity: 0.8 }))],
  ];
  for (const [geo, m] of parts) {
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = m !== matCache.get('glass');
    mesh.receiveShadow = true;
    root.add(mesh);
  }

  wheelGeo ??= {
    tire: new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.32, 18).rotateZ(Math.PI / 2),
    hub: new THREE.CylinderGeometry(0.22, 0.22, 0.34, 10).rotateZ(Math.PI / 2),
  };
  const tireMat = mat('tire', () => new THREE.MeshStandardMaterial({ color: 0x1b1b20, roughness: 0.9 }));
  const hubMat = mat('chrome', () => new THREE.MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.22, metalness: 0.9 }));
  const wheels = WHEEL_POS.map((p) => {
    const mount = new THREE.Group();
    mount.position.set(...p);
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(wheelGeo!.tire, tireMat);
    tire.castShadow = true;
    const hub = new THREE.Mesh(wheelGeo!.hub, hubMat);
    // a notch on the hub makes the rotation readable
    const notch = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.3), tireMat);
    spin.add(tire, hub, notch);
    mount.add(spin);
    root.add(mount);
    return { mount, spin, rest: new THREE.Vector3(p[0], p[1] - 0.35, p[2]) };
  });

  const lamps: THREE.Mesh[] = [];
  if (kind === 'cruiser') {
    const lampGeo = new THREE.BoxGeometry(0.3, 0.16, 0.26);
    [0xff2244, 0x2266ff].forEach((c, i) => {
      const m = new THREE.Mesh(lampGeo, new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.2 }));
      m.position.set(i === 0 ? 0.18 : -0.18, 0.76, -0.2);
      root.add(m);
      lamps.push(m);
    });
  }

  return { root, wheels, driver: kind === 'convertible' ? buildTimTim(models.driver) : null, lamps };
}

/** Car from a drop-in .glb: normalised to car length, ground at GROUND_Y, wheels found by node name. */
function buildFromGltf(kind: 'convertible' | 'cruiser', models: CarModels): CarVisual {
  const inst = instantiate(models.car as GLTF, kind === 'convertible' ? 'carRed' : 'carPolice');
  const root = new THREE.Group();
  inst.root.position.y = GROUND_Y;
  root.add(inst.root);
  if (models.paint !== undefined) repaint(inst.inner, models.paint);
  root.updateMatrixWorld(true);
  // wrap each wheel node in mount (steer) + spin groups so its own authored rotation is preserved
  const wheels = findWheels(inst.inner)
    .slice(0, 4)
    .map((node) => {
      const parent = node.parent as THREE.Object3D;
      const mount = new THREE.Group();
      mount.position.copy(node.position);
      mount.rotation.order = 'YXZ';
      const spin = new THREE.Group();
      parent.add(mount);
      mount.add(spin);
      spin.add(node);
      node.position.set(0, 0, 0);
      return { mount, spin, rest: null };
    });
  return { root, wheels, driver: kind === 'convertible' ? buildTimTim(models.driver) : null, lamps: [] };
}

/** Recolour the dominant-red body materials of a drop-in car (materials are cloned, never shared). */
function repaint(root: THREE.Object3D, hex: number): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const swap = (mt: THREE.Material): THREE.Material => {
      const c = (mt as THREE.MeshStandardMaterial).color;
      if (!c || !(c.r > c.g * 1.6 && c.r > c.b * 1.6)) return mt;
      const n = mt.clone() as THREE.MeshStandardMaterial;
      n.color.setHex(hex);
      return n;
    };
    m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
  });
}

/** Tim Tim at the wheel: the same model as on foot, in its seated pose. */
function buildTimTim(gltf?: GLTF): THREE.Group {
  const cat = gltf ? new GltfCat(gltf, true) : new CatModel(true);
  cat.update(0.016, 0, 'idle', 0, 0, 0, 0, false);
  const g = new THREE.Group();
  g.add(cat.root);
  g.userData.cat = cat; // so the car can keep its idle clip playing
  g.scale.setScalar(0.85);
  g.position.set(0.4, 0.05, -0.38);
  return g;
}
