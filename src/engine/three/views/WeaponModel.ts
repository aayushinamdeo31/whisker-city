import * as THREE from 'three';

/** Mesh ids that exist (claws have none: the paws are the weapon). */
const BUILDERS: Record<string, () => THREE.Group> = {
  pistol: () => {
    const g = new THREE.Group();
    g.add(part(0.05, 0.08, 0.26, 0x55606e, [0, 0, 0.13]));
    g.add(part(0.045, 0.12, 0.06, 0x3a2f2a, [0, -0.08, 0.04], 0.2));
    g.add(part(0.03, 0.03, 0.05, 0xffc040, [0, 0.05, 0.26]));
    return g;
  },
  smg: () => {
    const g = new THREE.Group();
    g.add(part(0.07, 0.1, 0.4, 0x3d4350, [0, 0, 0.2]));
    g.add(part(0.05, 0.18, 0.07, 0x2a2a2e, [0, -0.13, 0.15]));
    g.add(part(0.045, 0.12, 0.06, 0x3a2f2a, [0, -0.09, 0.02], 0.2));
    g.add(part(0.035, 0.035, 0.12, 0x8a8f99, [0, 0.02, 0.46]));
    return g;
  },
  shotgun: () => {
    const g = new THREE.Group();
    g.add(part(0.05, 0.05, 0.62, 0x6c7078, [0.02, 0.02, 0.31]));
    g.add(part(0.05, 0.05, 0.62, 0x6c7078, [-0.02, 0.02, 0.31]));
    g.add(part(0.08, 0.09, 0.28, 0x8a5a34, [0, -0.01, -0.1]));
    g.add(part(0.07, 0.06, 0.2, 0x8a5a34, [0, -0.03, 0.34]));
    return g;
  },
  bomb: () => {
    const g = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), new THREE.MeshStandardMaterial({ color: 0x4cc46a, roughness: 0.6 }));
    g.add(ball);
    g.add(part(0.02, 0.07, 0.02, 0xffb830, [0, 0.12, 0]));
    return g;
  },
};

function part(w: number, h: number, d: number, color: number, p: [number, number, number], rx = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.2 }));
  m.position.set(...p);
  m.rotation.x = rx;
  return m;
}

const BONE_HINT = /(paw|hand|wrist).*(r\b|right)|(r\b|right).*(paw|hand|wrist)|front.*r/i;

/** Weapons were modelled for a ~0.7 m cat; held in the paw they are scaled to this fraction (WP9). */
export const HELD_SCALE = 0.35;

/** Where the weapon is mounted: a skinned bone, or (procedural cat) the right fore-leg pivot. */
export interface PawMount {
  node: THREE.Object3D;
  /** True when `node` is a leg pivot that swings with the gait (the holder counter-rotates to stay level). */
  swings: boolean;
}

/**
 * Find Tim Tim's right fore-paw by traversal. glTF rigs: a Bone whose name says right paw/hand/wrist.
 * Procedural CatModel: a direct child Group of the root hanging at the front-right (right of a cat facing +Z is -X,
 * front = +Z) with leg + paw children. Returns null if neither exists.
 */
export function findRightPaw(root: THREE.Object3D): PawMount | null {
  let bone: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (!bone && (o as THREE.Bone).isBone && BONE_HINT.test(o.name)) bone = o;
  });
  if (bone) return { node: bone, swings: false };
  for (const c of root.children) {
    if (c.type === 'Group' && c.children.length >= 2 && c.position.x < -0.05 && c.position.z > 0.1 && c.position.y > 0.2) return { node: c, swings: true };
  }
  return null;
}

/**
 * Procedural low-poly weapons held by Tim Tim: mounted in the right fore-paw (scale 0.35 of the old shoulder
 * mount) and kept pointing forward while the leg swings. Only the selected weapon is visible; claws show nothing.
 */
export class WeaponModel {
  readonly holder = new THREE.Group();
  private readonly meshes = new Map<string, THREE.Group>();
  private shown = '';
  private readonly mount: PawMount | null;

  /** @param root the cat visual's root (CatPlayer.model.root). */
  constructor(root: THREE.Object3D) {
    this.mount = findRightPaw(root);
    const box = new THREE.Box3().setFromObject(root);
    const h = Math.max(0.3, box.max.y - box.min.y);
    // weapons are sized for a ~0.7 m tall cat
    const k = h / 0.7;
    this.holder.scale.setScalar(HELD_SCALE * k);
    if (this.mount) {
      this.mount.node.add(this.holder);
      // leg pivot: the paw sphere sits at y -0.4; skinned bone: origin is the paw
      if (this.mount.swings) this.holder.position.set(0, -0.4, 0.06);
    } else {
      root.add(this.holder);
      this.holder.position.set(-0.17 * k, 0.3 * k, 0.2 * k);
    }
    this.holder.visible = false;
  }

  /** Show the mesh for `id` (or nothing for claws / null). */
  show(id: string | null, visible: boolean): void {
    const want = id && BUILDERS[id] ? id : '';
    if (want !== this.shown) {
      for (const m of this.meshes.values()) m.visible = false;
      if (want) {
        let m = this.meshes.get(want);
        if (!m) {
          m = (BUILDERS[want] as () => THREE.Group)();
          this.holder.add(m);
          this.meshes.set(want, m);
        }
        m.visible = true;
      }
      this.shown = want;
    }
    this.holder.visible = visible && want !== '';
    // keep the barrel pointing straight ahead while the fore-leg swings with the gait
    if (this.mount?.swings) this.holder.rotation.x = -this.mount.node.rotation.x;
  }

  /** World-space muzzle position (tip of the current mesh). */
  muzzle(out: THREE.Vector3): THREE.Vector3 {
    out.set(0, 0.02, 0.4);
    return this.holder.localToWorld(out);
  }

  dispose(): void {
    this.holder.removeFromParent();
  }
}
