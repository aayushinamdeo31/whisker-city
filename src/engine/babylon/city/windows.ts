import type { PartGeo } from './geometry';

/** Decoded albedo image of a building (see BabylonRenderPort.decodeAlbedo). */
export interface Palette {
  w: number;
  h: number;
  data: Uint8ClampedArray;
}

/** One window: the glass triangles of a connected pane, pushed 4 cm off the wall (asset space, raw units). */
export interface GlassPane {
  /** 9 floats per triangle. */
  pos: Float32Array;
  /** 3 floats per vertex. */
  nor: Float32Array;
}

class Dsu {
  readonly p: number[] = [];
  find(a: number): number {
    while (this.p[a] !== a) {
      this.p[a] = this.p[this.p[a] as number] as number;
      a = this.p[a] as number;
    }
    return a;
  }
  add(): number {
    this.p.push(this.p.length);
    return this.p.length - 1;
  }
  union(a: number, b: number): void {
    this.p[this.find(a)] = this.find(b);
  }
}

/** True for texels that read as window glass in the Kenney / KayKit palettes: cool (blue/teal) and not bright. */
export function isGlassTexel(r: number, g: number, b: number): boolean {
  return b - r >= 14 && r <= 150 && b >= 64 && b >= g - 8;
}

/**
 * Finds window panes: vertical triangles whose palette texel is glass-coloured, grouped into connected panes (shared
 * vertices). `k` converts raw units to metres; panes larger than 6 m or smaller than 0.3 m are dropped (curtain walls,
 * specks). The returned triangles are offset 4 cm along their normal so an emissive copy can sit on the real glass.
 */
export function findGlassPanes(parts: readonly PartGeo[], k: number, pal: Palette): GlassPane[] {
  const dsu = new Dsu();
  const vid = new Map<string, number>();
  const tris: { pos: number[]; n: [number, number, number]; v: number }[] = [];
  const key = (x: number, y: number, z: number): string => `${Math.round(x * k * 50)},${Math.round(y * k * 50)},${Math.round(z * k * 50)}`;
  for (const part of parts) {
    const { pos, idx, uv } = part;
    if (!uv) continue;
    for (let t = 0; t < idx.length; t += 3) {
      const ia = idx[t] as number, ib = idx[t + 1] as number, ic = idx[t + 2] as number;
      const a = ia * 3, b = ib * 3, c = ic * 3;
      const e1x = (pos[b] as number) - (pos[a] as number), e1y = (pos[b + 1] as number) - (pos[a + 1] as number), e1z = (pos[b + 2] as number) - (pos[a + 2] as number);
      const e2x = (pos[c] as number) - (pos[a] as number), e2y = (pos[c + 1] as number) - (pos[a + 1] as number), e2z = (pos[c + 2] as number) - (pos[a + 2] as number);
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-12 || Math.abs(ny) / len > 0.25) continue;
      const u = ((uv[ia * 2] as number) + (uv[ib * 2] as number) + (uv[ic * 2] as number)) / 3;
      const v = ((uv[ia * 2 + 1] as number) + (uv[ib * 2 + 1] as number) + (uv[ic * 2 + 1] as number)) / 3;
      const px = Math.min(pal.w - 1, Math.max(0, Math.floor(u * pal.w)));
      const py = Math.min(pal.h - 1, Math.max(0, Math.floor(v * pal.h)));
      const o = (py * pal.w + px) * 4;
      if (!isGlassTexel(pal.data[o] as number, pal.data[o + 1] as number, pal.data[o + 2] as number)) continue;
      const ids = [a, b, c].map((i) => {
        const kk = key(pos[i] as number, pos[i + 1] as number, pos[i + 2] as number);
        let id = vid.get(kk);
        if (id === undefined) vid.set(kk, (id = dsu.add()));
        return id;
      }) as [number, number, number];
      dsu.union(ids[0], ids[1]);
      dsu.union(ids[1], ids[2]);
      tris.push({ pos: [pos[a], pos[a + 1], pos[a + 2], pos[b], pos[b + 1], pos[b + 2], pos[c], pos[c + 1], pos[c + 2]] as number[], n: [nx / len, ny / len, nz / len], v: ids[0] });
    }
  }
  const groups = new Map<number, typeof tris>();
  for (const t of tris) {
    const r = dsu.find(t.v);
    let g = groups.get(r);
    if (!g) groups.set(r, (g = []));
    g.push(t);
  }
  const off = 0.04 / k;
  const out: GlassPane[] = [];
  for (const g of groups.values()) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const t of g) for (let i = 0; i < 3; i++) {
      x0 = Math.min(x0, t.pos[i * 3] as number); x1 = Math.max(x1, t.pos[i * 3] as number);
      y0 = Math.min(y0, t.pos[i * 3 + 1] as number); y1 = Math.max(y1, t.pos[i * 3 + 1] as number);
      z0 = Math.min(z0, t.pos[i * 3 + 2] as number); z1 = Math.max(z1, t.pos[i * 3 + 2] as number);
    }
    const size = Math.max(x1 - x0, z1 - z0, y1 - y0) * k;
    if (size < 0.3 || size > 6) continue;
    const pos = new Float32Array(g.length * 9);
    const nor = new Float32Array(g.length * 9);
    g.forEach((t, i) => {
      for (let v = 0; v < 3; v++) {
        pos[i * 9 + v * 3] = (t.pos[v * 3] as number) + t.n[0] * off;
        pos[i * 9 + v * 3 + 1] = (t.pos[v * 3 + 1] as number) + t.n[1] * off;
        pos[i * 9 + v * 3 + 2] = (t.pos[v * 3 + 2] as number) + t.n[2] * off;
        nor[i * 9 + v * 3] = t.n[0]; nor[i * 9 + v * 3 + 1] = t.n[1]; nor[i * 9 + v * 3 + 2] = t.n[2];
      }
    });
    out.push({ pos, nor });
  }
  return out;
}
