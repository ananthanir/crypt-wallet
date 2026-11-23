import type { Chain } from 'viem';
import { arbitrum, base, baseSepolia, mainnet, optimism, polygon, sepolia } from 'viem/chains';

export interface Network {
  chainId: number;
  name: string;
  nativeCurrency: { name: string; symbol: string; decimals: number };
  /**
   * Free public RPC endpoints, tried in order with failover. Each was checked to return
   * the expected eth_chainId (see networks.live.test.ts). Public RPCs can see the
   * user's IP and addresses; users can add their own RPC instead.
   */
  rpcUrls: readonly string[];
  explorer: { name: string; url: string } | null;
  testnet: boolean;
  /** OP-stack L2: total fee includes an L1 data fee on top of L2 execution gas. */
  opStack: boolean;
  /** viem chain definition (multicall3 address, formatters). */
  chain: Chain;
}

function fromViem(
  chain: Chain,
  rpcUrls: readonly string[],
  opts: { testnet?: boolean; opStack?: boolean; name?: string } = {},
): Network {
  const explorer = chain.blockExplorers?.default;
  return {
    chainId: chain.id,
    name: opts.name ?? chain.name,
    nativeCurrency: chain.nativeCurrency,
    rpcUrls,
    explorer: explorer ? { name: explorer.name, url: explorer.url } : null,
    testnet: opts.testnet ?? false,
    opStack: opts.opStack ?? false,
    chain,
  };
}

export const NETWORKS: readonly Network[] = [
  fromViem(mainnet, ['https://ethereum-rpc.publicnode.com', 'https://1rpc.io/eth'], {
    name: 'Ethereum',
  }),
  fromViem(base, ['https://mainnet.base.org', 'https://base-rpc.publicnode.com'], {
    opStack: true,
  }),
  fromViem(arbitrum, ['https://arb1.arbitrum.io/rpc', 'https://arbitrum-one-rpc.publicnode.com']),
  fromViem(optimism, ['https://mainnet.optimism.io', 'https://optimism-rpc.publicnode.com'], {
    opStack: true,
  }),
  fromViem(polygon, ['https://polygon-bor-rpc.publicnode.com', 'https://1rpc.io/matic']),
  fromViem(sepolia, ['https://ethereum-sepolia-rpc.publicnode.com', 'https://1rpc.io/sepolia'], {
    testnet: true,
  }),
  fromViem(baseSepolia, ['https://sepolia.base.org', 'https://base-sepolia-rpc.publicnode.com'], {
    testnet: true,
    opStack: true,
  }),
];

export const DEFAULT_CHAIN_ID = mainnet.id;

export function getNetwork(chainId: number): Network {
  const n = NETWORKS.find((x) => x.chainId === chainId);
  if (!n) throw new Error(`Unknown network: ${chainId}`);
  return n;
}

export function explorerTxUrl(chainId: number, hash: string): string | null {
  const e = getNetwork(chainId).explorer;
  return e ? `${e.url.replace(/\/$/, '')}/tx/${hash}` : null;
}

export function explorerAddressUrl(chainId: number, address: string): string | null {
  const e = getNetwork(chainId).explorer;
  return e ? `${e.url.replace(/\/$/, '')}/address/${address}` : null;
}
