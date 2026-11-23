/**
 * Names and currencies of ~2,800 EVM chains (snapshot of ethereum-lists/chains, MIT;
 * regenerate with `pnpm data:chains`). Used to describe chains the wallet doesn't support yet.
 * Contains no RPC URLs on purpose.
 */
import data from './data/chains.json';

export interface KnownChain {
  chainId: number;
  name: string;
  shortName: string;
  nativeCurrency: { symbol: string; decimals: number };
  explorer: string | null;
  testnet: boolean;
}

type Row = [number, string, string, string, number, string, number];
const rows = data.chains as unknown as Row[];

export function lookupKnownChain(chainId: number): KnownChain | null {
  let lo = 0;
  let hi = rows.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const r = rows[mid]!;
    if (r[0] === chainId) {
      return {
        chainId,
        name: r[1],
        shortName: r[2],
        nativeCurrency: { symbol: r[3], decimals: r[4] },
        explorer: r[5] || null,
        testnet: r[6] === 1,
      };
    }
    if (r[0] < chainId) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

export const KNOWN_CHAINS_GENERATED_AT: string = data.generatedAt;
