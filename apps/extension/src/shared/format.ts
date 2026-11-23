import { formatUnits, parseUnits } from 'viem';

/**
 * Format base units for display. Truncates (never rounds up) so a balance is never shown
 * as more than it is. Adds thousands separators to the integer part.
 */
export function formatAmount(value: bigint, decimals: number, maxFraction = 6): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const [int = '0', frac = ''] = formatUnits(abs, decimals).split('.');
  const shownFrac = frac.slice(0, maxFraction).replace(/0+$/, '');
  if (abs > 0n && int === '0' && shownFrac === '') {
    return `${negative ? '>-' : '<'}0.${'0'.repeat(Math.max(0, maxFraction - 1))}1`;
  }
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}${grouped}${shownFrac ? `.${shownFrac}` : ''}`;
}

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

/** 0x1234…abcd */
export function shortAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
}
