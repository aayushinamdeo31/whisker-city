import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Material } from '@babylonjs/core/Materials/material';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { SurfaceKind, GroundPlan } from '../../world/layout/groundPlan';
import './imports';

/** Look of a surface kind: metres per texture repeat and a vertex tint (linear multiplier). */
interface Look {
  metres: number;
  tint: [number, number, number];
}

const LOOKS: Record<SurfaceKind, Look> = {
  asphalt: { metres: 5, tint: [1, 1, 1] },
  slab: { metres: 2, tint: [0.88, 0.88, 0.9] },
  flat: { metres: 2, tint: [0.88, 0.88, 0.9] },
  concrete: { metres: 2, tint: [0.74, 0.74, 0.77] },
  yard: { metres: 8, tint: [1, 1, 1] },
  kerb: { metres: 2, tint: [1.05, 1.05, 1.08] },
  grass: { metres: 3, tint: [1, 1, 1] },
  sand: { metres: 5, tint: [1, 1, 1] },
  mark: { metres: 1, tint: [0.95, 0.95, 0.92] },
  markY: { metres: 1, tint: [1.0, 0.72, 0.1] },
};

type Tex = 'asphalt' | 'grass' | 'sand' | 'tiles' | 'yard' | null;

/** Groups: kinds that share one material (and therefore one merged mesh / draw call). */
const GROUPS: { name: string; tex: Tex; kinds: SurfaceKind[] }[] = [
  { name: 'asphalt', tex: 'asphalt', kinds: ['asphalt'] },
  { name: 'pave', tex: 'tiles', kinds: ['slab', 'flat', 'kerb', 'concrete'] },
  { name: 'yard', tex: 'yard', kinds: ['yard'] },
  { name: 'grass', tex: 'grass', kinds: ['grass'] },
  { name: 'sand', tex: 'sand', kinds: ['sand'] },
  { name: 'marks', tex: null, kinds: ['mark', 'markY'] },
];

/**
 * Turns a GroundPlan into six merged static meshes (asphalt, tiled pavement + kerbs, lot concrete, grass, sand, road
 * markings): roads with lane lines and zebra crossings, light paving slabs with grout joints, raised bright kerbs, yards
 * and the beach ring in 6 draw calls. Albedos are Poly Haven textures re-coloured neutral (scripts/env/neutral-ground-textures.mjs).
 */
export class BabylonGround {
  readonly meshes: Mesh[] = [];
  private readonly mats = new Map<string, Material>();

  constructor(
    private readonly scene: Scene,
    plan: GroundPlan,
    private readonly quality: 'low' | 'medium' | 'high',
    baseUrl: string,
  ) {
    for (const g of GROUPS) {
      const surfaces = plan.surfaces.filter((s) => g.kinds.includes(s.kind));
      if (!surfaces.length) continue;
      const pos: number[] = [];
      const nor: number[] = [];
      const uv: number[] = [];
      const col: number[] = [];
      const idx: number[] = [];
      for (const s of surfaces) {
        const look = LOOKS[s.kind];
        const base = pos.length / 3;
        for (let k = 0; k < 4; k++) {
          const x = s.p[k * 3] as number;
          const y = s.p[k * 3 + 1] as number;
          const z = s.p[k * 3 + 2] as number;
          pos.push(x, y, z);
          nor.push(s.n[0], s.n[1], s.n[2]);
          // world-space UV: tops project on xz, walls on (along edge, y)
          const horizontal = s.n[1] !== 0;
          uv.push(horizontal ? x / look.metres : (x + z) / look.metres, horizontal ? z / look.metres : y / look.metres);
          col.push(look.tint[0], look.tint[1], look.tint[2], 1);
        }
        idx.push(base, base + 2, base + 1, base, base + 3, base + 2); // Babylon draws clockwise-from-front in this scene
      }
      const mesh = new Mesh(`ground:${g.name}`, scene);
      const vd = new VertexData();
      vd.positions = pos;
      vd.normals = nor;
      vd.uvs = uv;
      vd.colors = col;
      vd.indices = idx;
      vd.applyToMesh(mesh, false);
      mesh.useVertexColors = true;
      mesh.hasVertexAlpha = false;
      mesh.material = g.tex ? this.material(g.tex, baseUrl) : this.markMaterial();
      mesh.receiveShadows = true;
      mesh.isPickable = false;
      mesh.freezeWorldMatrix();
      mesh.doNotSyncBoundingInfo = true;
      mesh.alwaysSelectAsActiveMesh = g.name !== 'yard'; // the port yard only covers the south-east: let the frustum cull it elsewhere
      this.meshes.push(mesh);
    }
  }

  private tex(url: string): Texture {
    const t = new Texture(url, this.scene, false, false, Texture.TRILINEAR_SAMPLINGMODE);
    t.anisotropicFilteringLevel = this.quality === 'low' ? 2 : 8;
    return t;
  }

