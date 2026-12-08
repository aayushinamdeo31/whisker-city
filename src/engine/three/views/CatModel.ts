import * as THREE from 'three';
import { makeCanvas } from '../../../core/util';

/**
 * 3D Tim Tim, built to the reference art (public/assets/extra/model_sheet.jpeg + tim_tim.png):
 * slim tan tabby, long legs, big head and ears, huge yellow-green eyes, white blaze / muzzle / chest / socks,
 * dark stripes (painted by a small fur shader, not geometry), lime collar with a gold bell, tail held up with a dark tip.
 *
 * Colours are sampled from the reference images, not eyeballed. Proportions come from the side profile,
 * normalised to 1.0 = feet to ear tips. Model space: +Z forward, feet on y = 0.
 *
 * This is a hand-built approximation. If public/assets/models/tim_tim.glb exists, the game uses that instead.
 */
export type CatPose = 'idle' | 'walk' | 'sprint' | 'jump' | 'swipe' | 'box';

/** What CatPlayer needs from a visual: the built-in CatModel or a drop-in GLB (GltfCat). */
export interface CatVisual {
  readonly root: THREE.Group;
  update(dt: number, time: number, pose: CatPose, facingYaw: number, speed: number, vy: number, swipe: number, landed: boolean): void;
}

/** Cardboard stealth box shared by both cat visuals. */
export function makeCardboardBox(): THREE.Group {
  const box = new THREE.Group();
  const cb = new THREE.MeshStandardMaterial({ map: cardboardTexture(), roughness: 0.95 });
  const part = (w: number, h: number, d: number, p: [number, number, number], rx = 0): void => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), cb);
    m.position.set(...p);
    m.rotation.x = rx;
    m.castShadow = m.receiveShadow = true;
    box.add(m);
  };
  part(0.95, 0.66, 1.2, [0, 0.33, 0]);
  part(0.95, 0.03, 0.45, [0, 0.72, 0.62], -0.9);
  part(0.95, 0.03, 0.45, [0, 0.68, -0.64], 0.6);
  box.visible = false;
  return box;
}

const C = {
  fur: new THREE.Color('#b8a283'), // sampled #caa176, cooled: the warm sunset light pushes it back toward the reference tan
  furDark: new THREE.Color('#9e714f'),
  stripe: new THREE.Color('#33251a'),
  white: new THREE.Color('#f6f1e6'),
  iris: new THREE.Color('#c7cb61'),
  collar: new THREE.Color('#a4ca33'),
  bell: new THREE.Color('#eabc62'),
  nose: new THREE.Color('#c8765f'),
  earPink: new THREE.Color('#d78a86'),
  tailTip: new THREE.Color('#514134'),
};

/** Optional fur recolour (hex) for NPC citizens; Tim Tim never passes one. */
export interface FurTint {
  fur: number;
  furDark: number;
  stripe: number;
}

interface FurOptions {
  /** Which object-space axis the stripes repeat along. */
  axis: 'x' | 'y' | 'z';
  freq: number;
  /** 0..1 how much of the surface is stripe. */
  amount: number;
  /** Optional white region, written as a GLSL boolean expression of `p` (object-space position). */
  white?: string;
  /** Optional region where stripes are suppressed. */
  noStripe?: string;
}

