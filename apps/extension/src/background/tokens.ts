import { cleanName, defaultTokens, type Token } from '@ananth-wallet/networks';
import { erc20Abi, getAddress, isAddress, type Address } from 'viem';
import type { Balances } from '../shared/messages';
import { multicallCompat, publicClient } from './rpc';
import { getCustomTokens, sameAddress, updateCustomTokens } from './store';

/** On-chain strings are attacker-controlled: strip invisible characters and cap the length. */
export const cleanLabel = (s: string, max: number): string => cleanName(s, max, true);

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
  await updateCustomTokens(chainId, (custom) =>
    custom.some((t) => sameAddress(t.address, token.address)) ? custom : [...custom, token],
  );
  return token;
}

export async function removeCustomToken(chainId: number, address: Address): Promise<void> {
  await updateCustomTokens(chainId, (custom) =>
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
