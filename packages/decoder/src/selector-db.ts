/**
 * Compact offline selector database (format "AWSEL001"). Shared by the build script
 * (scripts/data/build-selectors.mjs, which imports this file directly) and the wallet.
 * No relative imports here so Node can load this .ts file on its own.
 *
 * Layout (little-endian):
 *   magic "AWSEL001" (8) | u32 count | u32 blobSize
 *   u32[count]     selectors, ascending
 *   u32[count + 1] offsets into blob
 *   blob           per selector: its ranked signatures joined with "\n" (UTF-8)
 */

const MAGIC = 'AWSEL001';
const HEADER = 16;

export interface SelectorDb {
  /** Number of selectors. */
  readonly size: number;
  /** Ranked signatures for a selector ("0x12345678"), best first; [] if unknown. */
  lookup(selector: string): string[];
}

export function encodeSelectorDb(entries: Map<number, string[]>): Uint8Array {
  const selectors = [...entries.keys()].sort((a, b) => a - b);
  const enc = new TextEncoder();
  const blobs = selectors.map((s) => enc.encode(entries.get(s)!.join('\n')));
  const blobSize = blobs.reduce((n, b) => n + b.length, 0);
  const count = selectors.length;
  const out = new Uint8Array(HEADER + 4 * count + 4 * (count + 1) + blobSize);
  const view = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) out[i] = MAGIC.charCodeAt(i);
  view.setUint32(8, count, true);
  view.setUint32(12, blobSize, true);
  let p = HEADER;
  for (const s of selectors) {
    view.setUint32(p, s >>> 0, true);
    p += 4;
  }
  let offset = 0;
  for (const b of blobs) {
    view.setUint32(p, offset, true);
    p += 4;
    offset += b.length;
  }
  view.setUint32(p, offset, true);
  p += 4;
  for (const b of blobs) {
    out.set(b, p);
    p += b.length;
  }
  return out;
}

export function parseSelectorDb(buffer: ArrayBuffer): SelectorDb {
  const bytes = new Uint8Array(buffer);
  const magic = String.fromCharCode(...bytes.subarray(0, 8));
  if (magic !== MAGIC) throw new Error(`Not a selector database (magic ${JSON.stringify(magic)})`);
  const view = new DataView(buffer);
  const count = view.getUint32(8, true);
  const blobSize = view.getUint32(12, true);
  const selStart = HEADER;
  const offStart = selStart + 4 * count;
  const blobStart = offStart + 4 * (count + 1);
  if (blobStart + blobSize !== buffer.byteLength) throw new Error('Selector database is truncated');
  const decoder = new TextDecoder();
  const sel = (i: number) => view.getUint32(selStart + 4 * i, true);
  const off = (i: number) => view.getUint32(offStart + 4 * i, true);

  return {
    size: count,
    lookup(selector: string): string[] {
      if (!/^0x[0-9a-fA-F]{8}$/.test(selector)) return [];
      const target = parseInt(selector.slice(2), 16) >>> 0;
      let lo = 0;
      let hi = count - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        const v = sel(mid);
        if (v === target) {
          const text = decoder.decode(
            bytes.subarray(blobStart + off(mid), blobStart + off(mid + 1)),
          );
          return text ? text.split('\n') : [];
        }
        if (v < target) lo = mid + 1;
        else hi = mid - 1;
      }
      return [];
    },
  };
}

/** Accepts gzip-compressed or raw bytes (dev servers sometimes decompress .gz for you). */
export async function loadSelectorDb(bytes: ArrayBuffer): Promise<SelectorDb> {
  const head = new Uint8Array(bytes, 0, 2);
  if (head[0] === 0x1f && head[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return parseSelectorDb(await new Response(stream).arrayBuffer());
  }
  return parseSelectorDb(bytes);
}
