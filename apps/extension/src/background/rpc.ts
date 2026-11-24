import { MULTICALL3_ADDRESS } from '@ananth-wallet/networks';
import {
  createPublicClient,
  fallback,
  http,
  type ContractFunctionParameters,
  type PublicClient,
} from 'viem';
import { network, onRegistryChange } from './network-registry';

const clients = new Map<number, PublicClient>();
onRegistryChange(() => clients.clear());

/** Read-only client for a network, with failover across its RPCs. */
export function publicClient(chainId: number): PublicClient {
  let c = clients.get(chainId);
  if (!c) {
    const net = network(chainId);
    c = createPublicClient({
      chain: net.chain,
      transport: transport(chainId),
      batch: { multicall: !!net.chain.contracts?.multicall3 },
    }) as PublicClient;
    clients.set(chainId, c);
  }
  return c;
}

export function transport(chainId: number) {
  const net = network(chainId);
  return fallback(net.rpcUrls.map((url) => http(url, { timeout: 10_000, retryCount: 1 })));
}

type MulticallResult =
  { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };

/**
 * multicall with allowFailure, falling back to individual calls on chains without
 * Multicall3 (common on custom networks and local nodes).
 */
export async function multicallCompat(
  chainId: number,
  contracts: readonly ContractFunctionParameters[],
): Promise<MulticallResult[]> {
  const client = publicClient(chainId);
  if (client.chain?.contracts?.multicall3) {
    return (await client.multicall({ allowFailure: true, contracts })) as MulticallResult[];
  }
  return Promise.all(
    contracts.map((c) =>
      client.readContract(c).then(
        (result): MulticallResult => ({ status: 'success', result }),
        (error: unknown): MulticallResult => ({ status: 'failure', error }),
      ),
    ),
  );
}

/**
 * Check an RPC before trusting it: it must answer eth_chainId with the expected chain.
 * Also reports whether Multicall3 is deployed at the canonical address.
 */
export async function verifyRpc(
  rpcUrl: string,
  expectedChainId: number,
): Promise<{ multicall3: boolean }> {
  const client = createPublicClient({ transport: http(rpcUrl, { timeout: 8_000, retryCount: 0 }) });
  let actual: number;
  try {
    actual = await client.getChainId();
  } catch {
    throw new Error('The RPC did not respond. Check the URL and that the node is running.');
  }
  if (actual !== expectedChainId) {
    throw new Error(`The RPC is for chain ${actual}, not chain ${expectedChainId}.`);
  }
  const multicall3 = await client
    .getCode({ address: MULTICALL3_ADDRESS })
    .then((code) => !!code && code !== '0x')
    .catch(() => false);
  return { multicall3 };
}
