/**
 * Edited fees, end to end: prepare or receive a transaction, change its fee, confirm, then
 * decode the signed bytes that would have been broadcast. The RPC and extension storage are
 * stand-ins; the signing is real, with the public Anvil test wallet.
 */
import { Keyring } from '@ananth-wallet/vault';
import {
  encodeFunctionData,
  erc20Abi,
  pad,
  parseTransaction,
  type Address,
  type Hex,
  type TransactionSerialized,
} from 'viem';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeeSettings } from '../shared/messages';
import { nextApproval, setApprovalFees, settleApproval } from './approvals';
import { sendTransaction } from './dapp-sign';
import { saveCustomNetwork } from './network-registry';
import { grantSite, revokeSite, setSiteAccounts } from './permissions';
import { confirmSend, prepareSend, setPreparedFees } from './send';
import { lock, setUnlocked } from './session';
import { updateCustomTokens, updatePrefs } from './store';

/** A custom network without Multicall3, so every read is a plain RPC call. */
const CHAIN = 1337;

const ME: Address = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const BOB: Address = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const ETH = 10n ** 18n;
const GWEI = 10n ** 9n;

// The fake network: base fee 2 gwei and a suggested tip of 1 gwei.
let balance = 10n * ETH;
let broadcast: Hex[] = [];
let tokenBalance = 500n * ETH;
const hex = (n: bigint) => `0x${n.toString(16)}`;

function answer(method: string, params: unknown[]): unknown {
  switch (method) {
    case 'eth_chainId':
      return hex(BigInt(CHAIN));
    case 'eth_getBalance':
      return hex(balance);
    case 'eth_getCode':
      return '0x';
    case 'eth_estimateGas':
      return hex(21_000n);
    case 'eth_maxPriorityFeePerGas':
      return hex(GWEI);
    case 'eth_getBlockByNumber':
      return { number: '0x100', baseFeePerGas: hex(2n * GWEI), timestamp: '0x1', transactions: [] };
    case 'eth_getTransactionCount':
      return '0x7';
    case 'eth_call': // only balanceOf is asked: the token balance
      return pad(hex(tokenBalance) as Hex);
    case 'eth_sendRawTransaction':
      broadcast.push(params[0] as Hex);
      return `0x${'aa'.repeat(32)}`;
    default:
      return undefined;
  }
}

function storageArea() {
  const data: Record<string, unknown> = {};
  return {
    async get(keys: string | string[]) {
      return Object.fromEntries([keys].flat().map((k) => [k, structuredClone(data[k])]));
    },
    async set(values: Record<string, unknown>) {
      Object.assign(data, structuredClone(values));
    },
    async remove(key: string) {
      delete data[key];
    },
  };
}

beforeAll(async () => {
  vi.stubGlobal('chrome', {
    storage: { local: storageArea(), session: storageArea() },
    alarms: { create: async () => {}, clear: async () => {} },
    runtime: { getURL: (p: string) => `chrome-extension://test/${p}` },
    windows: {
      create: async () => ({ id: 1 }),
      update: async () => ({}),
      getLastFocused: async () => ({}),
      remove: async () => {},
    },
  });
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const { id, method, params } = JSON.parse(init.body as string) as {
      id: number;
      method: string;
      params: unknown[];
    };
    const result = answer(method, params);
    const body =
      result === undefined
        ? { jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found' } }
        : { jsonrpc: '2.0', id, result };
    return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
  });
  const { keyring } = await Keyring.create(
    'test-password-123',
    'test test test test test test test test test test test junk',
    { N: 2 ** 10 }, // fast key derivation, for tests only
  );
  await setUnlocked(keyring);
  await saveCustomNetwork({
    chainId: CHAIN,
    name: 'Test chain',
    rpcUrl: 'http://127.0.0.1:1', // never reached: fetch is replaced above
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    explorerUrl: null,
    testnet: false,
    multicall3: false,
    addedAt: 0,
    addedBy: 'user',
  });
  await updatePrefs({ chainId: CHAIN });
});
beforeEach(() => {
  balance = 10n * ETH;
  broadcast = [];
});
afterAll(async () => {
  await lock();
  vi.unstubAllGlobals();
});

const signed = () => {
  expect(broadcast).toHaveLength(1);
  return parseTransaction(broadcast[0] as TransactionSerialized);
};

