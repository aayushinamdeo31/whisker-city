// Dev tool: total skin weight per joint of a GLB. Usage: node scripts/assets/weights-hist.mjs <file.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const d = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(process.argv[2]);
const joints = d.getRoot().listSkins()[0].listJoints().map((j) => j.getName()), tot = new Map();
for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const J = p.getAttribute('JOINTS_0'), W = p.getAttribute('WEIGHTS_0'); if (!J) continue; for (let i = 0; i < J.getCount(); i++) { const j = J.getElement(i, [0, 0, 0, 0]), w = W.getElement(i, [0, 0, 0, 0]); for (let k = 0; k < 4; k++) if (w[k] > 0) tot.set(joints[j[k]], (tot.get(joints[j[k]]) ?? 0) + w[k]); } }
console.log([...tot].map(([n, w]) => `${n}:${w.toFixed(0)}`).join('  '));
