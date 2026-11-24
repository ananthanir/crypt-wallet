// Snapshot of known EVM chains from ethereum-lists/chains (MIT), trimmed for the wallet.
//   node scripts/data/build-chains.mjs
// Output: packages/networks/src/data/chains.json
//
// Kept: chain ID, name, short name, native currency, first explorer, testnet guess.
// Deliberately NOT kept: RPC URLs. Community-listed RPCs change often and can be malicious;
// the wallet only uses RPCs that are built in or that the user adds.
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { cleanText, ensureDir, fetchRetry, log, ROOT } from './lib.mjs';

const SOURCE = 'https://chainid.network/chains.json';
const OUT = resolve(ROOT, 'packages', 'networks', 'src', 'data', 'chains.json');

const clean = cleanText;

const chains = await (await fetchRetry(SOURCE)).json();
log(`fetched ${chains.length} chains`);

const out = [];
for (const c of chains) {
  if (!Number.isSafeInteger(c.chainId) || c.chainId <= 0) continue;
  if (c.status === 'deprecated') continue;
  const cur = c.nativeCurrency ?? {};
  if (!Number.isInteger(cur.decimals) || cur.decimals < 0 || cur.decimals > 36) continue;
  const explorer = (c.explorers ?? []).find((e) => typeof e.url === 'string' && e.url.startsWith('https://'));
  const name = clean(c.name, 60);
  if (!name) continue;
  out.push([
    c.chainId,
    name,
    clean(c.shortName, 20),
    clean(cur.symbol, 12),
    cur.decimals,
    explorer ? explorer.url.replace(/\/+$/, '') : '',
    // Name-based only: many mainnets (e.g. Gnosis) also list faucets.
    /test|sepolia|goerli|holesky|hoodi|devnet/i.test(`${c.name} ${c.network ?? ''}`) ? 1 : 0,
  ]);
}
out.sort((a, b) => a[0] - b[0]);

const doc = {
  source: SOURCE,
  license: 'MIT (ethereum-lists/chains)',
  generatedAt: new Date().toISOString(),
  fields: ['chainId', 'name', 'shortName', 'symbol', 'decimals', 'explorer', 'testnet'],
  chains: out,
};
await ensureDir(OUT);
await writeFile(OUT, JSON.stringify(doc) + '\n');
log(`wrote ${OUT}: ${out.length} chains, ${(JSON.stringify(doc).length / 1024).toFixed(0)} KB`);
