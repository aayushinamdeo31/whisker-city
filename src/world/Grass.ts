import * as THREE from 'three';

/** One tuft: five slim crossed blades (dark root, bright tip), normals up so toon light reads as soft lawn. */
function tuftGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const nor: number[] = [];
  const root = new THREE.Color(0x2f7a3c);
  const tip = new THREE.Color(0xa8e06a);
  const blades: [number, number, number, number][] = [
    [0, 0, 0.55, 0.0],
    [0.07, 0.04, 0.42, 1.1],
    [-0.06, 0.05, 0.5, 2.2],
    [0.03, -0.07, 0.38, 3.3],
    [-0.04, -0.05, 0.46, 4.4],
  ];
  for (const [ox, oz, h, yaw] of blades) {
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const w = 0.075;
    const lean = 0.09;
    const pts: [number, number, number, THREE.Color][] = [
      [-w, 0, 0, root],
      [w, 0, 0, root],
      [lean, h, 0.03, tip],
    ];
    for (const [x, y, z, c] of pts) {
      pos.push(ox + x * cs + z * sn, y, oz - x * sn + z * cs);
      col.push(c.r, c.g, c.b);
      nor.push(0, 1, 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.computeBoundingSphere();
  return g;
}

interface Chunk {
  data: number[]; // x, z, scale, yaw, tint
}

/**
 * Instanced grass tufts with a wind sway done in the vertex shader (onBeforeCompile on a toon material).
 * One InstancedMesh per district chunk so far-away lawns are frustum-culled.
 */
export class GrassField {
  private readonly chunks = new Map<string, Chunk>();
  private readonly uTime = { value: 0 };
  count = 0;

  add(chunk: string, x: number, z: number, scale: number, yaw: number, tint: number, y = 0): void {
    let c = this.chunks.get(chunk);
    if (!c) {
      c = { data: [] };
      this.chunks.set(chunk, c);
    }
    c.data.push(x, y, z, scale, yaw, tint);
    this.count++;
  }

  build(scene: THREE.Scene, gradient: THREE.Texture): void {
    if (!this.count) return;
    const uTime = this.uTime;
    const mat = new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: gradient, side: THREE.DoubleSide });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
          vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
          #else
          vec2 ip = vec2(0.0);
          #endif
          float ph = ip.x * 0.31 + ip.y * 0.23 + uTime * 2.1;
          float bend = position.y * position.y;
          transformed.x += (sin(ph) * 0.55 + sin(ph * 2.3 + ip.y) * 0.2) * bend * 0.55;
          transformed.z += cos(ph * 0.8 + ip.x) * 0.3 * bend * 0.55;`,
        );
    };
    mat.customProgramCacheKey = () => 'wc-grass-sway';
    const geo = tuftGeometry();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const base = new THREE.Color(0xffffff);
    const lo = new THREE.Color(0xc9e8a0);
    const hi = new THREE.Color(0xffffff);
    for (const c of this.chunks.values()) {
      const n = c.data.length / 6;
      const mesh = new THREE.InstancedMesh(geo, mat, n);
      for (let i = 0; i < n; i++) {
        const o = i * 6;
        m.compose(p.set(c.data[o] as number, c.data[o + 1] as number, c.data[o + 2] as number), q.setFromAxisAngle(up, c.data[o + 4] as number), s.setScalar(c.data[o + 3] as number));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, base.copy(lo).lerp(hi, c.data[o + 5] as number));
      }
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = true;
      mesh.computeBoundingSphere();
      mesh.boundingSphere!.radius += 1;
      scene.add(mesh);
    }
    this.chunks.clear();
  }

  update(t: number): void {
    this.uTime.value = t;
  }
}
