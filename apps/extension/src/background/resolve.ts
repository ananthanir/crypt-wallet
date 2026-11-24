/**
 * Lookups the decoder needs (token metadata, labels, contract-or-not), backed by bundled
 * lists first and on-chain reads second. Results are cached for the worker's lifetime.
 */
import {
  findKnownContract,
  isContractCode,
  type Resolver,
  type TokenInfo,
} from '@ananth-wallet/decoder';
import { impersonatedToken } from '@ananth-wallet/networks';
import { listedToken } from '@ananth-wallet/networks/listed-tokens';
import { erc20Abi, getAddress, parseAbi, type Address } from 'viem';
import { multicallCompat, publicClient } from './rpc';
import { cleanLabel, tokensFor } from './tokens';

const tokenCache = new Map<string, TokenInfo | null>();
const codeCache = new Map<string, boolean>();

const erc165Abi = parseAbi([
  'function supportsInterface(bytes4 interfaceId) view returns (bool)',
  'function name() view returns (string)',
]);
const ERC721_ID = '0x80ac58cd';
const ERC1155_ID = '0xd9b67a26';

/** ERC-20 info, flagged if it copies a well-known symbol without being the verified token. */
function erc20(chainId: number, address: Address, symbol: string, decimals: number): TokenInfo {
  const impersonates = impersonatedToken(chainId, address, symbol);
  return { kind: 'erc20', symbol, decimals, ...(impersonates ? { impersonates } : {}) };
}

async function readToken(chainId: number, address: Address): Promise<TokenInfo | null> {
  const listed = (await tokensFor(chainId)).find((t) => t.address === address);
  if (listed) return erc20(chainId, address, listed.symbol, listed.decimals);
  // Offline snapshot (ethereum-lists/tokens): saves an RPC round-trip for common tokens.
  const snapshot = listedToken(chainId, address);
  if (snapshot) return erc20(chainId, address, snapshot.symbol, snapshot.decimals);

  type R<T> = { status: 'success'; result: T } | { status: 'failure'; error: unknown };
  const [decimals, symbol, is721, is1155, name] = (await multicallCompat(chainId, [
    { address, abi: erc20Abi, functionName: 'decimals' },
    { address, abi: erc20Abi, functionName: 'symbol' },
    { address, abi: erc165Abi, functionName: 'supportsInterface', args: [ERC721_ID] },
    { address, abi: erc165Abi, functionName: 'supportsInterface', args: [ERC1155_ID] },
    { address, abi: erc165Abi, functionName: 'name' },
  ])) as [R<number>, R<string>, R<boolean>, R<boolean>, R<string>];
  const nftName = name.status === 'success' ? cleanLabel(name.result, 40) : 'NFT collection';
  if (is721.status === 'success' && is721.result)
    return { kind: 'nft', standard: 'erc721', name: nftName };
  if (is1155.status === 'success' && is1155.result)
    return { kind: 'nft', standard: 'erc1155', name: nftName };
  if (
    decimals.status === 'success' &&
    symbol.status === 'success' &&
    Number.isInteger(decimals.result) &&
    decimals.result <= 36
  ) {
    return erc20(chainId, address, cleanLabel(symbol.result, 12) || '???', decimals.result);
  }
  return null;
}

export function makeResolver(
  chainId: number,
  ownAccounts: { address: Address; name: string }[],
): Resolver {
  const client = publicClient(chainId);
  return {
    async token(a) {
      const key = `${chainId}:${a.toLowerCase()}`;
      if (!tokenCache.has(key)) {
        try {
          tokenCache.set(key, await readToken(chainId, getAddress(a)));
        } catch {
          return null; // RPC hiccup: don't cache
        }
      }
      return tokenCache.get(key) ?? null;
    },

    async label(a) {
      const own = ownAccounts.find((x) => x.address.toLowerCase() === a.toLowerCase());
      if (own) return `${own.name} (yours)`;
      const known = findKnownContract(chainId, a);
      if (known) return known.name;
      const token = (await tokensFor(chainId)).find(
        (t) => t.address.toLowerCase() === a.toLowerCase(),
      );
      return token ? `${token.symbol} token` : null;
    },

    isOwnAccount(a) {
      return ownAccounts.some((x) => x.address.toLowerCase() === a.toLowerCase());
    },

    async isContract(a) {
      const key = `${chainId}:${a.toLowerCase()}`;
      if (!codeCache.has(key)) {
        try {
          const code = await client.getCode({ address: getAddress(a) });
          codeCache.set(key, isContractCode(code));
        } catch {
          return null;
        }
      }
      return codeCache.get(key)!;
    },
  };
}

/** Labels for every address shown on an approval screen. */
export async function labelAll(
  resolver: Resolver,
  addresses: Iterable<string>,
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  await Promise.all(
    [...new Set([...addresses].map((a) => getAddress(a)))].map(async (a) => {
      const l = await resolver.label(a);
      if (l) out[a] = l;
    }),
  );
  return out;
}
