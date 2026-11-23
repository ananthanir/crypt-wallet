/**
 * Live check of the known-contract list. Skipped by default; run with:
 *   $env:LIVE='1'; pnpm test contracts.live
 * Asserts each address has code on every chain it is listed for, and prints the
 * Sourcify-verified contract name where available so labels can be eyeballed.
 */
import { describe, expect, it } from 'vitest';
import { createPublicClient, http } from 'viem';
import { NETWORKS } from '../../networks/src/index';
import { KNOWN_CONTRACTS } from './contracts';

const MAINNETS = NETWORKS.filter((n) => !n.testnet);

async function sourcifyName(chainId: number, address: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://sourcify.dev/server/v2/contract/${chainId}/${address}?fields=compilation`,
      { signal: AbortSignal.timeout(10_000) },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { compilation?: { name?: string } };
    return json.compilation?.name ?? null;
  } catch {
    return null;
  }
}

describe.skipIf(!process.env.LIVE)('known contracts on-chain', () => {
  for (const c of KNOWN_CONTRACTS) {
    const chains = c.chains === 'all' ? MAINNETS.map((n) => n.chainId) : c.chains;
    for (const chainId of chains) {
      const net = NETWORKS.find((n) => n.chainId === chainId)!;
      it(`${c.name} has code on ${net.name}`, async () => {
        const client = createPublicClient({ transport: http(net.rpcUrls[0], { timeout: 15_000 }) });
        const code = await client.getCode({ address: c.address });
        expect(code && code !== '0x', `${c.address} on ${net.name}`).toBe(true);
        const name = await sourcifyName(chainId, c.address);
        console.warn(`[${net.name}] ${c.name} → Sourcify: ${name ?? '(not verified on Sourcify)'}`);
      });
    }
  }
});
