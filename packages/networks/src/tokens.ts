import type { Address } from 'viem';

export interface Token {
  chainId: number;
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
}

/**
 * Starter list of major tokens shown by default. Symbol and decimals are verified on-chain
 * by networks.live.test.ts. A full token list is generated in step 5 (data build scripts).
 */
export const DEFAULT_TOKENS: readonly Token[] = [
  // Ethereum
  {
    chainId: 1,
    address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 6,
  },
  {
    chainId: 1,
    address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: 6,
  },
  {
    chainId: 1,
    address: '0x6B175474E89094C44Da98b954EedeAC495271d0F',
    symbol: 'DAI',
    name: 'Dai Stablecoin',
    decimals: 18,
  },
  {
    chainId: 1,
    address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    symbol: 'WETH',
    name: 'Wrapped Ether',
    decimals: 18,
  },
  {
    chainId: 1,
    address: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599',
    symbol: 'WBTC',
    name: 'Wrapped BTC',
    decimals: 8,
  },
  // Base
  {
    chainId: 8453,
    address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 6,
  },
  {
    chainId: 8453,
    address: '0x4200000000000000000000000000000000000006',
    symbol: 'WETH',
    name: 'Wrapped Ether',
    decimals: 18,
  },
  // Arbitrum One
  {
    chainId: 42161,
    address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 6,
  },
  {
    chainId: 42161,
    address: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
    symbol: 'WETH',
    name: 'Wrapped Ether',
    decimals: 18,
  },
  // OP Mainnet
  {
    chainId: 10,
    address: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85',
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 6,
  },
  {
    chainId: 10,
    address: '0x4200000000000000000000000000000000000006',
    symbol: 'WETH',
    name: 'Wrapped Ether',
    decimals: 18,
  },
  // Polygon
  {
    chainId: 137,
    address: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 6,
  },
];

export function defaultTokens(chainId: number): Token[] {
  return DEFAULT_TOKENS.filter((t) => t.chainId === chainId);
}

// --- Copycat detection --------------------------------------------------------------------------

/**
 * Look-alike letters (Cyrillic and Greek) mapped to the Latin letter they imitate, plus 0→O and
 * 1→I. Written as code points so this file holds no look-alike characters itself.
 */
const LOOKALIKES: ReadonlyMap<number, string> = new Map([
  ...([
    [0x0410, 'A'],
    [0x0412, 'B'],
    [0x0415, 'E'],
    [0x041a, 'K'],
    [0x041c, 'M'],
    [0x041d, 'H'],
    [0x041e, 'O'],
    [0x0420, 'P'],
    [0x0421, 'C'],
    [0x0422, 'T'],
    [0x0423, 'Y'],
    [0x0425, 'X'],
    [0x0405, 'S'],
    [0x0406, 'I'],
    [0x0408, 'J'],
    [0x0430, 'A'],
    [0x0432, 'B'],
    [0x0435, 'E'],
    [0x043a, 'K'],
    [0x043c, 'M'],
    [0x043d, 'H'],
    [0x043e, 'O'],
    [0x0440, 'P'],
    [0x0441, 'C'],
    [0x0442, 'T'],
    [0x0443, 'Y'],
    [0x0445, 'X'],
    [0x0455, 'S'],
    [0x0456, 'I'],
    [0x0458, 'J'],
    [0x0391, 'A'],
    [0x0392, 'B'],
    [0x0395, 'E'],
    [0x0396, 'Z'],
    [0x0397, 'H'],
    [0x0399, 'I'],
    [0x039a, 'K'],
    [0x039c, 'M'],
    [0x039d, 'N'],
    [0x039f, 'O'],
    [0x03a1, 'P'],
    [0x03a4, 'T'],
    [0x03a5, 'Y'],
    [0x03a7, 'X'],
    [0x03b1, 'A'],
    [0x03b9, 'I'],
    [0x03ba, 'K'],
    [0x03bf, 'O'],
    [0x03c1, 'P'],
    [0x03c4, 'T'],
  ] as const),
  [0x30, 'O'],
  [0x31, 'I'],
]);

/**
 * What a symbol looks like, ignoring case, look-alike letters, spaces, dots and hidden
 * characters: "USDC", "usdc", "U S D C" and "USDС" (Cyrillic С) all become "USDC".
 */
export function symbolSkeleton(symbol: string): string {
  let out = '';
  for (const ch of symbol.normalize('NFKC')) {
    const mapped = LOOKALIKES.get(ch.codePointAt(0)!) ?? ch.toUpperCase();
    if (/^[A-Z0-9]$/.test(mapped)) out += mapped;
  }
  return out;
}

/** Symbols scammers copy most. A token using one of these is checked against the real list. */
const WELL_KNOWN_SYMBOLS = [
  ...new Set(['ETH', ...DEFAULT_TOKENS.map((t) => t.symbol)]),
] as readonly string[];

export interface Impersonation {
  /** The well-known symbol the token copies, e.g. "USDC". */
  symbol: string;
  /** The real token's address on this chain, or null if the wallet has no verified one here. */
  real: Address | null;
}

/**
 * Whether a token at `address` uses (or imitates) a well-known symbol without being the
 * verified token with that symbol on this chain. Null for the verified tokens themselves.
 */
export function impersonatedToken(
  chainId: number,
  address: string,
  symbol: string,
): Impersonation | null {
  const own = defaultTokens(chainId);
  if (own.some((t) => t.address.toLowerCase() === address.toLowerCase())) return null;
  const skeleton = symbolSkeleton(symbol);
  if (!skeleton) return null;
  const real = own.find((t) => symbolSkeleton(t.symbol) === skeleton);
  if (real) return { symbol: real.symbol, real: real.address };
  const known = WELL_KNOWN_SYMBOLS.find((s) => symbolSkeleton(s) === skeleton);
  return known ? { symbol: known, real: null } : null;
}
