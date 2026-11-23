// Shared helpers for the offline data build scripts.
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { asyncBufferFromUrl, parquetMetadataAsync, parquetRead } from 'hyparquet';

export const ROOT = resolve(import.meta.dirname, '..', '..');
export const RAW_DIR = resolve(ROOT, 'data', 'raw');
export const SOURCIFY_EXPORT = 'https://export.sourcify.dev';

const compressors = { ZSTD: (input) => new Uint8Array(zstdDecompressSync(input)) };

export async function ensureDir(file) {
  await mkdir(dirname(file), { recursive: true });
}

/** Control, zero-width and bidi-override code points (numeric, so no invisible chars in source). */
const INVISIBLE = [
  [0x0000, 0x001f],
  [0x007f, 0x009f],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2066, 0x2069],
  [0xfeff, 0xfeff],
];

/** Strip invisible/control characters from untrusted labels and cap the length. */
export function cleanText(s, max) {
  return [...String(s ?? '')]
    .filter((ch) => {
      const cp = ch.codePointAt(0);
      return !INVISIBLE.some(([lo, hi]) => cp >= lo && cp <= hi);
    })
    .join('')
    .trim()
    .slice(0, max);
}

export function log(...args) {
  console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...args);
}

/** List every object under a prefix in the public Sourcify export bucket. */
export async function listBucket(prefix) {
  const keys = [];
  let token = null;
  do {
    const url = new URL(SOURCIFY_EXPORT);
    url.searchParams.set('list-type', '2');
    url.searchParams.set('prefix', prefix);
    if (token) url.searchParams.set('continuation-token', token);
    const xml = await (await fetchRetry(url)).text();
    for (const m of xml.matchAll(/<Key>([^<]+)<\/Key><Generation>[^<]*<\/Generation><MetaGeneration>[^<]*<\/MetaGeneration><LastModified>[^<]*<\/LastModified><ETag>[^<]*<\/ETag><Size>(\d+)<\/Size>/g)) {
      if (m[1].endsWith('.parquet')) keys.push({ key: m[1], size: Number(m[2]) });
    }
    token = /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml)?.[1] ?? null;
  } while (token);
  return keys;
}

export async function fetchRetry(url, init = {}, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(120_000) });
      if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status} for ${url}`);
      return res;
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
}

/**
 * Read selected columns of a remote parquet file, one row group at a time, fetching only
 * the needed byte ranges. `onRows(rows)` gets arrays of values in `columns` order.
 */
export async function readRemoteParquet(url, columns, onRows, { utf8 = true } = {}) {
  const base = await asyncBufferFromUrl({ url });
  // Retry individual range reads; long scans hit occasional network errors.
  const file = {
    byteLength: base.byteLength,
    async slice(start, end) {
      for (let i = 1; ; i++) {
        try {
          return await base.slice(start, end);
        } catch (e) {
          if (i >= 4) throw e;
          await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
        }
      }
    },
  };
  const metadata = await parquetMetadataAsync(file);
  let rowStart = 0;
  for (const rg of metadata.row_groups) {
    const rowEnd = rowStart + Number(rg.num_rows);
    await parquetRead({
      file,
      metadata,
      columns,
      rowStart,
      rowEnd,
      compressors,
      utf8,
      onComplete: (rows) => onRows(rows),
    });
    rowStart = rowEnd;
  }
  return Number(metadata.num_rows);
}

/** Run `fn` over `items` with at most `concurrency` in flight. */
export async function pool(items, concurrency, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}