const CUSTOM: FeeSettings = {
  gas: '30000',
  maxFeePerGas: String(5n * GWEI),
  maxPriorityFeePerGas: String((3n * GWEI) / 2n),
};

describe('the wallet’s own Send', () => {
  const prepare = (max = false) =>
    prepareSend(
      { chainId: CHAIN, from: ME, to: BOB, asset: { kind: 'native' }, amount: '1', max },
      [ME],
    );

  it('starts from the suggested fee', async () => {
    const p = await prepare();
    expect(p.fees).toEqual({
      suggested: {
        gas: '21000',
        maxFeePerGas: String((34n * GWEI) / 10n), // 1.2 × base fee + tip
        maxPriorityFeePerGas: String(GWEI),
      },
      estimatedGas: '21000',
      baseFeePerGas: String(2n * GWEI),
      edited: false,
    });
    expect(p.warnings).toEqual([]);
  });

  it('signs exactly the edited fee that was shown', async () => {
    const p = await prepare();
    const edited = await setPreparedFees(p.id, CUSTOM);
    expect(edited.maxFee).toBe(String(30_000n * 5n * GWEI));
    expect(edited.fees.edited).toBe(true);
    expect(edited.amount).toBe(String(ETH));
    await confirmSend(p.id);
    expect(signed()).toMatchObject({
      to: BOB.toLowerCase(),
      value: ETH,
      nonce: 7,
      gas: 30_000n,
      maxFeePerGas: 5n * GWEI,
      maxPriorityFeePerGas: (3n * GWEI) / 2n,
    });
  });

  it('moves a "Max" amount with the fee, so it still fits the balance', async () => {
    const p = await prepare(true);
    expect(p.sendsMax).toBe(true);
    const edited = await setPreparedFees(p.id, CUSTOM);
    const left = 10n * ETH - 30_000n * 5n * GWEI;
    expect(edited.amount).toBe(String(left));
    await confirmSend(p.id);
    expect(signed().value).toBe(left);
  });

  it.each([
    [{ ...CUSTOM, maxPriorityFeePerGas: String(6n * GWEI) }, /priority fee cannot be higher/],
    [{ ...CUSTOM, gas: '100' }, /at least 21,000/],
    [{ ...CUSTOM, gas: '3e4' }, /whole numbers/],
    [{ ...CUSTOM, maxFeePerGas: String(10n ** 15n) }, /Not enough ETH/], // beyond the balance
  ])('refuses %o and keeps what was shown', async (bad, message) => {
    const p = await prepare();
    await expect(setPreparedFees(p.id, bad)).rejects.toThrow(message);
    await confirmSend(p.id);
    expect(signed()).toMatchObject({ gas: 21_000n, maxFeePerGas: (34n * GWEI) / 10n });
  });

  it('cannot edit a transaction that was already sent', async () => {
    const p = await prepare();
    await confirmSend(p.id);
    await expect(setPreparedFees(p.id, CUSTOM)).rejects.toThrow(/expired/);
  });
});

describe('a token Send', () => {
  const TOKEN: Address = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
  const prepare = (address: Address, amount: string, max = false) =>
    prepareSend(
      { chainId: CHAIN, from: ME, to: BOB, asset: { kind: 'erc20', address }, amount, max },
      [ME],
    );

  beforeAll(() =>
    updateCustomTokens(CHAIN, () => [
      { chainId: CHAIN, address: TOKEN, symbol: 'TST', name: 'Test token', decimals: 18 },
    ]),
  );
  beforeEach(() => {
    tokenBalance = 500n * ETH;
  });

  it('calls the token contract with the amount, and pays only the fee in ETH', async () => {
    const p = await prepare(TOKEN, '12.5');
    expect(p.amount).toBe(String((25n * ETH) / 2n));
    expect(p.sendsMax).toBe(false);
    await confirmSend(p.id);
    const tx = signed();
    expect(tx.to).toBe(TOKEN.toLowerCase());
    expect(tx.value ?? 0n).toBe(0n);
    expect(tx.data).toBe(
      encodeFunctionData({
        abi: erc20Abi,
        functionName: 'transfer',
        args: [BOB, (25n * ETH) / 2n],
      }),
    );
    expect(tx.gas).toBe((21_000n * 12n) / 10n); // the estimate plus a margin for contract calls
  });

  it('sends the whole token balance for "Max"', async () => {
    const p = await prepare(TOKEN, '', true);
    expect(p.amount).toBe(String(500n * ETH));
  });

  it('refuses more than the token balance', async () => {
    tokenBalance = ETH;
    await expect(prepare(TOKEN, '2')).rejects.toThrow(/Not enough TST: you have 1/);
  });

  it('refuses a token that was never added', async () => {
    await expect(prepare(BOB, '1')).rejects.toThrow('Unknown token. Add it first.');
  });
});

