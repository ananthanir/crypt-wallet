// Build the offline function-selector database from the Sourcify parquet export.
//
//   node scripts/data/build-selectors.mjs [--min-count=N] [--max-per-selector=N] [--refresh]
//
// Phase A (usage): scan compiled_contracts_signatures (hash + type columns only, ~2.4 GB of
//   range requests) and count, per function signature, how many verified compilations use it.
//   Cached in data/raw/usage.bin; --refresh rebuilds it.
// Phase B (text): read the signature texts (~130 MB), keep well-formed function signatures
//   used by verified contracts, rank per selector, and write:
//     apps/extension/public/data/selectors.bin.gz   (binary, see SELECTOR DB FORMAT below)
//     apps/extension/public/data/selectors.meta.json
//
// Ranking: real names beat junk-looking names (spam deployments that collide with popular
// selectors), then more verified uses, then shorter. Usage counts are what separate
// transfer(address,uint256) from the verified-but-fake collisions scammers deploy.
//
// File format: see packages/decoder/src/selector-db.ts (gzip of format "AWSEL001").
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { ensureDir, listBucket, log, pool, RAW_DIR, readRemoteParquet, ROOT } from './lib.mjs';
// Same encoder the wallet's decoder uses to read the file (Node strips the TypeScript types).
import { encodeSelectorDb } from '../../packages/decoder/src/selector-db.ts';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  }),
);
const MIN_COUNT = Number(args['min-count'] ?? 10);
const MAX_PER_SELECTOR = Number(args['max-per-selector'] ?? 3);
const CONCURRENCY = Number(args.concurrency ?? 8);
/** For trial runs: only read the first N files of each table (results are incomplete). */
const LIMIT = args.limit ? Number(args.limit) : Infinity;
const OUT_DIR = resolve(ROOT, 'apps', 'extension', 'public', 'data');
const USAGE_CACHE = resolve(RAW_DIR, 'usage.bin');

// ---------------------------------------------------------------------------------------------
// 64-bit-keyed counter (open addressing). Key = first 8 bytes of the signature's keccak hash;
// the first 4 bytes are the selector itself.
class Counter {
  constructor(bits = 24) {
    this.size = 1 << bits;
    this.mask = this.size - 1;
    this.hi = new Uint32Array(this.size);
    this.lo = new Uint32Array(this.size);
    this.count = new Uint32Array(this.size);
    this.used = 0;
  }
  slot(hi, lo) {
    let i = (Math.imul(lo ^ hi, 0x9e3779b1) >>> 0) & this.mask;
    while (this.count[i] !== 0 && (this.hi[i] !== hi || this.lo[i] !== lo)) i = (i + 1) & this.mask;
    return i;
  }
  add(hi, lo) {
    const i = this.slot(hi, lo);
    if (this.count[i] === 0) {
      if (++this.used > this.size * 0.75) throw new Error('Counter full; raise bits');
      this.hi[i] = hi;
      this.lo[i] = lo;
    }
    this.count[i]++;
  }
  get(hi, lo) {
    return this.count[this.slot(hi, lo)];
  }
  serialize() {
    return Buffer.concat([Buffer.from(this.hi.buffer), Buffer.from(this.lo.buffer), Buffer.from(this.count.buffer)]);
  }
  static deserialize(buf) {
    const n = buf.length / 12;
    const c = new Counter(Math.log2(n));
    const copy = (off) => new Uint32Array(buf.buffer.slice(buf.byteOffset + off, buf.byteOffset + off + n * 4));
    c.hi = copy(0);
    c.lo = copy(n * 4);
    c.count = copy(n * 8);
    c.used = c.count.reduce((a, v) => a + (v ? 1 : 0), 0);
    return c;
  }
}

const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const textDecoder = new TextDecoder();

