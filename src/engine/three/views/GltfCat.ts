import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ClipPlayer, instantiate } from '../Models';
import { makeCardboardBox, type CatPose, type CatVisual } from './CatModel';

/**
 * Tim Tim from a drop-in public/assets/models/tim_tim.glb. Game states map onto the file's animation
 * clips by name (Idle / Walk / Run / Jump / Attack, matched loosely). A model with no clips still turns,
 * bobs and squashes so it never just slides around stiffly.
 */
export class GltfCat implements CatVisual {
  readonly root = new THREE.Group();
  private readonly inner: THREE.Object3D;
  private readonly player: ClipPlayer;
  private readonly box = makeCardboardBox();
  private yaw = 0;
  private bobPhase = 0;
  private land = 0;

  constructor(gltf: GLTF, private readonly seated = false) {
    const inst = instantiate(gltf, 'timTim');
    this.inner = inst.root;
    this.root.add(this.inner, this.box);
    this.player = new ClipPlayer(inst.inner, inst.clips);
    if (seated) this.player.play(['sit', 'idle']);
  }

  update(dt: number, time: number, pose: CatPose, facingYaw: number, speed: number, vy: number, swipe: number, landed: boolean): void {
    if (this.seated) {
      this.player.update(dt);
      return;
    }
    let d = facingYaw - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += d * Math.min(1, dt * 14);
    this.root.rotation.y = this.yaw;

    const boxed = pose === 'box';
    this.box.visible = boxed;
    let animated = false;
    switch (pose) {
      case 'walk': animated = this.player.play(['walk', 'run'], Math.max(0.5, speed / 2.6)); break;
      case 'sprint': animated = this.player.play(['run', 'walk'], Math.max(0.7, speed / 6)); break;
      case 'jump': animated = this.player.play(['jump', 'idle'], 1, true); break;
      case 'swipe': animated = this.player.play(['attack', 'idle'], 1.4, true); break;
      default: animated = this.player.play(boxed && speed > 0.3 ? ['walk', 'idle'] : ['idle']);
    }
    this.player.update(dt);

    // procedural fallback / extra life on top of the clips
    if (landed) this.land = 1;
    this.land = Math.max(0, this.land - dt * 5);
    const moving = speed > 0.3 && !boxed;
    this.bobPhase += dt * speed * 2.2;
    const bob = !animated && moving ? Math.abs(Math.sin(this.bobPhase)) * 0.05 : 0;
    const pitch = pose === 'jump' && !animated ? Math.max(-0.35, Math.min(0.35, -vy * 0.035)) : 0;
    this.inner.position.y = bob;
    this.inner.rotation.x = pitch + (pose === 'swipe' && !animated ? -0.25 * Math.sin(swipe * Math.PI) : 0);
    const squash = 1 - this.land * 0.15;
    this.inner.scale.set(1 + this.land * 0.06, boxed ? 0.6 : squash, 1);
    void time;
  }
}
