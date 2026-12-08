/** Bind-pose world bounds of a document including skinning (J_world * inverseBind per joint), for skinned glTF where plain getBounds is wrong. */
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const xf = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
/** @returns {{min:number[],max:number[]}} */
export function skinBounds(doc) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const add = (p) => p.forEach((v, i) => { if (v < min[i]) min[i] = v; if (v > max[i]) max[i] = v; });
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const skin = node.getSkin();
    const wm = node.getWorldMatrix();
    const jm = skin ? skin.listJoints().map((j, i) => mul(j.getWorldMatrix(), skin.getInverseBindMatrices().getElement(i, new Array(16)))) : null;
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
      const v = [0, 0, 0], j = [0, 0, 0, 0], w = [0, 0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        if (jm && J && W) {
          J.getElement(i, j); W.getElement(i, w);
          const acc = [0, 0, 0];
          for (let k = 0; k < 4; k++) if (w[k] > 0) { const p = xf(jm[j[k]], v[0], v[1], v[2]); acc[0] += p[0] * w[k]; acc[1] += p[1] * w[k]; acc[2] += p[2] * w[k]; }
          add(acc);
        } else add(xf(wm, v[0], v[1], v[2]));
      }
    }
  }
  return { min, max };
}
