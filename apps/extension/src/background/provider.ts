/**
 * EIP-1193 request handling for web pages. Every request arrives from a content script with
 * the page's origin as reported by Chrome (never as claimed by the page).
 */
import { getNetwork, NETWORKS } from '@ananth-wallet/networks';
import { lookupKnownChain } from '@ananth-wallet/networks/known-chains';
import { hexToNumber, isHex, numberToHex, type Address } from 'viem';
import { RpcErrors, type RpcRequest, type RpcResponse } from '../shared/provider-protocol';
import { ApprovalRejected, hasPending, requestApproval } from './approvals';
import { personalSign, sendTransaction, signTypedData } from './dapp-sign';
import { notifyAccountsChanged, notifyChainChanged } from './events';
import { accountsForOrigin, getSite, grantSite, revokeSite } from './permissions';
import { fail, paramsArray, RpcFailure } from './rpc-errors';
import { publicClient } from './rpc';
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
  if (!NETWORKS.some((n) => n.chainId === chainId)) {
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

async function dispatch(origin: string, { method, params }: RpcRequest): Promise<unknown> {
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
      if (NETWORKS.some((n) => n.chainId === chainId)) return switchChain(origin, chainId);
      return fail({ code: 4200, message: 'Adding custom networks is not supported yet' });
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
