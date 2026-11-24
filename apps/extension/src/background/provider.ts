/**
 * EIP-1193 request handling for web pages. Every request arrives from a content script with
 * the page's origin as reported by Chrome (never as claimed by the page).
 */
import { parseNetworkInput } from '@ananth-wallet/networks';
import type { Warning } from '@ananth-wallet/decoder';
import { findNetwork, network as getNetwork, saveCustomNetwork } from './network-registry';
import { publicClient, verifyRpc } from './rpc';
import { lookupKnownChain } from '@ananth-wallet/networks/known-chains';
import { hexToNumber, isHex, numberToHex, type Address } from 'viem';
import { RpcErrors, type RpcRequest, type RpcResponse } from '../shared/provider-protocol';
import {
  ApprovalQueueFull,
  ApprovalRejected,
  canQueue,
  hasPending,
  requestApproval,
} from './approvals';
import { personalSign, sendTransaction, signTypedData } from './dapp-sign';
import { notifyAccountsChanged, notifyChainChanged } from './events';
import { accountsForOrigin, getSite, grantSite, revokeSite } from './permissions';
import { fail, paramsArray, RpcFailure } from './rpc-errors';
import { SendError } from './send';
import { getPrefs, getStoredVault, updatePrefs } from './store';

/** Read-only methods forwarded to the active network's RPC as-is. No permission needed. */
const PASSTHROUGH = new Set([
  'eth_blockNumber',
  'eth_call',
  'eth_estimateGas',
  'eth_feeHistory',
  'eth_gasPrice',
  'eth_getBalance',
  'eth_getBlockByHash',
  'eth_getBlockByNumber',
  'eth_getBlockTransactionCountByHash',
  'eth_getBlockTransactionCountByNumber',
  'eth_getCode',
  'eth_getLogs',
  'eth_getProof',
  'eth_getStorageAt',
  'eth_getTransactionByBlockHashAndIndex',
  'eth_getTransactionByBlockNumberAndIndex',
  'eth_getTransactionByHash',
  'eth_getTransactionCount',
  'eth_getTransactionReceipt',
  'eth_maxPriorityFeePerGas',
  'eth_syncing',
  'net_listening',
  'web3_clientVersion',
]);

function parseChainIdParam(params: unknown): number {
  const [arg] = paramsArray(params);
  const raw = (arg as { chainId?: unknown } | undefined)?.chainId;
  if (typeof raw !== 'string' || !isHex(raw) || !/^0x[1-9a-f][0-9a-f]*$/i.test(raw)) {
    fail(RpcErrors.invalidParams('Expected [{ chainId: "0x…" }] with a non-zero hex chain ID'));
  }
  const id = hexToNumber(raw as `0x${string}`);
  if (!Number.isSafeInteger(id)) fail(RpcErrors.invalidParams('chainId too large'));
  return id;
}

function permissionsFor(origin: string, accounts: Address[]) {
  if (accounts.length === 0) return [];
  return [
    {
      parentCapability: 'eth_accounts',
      invoker: origin,
      caveats: [{ type: 'restrictReturnedAccounts', value: accounts }],
    },
  ];
}

async function connect(origin: string, alwaysPrompt: boolean): Promise<Address[]> {
  if ((await getStoredVault()) === undefined) {
    fail(
      RpcErrors.unauthorized(
        'ananth-wallet is not set up yet. Open the extension to create a wallet.',
      ),
    );
  }
  if (!alwaysPrompt) {
    const existing = await accountsForOrigin(origin);
    if (existing.length > 0) return existing;
  }
  if (hasPending((v) => v.type === 'connect' && v.origin === origin)) fail(RpcErrors.pending());

  const { accounts } = await requestApproval({ type: 'connect', origin });
  if (!accounts || accounts.length === 0) fail(RpcErrors.userRejected());
  await grantSite(origin, accounts!);
  return accountsForOrigin(origin);
}

