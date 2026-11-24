/**
 * User- and dapp-added networks, plus custom RPCs for built-in networks.
 * Pure validation and conversion; the extension stores them and checks RPCs live.
 */
import { defineChain, type Address } from 'viem';
import type { Network } from './chains';

export const MULTICALL3_ADDRESS: Address = '0xcA11bde05977b3631167028862bE2a173976CA11';

/** What is persisted for a custom network. */
export interface CustomNetworkDef {
  chainId: number;
  name: string;
  rpcUrl: string;
  nativeCurrency: { name: string; symbol: string; decimals: number };
  explorerUrl: string | null;
  testnet: boolean;
  /** Multicall3 is deployed at the canonical address (checked when added). */
  multicall3: boolean;
  addedAt: number;
  /** "user", or the origin of the dapp that proposed it. */
  addedBy: string;
}

/** JSON-safe network summary for the UI. */
export interface NetworkInfo {
  chainId: number;
  name: string;
  nativeCurrency: { name: string; symbol: string; decimals: number };
  explorerUrl: string | null;
  testnet: boolean;
  custom: boolean;
  rpcUrls: string[];
  /** A built-in network using the user's own RPC instead of the defaults. */
  rpcOverridden: boolean;
}

export class NetworkInputError extends Error {}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const isInvisible = (cp: number) =>
  cp <= 0x1f ||
  (cp >= 0x7f && cp <= 0x9f) ||
  (cp >= 0x200b && cp <= 0x200f) ||
  (cp >= 0x202a && cp <= 0x202e) ||
  (cp >= 0x2066 && cp <= 0x2069) ||
  cp === 0xfeff;

/**
 * Make an untrusted label (network name, token symbol, on-chain string) safe to show: strip
 * control, zero-width and bidi-override characters, trim, and cap at `max` characters
 * (code points, so emoji are never cut in half). `ellipsis` marks a cut with "…".
 */
export function cleanName(s: unknown, max: number, ellipsis = false): string {
  const chars = [...String(s ?? '')].filter((ch) => !isInvisible(ch.codePointAt(0)!));
  const kept = [...chars.join('').trim()];
  if (kept.length <= max) return kept.join('');
  return kept.slice(0, max).join('') + (ellipsis ? '…' : '');
}

export function isLocalUrl(url: string): boolean {
  try {
    return LOCAL_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * RPC URLs must be https, except http on this machine (for local nodes such as Anvil).
 * Returns the normalized URL.
 */
export function parseRpcUrl(input: unknown): string {
  if (typeof input !== 'string' || input.trim() === '')
    throw new NetworkInputError('Enter an RPC URL');
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new NetworkInputError('RPC URL is not a valid URL');
  }
  if (url.protocol === 'http:' && !LOCAL_HOSTS.has(url.hostname)) {
    throw new NetworkInputError(
      'RPC URL must use https:// (http:// is only allowed for localhost)',
    );
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new NetworkInputError('RPC URL must start with https://');
  }
  if (url.username || url.password) {
    throw new NetworkInputError('Put API keys in the URL path, not as user:password@');
  }
  return url.pathname === '/' && !url.search ? url.origin : url.href;
}

export function parseExplorerUrl(input: unknown): string | null {
  if (input === undefined || input === null || input === '') return null;
  try {
    const url = new URL(String(input).trim());
    if (url.protocol !== 'https:') throw new Error();
    return url.toString().replace(/\/+$/, '');
  } catch {
    throw new NetworkInputError('Block explorer URL must be a valid https:// URL');
  }
}

export function parseChainId(input: unknown): number {
  let id: number;
  if (typeof input === 'number') id = input;
  else if (typeof input === 'string' && /^0x[0-9a-fA-F]+$/.test(input.trim()))
    id = parseInt(input.trim(), 16);
  else if (typeof input === 'string' && /^\d+$/.test(input.trim())) id = Number(input.trim());
  else throw new NetworkInputError('Chain ID must be a number');
  if (!Number.isSafeInteger(id) || id <= 0)
    throw new NetworkInputError('Chain ID must be a positive integer');
  return id;
}

export interface NetworkInput {
  chainId: unknown;
  name: unknown;
  rpcUrl: unknown;
  symbol: unknown;
  decimals?: unknown;
  currencyName?: unknown;
  explorerUrl?: unknown;
  testnet?: unknown;
}

/** Validate a proposed network (from the Settings form or wallet_addEthereumChain). */
export function parseNetworkInput(
  input: NetworkInput,
): Omit<CustomNetworkDef, 'multicall3' | 'addedAt' | 'addedBy'> {
  const chainId = parseChainId(input.chainId);
  const name = cleanName(input.name, 40);
  if (!name) throw new NetworkInputError('Enter a network name');
  const symbol = cleanName(input.symbol, 12);
  if (!symbol) throw new NetworkInputError('Enter the currency symbol (e.g. ETH)');
  const decimals =
    input.decimals === undefined || input.decimals === '' ? 18 : Number(input.decimals);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new NetworkInputError('Currency decimals must be between 0 and 36');
  }
  return {
    chainId,
    name,
    rpcUrl: parseRpcUrl(input.rpcUrl),
    nativeCurrency: { name: cleanName(input.currencyName, 40) || symbol, symbol, decimals },
    explorerUrl: parseExplorerUrl(input.explorerUrl),
    testnet: Boolean(input.testnet),
  };
}

export function customToNetwork(def: CustomNetworkDef): Network {
  const chain = defineChain({
    id: def.chainId,
    name: def.name,
    nativeCurrency: def.nativeCurrency,
    rpcUrls: { default: { http: [def.rpcUrl] } },
    ...(def.explorerUrl
      ? { blockExplorers: { default: { name: 'Explorer', url: def.explorerUrl } } }
      : {}),
    ...(def.multicall3 ? { contracts: { multicall3: { address: MULTICALL3_ADDRESS } } } : {}),
    testnet: def.testnet,
  });
  return {
    chainId: def.chainId,
    name: def.name,
    nativeCurrency: def.nativeCurrency,
    rpcUrls: [def.rpcUrl],
    explorer: def.explorerUrl ? { name: 'Explorer', url: def.explorerUrl } : null,
    testnet: def.testnet,
    opStack: false,
    chain,
    custom: true,
  };
}

/** A built-in network using only the user's RPC (no fallback to public RPCs, for privacy). */
export function withRpcOverride(net: Network, rpcUrl: string): Network {
  return {
    ...net,
    rpcUrls: [rpcUrl],
    chain: { ...net.chain, rpcUrls: { default: { http: [rpcUrl] } } },
  };
}

export function toNetworkInfo(net: Network, rpcOverridden = false): NetworkInfo {
  return {
    chainId: net.chainId,
    name: net.name,
    nativeCurrency: net.nativeCurrency,
    explorerUrl: net.explorer?.url ?? null,
    testnet: net.testnet,
    custom: net.custom,
    rpcUrls: [...net.rpcUrls],
    rpcOverridden,
  };
}
