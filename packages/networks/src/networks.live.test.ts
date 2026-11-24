/**
 * Live checks against real RPCs. Skipped by default; run with:
 *   $env:LIVE='1'; pnpm test networks.live
 */
import { describe, expect, it } from 'vitest';
import { createPublicClient, erc20Abi, http } from 'viem';
import { DEFAULT_TOKENS, getBuiltinNetwork, NETWORKS } from './index.js';

describe.skipIf(!process.env.LIVE)('live network config', () => {
  for (const net of NETWORKS) {
    for (const url of net.rpcUrls) {
      it(`${net.name}: ${url} reports chainId ${net.chainId}`, async () => {
        const client = createPublicClient({ transport: http(url, { timeout: 15_000 }) });
        expect(await client.getChainId()).toBe(net.chainId);
      });
    }
  }

  for (const t of DEFAULT_TOKENS) {
    it(`token ${t.symbol} on ${t.chainId} matches on-chain symbol/decimals`, async () => {
      const net = getBuiltinNetwork(t.chainId)!;
      const client = createPublicClient({ chain: net.chain, transport: http(net.rpcUrls[0]) });
      const [symbol, decimals] = await Promise.all([
        client.readContract({ address: t.address, abi: erc20Abi, functionName: 'symbol' }),
        client.readContract({ address: t.address, abi: erc20Abi, functionName: 'decimals' }),
      ]);
      expect({ symbol, decimals }).toEqual({ symbol: t.symbol, decimals: t.decimals });
    });
  }
});