async function buildUsage() {
  const files = (await listBucket('v2/compiled_contracts_signatures/')).slice(0, LIMIT);
  log(`phase A: ${files.length} usage files`);
  const counter = new Counter(24);
  let rows = 0;
  let done = 0;
  const t0 = Date.now();
  await pool(files, CONCURRENCY, async ({ key }) => {
    await readRemoteParquet(
      `https://export.sourcify.dev/${key}`,
      ['signature_hash_32', 'signature_type'],
      (batch) => {
        for (const [hash, type] of batch) {
          rows++;
          // signature_type is a short enum string; only function selectors matter for calldata.
          const t = typeof type === 'string' ? type : textDecoder.decode(type);
          if (t !== 'function') continue;
          counter.add(u32(hash, 0), u32(hash, 4));
        }
      },
      { utf8: false },
    );
    done++;
    if (done % 10 === 0 || done === files.length) {
      log(`  ${done}/${files.length} files, ${(rows / 1e6).toFixed(1)}M rows, ${(counter.used / 1e6).toFixed(2)}M distinct functions, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    }
  });
  if (LIMIT === Infinity) {
    await ensureDir(USAGE_CACHE);
    await writeFile(USAGE_CACHE, counter.serialize());
  }
  return counter;
}

// ---------------------------------------------------------------------------------------------
// Canonical ABI signature validation: name(type,type,...) with valid Solidity ABI types.
const NAME_RE = /^[A-Za-z_$][A-Za-z0-9_$]{0,99}$/;
const BASE_RE = /^(address|bool|string|bytes([1-9]|[12][0-9]|3[0-2])?|u?int(8|16|24|32|40|48|56|64|72|80|88|96|104|112|120|128|136|144|152|160|168|176|184|192|200|208|216|224|232|240|248|256)?|function)$/;

function splitTop(s) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (depth < 0) return null;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (depth !== 0) return null;
  out.push(cur);
  return out;
}

function validType(t) {
  const arr = /^(.*?)((\[\d*\])+)$/.exec(t);
  const base = arr ? arr[1] : t;
  if (arr && /\[0\]/.test(arr[2])) return false;
  if (base.startsWith('(') && base.endsWith(')')) {
    const inner = base.slice(1, -1);
    if (inner === '') return true;
    const parts = splitTop(inner);
    return !!parts && parts.every(validType);
  }
  return BASE_RE.test(base);
}

export function validSignature(sig) {
  if (sig.length > 400) return false;
  const open = sig.indexOf('(');
  if (open <= 0 || !sig.endsWith(')')) return false;
  if (!NAME_RE.test(sig.slice(0, open))) return false;
  const inner = sig.slice(open + 1, -1);
  if (inner === '') return true;
  const parts = splitTop(inner);
  return !!parts && parts.every(validType);
}

/** Names typical of spam deployments that collide with popular selectors. */
const JUNK_RE = /(\d{6,}|_tg_|tg_inv|^func_\d|^f[0-9a-f]{7,}$|^[a-z]?[0-9a-f]{10,}$|\$\$|_{3,}|^z\d|^x0{4,})/i;
export const looksJunk = (sig) => JUNK_RE.test(sig.slice(0, sig.indexOf('(')));

// ---------------------------------------------------------------------------------------------
async function buildDb(counter) {
  const files = (await listBucket('v2/signatures/')).slice(0, LIMIT);
  log(`phase B: ${files.length} signature files, min verified uses ${MIN_COUNT}`);
  /** selector -> [{ sig, count, junk }] (kept to MAX_PER_SELECTOR best) */
  const bySelector = new Map();
  const stats = { texts: 0, invalid: 0, notFunctionOrUnused: 0, belowMin: 0, kept: 0 };
  const rank = (a, b) => Number(a.junk) - Number(b.junk) || b.count - a.count || a.sig.length - b.sig.length;

  await pool(files, CONCURRENCY, async ({ key }) => {
    await readRemoteParquet(`https://export.sourcify.dev/${key}`, ['signature'], (batch) => {
      for (const [sig] of batch) {
        stats.texts++;
        if (typeof sig !== 'string' || !validSignature(sig)) {
          stats.invalid++;
          continue;
        }
        const h = keccak_256(new TextEncoder().encode(sig));
        const hi = u32(h, 0);
        const count = counter.get(hi, u32(h, 4));
        if (count === 0) {
          stats.notFunctionOrUnused++;
          continue;
        }
        if (count < MIN_COUNT) {
          stats.belowMin++;
          continue;
        }
        const entry = { sig, count, junk: looksJunk(sig) };
        const list = bySelector.get(hi);
        if (!list) {
          bySelector.set(hi, [entry]);
        } else {
          list.push(entry);
          list.sort(rank);
          if (list.length > MAX_PER_SELECTOR) list.length = MAX_PER_SELECTOR;
        }
      }
    });
    log(`  ${key.split('/').pop()} done (${(stats.texts / 1e6).toFixed(1)}M texts, ${bySelector.size} selectors)`);
  });

  // Drop junk alternatives when a real name exists; keep junk only if it's all there is.
  const entries = new Map();
  for (const [sel, all] of bySelector) {
    let list = all.sort(rank);
    if (!list[0].junk) list = list.filter((e) => !e.junk);
    stats.kept += list.length;
    entries.set(sel, list.map((e) => e.sig));
  }
  const selectors = [...entries.keys()];
  const raw = encodeSelectorDb(entries);
  const gz = gzipSync(raw, { level: 9 });

  const outBin = resolve(OUT_DIR, 'selectors.bin.gz');
  await ensureDir(outBin);
  await writeFile(outBin, gz);
  const meta = {
    format: 'AWSEL001',
    generatedAt: new Date().toISOString(),
    source: 'Sourcify parquet export v2 (signatures, compiled_contracts_signatures)',
    minVerifiedUses: MIN_COUNT,
    maxPerSelector: MAX_PER_SELECTOR,
    selectors: selectors.length,
    signatures: stats.kept,
    rawBytes: raw.length,
    gzipBytes: gz.length,
    stats,
  };
  await writeFile(resolve(OUT_DIR, 'selectors.meta.json'), JSON.stringify(meta, null, 2) + '\n');
  log(`wrote ${outBin}: ${selectors.length} selectors, ${stats.kept} signatures, ${(raw.length / 1e6).toFixed(1)} MB raw, ${(gz.length / 1e6).toFixed(1)} MB gzip`);
  log(JSON.stringify(stats));
}

let counter;
if (!args.refresh && !args.limit) {
  try {
    counter = Counter.deserialize(await readFile(USAGE_CACHE));
    log(`phase A: using cached usage counts (${(counter.used / 1e6).toFixed(2)}M functions); --refresh to rebuild`);
  } catch {
    counter = null;
  }
}
counter ??= await buildUsage();

if (args.histogram) {
  const h = new Map();
  for (const c of counter.count) if (c) h.set(Math.min(c, 1000), (h.get(Math.min(c, 1000)) ?? 0) + 1);
  for (const k of [1, 2, 3, 5, 10, 100, 1000]) {
    let n = 0;
    for (const [c, v] of h) if (c >= k) n += v;
    log(`functions with >= ${k} verified uses: ${n}`);
  }
}

await buildDb(counter);