describe('a dapp transaction', () => {
  const origin = 'https://app.example';
  /** Ask like a dapp would, and wait until it is in the approval queue. */
  async function ask() {
    await grantSite(origin, [ME]);
    const result = sendTransaction(origin, [{ from: ME, to: BOB, value: hex(ETH) }]);
    const view = await vi.waitFor(() => {
      const v = nextApproval();
      if (!v || v.type !== 'transaction') throw new Error('not queued yet');
      return v;
    });
    return { result, view };
  }

  it('signs the fee as edited in the approval window', async () => {
    const { result, view } = await ask();
    expect(view.tx.fees.edited).toBe(false);

    await expect(setApprovalFees(view.id, { ...CUSTOM, gas: '1' })).rejects.toThrow(/21,000/);
    const next = await setApprovalFees(view.id, CUSTOM);
    expect(next.type === 'transaction' && next.tx).toMatchObject({
      ...CUSTOM,
      maxFee: String(30_000n * 5n * GWEI),
    });
    expect(nextApproval()).toEqual(next);

    await settleApproval(view.id, true);
    await expect(result).resolves.toMatch(/^0xaa/);
    expect(signed()).toMatchObject({
      value: ETH,
      gas: 30_000n,
      maxFeePerGas: 5n * GWEI,
      maxPriorityFeePerGas: (3n * GWEI) / 2n,
    });
    await expect(setApprovalFees(view.id, CUSTOM)).rejects.toThrow(/no longer pending/);
  });

  it('warns about risky settings and an uncovered fee, and clears the warnings again', async () => {
    const { result, view } = await ask();
    balance = ETH; // now exactly the amount: nothing left for any fee
    const risky = await setApprovalFees(view.id, {
      gas: '21000',
      maxFeePerGas: String(100n * GWEI),
      maxPriorityFeePerGas: String(90n * GWEI),
    });
    const messages = risky.type === 'transaction' ? risky.tx.warnings.map((w) => w.message) : [];
    expect(messages.join(' ')).toMatch(/times the suggested fee/);
    expect(messages.join(' ')).toMatch(/Not enough ETH/);

    balance = 10n * ETH;
    const back = await setApprovalFees(view.id, view.tx.fees.suggested);
    expect(back.type === 'transaction' && back.tx.warnings).toEqual(view.tx.warnings);
    expect(back.type === 'transaction' && back.tx.fees.edited).toBe(false);

    const rejected = expect(result).rejects.toThrow(/rejected/);
    await settleApproval(view.id, false);
    await rejected;
    expect(broadcast).toEqual([]);
  });

  it('drops a waiting request when the site is disconnected', async () => {
    const { result, view } = await ask();
    const rejected = expect(result).rejects.toThrow(/rejected/);
    await revokeSite(origin);
    await rejected;
    expect(nextApproval()).toBeNull();
    await expect(settleApproval(view.id, true)).rejects.toThrow(/no longer pending/);
    expect(broadcast).toEqual([]);
  });

  it('drops a waiting request when its account is taken from the site', async () => {
    const { result } = await ask();
    const rejected = expect(result).rejects.toThrow(/rejected/);
    await setSiteAccounts(origin, [BOB]);
    await rejected;
    expect(nextApproval()).toBeNull();
    expect(broadcast).toEqual([]);
  });

  it('checks the site still has the account when the user confirms', async () => {
    const { result, view } = await ask();
    await grantSite(origin, [BOB]); // changed without going through the usual paths
    const refused = expect(result).rejects.toThrow(/not connected to account/);
    await expect(settleApproval(view.id, true)).rejects.toThrow(/not connected to account/);
    await refused;
    expect(broadcast).toEqual([]);
  });
});
