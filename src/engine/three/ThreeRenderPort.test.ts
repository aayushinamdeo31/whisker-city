import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it, vi } from 'vitest';
import type { AssetDef } from '../../data/assets';
import { boundsOf, placement } from './assetMath';
import { ThreeRenderPort } from './ThreeRenderPort';

const def = (o: Partial<AssetDef> = {}): AssetDef => ({ id: 'test.box', url: 'x.glb', scale: 2, pivotY: 0.5, yawOffset: Math.PI / 2, collider: 'box', tags: ['t'], box: [-1, 0, -2, 1, 3, 2], ...o });

const fakeGltf = (): GLTF => {
  const scene = new THREE.Group();
  const m1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x336699 }));
  const m2 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x993333 }));
  m2.position.y = 2;
  scene.add(m1, m2);
  return { scene, scenes: [scene], animations: [new THREE.AnimationClip('Idle', 1, [])], cameras: [], asset: {}, parser: {} as never, userData: {} } as unknown as GLTF;
};

describe('placement maths', () => {
  it('folds def scale, pivot and yaw into the spawn transform', () => {
    const p = placement(def(), { pos: { x: 1, y: 2, z: 3 }, yaw: 1, scale: 3 });
    expect(p).toEqual({ x: 1, y: 3.5, z: 3, yaw: 1 + Math.PI / 2, scale: 6 });
  });
  it('defaults yaw and scale', () => {
    expect(placement(def({ yawOffset: 0, pivotY: 0 }), { pos: { x: 0, y: 0, z: 0 } })).toMatchObject({ yaw: 0, scale: 2 });
  });
  it('rotates the manifest box by yawOffset', () => {
    const b = boundsOf(def())!;
    expect(b.min.x).toBeCloseTo(-2); expect(b.max.x).toBeCloseTo(2);
    expect(b.min.z).toBeCloseTo(-1); expect(b.max.z).toBeCloseTo(1);
    expect(b.max.y).toBe(3);
  });
  it('returns null bounds without a box', () => { expect(boundsOf({ box: undefined, yawOffset: 0 })).toBeNull(); });
});

describe('ThreeRenderPort', () => {
  const mk = (loadGLTF?: (u: string) => Promise<GLTF>, extra = {}) => {
    const parent = new THREE.Group();
    return { parent, port: new ThreeRenderPort({ parent, defs: [def()], loadGLTF: loadGLTF ?? (async () => fakeGltf()), baseUrl: '/', ...extra }) };
  };

  it('spawns a clone positioned by the manifest and plays clips by name', async () => {
    const { port, parent } = mk();
    await port.preload(['test.box']);
    const h = port.spawn('test.box', { pos: { x: 1, y: 0, z: 2 } });
    const root = parent.children[0];
    expect(root.position.y).toBeCloseTo(0.5);
    expect(root.scale.x).toBe(2);
    expect(h.playAnim('Idle')).toBe(true);
    expect(h.playAnim('Nope')).toBe(false);
    port.update(0.1);
    h.dispose();
    expect(parent.children.length).toBe(0);
  });

  it('shares geometry between clones and tints without touching the shared material', async () => {
    const { port, parent } = mk();
    await port.preload(['test.box']);
    const a = port.spawn('test.box', { pos: { x: 0, y: 0, z: 0 } });
    void port.spawn('test.box', { pos: { x: 5, y: 0, z: 0 } });
    a.setTint?.(0xff0000);
    const ma = (parent.children[0].children[0].children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    const mb = (parent.children[1].children[0].children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    expect(ma).not.toBe(mb);
    expect(mb.color.getHex()).toBe(0x336699);
  });

  it('converts to toon materials when a gradient is supplied', async () => {
    const g = new THREE.DataTexture(new Uint8Array([0, 128, 255, 255]), 4, 1, THREE.RedFormat);
    const { port, parent } = mk(undefined, { toonGradient: g });
    await port.preload(['test.box']);
    port.spawn('test.box', { pos: { x: 0, y: 0, z: 0 } });
    const mesh = parent.children[0].children[0].children[0] as THREE.Mesh;
    expect((mesh.material as THREE.MeshToonMaterial).isMeshToonMaterial).toBe(true);
  });

  it('instances one InstancedMesh per source mesh and hides by zero scale', async () => {
    const { port, parent } = mk();
    await port.preload(['test.box']);
    const batch = port.spawnInstanced('test.box', [{ pos: { x: 0, y: 0, z: 0 } }, { pos: { x: 3, y: 0, z: 0 } }, { pos: { x: 6, y: 0, z: 0 } }]);
    const ims = parent.children[0].children as THREE.InstancedMesh[];
    expect(ims.length).toBe(2);
    expect(ims[0].count).toBe(3);
    batch.setVisible(1, false);
    const m = new THREE.Matrix4(); ims[0].getMatrixAt(1, m);
    expect(m.determinant()).toBe(0);
    batch.setVisible(1, true);
    ims[0].getMatrixAt(1, m);
    expect(m.determinant()).not.toBe(0);
    batch.dispose();
    expect(parent.children.length).toBe(0);
  });

  it('shows a neutral fallback box and warns once for missing/failed assets', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { port, parent } = mk(async () => { throw new Error('404'); });
    await port.preload(['test.box']);
    port.spawn('test.box', { pos: { x: 0, y: 0, z: 0 } });
    port.spawn('test.box', { pos: { x: 1, y: 0, z: 0 } });
    port.spawn('nope.id', { pos: { x: 1, y: 0, z: 0 } });
    port.spawn('nope.id', { pos: { x: 1, y: 0, z: 0 } });
    expect(warn).toHaveBeenCalledTimes(2);
    const mesh = parent.children[0].children[0] as THREE.Mesh;
    expect((mesh.material as THREE.MeshLambertMaterial).color.getHex()).not.toBe(0xff00ff);
    expect(port.has('nope.id')).toBe(false);
    warn.mockRestore();
  });
});