async function switchChain(origin: string, chainId: number): Promise<null> {
  const { chainId: current } = await getPrefs();
  if (chainId === current) return null;
  if (!findNetwork(chainId)) {
    const known = lookupKnownChain(chainId);
    fail({
      ...RpcErrors.unrecognizedChain(numberToHex(chainId)),
      ...(known
        ? {
            message: `Unrecognized chain ID ${numberToHex(chainId)} (${known.name}): not added to ananth-wallet`,
          }
        : {}),
    });
  }
  if (hasPending((v) => v.type === 'switchChain' && v.origin === origin)) fail(RpcErrors.pending());
  await requestApproval({ type: 'switchChain', origin, chainId, fromChainId: current });
  await updatePrefs({ chainId });
  await notifyChainChanged(chainId);
  return null;
}

/**
 * EIP-3085 wallet_addEthereumChain for a chain the wallet doesn't have yet. The site's
 * metadata is untrusted: the RPC must answer with the right chain ID, and name/currency are
 * compared with the bundled chain list so a mislabelled chain is flagged.
 */
async function addChain(
  origin: string,
  chainId: number,
  arg: Record<string, unknown>,
): Promise<null> {
  if (hasPending((v) => v.type === 'addChain' && v.origin === origin)) fail(RpcErrors.pending());
  const currency = (arg.nativeCurrency ?? {}) as Record<string, unknown>;
  const rpcUrls = (Array.isArray(arg.rpcUrls) ? arg.rpcUrls : []).slice(0, 3);
  const explorer = Array.isArray(arg.blockExplorerUrls) ? arg.blockExplorerUrls[0] : undefined;
  if (rpcUrls.length === 0) fail(RpcErrors.invalidParams('rpcUrls must contain at least one URL'));

  // Pick the first RPC that is https (sites may not point the wallet at your local machine)
  // and really serves this chain.
  let def: ReturnType<typeof parseNetworkInput> | null = null;
  let multicall3 = false;
  let lastError = 'No usable RPC URL';
  for (const rpcUrl of rpcUrls) {
    try {
      const candidate = parseNetworkInput({
        chainId,
        name: arg.chainName,
        rpcUrl,
        symbol: currency.symbol,
        decimals: currency.decimals,
        currencyName: currency.name,
        explorerUrl: explorer,
      });
      if (!candidate.rpcUrl.startsWith('https://'))
        throw new Error('Sites may only propose https:// RPCs');
      ({ multicall3 } = await verifyRpc(candidate.rpcUrl, chainId));
      def = candidate;
      break;
    } catch (e) {
      lastError = (e as Error).message;
    }
  }
  if (!def) return fail(RpcErrors.invalidParams(`Cannot add chain ${chainId}: ${lastError}`));

  const known = lookupKnownChain(chainId);
  const warnings: Warning[] = [
    {
      level: 'info',
      message:
        'The RPC was chosen by this site. Whoever runs it can see your addresses and activity on this network, and could show false data.',
    },
  ];
  if (!known) {
    warnings.push({
      level: 'warning',
      message: `Chain ${chainId} is not in the wallet's list of known chains.`,
    });
  } else {
    if (
      known.nativeCurrency.symbol &&
      known.nativeCurrency.symbol.toUpperCase() !== def.nativeCurrency.symbol.toUpperCase()
    ) {
      warnings.push({
        level: 'danger',
        message: `Chain ${chainId} normally uses ${known.nativeCurrency.symbol}, but this site calls its currency ${def.nativeCurrency.symbol}. A wrong label can make worthless tokens look valuable.`,
      });
    }
    const words = (s: string) =>
      new Set(
        s
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length > 2),
      );
    const a = words(known.name);
    if (![...words(def.name)].some((w) => a.has(w))) {
      warnings.push({
        level: 'warning',
        message: `Chain ${chainId} is usually called "${known.name}", not "${def.name}".`,
      });
    }
  }

  await requestApproval({
    type: 'addChain',
    origin,
    network: {
      chainId,
      name: def.name,
      rpcUrl: def.rpcUrl,
      nativeCurrency: def.nativeCurrency,
      explorerUrl: def.explorerUrl,
    },
    knownName: known?.name ?? null,
    warnings,
  });
  await saveCustomNetwork({
    ...def,
    testnet: known?.testnet ?? false,
    multicall3,
    addedAt: Date.now(),
    addedBy: origin,
  });
  // EIP-3085 lets the wallet switch after adding; the approval screen says it will.
  await updatePrefs({ chainId });
  await notifyChainChanged(chainId);
  return null;
}

