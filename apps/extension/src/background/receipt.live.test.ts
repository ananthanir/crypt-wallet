/**
 * Live check of the activity details against real RPCs. Skipped by default; run with:
 *   $env:LIVE='1'; pnpm test receipt.live
 * It reads a recent public transaction that moved a token, picked from a recent block.
 */
import { parseAbiItem, type Hex } from 'viem';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getTxDetails } from './receipt';
import { makeResolver } from './resolve';
import { publicClient } from './rpc';

const TRANSFER = parseAbiItem(
  'event Transfer(address indexed from, address indexed to, uint256 value)',
);

describe.skipIf(!process.env.LIVE)('live transaction details', () => {
  // The resolver reads your added tokens from extension storage: there are none here.
  beforeAll(() => vi.stubGlobal('chrome', { storage: { local: { get: async () => ({}) } } }));
  afterAll(() => vi.unstubAllGlobals());

  for (const { chainId, name, opStack } of [
    { chainId: 1, name: 'Ethereum', opStack: false },
    { chainId: 8453, name: 'Base', opStack: true },
  ]) {
    it(`${name}: reads fee, block, time and token transfers`, async () => {
      const client = publicClient(chainId);
      const block = (await client.getBlockNumber()) - 5n;
      const logs = await client.getLogs({ event: TRANSFER, fromBlock: block, toBlock: block });
      expect(logs.length).toBeGreaterThan(0);
      const hash = logs[0]!.transactionHash;

      const d = await getTxDetails(chainId, hash, makeResolver(chainId, []));
      console.warn(
        `${name} ${hash}: ${d.status}, block ${d.blockNumber}, fee ${d.fee} wei, ` +
          `L1 fee ${d.l1Fee}, ${d.transfers.length} transfer(s), first: ${d.transfers[0]?.amount}`,
      );
      expect(d.status).toBe('confirmed');
      expect(d.blockNumber).toBe(block.toString());
      expect(d.confirmations).toBeGreaterThanOrEqual(1);
      expect(Math.abs(Date.now() - d.minedAt!)).toBeLessThan(24 * 3600_000);
      expect(d.nonce).not.toBeNull();
      expect(BigInt(d.fee!)).toBeGreaterThan(0n);
      expect(d.transfers.length).toBeGreaterThan(0);
      if (opStack) expect(BigInt(d.l1Fee!)).toBeGreaterThan(0n);
      else expect(d.l1Fee).toBeNull();
    });

    it(`${name}: a made-up hash is "not found", not an error`, async () => {
      const hash: Hex = `0x${'5c'.repeat(32)}`;
      await expect(getTxDetails(chainId, hash, makeResolver(chainId, []))).resolves.toMatchObject({
        status: 'notFound',
      });
    });
  }
});
