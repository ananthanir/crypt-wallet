import { formatUnits } from 'viem';

/**
 * Format base units for display. Truncates (never rounds up) so an amount is never shown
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

/**
 * True if on-chain code means "a real contract". An EIP-7702 delegation designator
 * (0xef0100 + 20-byte address) is an ordinary key-controlled account that has delegated
 * execution, so it counts as a personal account, not a contract.
 */
export function isContractCode(code: string | undefined | null): boolean {
  if (!code || code === '0x') return false;
  const c = code.toLowerCase();
  if (c.startsWith('0xef0100') && c.length === 2 + 23 * 2) return false;
  return true;
}

/** 0x1234…abcd */
export function shortAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
}

/** A unix timestamp (seconds) as a UTC date, or "no expiry" for far-future sentinels. */
export function formatTimestamp(seconds: bigint): string {
  if (seconds >= 32503680000n) return 'no expiry'; // year 3000+
  return `${new Date(Number(seconds) * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}
