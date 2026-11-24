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

/**
 * Characters that change how text looks without being visible: controls (other than tab and
 * line breaks), zero-width characters, soft hyphen, and bidi overrides/isolates. In a message
 * to sign they can hide words or make text read differently from what is signed.
 * Code points are written as numbers so this file holds no invisible characters itself.
 */
function isHidden(cp: number): boolean {
  return (
    (cp <= 0x1f && cp !== 0x09 && cp !== 0x0a && cp !== 0x0d) ||
    (cp >= 0x7f && cp <= 0x9f) ||
    cp === 0xad ||
    cp === 0x061c ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x2064) ||
    (cp >= 0x2066 && cp <= 0x2069) ||
    cp === 0xfeff
  );
}

export function hasHiddenChars(s: string): boolean {
  for (const ch of s) if (isHidden(ch.codePointAt(0)!)) return true;
  return false;
}

/** Show hidden characters as visible markers, e.g. "[U+202E]", so text reads as signed. */
export function revealHidden(s: string): string {
  let out = '';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    out += isHidden(cp) ? `[U+${cp.toString(16).toUpperCase().padStart(4, '0')}]` : ch;
  }
  return out;
}
