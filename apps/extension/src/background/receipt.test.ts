import type { Resolver } from '@ananth-wallet/decoder';
import { encodeAbiParameters, pad, toEventSelector, toHex, type Address, type Hex } from 'viem';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getTxDetails, transfersFromLogs } from './receipt';

const ME: Address = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const BOB: Address = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const TOKEN: Address = '0x1111111111111111111111111111111111111111';
const HASH: Hex = `0x${'ab'.repeat(32)}`;

const TRANSFER = toEventSelector('Transfer(address,address,uint256)');
const SINGLE = toEventSelector('TransferSingle(address,address,address,uint256,uint256)');
const topic = (a: Address) => pad(a.toLowerCase() as Hex);
const word = (n: bigint) => pad(toHex(n));

const erc20Log = {
  address: TOKEN,
  topics: [TRANSFER, topic(ME), topic(BOB)] as Hex[],
  data: word(250_000_000n),
};

describe('transfersFromLogs', () => {
  it('reads ERC-20, ERC-721 and ERC-1155 transfers and skips other logs', () => {
    const logs = [
      erc20Log,
      { address: TOKEN, topics: [TRANSFER, topic(ME), topic(BOB), word(7n)], data: '0x' as Hex },
      {
        address: TOKEN,
        topics: [SINGLE, topic(ME), topic(ME), topic(BOB)],
        data: encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }], [9n, 3n]),
      },
      { address: TOKEN, topics: [word(1n)], data: '0x' as Hex }, // some other event
      { address: TOKEN, topics: [TRANSFER, topic(ME), topic(BOB)], data: '0x12' as Hex }, // broken
    ];
    expect(transfersFromLogs(logs)).toMatchObject([
      { kind: 'erc20', from: ME, to: BOB, value: 250_000_000n, quantity: null },
      { kind: 'erc721', from: ME, to: BOB, value: 7n, quantity: null },
      { kind: 'erc1155', from: ME, to: BOB, value: 9n, quantity: 3n },
    ]);
  });
});

describe('getTxDetails', () => {
  const resolver: Resolver = {
    token: async () => ({
      kind: 'erc20',
      symbol: 'USDC',
      decimals: 6,
      impersonates: { symbol: 'USDC', real: BOB },
    }),
    label: async (a) => (a === ME ? 'Account 1 (yours)' : null),
    isContract: async () => true,
  };

  const transaction = {
    hash: HASH,
    from: ME,
    to: TOKEN,
    nonce: '0x4',
    gas: '0x186a0',
    gasPrice: '0x77359400',
    value: '0x0',
    input: '0x',
    blockNumber: '0x64',
    type: '0x2',
  };
  const receipt = (status: '0x1' | '0x0') => ({
    transactionHash: HASH,
    from: ME,
    to: TOKEN,
    contractAddress: null,
    status,
    blockNumber: '0x64',
    gasUsed: '0xc350', // 50,000
    effectiveGasPrice: '0x3b9aca00', // 1 gwei
    logs: status === '0x1' ? [erc20Log] : [],
    type: '0x2',
  });

  /** Stand in for the RPC with these answers (null = "no such thing"). */
  function node(answers: { tx: unknown; receipt: unknown }) {
    const results: Record<string, unknown> = {
      eth_getTransactionByHash: answers.tx,
      eth_getTransactionReceipt: answers.receipt,
      eth_getBlockByNumber: { number: '0x64', timestamp: '0x6000', transactions: [] },
      eth_blockNumber: '0x66',
    };
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const { id, method } = JSON.parse(init.body as string) as { id: number; method: string };
      return new Response(JSON.stringify({ jsonrpc: '2.0', id, result: results[method] }), {
        headers: { 'Content-Type': 'application/json' },
      });
    });
  }
  afterEach(() => vi.unstubAllGlobals());

  it('reports a mined transaction: fee, block, confirmations and what moved', async () => {
    node({ tx: transaction, receipt: receipt('0x1') });
    const d = await getTxDetails(1, HASH, resolver, [ME]);
    expect(d).toMatchObject({
      status: 'confirmed',
      to: TOKEN,
      nonce: 4,
      gasLimit: '100000',
      gasUsed: '50000',
      gasPrice: '1000000000',
      fee: '50000000000000', // 50,000 gas × 1 gwei
      l1Fee: null,
      blockNumber: '100',
      minedAt: 0x6000 * 1000,
      confirmations: 3,
      moreTransfers: 0,
      transfers: [{ from: ME, to: BOB, amount: '250 USDC', copycat: true }],
    });
    expect(d.labels[ME]).toBe('Account 1 (yours)');
  });

  it('reports a reverted transaction as failed, still with its fee', async () => {
    node({ tx: transaction, receipt: receipt('0x0') });
    await expect(getTxDetails(1, HASH, resolver)).resolves.toMatchObject({
      status: 'failed',
      fee: '50000000000000',
      transfers: [],
    });
  });

  it('is pending while there is no receipt', async () => {
    node({ tx: { ...transaction, blockNumber: null }, receipt: null });
    await expect(getTxDetails(1, HASH, resolver)).resolves.toMatchObject({
      status: 'pending',
      nonce: 4,
      fee: null,
      blockNumber: null,
    });
  });

  it('is notFound when the node knows nothing about it', async () => {
    node({ tx: null, receipt: null });
    await expect(getTxDetails(1, HASH, resolver)).resolves.toMatchObject({
      status: 'notFound',
      to: null,
      nonce: null,
    });
  });

  it('fails, rather than saying notFound, when the RPC itself fails', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(getTxDetails(1, HASH, resolver)).rejects.toThrow();
  });
});
