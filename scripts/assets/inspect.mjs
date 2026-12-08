#!/usr/bin/env node
/** Prints size, bounds, animation clips, skin/material counts for GLB files (data only). Usage: node scripts/assets/inspect.mjs <file.glb>... */
import { statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const f of process.argv.slice(2)) {
  const d = await io.read(f), r = d.getRoot(), b = getBounds(r.listScenes()[0]);
  const s = b.max.map((v, i) => (v - b.min[i]).toFixed(2)).join('x');
  console.log(`${f.split('/').slice(-2).join('/')} ${(statSync(f).size / 1024).toFixed(0)}KB size=${s} skins=${r.listSkins().length} mats=${r.listMaterials().length} tex=${r.listTextures().length} anims=[${r.listAnimations().map((a) => a.getName()).join(',')}]`);
}
