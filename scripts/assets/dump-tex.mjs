// Dev tool: writes the textures of a GLB as PNG and prints UV stats. Usage: node scripts/assets/dump-tex.mjs <file.glb> <outPrefix>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
import { writeFileSync } from 'node:fs';
const d = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(process.argv[2]);
d.getRoot().listTextures().forEach((t, i) => { writeFileSync(`${process.argv[3]}-${i}.${t.getMimeType().split('/')[1]}`, t.getImage()); console.log(t.getName(), t.getMimeType(), t.getSize()); });
for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const uv = p.getAttribute('TEXCOORD_0'); const idx = p.getIndices(); console.log('prim v', p.getAttribute('POSITION').getCount(), 'tri', idx ? idx.getCount() / 3 : '-', 'uv', !!uv, 'nrm', !!p.getAttribute('NORMAL')); }