  /** Paving slab texture: a 2 m x 2 m square of four 1 m tiles with varied light greys and dark grout joints. */
  private tilesTexture(): DynamicTexture {
    const size = 512;
    const t = new DynamicTexture('ground:tiles', { width: size, height: size }, this.scene, true, Texture.TRILINEAR_SAMPLINGMODE);
    const ctx = t.getContext();
    let seed = 7;
    const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const n = 2;
    const cell = size / n;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const v = 150 + Math.round((rnd() - 0.5) * 34);
        ctx.fillStyle = `rgb(${v},${v},${v + 4})`;
        ctx.fillRect(i * cell, j * cell, cell, cell);
        // speckle for a stone feel
        for (let k = 0; k < 900; k++) {
          const s = v + Math.round((rnd() - 0.5) * 40);
          ctx.fillStyle = `rgb(${s},${s},${s + 3})`;
          ctx.fillRect(i * cell + rnd() * cell, j * cell + rnd() * cell, 2, 2);
        }
      }
    }
    ctx.fillStyle = 'rgb(96,98,104)';
    const joint = 9;
    for (let i = 0; i <= n; i++) {
      ctx.fillRect(i * cell - joint / 2, 0, joint, size);
      ctx.fillRect(0, i * cell - joint / 2, size, joint);
    }
    t.update(true);
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.anisotropicFilteringLevel = this.quality === 'low' ? 2 : 8;
    return t;
  }

  /** Port-yard concrete: 8 m repeat, dark grey slabs with 4 m expansion joints, tyre scuffs and oil stains. */
  private yardTexture(): DynamicTexture {
    const size = 512;
    const t = new DynamicTexture('ground:yard', { width: size, height: size }, this.scene, true, Texture.TRILINEAR_SAMPLINGMODE);
    const ctx = t.getContext();
    let seed = 99;
    const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < 2; i++) {
        const v = 104 + Math.round((rnd() - 0.5) * 22);
        ctx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
        ctx.fillRect(i * 256, j * 256, 256, 256);
      }
    }
    for (let k = 0; k < 5200; k++) {
      const s = 104 + Math.round((rnd() - 0.5) * 50);
      ctx.fillStyle = `rgb(${s},${s},${s + 3})`;
      ctx.fillRect(rnd() * size, rnd() * size, 2, 2);
    }
    for (let k = 0; k < 11; k++) { // oil stains: dark blobs with a bluish sheen
      const x = rnd() * size;
      const y = rnd() * size;
      const r = 14 + rnd() * 30;
      const g = ctx.createRadialGradient(x, y, 1, x, y, r);
      g.addColorStop(0, 'rgba(22,24,30,0.78)');
      g.addColorStop(1, 'rgba(22,24,30,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    ctx.fillStyle = 'rgba(40,40,44,0.35)'; // tyre scuffs
    for (let k = 0; k < 14; k++) ctx.fillRect(rnd() * size, rnd() * size, 70 + rnd() * 80, 3);
    ctx.fillStyle = 'rgb(58,59,63)';
    for (let i = 0; i <= 2; i++) {
      ctx.fillRect(i * 256 - 2.5, 0, 5, size);
      ctx.fillRect(0, i * 256 - 2.5, size, 5);
    }
    t.update(true);
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.anisotropicFilteringLevel = this.quality === 'low' ? 2 : 8;
    return t;
  }

  private material(kind: Exclude<Tex, null>, baseUrl: string): Material {
    const hit = this.mats.get(kind);
    if (hit) return hit;
    const m = new PBRMaterial(`ground:${kind}`, this.scene);
    m.metallic = 0;
    m.roughness = kind === 'asphalt' ? 0.92 : kind === 'tiles' ? 0.82 : kind === 'yard' ? 0.9 : 0.95;
    m.environmentIntensity = 1;
    m.maxSimultaneousLights = 10;
    m.backFaceCulling = true;
    if (kind === 'tiles') {
      m.albedoTexture = this.tilesTexture();
    } else if (kind === 'yard') {
      m.albedoTexture = this.yardTexture();
    } else {
      const url = (suffix: string): string => `${baseUrl}assets/texture/ph/${kind}_${suffix}.webp`;
      m.albedoTexture = this.tex(url('albedo_n'));
      if (this.quality !== 'low') {
        m.bumpTexture = this.tex(url('nor_gl'));
        m.bumpTexture.level = kind === 'asphalt' ? 1.0 : 0.7;
        m.invertNormalMapY = true;
      }
    }
    this.mats.set(kind, m);
    return m;
  }

  private markMaterial(): StandardMaterial {
    const m = new StandardMaterial('ground:marks', this.scene);
    m.diffuseColor = new Color3(1, 1, 1);
    m.specularColor = Color3.Black();
    m.maxSimultaneousLights = 10;
    m.zOffset = -2;
    m.backFaceCulling = false;
    return m;
  }
}
