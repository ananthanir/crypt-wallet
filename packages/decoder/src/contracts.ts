/**
 * Starter list of well-known contracts. Each address is checked on-chain by
 * contracts.live.test.ts (code exists; Sourcify name where available).
 * A larger generated list comes with the step 5 data build.
 */
import { getAddress, type Address } from 'viem';
import type { AbiKey } from './abis';

export interface KnownContract {
  /** Chain IDs this address applies to, or 'all' for deterministic deployments. */
  chains: readonly number[] | 'all';
  address: Address;
  name: string;
  abi: AbiKey | null;
}

const MAINNET = [1] as const;
const OP_STACK = [10, 8453] as const;

export const KNOWN_CONTRACTS: readonly KnownContract[] = [
  // Same address on every chain (deterministic deployments)
  {
    chains: 'all',
    address: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    name: 'Uniswap Permit2',
    abi: 'permit2',
  },
  {
    chains: 'all',
    address: '0xcA11bde05977b3631167028862bE2a173976CA11',
    name: 'Multicall3',
    abi: 'multicall3',
  },
  {
    chains: 'all',
    address: '0x0000000000000068F116a894984e2DB1123eB395',
    name: 'OpenSea Seaport 1.6',
    abi: null,
  },
  {
    chains: 'all',
    address: '0x00000000000000ADc04C56Bf30aC9d3c0aAF14dC',
    name: 'OpenSea Seaport 1.5',
    abi: null,
  },
  {
    chains: 'all',
    address: '0x111111125421cA6dc452d289314280a0f8842A65',
    name: '1inch Aggregation Router v6',
    abi: null,
  },

  // Ethereum mainnet
  {
    chains: MAINNET,
    address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    name: 'Wrapped Ether (WETH)',
    abi: 'weth',
  },
  {
    chains: MAINNET,
    address: '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D',
    name: 'Uniswap V2 Router',
    abi: 'uniswapV2Router',
  },
  {
    chains: MAINNET,
    address: '0xE592427A0AEce92De3Edee1F18E0157C05861564',
    name: 'Uniswap V3 Router',
    abi: 'uniswapV3Router',
  },
  {
    chains: MAINNET,
    address: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
    name: 'Uniswap SwapRouter02',
    abi: 'uniswapSwapRouter02',
  },
  {
    chains: MAINNET,
    address: '0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD',
    name: 'Uniswap Universal Router',
    abi: 'universalRouter',
  },
  {
    chains: MAINNET,
    address: '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af',
    name: 'Uniswap Universal Router (v4)',
    abi: 'universalRouter',
  },
  {
    chains: MAINNET,
    address: '0xDef1C0ded9bec7F1a1670819833240f027b25EfF',
    name: '0x Exchange Proxy',
    abi: null,
  },

  // OP-stack predeploy
  {
    chains: OP_STACK,
    address: '0x4200000000000000000000000000000000000006',
    name: 'Wrapped Ether (WETH)',
    abi: 'weth',
  },
  // Arbitrum One
  {
    chains: [42161],
    address: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
    name: 'Wrapped Ether (WETH)',
    abi: 'weth',
  },
];

export function findKnownContract(chainId: number, address: string): KnownContract | undefined {
  const a = getAddress(address);
  return KNOWN_CONTRACTS.find(
    (c) => c.address === a && (c.chains === 'all' || c.chains.includes(chainId)),
  );
}

export const PERMIT2_ADDRESS: Address = '0x000000000022D473030F116dDEE9F6B43aC78BA3';
