/**
 * Offline token metadata (snapshot of ethereum-lists/tokens, MIT; regenerate with
 * `pnpm data:tokens`). Covers Ethereum and a few Arbitrum tokens.
 *
 * Only for showing symbol/decimals of an address the wallet is already handling. Being in
 * this list is not a mark of trust; only DEFAULT_TOKENS are treated as well-known.
 */
import type { Address } from 'viem';
import data from './data/tokens.json';

export interface ListedToken {
  address: Address;
  symbol: string;
  decimals: number;
  name: string;
}

type Row = [string, string, number, string];
const byChain = data.tokens as unknown as Record<string, Row[]>;
const indexes = new Map<number, Map<string, Row>>();

export function listedToken(chainId: number, address: string): ListedToken | null {
  let index = indexes.get(chainId);
  if (!index) {
    index = new Map((byChain[chainId] ?? []).map((r) => [r[0].toLowerCase(), r]));
    indexes.set(chainId, index);
  }
  const r = index.get(address.toLowerCase());
  return r ? { address: r[0] as Address, symbol: r[1], decimals: r[2], name: r[3] } : null;
}
