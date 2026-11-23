import { getNetwork } from '@ananth-wallet/networks';
import { createPublicClient, fallback, http, type PublicClient } from 'viem';

const clients = new Map<number, PublicClient>();

/** Read-only client for a built-in network, with failover across its public RPCs. */
export function publicClient(chainId: number): PublicClient {
  let c = clients.get(chainId);
  if (!c) {
    const net = getNetwork(chainId);
    c = createPublicClient({
      chain: net.chain,
      transport: transport(chainId),
      batch: { multicall: true },
    }) as PublicClient;
    clients.set(chainId, c);
  }
  return c;
}

export function transport(chainId: number) {
  const net = getNetwork(chainId);
  return fallback(net.rpcUrls.map((url) => http(url, { timeout: 10_000, retryCount: 1 })));
}
