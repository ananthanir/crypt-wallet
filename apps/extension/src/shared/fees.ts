/**
 * The rules for network fee settings, shared by the fee editor (for its live preview) and the
 * background (which enforces them before anything can be signed).
 */
import { formatUnits, parseUnits } from 'viem';
import type { FeeContext, FeeSettings, Warning } from './messages';

export const MIN_GAS = 21_000n;
/** Far above any block's gas limit: only a typo gets here. */
export const MAX_GAS = 1_000_000_000n;
/** Likely to cost this many times the suggestion: flagged as dangerous. */
const COSTLY = 5n;
/** Could cost this many times the suggestion if the base fee rose: flagged as a warning. */
const COSTLY_WORST = 10n;

export interface Fees {
  gas: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
}

export const toFees = (s: FeeSettings): Fees => ({
  gas: BigInt(s.gas),
  maxFeePerGas: BigInt(s.maxFeePerGas),
  maxPriorityFeePerGas: BigInt(s.maxPriorityFeePerGas),
});

export const toSettings = (f: Fees): FeeSettings => ({
  gas: f.gas.toString(),
  maxFeePerGas: f.maxFeePerGas.toString(),
  maxPriorityFeePerGas: f.maxPriorityFeePerGas.toString(),
});

export const sameSettings = (a: FeeSettings, b: FeeSettings) =>
  a.gas === b.gas &&
  a.maxFeePerGas === b.maxFeePerGas &&
  a.maxPriorityFeePerGas === b.maxPriorityFeePerGas;

/** A gwei amount as typed ("2.5") in wei, or null if it isn't one. Zero is allowed. */
export function parseGwei(text: string): bigint | null {
  const s = text.trim();
  if (!/^(\d{1,15}(\.\d{0,9})?|\.\d{1,9})$/.test(s)) return null;
  return parseUnits(s.endsWith('.') ? s.slice(0, -1) : s, 9);
}

/** A gas limit as typed ("21,000" or "21000"), or null if it isn't a whole number. */
export function parseGasLimit(text: string): bigint | null {
  const s = text.trim().replace(/,/g, '');
  return /^\d{1,15}$/.test(s) ? BigInt(s) : null;
}

/** Why these settings can't be used at all, or null if they can. */
export function feeError(f: Fees): string | null {
  if (f.gas < MIN_GAS) return 'The gas limit must be at least 21,000';
  if (f.gas > MAX_GAS) return 'The gas limit is far too high';
  if (f.maxFeePerGas < 0n || f.maxPriorityFeePerGas < 0n) return 'Fees cannot be negative';
  if (f.maxPriorityFeePerGas > f.maxFeePerGas) {
    return 'The priority fee cannot be higher than the max fee';
  }
  return null;
}

/** The most it can cost: all the gas at the max fee, plus the L1 data fee with 25% headroom. */
export function maxTotalFee(f: Fees, l1Fee: bigint | null): bigint {
  return f.gas * f.maxFeePerGas + (l1Fee ? (l1Fee * 125n) / 100n : 0n);
}

/**
 * What it will probably cost: the gas it needs (not the whole limit) at today's base fee plus
 * the priority fee, never more than the max fee per gas.
 */
export function likelyFee(f: Fees, ctx: FeeContext, l1Fee: bigint | null): bigint {
  const needed = ctx.estimatedGas === null ? f.gas : BigInt(ctx.estimatedGas);
  const used = needed < f.gas ? needed : f.gas;
  const atBase =
    ctx.baseFeePerGas === null
      ? f.maxFeePerGas
      : BigInt(ctx.baseFeePerGas) + f.maxPriorityFeePerGas;
  const price = atBase < f.maxFeePerGas ? atBase : f.maxFeePerGas;
  return used * price + (l1Fee ?? 0n);
}

export const gwei = (wei: bigint | string) => formatUnits(BigInt(wei), 9);

/** Risks of settings that can be used. */
export function feeWarnings(f: Fees, ctx: FeeContext): Warning[] {
  const out: Warning[] = [];
  if (ctx.estimatedGas !== null && f.gas < BigInt(ctx.estimatedGas)) {
    out.push({
      level: 'danger',
      message: `The gas limit is below the ${Number(ctx.estimatedGas).toLocaleString('en-US')} this transaction needs. It will very likely fail, and you still pay the fee.`,
    });
  }
  if (ctx.baseFeePerGas !== null && f.maxFeePerGas < BigInt(ctx.baseFeePerGas)) {
    out.push({
      level: 'warning',
      message: `The max fee is below the network’s base fee (${gwei(ctx.baseFeePerGas)} gwei). The transaction may wait a long time or never go through.`,
    });
  }
  // The L1 data fee doesn't depend on these settings, so it is left out of the comparison.
  const suggested = toFees(ctx.suggested);
  const likely = likelyFee(f, ctx, null);
  const usual = likelyFee(suggested, ctx, null);
  const worst = maxTotalFee(f, null);
  const usualWorst = maxTotalFee(suggested, null);
  if (usual > 0n && likely >= COSTLY * usual) {
    out.push({
      level: 'danger',
      message: `This will likely cost about ${likely / usual} times the suggested fee. Check for a typo.`,
    });
  } else if (usualWorst > 0n && worst >= COSTLY_WORST * usualWorst) {
    out.push({
      level: 'warning',
      message: `In the worst case this could cost ${worst / usualWorst} times the suggested fee.`,
    });
  }
  return out;
}

const RANK = { danger: 0, warning: 1, info: 2 } as const;

/** The transaction's other warnings together with those about its fee, most serious first. */
export function withFeeWarnings(others: readonly Warning[], f: Fees, ctx: FeeContext): Warning[] {
  return [...feeWarnings(f, ctx), ...others].sort((a, b) => RANK[a.level] - RANK[b.level]);
}
