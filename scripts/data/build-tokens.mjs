// Token metadata snapshot from ethereum-lists/tokens (MIT).
//   node scripts/data/build-tokens.mjs
// Output: packages/networks/src/data/tokens.json  { "<chainId>": [[address, symbol, decimals, name], ...] }
//
// Used only for offline symbol/decimals of an address the wallet is already looking at (e.g. in
// a decoded transaction). Being listed is NOT a mark of trust: these tokens are not shown in
// balances or labelled as well-known; only the hand-verified DEFAULT_TOKENS are.
import { execFileSync } from 'node:child_process';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { cleanText, ensureDir, fetchRetry, log, RAW_DIR, ROOT } from './lib.mjs';

const TARBALL = 'https://codeload.github.com/ethereum-lists/tokens/tar.gz/refs/heads/master';
const NETWORKS = { eth: 1, arb: 42161 };
const OUT = resolve(ROOT, 'packages', 'networks', 'src', 'data', 'tokens.json');
const workDir = resolve(RAW_DIR, 'tokens');

/** EIP-55 checksum, so listed addresses can be compared exactly. */
function checksum(addr) {
  const lower = addr.toLowerCase().slice(2);
  const hash = Buffer.from(keccak_256(new TextEncoder().encode(lower))).toString('hex');
  let out = '0x';
  for (let i = 0; i < 40; i++) out += parseInt(hash[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
  return out;
}

const clean = cleanText;

await rm(workDir, { recursive: true, force: true });
await ensureDir(resolve(workDir, 'x'));
const tgz = resolve(RAW_DIR, 'tokens.tar.gz');
const buf = Buffer.from(await (await fetchRetry(TARBALL)).arrayBuffer());
await writeFile(tgz, buf);
log(`downloaded ${(buf.length / 1e6).toFixed(1)} MB`);
// tar ships with Windows 10+, macOS and Linux.
execFileSync('tar', ['-xzf', tgz, '-C', workDir], { stdio: 'inherit' });
const [top] = await readdir(workDir);

const result = {};
for (const [folder, chainId] of Object.entries(NETWORKS)) {
  const dir = resolve(workDir, top, 'tokens', folder);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json'));
  const seen = new Set();
  const list = [];
  let skipped = 0;
  for (const f of files) {
    try {
      const t = JSON.parse(await readFile(resolve(dir, f), 'utf8'));
      if (!/^0x[0-9a-fA-F]{40}$/.test(t.address)) throw new Error('address');
      const decimals = Number(t.decimals);
      if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) throw new Error('decimals');
      const symbol = clean(t.symbol, 12);
      if (!symbol) throw new Error('symbol');
      const address = checksum(t.address);
      if (seen.has(address)) continue;
      seen.add(address);
      list.push([address, symbol, decimals, clean(t.name, 40)]);
    } catch {
      skipped++;
    }
  }
  list.sort((a, b) => a[0].localeCompare(b[0]));
  result[chainId] = list;
  log(`${folder} (chain ${chainId}): ${list.length} tokens, ${skipped} skipped`);
}

const doc = {
  source: 'https://github.com/ethereum-lists/tokens',
  license: 'MIT (ethereum-lists/tokens)',
  generatedAt: new Date().toISOString(),
  fields: ['address', 'symbol', 'decimals', 'name'],
  tokens: result,
};
await ensureDir(OUT);
await writeFile(OUT, JSON.stringify(doc) + '\n');
await rm(workDir, { recursive: true, force: true });
log(`wrote ${OUT}: ${(JSON.stringify(doc).length / 1024).toFixed(0)} KB`);