/** MeshStandardMaterial + a few lines of GLSL that paint tabby stripes and white markings in object space. */
function furMaterial(o: FurOptions, tint?: FurTint): THREE.MeshStandardMaterial {
  const furC = tint ? new THREE.Color(tint.fur) : C.fur;
  const darkC = tint ? new THREE.Color(tint.furDark) : C.furDark;
  const stripeC = tint ? new THREE.Color(tint.stripe) : C.stripe;
  const m = new THREE.MeshStandardMaterial({ color: furC, roughness: 0.82, metalness: 0 });
  // three.js caches programs by onBeforeCompile's *source text*, which is identical for every fur material:
  // without a distinct key they would all silently share the first compiled variant.
  const key = `fur:${o.axis}:${o.freq}:${o.amount}:${o.white ?? ''}:${o.noStripe ?? ''}`;
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uStripe = { value: stripeC };
    shader.uniforms.uWhite = { value: C.white };
    shader.uniforms.uDark = { value: darkC };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;\nuniform vec3 uStripe;\nuniform vec3 uWhite;\nuniform vec3 uDark;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 p = vObj;
        float a = p.${o.axis} * ${o.freq.toFixed(2)} + sin(p.${o.axis === 'y' ? 'x' : 'y'} * 21.0) * 1.1 + sin(p.${o.axis === 'x' ? 'z' : 'x'} * 31.0) * 0.6 + sin(p.${o.axis} * 7.0) * 1.3;
        float s = smoothstep(${(1 - o.amount * 2).toFixed(2)}, ${(1 - o.amount * 2 + 0.25).toFixed(2)}, sin(a));
        bool noS = ${o.noStripe ?? 'false'};
        bool wh = ${o.white ?? 'false'};
        vec3 col = mix(diffuseColor.rgb, uDark, 0.25 * (0.5 + 0.5 * sin(a * 0.5)));
        if (!noS) col = mix(col, uStripe, s * 0.88);
        if (wh) col = uWhite;
        diffuseColor.rgb = col;`,
      );
  };
  return m;
}

const std = (color: THREE.Color, rough = 0.6, metal = 0, emissive?: THREE.Color): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive: emissive ?? 0x000000, emissiveIntensity: emissive ? 0.25 : 0 });

/** The six fur-painted materials (default colours, or a citizen tint). */
function buildFur(tint?: FurTint): Record<string, THREE.Material> {
  return {
    // torso: rings of stripes along the body, white belly + chest
    torso: furMaterial({ axis: 'z', freq: 46, amount: 0.2, white: '(p.y < 0.36) || (p.z > 0.3 && p.y < 0.5 && abs(p.x) < 0.1)', noStripe: 'p.y < 0.4' }, tint),
    // head: forehead "M" stripes on top, white blaze up the middle, white muzzle / chin
    head: furMaterial({ axis: 'x', freq: 62, amount: 0.2, white: '(abs(p.x) < 0.035 + max(0.0, 0.06 - p.y) * 0.9 && p.z > 0.05 && p.y < 0.1) || (p.y < -0.06 && p.z > 0.02)', noStripe: 'p.y < 0.06 || (abs(p.x) < 0.05 && p.z > 0.0)' }, tint),
    cheek: furMaterial({ axis: 'y', freq: 58, amount: 0.18, noStripe: 'p.z > 0.05' }, tint),
    // legs: rings, white socks
    leg: furMaterial({ axis: 'y', freq: 52, amount: 0.2, white: 'p.y < -0.34' }, tint),
    thigh: furMaterial({ axis: 'y', freq: 48, amount: 0.2 }, tint),
    tail: furMaterial({ axis: 'y', freq: 44, amount: 0.24 }, tint),
  };
}

let shared: Record<string, THREE.Material> | null = null;
const tinted = new Map<string, Record<string, THREE.Material>>();
function materials(tint?: FurTint): Record<string, THREE.Material> {
  if (tint) {
    const k = `${tint.fur}:${tint.furDark}:${tint.stripe}`;
    let set = tinted.get(k);
    if (!set) {
      set = { ...materials(), ...buildFur(tint) };
      tinted.set(k, set);
    }
    return set;
  }
  if (shared) return shared;
  shared = {
    ...buildFur(),
    tailTip: std(C.tailTip, 0.85),
    white: std(C.white, 0.85),
    earPink: std(C.earPink, 0.7),
    iris: std(C.iris, 0.25, 0, C.iris),
    pupil: std(new THREE.Color('#151410'), 0.15),
    shine: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    nose: std(C.nose, 0.5),
    line: std(new THREE.Color('#3a2a20'), 0.6),
    collar: std(C.collar, 0.45, 0, C.collar),
    bell: std(C.bell, 0.3, 0.85),
  };
  return shared;
}

interface Leg {
  pivot: THREE.Group;
  front: boolean;
  side: 1 | -1;
}

function cardboardTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(128, 128);
  g.fillStyle = '#c99a62';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(120,80,40,0.25)';
  for (let i = 0; i < 9; i++) g.fillRect(0, i * 14 + 4, 128, 2);
  g.fillStyle = '#b98a52';
  g.fillRect(52, 0, 24, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class CatModel implements CatVisual {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly legs: Leg[] = [];
  private readonly tail: THREE.Group[] = [];
  private readonly earL = new THREE.Group();
  private readonly earR = new THREE.Group();
  private readonly box: THREE.Group;
  private yaw = 0;
  private phase = 0;
  private landSquash = 0;
  private twitchT = 2;
  private readonly seated: boolean;

  /** `seated`: driver pose (no legs, tail tucked), used inside the convertible. `tint`: optional fur recolour (NPC citizens). */
  constructor(seated = false, tint?: FurTint) {
    this.seated = seated;
    const M = materials(tint);
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, p: [number, number, number], s: [number, number, number] = [1, 1, 1], r: [number, number, number] = [0, 0, 0]): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(...p);
      mesh.scale.set(...s);
      mesh.rotation.set(...r);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    /** Fur parts bake their transform into the geometry so the marking rules all use one coordinate space. */
    const bake = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, p: [number, number, number], s: [number, number, number] = [1, 1, 1], r: [number, number, number] = [0, 0, 0]): THREE.Mesh => {
      const g = geo.clone();
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s)));
      return add(parent, g, m, [0, 0, 0]);
    };
    this.root.add(this.body);

    // ---- torso: slim and long (0.91 x 0.37 deep), chest a little fuller than the hips
    bake(this.body, new THREE.CapsuleGeometry(0.165, 0.5, 8, 16), M.torso as THREE.Material, [0, 0.47, -0.02], [1, 1, 1.05], [Math.PI / 2, 0, 0]);
    bake(this.body, new THREE.SphereGeometry(0.185, 16, 12), M.torso as THREE.Material, [0, 0.49, 0.22], [0.98, 1.05, 1]);
    bake(this.body, new THREE.SphereGeometry(0.18, 16, 12), M.torso as THREE.Material, [0, 0.48, -0.27], [1.02, 1.0, 1]);
    // white chest bib (front view: a white stripe from chin to belly)
    add(this.body, new THREE.SphereGeometry(0.12, 12, 10), M.white as THREE.Material, [0, 0.47, 0.37], [0.95, 1.55, 0.55]);

    // ---- collar + gold bell
    add(this.body, new THREE.TorusGeometry(0.125, 0.028, 8, 22), M.collar as THREE.Material, [0, 0.64, 0.4], [1, 1, 1], [Math.PI / 2 - 0.85, 0, 0]);
    add(this.body, new THREE.BoxGeometry(0.06, 0.05, 0.03), M.collar as THREE.Material, [0, 0.57, 0.51], [1, 1, 1], [-0.7, 0, 0]);
    add(this.body, new THREE.SphereGeometry(0.038, 12, 10), M.bell as THREE.Material, [0, 0.53, 0.52]);

    // ---- head (big: ~0.41 wide, centre at 0.8)
    this.head.position.set(0, 0.8, 0.47);
    this.body.add(this.head);
    add(this.head, new THREE.SphereGeometry(0.2, 22, 16), M.head as THREE.Material, [0, 0, 0], [1.08, 0.97, 0.95]);
    for (const sx of [1, -1] as const) bake(this.head, new THREE.SphereGeometry(0.11, 14, 10), M.cheek as THREE.Material, [0.11 * sx, -0.07, 0.04], [1.05, 0.85, 1]);
    // muzzle: two whisker pads + chin
    for (const sx of [1, -1] as const) add(this.head, new THREE.SphereGeometry(0.052, 12, 10), M.white as THREE.Material, [0.036 * sx, -0.075, 0.165], [1.1, 0.9, 0.85]);
    add(this.head, new THREE.SphereGeometry(0.045, 10, 8), M.white as THREE.Material, [0, -0.115, 0.14], [1.2, 0.7, 0.9]);
    add(this.head, new THREE.ConeGeometry(0.026, 0.03, 3), M.nose as THREE.Material, [0, -0.045, 0.205], [1.3, 1, 0.7], [Math.PI, 0, 0]);
    // smile ":3"
    for (const sx of [1, -1] as const) add(this.head, new THREE.TorusGeometry(0.022, 0.005, 4, 10, Math.PI), M.line as THREE.Material, [0.02 * sx, -0.088, 0.208], [1, 1, 1], [0, 0, Math.PI]);
    // huge yellow-green eyes with big pupils and a highlight
    for (const sx of [1, -1] as const) {
      add(this.head, new THREE.SphereGeometry(0.068, 18, 14), M.line as THREE.Material, [0.085 * sx, 0.02, 0.135], [1, 1.04, 0.5]); // dark rim
      add(this.head, new THREE.SphereGeometry(0.062, 18, 14), M.iris as THREE.Material, [0.085 * sx, 0.02, 0.145], [1, 1.04, 0.5]);
      add(this.head, new THREE.SphereGeometry(0.042, 16, 12), M.pupil as THREE.Material, [0.085 * sx, 0.018, 0.162], [1, 1.1, 0.45]);
      add(this.head, new THREE.SphereGeometry(0.014, 8, 6), M.shine as THREE.Material, [0.085 * sx + 0.016, 0.042, 0.181]);
      add(this.head, new THREE.SphereGeometry(0.007, 6, 4), M.shine as THREE.Material, [0.085 * sx - 0.014, 0.0, 0.181]);
      // whiskers
      for (const [dy, rz] of [[-0.075, 0.06], [-0.09, -0.04], [-0.105, -0.14]] as const) {
        add(this.head, new THREE.CylinderGeometry(0.0022, 0.0022, 0.26, 3), M.white as THREE.Material, [0.15 * sx, dy, 0.16], [1, 1, 1], [0, -0.35 * sx, Math.PI / 2 + rz * sx]);
      }
    }
    // big upright ears with pink insides
    for (const [ear, sx] of [[this.earL, 1], [this.earR, -1]] as const) {
      ear.position.set(0.12 * sx, 0.13, -0.015);
      ear.rotation.set(-0.08, 0, -0.32 * sx);
      add(ear, new THREE.ConeGeometry(0.085, 0.2, 4), M.head as THREE.Material, [0, 0.09, 0], [1, 1, 0.55], [0, Math.PI / 4, 0]);
      add(ear, new THREE.ConeGeometry(0.055, 0.14, 4), M.earPink as THREE.Material, [0, 0.075, 0.025], [1, 1, 0.35], [0, Math.PI / 4, 0]);
      this.head.add(ear);
    }

    // ---- legs: long and slim, white socks; hind legs get a thigh
    const legGeo = new THREE.CapsuleGeometry(0.048, 0.32, 4, 10).translate(0, -0.2, 0);
    const pawGeo = new THREE.SphereGeometry(0.06, 12, 8);
    for (const [front, z] of [[true, 0.26], [false, -0.29]] as const) {
      for (const side of [1, -1] as const) {
        const pivot = new THREE.Group();
        pivot.position.set(0.1 * side, 0.42, z);
        if (!front) bake(pivot, new THREE.SphereGeometry(0.1, 12, 10), M.thigh as THREE.Material, [0, -0.02, -0.01], [0.8, 1.2, 1.1]);
        add(pivot, legGeo, M.leg as THREE.Material, [0, 0, 0]);
        add(pivot, pawGeo, M.white as THREE.Material, [0, -0.4, 0.02], [1, 0.62, 1.3]);
        this.root.add(pivot);
        this.legs.push({ pivot, front, side });
      }
    }

    // ---- tail: rises from the rump in a soft S, dark tip
    let parent: THREE.Object3D = this.body;
    const segLen = 0.12;
    const n = 8;
    for (let i = 0; i < n; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, i === 0 ? 0.56 : segLen, i === 0 ? -0.44 : 0);
      const r = 0.045 - i * 0.0025;
      add(seg, new THREE.CapsuleGeometry(r, segLen, 3, 8).translate(0, segLen / 2, 0), (i >= n - 2 ? M.tailTip : M.tail) as THREE.Material, [0, 0, 0]);
      parent.add(seg);
      this.tail.push(seg);
      parent = seg;
    }

    // ---- stealth cardboard box
    this.box = makeCardboardBox();
    this.root.add(this.box);

    // tiny details (eyes, whiskers, nose, smile) are not worth a shadow-map draw each
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.computeBoundingSphere();
      if ((m.geometry.boundingSphere?.radius ?? 1) * Math.max(m.scale.x, m.scale.y, m.scale.z) < 0.08) m.castShadow = false;
    });

    if (seated) {
      for (const l of this.legs) l.pivot.visible = false;
      this.tail.forEach((t) => (t.visible = false));
      this.body.rotation.x = -1.05; // sitting upright behind the wheel
      this.body.position.set(0, -0.12, 0.25);
      this.head.rotation.x = 1.0; // keep looking ahead over the dashboard
    }
  }

  /**
   * @param facingYaw where the cat looks (radians; forward = (sin, cos))
   * @param swipe 0..1 progress of the claw swipe
   */
  update(dt: number, time: number, pose: CatPose, facingYaw: number, speed: number, vy: number, swipe: number, landed: boolean): void {
    let d = facingYaw - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += d * Math.min(1, dt * 14);
    this.root.rotation.y = this.yaw;

    const boxed = pose === 'box';
    this.box.visible = boxed;
    if (landed) this.landSquash = 1;
    this.landSquash = Math.max(0, this.landSquash - dt * 5);

    const gallop = pose === 'sprint';
    this.phase += dt * (gallop ? 2.4 : 1.8) * Math.max(0.25, speed / (gallop ? 5 : 2.4));
    const s = Math.sin(this.phase * Math.PI * 2);
    const c = Math.cos(this.phase * Math.PI * 2);
    const moving = (pose === 'walk' || gallop || boxed) && speed > 0.3;

    for (const leg of this.legs) {
      let a = 0;
      if (pose === 'jump') a = leg.front ? -0.85 + Math.max(-0.4, Math.min(0.4, vy * 0.05)) : 0.75;
      else if (gallop && moving) a = (leg.front ? s : -s) * 0.9 + (leg.side > 0 ? 0.08 : -0.08);
      else if (moving) a = s * 0.5 * (leg.front ? 1 : -1) * leg.side; // diagonal pairs, the "cheerful stride"
      if (pose === 'swipe' && leg.front && leg.side < 0) a = -2.3 * Math.sin(Math.min(1, swipe) * Math.PI);
      leg.pivot.rotation.x += (a - leg.pivot.rotation.x) * Math.min(1, dt * 20);
      leg.pivot.visible = !boxed;
    }

    if (this.seated) return; // the driver pose is fixed
    let bob = 0;
    let pitch = 0;
    if (gallop && moving) {
      bob = Math.abs(c) * 0.07;
      pitch = s * 0.12;
    } else if (moving) bob = Math.abs(s) * 0.02;
    else if (pose === 'jump') pitch = Math.max(-0.35, Math.min(0.35, -vy * 0.035));
    const breathe = pose === 'idle' ? Math.sin(time * 2.4) * 0.01 : 0;
    this.body.position.y = bob - this.landSquash * 0.05;
    this.body.rotation.x = pitch;
    this.body.scale.set(1 + this.landSquash * 0.07, 1 - this.landSquash * 0.16 + breathe, 1 + this.landSquash * 0.04);
    if (boxed) {
      this.body.position.y = -0.2; // only ears and eyes peek out of the box
      this.body.rotation.x = 0;
      this.body.scale.set(1, 0.85, 0.9);
    }

    this.head.rotation.x = moving ? Math.sin(this.phase * Math.PI * 4) * 0.04 : Math.sin(time * 0.9) * 0.04;
    this.head.rotation.y = pose === 'idle' ? Math.sin(time * 0.6) * 0.3 : 0;
    this.head.rotation.z = pose === 'swipe' ? -0.2 * Math.sin(Math.min(1, swipe) * Math.PI) : 0;

    this.twitchT -= dt;
    const twitch = this.twitchT < 0.15 ? Math.sin((this.twitchT / 0.15) * Math.PI) * 0.35 : 0;
    if (this.twitchT <= 0) this.twitchT = 2 + Math.random() * 3;
    this.earL.rotation.z = -0.32 - twitch;

    // tail: "tail up!" with a soft S and a lazy sway; streams back in a jump
    this.tail.forEach((seg, i) => {
      const sway = Math.sin(time * (moving ? 5.5 : 1.5) - i * 0.55) * (moving ? 0.1 : 0.16);
      if (i === 0) seg.rotation.x = gallop ? -1.25 : pose === 'jump' ? -1.5 : boxed ? -0.1 : -0.35;
      else seg.rotation.x = i < 4 ? -0.05 : 0.2 + (i - 4) * 0.07; // straight up, then curl forward at the tip
      seg.rotation.z = sway * (i === 0 ? 0.4 : 1);
    });
  }
}
