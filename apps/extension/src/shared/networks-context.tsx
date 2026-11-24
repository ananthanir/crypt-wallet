/** Networks (built-in + custom) for UI pages, taken from the background's WalletState. */
import type { NetworkInfo } from '@ananth-wallet/networks';
import { createContext, useContext } from 'react';

const Ctx = createContext<NetworkInfo[]>([]);

export const NetworksProvider = Ctx.Provider;

export function useNetworks(): NetworkInfo[] {
  return useContext(Ctx);
}

/** Never throws: a network that was just removed still renders with a placeholder. */
export function useNetwork(chainId: number): NetworkInfo {
  return (
    useContext(Ctx).find((n) => n.chainId === chainId) ?? {
      chainId,
      name: `Chain ${chainId}`,
      nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
      explorerUrl: null,
      testnet: false,
      custom: true,
      rpcUrls: [],
      rpcOverridden: false,
    }
  );
}
