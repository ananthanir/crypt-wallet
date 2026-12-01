import { formatUnits, parseUnits } from 'viem';

// One formatter for the whole app: the decoder's (same truncating rules).
// Imported from the decoder's format module alone: the decoder's index brings in every ABI and
// the signature index, which UI pages don't need.
export { formatAmount, shortAddress } from '@ananth-wallet/decoder/format';

/** Exact, untruncated decimal string (for "Max" inputs and review screens). */
export function formatExact(value: bigint, decimals: number): string {
  return formatUnits(value, decimals);
}

export class AmountError extends Error {}

/** Parse a user-typed decimal amount into base units. Rejects anything ambiguous. */
export function parseAmount(input: string, decimals: number): bigint {
  const s = input.trim();
  if (s === '') throw new AmountError('Enter an amount');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) throw new AmountError('Enter a number like 0.5');
  const frac = s.split('.')[1] ?? '';
  if (frac.length > decimals) {
    throw new AmountError(`Too many decimal places (max ${decimals})`);
  }
  const value = parseUnits(s.endsWith('.') ? s.slice(0, -1) : s, decimals);
  if (value === 0n) throw new AmountError('Amount must be greater than 0');
  return value;
}
