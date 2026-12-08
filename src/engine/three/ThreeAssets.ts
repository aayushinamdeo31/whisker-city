import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { TEXTURE_FILES, assetUrl, type TexKey } from '../../assets/AssetLoader';
import { MODEL_FILES, isGlb, type ModelKey } from '../../assets/modelManifest';
import type { AssetTask } from '../ports/EngineAdapter';

/** The three-side assets: sprite textures and drop-in glTF models. Only world builders and views read these. */
export interface ThreeAssets {
  tex: Record<TexKey, THREE.Texture>;
  aspect: Record<TexKey, number>;
  /** Optional drop-in 3D models found in public/assets/models/ (missing ones are simply absent). */
  models: Partial<Record<ModelKey, GLTF>>;
}

/** Pink "?" stand-in for a texture that failed to load. */
function placeholder(t: THREE.Texture): void {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ff4fa3';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#fff';
    ctx.font = '40px sans-serif';
    ctx.fillText('?', 22, 46);
  }
  t.image = c;
  t.needsUpdate = true;
}

/** Registers every texture and model load as a task of the shared loading bar; fills `out` as they finish. */
export function loadThreeAssets(task: AssetTask, maxAnisotropy: number, out: ThreeAssets): void {
  const texLoader = new THREE.TextureLoader();
  for (const key of Object.keys(TEXTURE_FILES) as TexKey[]) {
    const url = assetUrl(TEXTURE_FILES[key]);
    out.aspect[key] = 1;
    task(url, () => new Promise<void>((resolve, reject) => {
      // the Texture object exists immediately (materials hold it); its image arrives later
      const t = texLoader.load(
        url,
        (tx) => {
          tx.colorSpace = THREE.SRGBColorSpace;
          tx.anisotropy = Math.min(8, maxAnisotropy);
          const img = tx.image as { width: number; height: number };
          out.aspect[key] = img.width / img.height;
          resolve();
        },
        undefined,
        () => {
          placeholder(t);
          reject(new Error(`texture ${url}`));
        },
      );
      t.colorSpace = THREE.SRGBColorSpace;
      out.tex[key] = t;
    }));
  }
  // optional 3D models: a missing file is not an error (the game falls back to its built-in models)
  const gltf = new GLTFLoader();
  for (const key of Object.keys(MODEL_FILES) as ModelKey[]) {
    task(MODEL_FILES[key], async () => {
      const res = await fetch(assetUrl(MODEL_FILES[key]));
      if (!res.ok) return;
      const buf = await res.arrayBuffer();
      if (!isGlb(buf)) return; // dev servers answer missing files with index.html
      out.models[key] = await gltf.parseAsync(buf, assetUrl('assets/models/'));
      console.info(`[models] using ${MODEL_FILES[key]}`);
    });
  }
}
