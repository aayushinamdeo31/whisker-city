// Dev tool: lists primitives (material, counts, bounds) of a GLB. Usage: node scripts/assets/prims.mjs <file.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const d = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(process.argv[2]);
for (const n of d.getRoot().listNodes()) { const m = n.getMesh(); if (!m) continue; console.log('node', n.getName(), 'scale', n.getScale(), 'trans', n.getTranslation(), 'rot', n.getRotation());
  for (const p of m.listPrimitives()) { const P = p.getAttribute('POSITION'); console.log(' prim', p.getMaterial()?.getName(), p.getMaterial()?.getBaseColorFactor().map(v=>+v.toFixed(2)), 'v', P.getCount(), 'tri', p.getIndices()?.getCount()/3, 'min', P.getMin([0,0,0]).map(v=>+v.toFixed(2)), 'max', P.getMax([0,0,0]).map(v=>+v.toFixed(2)), Object.keys(p.listSemantics ? {} : {}), p.listSemantics()); } }
