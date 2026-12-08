import * as THREE from 'three';
import type { CopView, CopViewState } from '../../ports/ViewPort';
import { ClipPlayer, instantiate } from '../Models';
import type { ThreeAssets } from '../ThreeAssets';
import { BlobShadow } from './BlobShadow';

const FOOT_HEIGHT = 2.15;

/** Drop-in bulldog_cop.glb: yaw smoothing + clip selection by state. */
class GlbCop implements CopView {
  private yaw = 0;
  private readonly root: THREE.Group;
  private readonly player: ClipPlayer;

  constructor(private readonly scene: THREE.Scene, assets: ThreeAssets) {
    const inst = instantiate(assets.models.bulldogCop as NonNullable<ThreeAssets['models']['bulldogCop']>, 'bulldogCop');
    this.root = inst.root;
    scene.add(inst.root);
    this.player = new ClipPlayer(inst.inner, inst.clips);
  }

  update(s: CopViewState, dt: number): void {
    const want = Math.atan2(s.facingX, s.facingZ);
    let d = want - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += d * Math.min(1, dt * 10);
    this.root.position.set(s.x, s.groundY + (s.ko ? 0.3 : 0), s.z);
    this.root.rotation.set(0, this.yaw, s.ko ? Math.PI / 2 : 0);
    const moved = s.moved || s.chasing;
    if (s.ko || s.stunned) this.player.play(['idle']);
    else if (s.chasing && moved) this.player.play(['run', 'walk']);
    else if (moved && !s.searching) this.player.play(['walk', 'idle']);
    else this.player.play(['idle']);
    this.player.update(dt);
  }

  dispose(): void {
    this.scene.remove(this.root);
  }
}

/** Billboard sprite fallback with a blob shadow. */
class SpriteCop implements CopView {
  private readonly sprite: THREE.Sprite;
  private readonly shadow: BlobShadow;
  private readonly aspect: number;

  constructor(private readonly scene: THREE.Scene, assets: ThreeAssets) {
    const mat = new THREE.SpriteMaterial({ map: assets.tex.copBulldog, alphaTest: 0.4, color: 0xfff0e6 });
    this.aspect = assets.aspect.copBulldog;
    this.sprite = new THREE.Sprite(mat);
    this.sprite.center.set(0.5, 0);
    this.sprite.scale.set(FOOT_HEIGHT * this.aspect, FOOT_HEIGHT, 1);
    scene.add(this.sprite);
    this.shadow = new BlobShadow(scene, 1.5);
  }

  update(s: CopViewState): void {
    const moving = s.walkPhase > 0 && !s.stunned;
    const bob = moving ? Math.abs(Math.sin(s.walkPhase * Math.PI * 2)) * 0.1 : 0;
    const sx = s.facingX * s.camRightX + s.facingZ * s.camRightZ;
    const flip = Math.floor(s.walkPhase * 2) % 2 === 0 ? 1 : -1;
    const w = FOOT_HEIGHT * this.aspect;
    const sp = this.sprite;
    sp.scale.set(w * (Math.abs(sx) > 0.3 ? (sx > 0 ? 1 : -1) * flip : flip), FOOT_HEIGHT, 1);
    sp.material.rotation = s.ko ? Math.PI / 2 : moving ? Math.sin(s.walkPhase * Math.PI * 2) * 0.05 : 0;
    sp.position.set(s.x, s.groundY + (s.ko ? 0.35 : bob), s.z);
    sp.material.color.setHex(s.flashing && Math.floor(s.time * 7) % 2 === 0 ? 0xffd0d6 : s.stunned ? 0xffee99 : 0xfff0e6);
    this.shadow.set(s.x, s.groundY, s.z, 0);
  }

  dispose(): void {
    this.scene.remove(this.sprite);
    this.sprite.material.dispose();
    this.scene.remove(this.shadow.mesh);
  }
}

/** Foot cop view: the glb when it loaded, else the sprite. */
export function createCopView(scene: THREE.Scene, assets: ThreeAssets): CopView {
  return assets.models.bulldogCop ? new GlbCop(scene, assets) : new SpriteCop(scene, assets);
}
