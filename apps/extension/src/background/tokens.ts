import { defaultTokens, type Token } from '@ananth-wallet/networks';
import { erc20Abi, getAddress, isAddress, type Address } from 'viem';
import type { Balances } from '../shared/messages';
import { multicallCompat, publicClient } from './rpc';
import { getCustomTokens, sameAddress, setCustomTokens } from './store';

/**
 * Code-point ranges stripped from on-chain labels: C0/C1 controls, zero-width characters,
 * and bidi overrides/isolates (used to make "USDC" render as something else).
 * Written as numbers so the source itself contains no invisible characters.
 */
const INVISIBLE_RANGES: readonly (readonly [number, number])[] = [
  [0x0000, 0x001f],
  [0x007f, 0x009f],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2066, 0x2069],
  [0xfeff, 0xfeff],
];

const isInvisible = (cp: number) => INVISIBLE_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi);

/** On-chain strings are attacker-controlled: strip control/invisible chars and cap length. */
export function cleanLabel(s: string, max: number): string {
  const cleaned = [...s]
    .filter((ch) => !isInvisible(ch.codePointAt(0)!))
    .join('')
    .trim();
  const chars = [...cleaned];
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : cleaned;
}

export async function tokensFor(chainId: number): Promise<Token[]> {
  const list = [...defaultTokens(chainId)];
  for (const t of await getCustomTokens(chainId)) {
    if (!list.some((x) => sameAddress(x.address, t.address))) list.push(t);
  }
  return list;
}

export async function findToken(chainId: number, address: Address): Promise<Token | undefined> {
  return (await tokensFor(chainId)).find((t) => sameAddress(t.address, address));
}

export async function lookupToken(chainId: number, input: string): Promise<Token> {
  const raw = input.trim();
  if (!isAddress(raw, { strict: false })) throw new Error('Not a valid contract address');
  const address = getAddress(raw);
  const client = publicClient(chainId);
  const code = await client.getCode({ address });
  if (!code || code === '0x') throw new Error('No contract at this address on this network');
  const results = await multicallCompat(chainId, [
    { address, abi: erc20Abi, functionName: 'symbol' },
    { address, abi: erc20Abi, functionName: 'name' },
    { address, abi: erc20Abi, functionName: 'decimals' },
  ]);
  if (results.some((r) => r.status !== 'success')) {
    throw new Error('This contract does not look like an ERC-20 token');
  }
  const [symbol, name, decimals] = results.map((r) => (r as { result: unknown }).result) as [
    string,
    string,
    number,
  ];
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error('Token reports invalid decimals');
  }
  return {
    chainId,
    address,
    symbol: cleanLabel(symbol, 12) || '???',
    name: cleanLabel(name, 40) || 'Unknown token',
    decimals,
  };
}

export async function addCustomToken(chainId: number, address: string): Promise<Token> {
  const token = await lookupToken(chainId, address);
  if (defaultTokens(chainId).some((t) => sameAddress(t.address, token.address))) return token;
  const custom = await getCustomTokens(chainId);
  if (!custom.some((t) => sameAddress(t.address, token.address))) {
    await setCustomTokens(chainId, [...custom, token]);
  }
  return token;
}

export async function removeCustomToken(chainId: number, address: Address): Promise<void> {
  const custom = await getCustomTokens(chainId);
  await setCustomTokens(
    chainId,
    custom.filter((t) => !sameAddress(t.address, address)),
  );
}

export async function getBalances(chainId: number, address: Address): Promise<Balances> {
  const client = publicClient(chainId);
  const tokens = await tokensFor(chainId);
  const [native, results] = await Promise.all([
    client.getBalance({ address }),
    tokens.length
      ? multicallCompat(
          chainId,
          tokens.map((t) => ({
            address: t.address,
            abi: erc20Abi,
            functionName: 'balanceOf' as const,
            args: [address] as const,
          })),
        )
      : Promise.resolve([]),
  ]);
  return {
    chainId,
    address,
    native: native.toString(),
    tokens: tokens.map((token, i) => {
      const r = results[i];
      return {
        token,
        balance: r && r.status === 'success' ? (r.result as bigint).toString() : null,
      };
    }),
  };
}
