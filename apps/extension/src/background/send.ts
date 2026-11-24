/**
 * Send flow: prepare (validate + estimate) → user reviews the exact transaction → confirm (sign + send).
 * The background signs exactly what was prepared and shown; the UI only refers to it by id.
 */
import { isContractCode } from '@ananth-wallet/decoder';
import { network as getNetwork } from './network-registry';
import {
  createWalletClient,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  isAddress,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import { publicActionsL2 } from 'viem/op-stack';
import { AmountError, formatAmount, parseAmount } from '../shared/format';
import type { PreparedTx, SendInput, Warning } from '../shared/messages';
import { publicClient, transport } from './rpc';
import { requireKeyring } from './session';
import { addActivity, sameAddress } from './store';
import { findToken } from './tokens';

const TTL_MS = 5 * 60_000;
const pending = new Map<string, PreparedTx>();

export class SendError extends Error {}

/** Validate a typed recipient address, including the EIP-55 checksum when mixed-case. */
export function parseRecipient(input: string): Address {
  const s = input.trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(s)) throw new SendError('Not a valid address');
  const mixed = s.slice(2) !== s.slice(2).toLowerCase() && s.slice(2) !== s.slice(2).toUpperCase();
  if (mixed && !isAddress(s, { strict: true })) {
    throw new SendError('Address checksum does not match. Check it for typos.');
  }
  const address = getAddress(s);
  if (address === zeroAddress) throw new SendError('Cannot send to the zero address');
  return address;
}

function shortError(e: unknown): string {
  const msg = (e as { shortMessage?: string }).shortMessage ?? (e as Error).message ?? String(e);
  return msg.split('\n')[0]!.slice(0, 200);
}

export async function prepareSend(input: SendInput, ownAccounts: Address[]): Promise<PreparedTx> {
  const net = getNetwork(input.chainId);
  const client = publicClient(input.chainId);
  if (!ownAccounts.some((a) => sameAddress(a, input.from))) {
    throw new SendError('Sender is not an account in this wallet');
  }
  const from = getAddress(input.from);
  const recipient = parseRecipient(input.to);
  const warnings: Warning[] = [];

  const [nativeBalance, recipientCode, fees] = await Promise.all([
    client.getBalance({ address: from }),
    client.getCode({ address: recipient }),
    client.estimateFeesPerGas(),
  ]);

  let asset: PreparedTx['asset'];
  let txTo: Address;
  let data: Hex | undefined;
  let value = 0n;
  let amount: bigint;

  if (input.asset.kind === 'native') {
    asset = { ...net.nativeCurrency, address: null };
    txTo = recipient;
    amount = input.max ? 0n : parseAmountOrThrow(input.amount, asset.decimals);
    value = amount;
    // Check before gas estimation, which would otherwise fail with a raw RPC error.
    if (value > nativeBalance) {
      throw new SendError(
        `Not enough ${asset.symbol}: you have ${formatAmount(nativeBalance, asset.decimals)}`,
      );
    }
  } else {
    const token = await findToken(input.chainId, input.asset.address);
    if (!token) throw new SendError('Unknown token. Add it first.');
    if (sameAddress(recipient, token.address)) {
      throw new SendError(
        `That is the ${token.symbol} contract itself. Tokens sent there are usually lost forever.`,
      );
    }
    asset = { symbol: token.symbol, decimals: token.decimals, address: token.address };
    const tokenBalance = await client.readContract({
      address: token.address,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [from],
    });
    amount = input.max ? tokenBalance : parseAmountOrThrow(input.amount, token.decimals);
    if (amount === 0n) throw new SendError(`You have no ${token.symbol} to send`);
    if (amount > tokenBalance) {
      throw new SendError(
        `Not enough ${token.symbol}: you have ${formatAmount(tokenBalance, token.decimals)}`,
      );
    }
    txTo = token.address;
    data = encodeFunctionData({
      abi: erc20Abi,
      functionName: 'transfer',
      args: [recipient, amount],
    });
  }

  let gas: bigint;
  try {
    gas = await client.estimateGas({ account: from, to: txTo, value, data });
  } catch (e) {
    throw new SendError(`This transfer would fail: ${shortError(e)}`);
  }
  if (data) gas = (gas * 12n) / 10n; // headroom for contract calls

  let l1Fee: bigint | null = null;
  if (net.opStack) {
    l1Fee = await client
      .extend(publicActionsL2())
      .estimateL1Fee({ account: from, to: txTo, value, data, chain: net.chain });
  }
  // Worst case: L2 gas at maxFeePerGas, plus L1 data fee with 25% headroom.
  const maxFee = gas * fees.maxFeePerGas + (l1Fee ? (l1Fee * 125n) / 100n : 0n);
  const sym = net.nativeCurrency.symbol;
  const dec = net.nativeCurrency.decimals;

  if (input.asset.kind === 'native') {
    if (input.max) {
      value = nativeBalance - maxFee;
      if (value <= 0n) throw new SendError(`Balance is too low to cover the network fee`);
      amount = value;
    } else if (value + maxFee > nativeBalance) {
      throw new SendError(
        `Not enough ${sym} for amount + network fee: you have ${formatAmount(nativeBalance, dec)}`,
      );
    }
  } else if (maxFee > nativeBalance) {
    throw new SendError(
      `Not enough ${sym} for the network fee (up to ${formatAmount(maxFee, dec)})`,
    );
  }

  // An EIP-7702 delegated account is still a personal account, not a contract.
  if (isContractCode(recipientCode)) {
    warnings.push({
      level: 'warning',
      message:
        'The recipient is a contract, not a personal account. Make sure it can receive this asset.',
    });
  }
  if (sameAddress(recipient, from)) {
    warnings.push({ level: 'info', message: 'You are sending to the same account.' });
  } else if (ownAccounts.some((a) => sameAddress(a, recipient))) {
    warnings.push({ level: 'info', message: 'The recipient is another account in this wallet.' });
  }
  if (net.testnet) warnings.push({ level: 'info', message: `${net.name} is a testnet.` });

  const prepared: PreparedTx = {
    id: crypto.randomUUID(),
    chainId: input.chainId,
    from,
    recipient,
    asset,
    amount: amount.toString(),
    tx: {
      to: txTo,
      value: value.toString(),
      data: data ?? null,
      gas: gas.toString(),
      maxFeePerGas: fees.maxFeePerGas.toString(),
      maxPriorityFeePerGas: fees.maxPriorityFeePerGas.toString(),
    },
    maxFee: maxFee.toString(),
    l1Fee: l1Fee?.toString() ?? null,
    warnings,
    expiresAt: Date.now() + TTL_MS,
  };
  prunePending();
  pending.set(prepared.id, prepared);
  return prepared;
}