/** Methods that may open the approval window. */
const NEEDS_APPROVAL = new Set([
  'eth_requestAccounts',
  'wallet_requestPermissions',
  'wallet_switchEthereumChain',
  'wallet_addEthereumChain',
  'eth_sendTransaction',
  'personal_sign',
  'eth_signTypedData_v4',
  'eth_signTypedData_v3',
]);

async function dispatch(origin: string, { method, params }: RpcRequest): Promise<unknown> {
  // Refuse early, before gas estimation and decoding, when the site is flooding the queue.
  if (NEEDS_APPROVAL.has(method) && !canQueue(origin)) throw new ApprovalQueueFull();
  switch (method) {
    case 'eth_chainId':
      return numberToHex((await getPrefs()).chainId);
    case 'net_version':
      return String((await getPrefs()).chainId);
    case 'eth_accounts':
      return accountsForOrigin(origin);
    case 'eth_requestAccounts':
      return connect(origin, false);

    case 'wallet_requestPermissions': {
      const [req] = paramsArray(params);
      if (!req || typeof req !== 'object' || !('eth_accounts' in req)) {
        fail(RpcErrors.invalidParams('Only the eth_accounts permission is supported'));
      }
      return permissionsFor(origin, await connect(origin, true));
    }
    case 'wallet_getPermissions':
      return permissionsFor(origin, (await getSite(origin)) ? await accountsForOrigin(origin) : []);
    case 'wallet_revokePermissions': {
      if (await revokeSite(origin)) await notifyAccountsChanged(origin);
      return null;
    }

    case 'wallet_switchEthereumChain':
      return switchChain(origin, parseChainIdParam(params));
    case 'wallet_addEthereumChain': {
      const chainId = parseChainIdParam(params);
      if (findNetwork(chainId)) return switchChain(origin, chainId);
      return addChain(origin, chainId, paramsArray(params)[0] as Record<string, unknown>);
    }

    case 'eth_sendTransaction':
      return sendTransaction(origin, params);
    case 'personal_sign':
      return personalSign(origin, params);
    case 'eth_signTypedData_v4':
    case 'eth_signTypedData_v3':
      return signTypedData(origin, params);
    case 'eth_sign':
      // Signs a raw 32-byte hash: impossible to show the user what they approve. Disabled.
      return fail({
        code: 4200,
        message:
          'eth_sign is disabled in ananth-wallet because it signs data that cannot be shown to you. Use personal_sign or eth_signTypedData_v4.',
      });
    case 'eth_signTransaction':
    case 'eth_signTypedData':
      return fail(RpcErrors.unsupported(method));
  }

  if (PASSTHROUGH.has(method)) {
    const { chainId } = await getPrefs();
    getNetwork(chainId);
    try {
      return await publicClient(chainId).request({
        method: method as never,
        params: paramsArray(params) as never,
      });
    } catch (e) {
      const err = e as { code?: unknown; shortMessage?: string; message?: string; data?: unknown };
      // Keep the node's error code (e.g. 3 = execution reverted, with revert data) so dapps work.
      fail({
        code: typeof err.code === 'number' ? err.code : -32603,
        message: (err.shortMessage ?? err.message ?? 'RPC error').split('\n')[0]!,
        ...(err.data !== undefined ? { data: err.data } : {}),
      });
    }
  }

  return fail(RpcErrors.unsupported(method));
}

export async function handleProviderRequest(
  origin: string,
  request: RpcRequest,
): Promise<RpcResponse> {
  try {
    return { result: (await dispatch(origin, request)) ?? null };
  } catch (e) {
    if (e instanceof RpcFailure) return { error: e.shape };
    if (e instanceof ApprovalRejected) return { error: RpcErrors.userRejected() };
    if (e instanceof ApprovalQueueFull) return { error: RpcErrors.pending(e.message) };
    if (e instanceof SendError) return { error: RpcErrors.internal(e.message) };
    console.error('provider', request.method, e);
    return { error: RpcErrors.internal() };
  }
}

/** Only regular web pages may use the provider. */
export function isAllowedOrigin(origin: string | undefined): origin is string {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.origin === origin;
  } catch {
    return false;
  }
}
