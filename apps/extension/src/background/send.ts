/**
 * Send flow: prepare (validate + estimate) → user reviews the exact transaction → confirm (sign + send).
 * The background signs exactly what was prepared and shown; the UI only refers to it by id.
 */
import { isContractCode } from '@anfinia/decoder';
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
import { maxTotalFee, sameSettings, toSettings, withFeeWarnings } from '../shared/fees';
import { AmountError, formatAmount, parseAmount } from '../shared/format';
import type { FeeContext, FeeSettings, PreparedTx, SendInput, Warning } from '../shared/messages';
import { checkedFees } from './fee-input';
import { publicClient, transport } from './rpc';
import { requireKeyring } from './session';
import { addActivity, sameAddress } from './store';
import { findToken } from './tokens';

const TTL_MS = 5 * 60_000;
const EXPIRED = 'This review expired. Please review the transaction again.';

interface Prepared {
  tx: PreparedTx;
  /** Warnings that don't depend on the fee, kept for when the fee is changed. */
  warnings: Warning[];
}
const pending = new Map<string, Prepared>();

export class SendError extends Error {}

/**
 * The value to send in the native coin once the fee is known, or an error if the balance
 * can't cover it. For "Max" it is whatever the highest possible fee leaves over. For token
 * transfers the value stays 0 and only the fee must be covered.
 */
function valueAfterFee(p: {
  isToken: boolean;
  sendsMax: boolean;
  value: bigint;
  balance: bigint;
  maxFee: bigint;
  native: { symbol: string; decimals: number };
}): bigint {
  const { symbol, decimals } = p.native;
  if (p.isToken) {
    if (p.maxFee > p.balance) {
      throw new SendError(
        `Not enough ${symbol} for the network fee (up to ${formatAmount(p.maxFee, decimals)})`,
      );
    }
    return p.value;
  }
  if (p.sendsMax) {
    if (p.balance - p.maxFee <= 0n) {
      throw new SendError('Balance is too low to cover the network fee');
    }
    return p.balance - p.maxFee;
  }
  if (p.value + p.maxFee > p.balance) {
    throw new SendError(
      `Not enough ${symbol} for amount + network fee: you have ${formatAmount(p.balance, decimals)}`,
    );
  }
  return p.value;
}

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

  // Everything that doesn't depend on another answer is asked for at once.
  const tokenAddress = input.asset.kind === 'erc20' ? input.asset.address : null;
  const [nativeBalance, recipientCode, fees, baseFee, listedToken, tokenBalanceRead] =
    await Promise.all([
      client.getBalance({ address: from }),
      client.getCode({ address: recipient }),
      client.estimateFeesPerGas(),
      client.getBlock().then(
        (block) => block.baseFeePerGas,
        () => null,
      ),
      tokenAddress ? findToken(input.chainId, tokenAddress) : null,
      // Kept as a result, so an unknown token is reported as such rather than as a failed read.
      tokenAddress
        ? client
            .readContract({
              address: tokenAddress,
              abi: erc20Abi,
              functionName: 'balanceOf',
              args: [from],
            })
            .then(
              (balance) => ({ ok: true as const, balance }),
              (error: unknown) => ({ ok: false as const, error }),
            )
        : null,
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
    const token = listedToken;
    if (!token) throw new SendError('Unknown token. Add it first.');
    if (sameAddress(recipient, token.address)) {
      throw new SendError(
        `That is the ${token.symbol} contract itself. Tokens sent there are usually lost forever.`,
      );
    }
    asset = { symbol: token.symbol, decimals: token.decimals, address: token.address };
    if (!tokenBalanceRead?.ok) {
      throw new SendError(
        `Could not read your ${token.symbol} balance: ${shortError(tokenBalanceRead?.error)}`,
      );
    }
    const tokenBalance = tokenBalanceRead.balance;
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

  // The L1 data fee doesn't depend on the gas, so both are asked for at once.
  const [estimate, l1Fee] = await Promise.all([
    client.estimateGas({ account: from, to: txTo, value, data }).then(
      (g) => ({ ok: true as const, gas: g }),
      (e: unknown) => ({ ok: false as const, error: e }),
    ),
    net.opStack
      ? client
          .extend(publicActionsL2())
          .estimateL1Fee({ account: from, to: txTo, value, data, chain: net.chain })
          .catch((e: unknown) => {
            throw new SendError(`Could not estimate the L1 data fee: ${shortError(e)}`);
          })
      : null,
  ]);
  if (!estimate.ok) throw new SendError(`This transfer would fail: ${shortError(estimate.error)}`);
  const estimatedGas = estimate.gas;
  // Headroom for contract calls.
  const gas = data ? (estimatedGas * 12n) / 10n : estimatedGas;
  const chosen = { gas, ...fees };
  const maxFee = maxTotalFee(chosen, l1Fee);
  const isToken = input.asset.kind !== 'native';
  const sendsMax = !isToken && !!input.max;
  value = valueAfterFee({
    isToken,
    sendsMax,
    value,
    balance: nativeBalance,
    maxFee,
    native: net.nativeCurrency,
  });
  if (!isToken) amount = value;
  const feeContext: FeeContext = {
    suggested: toSettings(chosen),
    estimatedGas: estimatedGas.toString(),
    baseFeePerGas: baseFee?.toString() ?? null,
    edited: false,
  };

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
    fees: feeContext,
    sendsMax,
    warnings: withFeeWarnings(warnings, chosen, feeContext),
    expiresAt: Date.now() + TTL_MS,
  };
  prunePending();
  pending.set(prepared.id, { tx: prepared, warnings });
  return prepared;
}

/**
 * Apply the user's own fee settings to a prepared send. The result replaces what was
 * prepared, so Confirm signs exactly what is then shown. If the settings are unusable or the
 * balance can't cover them, nothing changes.
 */
export async function setPreparedFees(id: string, settings: FeeSettings): Promise<PreparedTx> {
  const entry = pending.get(id);
  if (!entry || entry.tx.expiresAt < Date.now()) throw new SendError(EXPIRED);
  const fees = checkedFees(settings, (message) => new SendError(message));
  const old = entry.tx;
  const net = getNetwork(old.chainId);
  const balance = await publicClient(old.chainId).getBalance({ address: old.from });
  const maxFee = maxTotalFee(fees, old.l1Fee === null ? null : BigInt(old.l1Fee));
  const isToken = old.asset.address !== null;
  const value = valueAfterFee({
    isToken,
    sendsMax: old.sendsMax,
    value: BigInt(old.tx.value),
    balance,
    maxFee,
    native: net.nativeCurrency,
  });
  const context = { ...old.fees, edited: !sameSettings(toSettings(fees), old.fees.suggested) };
  const next: PreparedTx = {
    ...old,
    amount: isToken ? old.amount : value.toString(),
    tx: { ...old.tx, value: value.toString(), ...toSettings(fees) },
    maxFee: maxFee.toString(),
    fees: context,
    warnings: withFeeWarnings(entry.warnings, fees, context),
  };
  // Confirmed or discarded while the balance was being read? Then there is nothing to change.
  if (pending.get(id) !== entry) throw new SendError(EXPIRED);
  pending.set(id, { ...entry, tx: next });
  return next;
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
  for (const [id, p] of pending) if (p.tx.expiresAt < now) pending.delete(id);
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
  const p = pending.get(id)?.tx;
  pending.delete(id); // single use, even if sending fails
  if (!p || p.expiresAt < Date.now()) throw new SendError(EXPIRED);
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