function parseAmountOrThrow(s: string, decimals: number): bigint {
  try {
    return parseAmount(s, decimals);
  } catch (e) {
    if (e instanceof AmountError) throw new SendError(e.message);
    throw e;
  }
}

function prunePending(): void {
  const now = Date.now();
  for (const [id, p] of pending) if (p.expiresAt < now) pending.delete(id);
}

/**
 * Sign locally and broadcast exactly these fields (decimal-string amounts). Used by the
 * popup's Send flow and by approved dapp transactions. `to: null` deploys a contract.
 */
export async function signAndSend(tx: {
  chainId: number;
  from: Address;
  to: Address | null;
  value: string;
  data: Hex | null;
  gas: string;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
}): Promise<Hex> {
  const keyring = await requireKeyring();
  const net = getNetwork(tx.chainId);
  const account = keyring.getSigner(tx.from);
  const wallet = createWalletClient({
    account,
    chain: net.chain,
    transport: transport(tx.chainId),
  });
  try {
    return await wallet.sendTransaction({
      to: tx.to,
      value: BigInt(tx.value),
      data: tx.data ?? undefined,
      gas: BigInt(tx.gas),
      maxFeePerGas: BigInt(tx.maxFeePerGas),
      maxPriorityFeePerGas: BigInt(tx.maxPriorityFeePerGas),
    });
  } catch (e) {
    throw new SendError(`Sending failed: ${shortError(e)}`);
  }
}

export { shortError };

export function discardPrepared(id: string): void {
  pending.delete(id);
}

export async function confirmSend(id: string): Promise<{ hash: Hex }> {
  const p = pending.get(id);
  pending.delete(id); // single use, even if sending fails
  if (!p || p.expiresAt < Date.now()) {
    throw new SendError('This review expired. Please review the transaction again.');
  }
  const hash = await signAndSend({
    chainId: p.chainId,
    from: p.from,
    to: p.tx.to,
    value: p.tx.value,
    data: p.tx.data,
    gas: p.tx.gas,
    maxFeePerGas: p.tx.maxFeePerGas,
    maxPriorityFeePerGas: p.tx.maxPriorityFeePerGas,
  });

  await addActivity({
    hash,
    chainId: p.chainId,
    from: p.from,
    recipient: p.recipient,
    asset: p.asset,
    amount: p.amount,
    status: 'pending',
    createdAt: Date.now(),
  });
  return { hash };
}
