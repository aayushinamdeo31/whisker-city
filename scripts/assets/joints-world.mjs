// Dev tool: prints bind-pose world joint positions of a skinned GLB. Usage: node scripts/assets/joints-world.mjs <file.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const d = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(process.argv[2]);
const skin = d.getRoot().listSkins()[0];
skin.listJoints().forEach((j, i) => { const m = j.getWorldMatrix(); console.log(i, j.getName().padEnd(22), [m[12], m[13], m[14]].map((v) => v.toFixed(3)).join(' ')); });
