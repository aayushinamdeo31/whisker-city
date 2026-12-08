/** Pure GLB inspection (no engine): used to dedupe identical embedded textures across the manifest's GLBs. */

interface GltfJson {
  images?: { bufferView?: number; uri?: string }[];
  bufferViews?: { byteOffset?: number; byteLength: number }[];
}

/** FNV-1a over a byte range. */
function fnv(bytes: Uint8Array, start: number, end: number): string {
  let h = 0x811c9dc5;
  for (let i = start; i < end; i++) {
    h ^= bytes[i] as number;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16) + ':' + (end - start);
}

/**
 * Content hash per embedded image of a binary glTF (in image order). Returns [] when the buffer is not a GLB.
 * Two GLBs that embed the same colormap (Kenney / KayKit kits) yield the same hash, so their materials can be shared.
 */
export function glbImageHashes(buf: ArrayBuffer): string[] {
  if (buf.byteLength < 28) return [];
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) return [];
  const jsonLen = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== 0x4e4f534a) return [];
  const bytes = new Uint8Array(buf);
  let json: GltfJson;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen))) as GltfJson;
  } catch {
    return [];
  }
  const binStart = 20 + jsonLen + 8; // next chunk header = 8 bytes
  const out: string[] = [];
  for (const img of json.images ?? []) {
    if (img.bufferView === undefined) {
      out.push(`uri:${img.uri ?? ''}`);
      continue;
    }
    const bv = json.bufferViews?.[img.bufferView];
    if (!bv) {
      out.push('?');
      continue;
    }
    const s = binStart + (bv.byteOffset ?? 0);
    out.push(fnv(bytes, s, s + bv.byteLength));
  }
  return out;
}
