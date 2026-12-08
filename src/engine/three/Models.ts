import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MODEL_SIZE, MODEL_YAW, type ModelKey } from '../../assets/modelManifest';

export interface ModelInstance {
  /** Wrapper you can position/rotate freely; the model inside is centred with its feet/base at y = 0. */
  root: THREE.Group;
  /** The cloned glTF scene inside the wrapper (animate this with an AnimationMixer). */
  inner: THREE.Object3D;
  clips: THREE.AnimationClip[];
}

/**
 * Clone (skeleton-aware, so the same rigged model can appear many times), rotate by its yaw fix-up,
 * scale to the target size, centre on X/Z and stand it on y = 0.
 */
export function instantiate(gltf: GLTF, key: ModelKey): ModelInstance {
  const inner = SkeletonUtils.clone(gltf.scene);
  inner.rotation.y = MODEL_YAW[key] ?? 0;
  const root = new THREE.Group();
  root.add(inner);
  root.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  const t = MODEL_SIZE[key];
  const s = t.height ? t.height / (size.y || 1) : t.length ? t.length / (size.z || 1) : t.width ? t.width / (size.x || 1) : 1;
  inner.scale.multiplyScalar(s);
  root.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(inner);
  const c = box.getCenter(new THREE.Vector3());
  inner.position.x -= c.x;
  inner.position.z -= c.z;
  inner.position.y -= box.min.y;
  inner.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = !(m as unknown as THREE.SkinnedMesh).isSkinnedMesh; // skinned bounds lag behind animation
    }
  });
  return { root, inner, clips: gltf.animations };
}

const KEYWORDS: Record<string, string[]> = {
  idle: ['idle', 'stand', 'breath', 'rest'],
  walk: ['walk'],
  run: ['run', 'gallop', 'sprint', 'trot'],
  jump: ['jump', 'leap', 'pounce'],
  attack: ['attack', 'swipe', 'claw', 'hit', 'punch', 'strike'],
  sit: ['sit', 'drive', 'seat'],
};

/** Loose name match: "Armature|Walk_Cycle" counts as walk. */
export function findClip(clips: THREE.AnimationClip[], what: keyof typeof KEYWORDS): THREE.AnimationClip | null {
  const words = KEYWORDS[what] ?? [what];
  return clips.find((c) => words.some((w) => c.name.toLowerCase().includes(w))) ?? null;
}

/** Wheels are found by node name (wheel / tire / tyre), so the game can spin and steer them. */
export function findWheels(root: THREE.Object3D): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (/wheel|tire|tyre/i.test(o.name) && !out.some((w) => isAncestor(w, o))) out.push(o);
  });
  // front wheels first (largest local z)
  return out.sort((a, b) => b.getWorldPosition(new THREE.Vector3()).z - a.getWorldPosition(new THREE.Vector3()).z);
}

function isAncestor(a: THREE.Object3D, b: THREE.Object3D): boolean {
  for (let p = b.parent; p; p = p.parent) if (p === a) return true;
  return false;
}

/**
 * Plays a rigged character's clips by game state with short crossfades.
 */
export class ClipPlayer {
  readonly mixer: THREE.AnimationMixer;
  private current: THREE.AnimationAction | null = null;
  private currentKey = '';
  private readonly cache = new Map<string, THREE.AnimationAction | null>();

  constructor(
    target: THREE.Object3D,
    private readonly clips: THREE.AnimationClip[],
  ) {
    this.mixer = new THREE.AnimationMixer(target);
  }

  get hasClips(): boolean {
    return this.clips.length > 0;
  }

  /** Switch to the first available of the wanted clips. Returns false if none exist. */
  play(wanted: (keyof typeof KEYWORDS)[], timeScale = 1, once = false): boolean {
    for (const w of wanted) {
      if (!this.cache.has(w)) {
        const clip = findClip(this.clips, w);
        this.cache.set(w, clip ? this.mixer.clipAction(clip) : null);
      }
      const action = this.cache.get(w);
      if (!action) continue;
      action.timeScale = timeScale;
      if (this.currentKey !== w) {
        action.reset();
        action.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
        action.clampWhenFinished = once;
        action.play();
        if (this.current) action.crossFadeFrom(this.current, 0.18, false);
        this.current = action;
        this.currentKey = w;
      }
      return true;
    }
    return false;
  }

  update(dt: number): void {
    this.mixer.update(dt);
  }
}
