// Dev tool: sanity-checks skinned primitives (NaN, joint index range, weight sums, tri count). Usage: node scripts/assets/checkglb.mjs <file.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const d = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(process.argv[2]);
for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
  const J = p.getAttribute('JOINTS_0'), W = p.getAttribute('WEIGHTS_0'), P = p.getAttribute('POSITION');
  const C = p.getAttribute('COLOR_0'); let cn = 0, cmin = 9, cmax = -9; if (C) for (let i = 0; i < C.getCount(); i++) { const c = C.getElement(i, [0, 0, 0, 0]); c.forEach((x) => { if (!Number.isFinite(x)) cn++; cmin = Math.min(cmin, x); cmax = Math.max(cmax, x); }); }
  console.log('  color nan', cn, 'range', cmin, cmax, 'type', C?.getType(), C?.getComponentType());
  let bad = 0, maxJ = 0, nan = 0, wsum = 0;
  for (let i = 0; i < P.getCount(); i++) { const v = P.getElement(i, [0, 0, 0]); if (v.some((x) => !Number.isFinite(x))) nan++; if (J) { const j = J.getElement(i, [0, 0, 0, 0]), w = W.getElement(i, [0, 0, 0, 0]); maxJ = Math.max(maxJ, ...j); const s = w.reduce((a, b) => a + b, 0); wsum += s; if (Math.abs(s - 1) > 0.01) bad++; } }
  console.log(m.getName(), p.getMaterial()?.getName(), 'verts', P.getCount(), 'tris', p.getIndices().getCount() / 3, 'nan', nan, 'maxJoint', maxJ, 'badWeightSums', bad, 'skinJoints', d.getRoot().listSkins()[0]?.listJoints().length);
}
