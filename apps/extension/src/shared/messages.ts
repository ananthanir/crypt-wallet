/**
 * Typed RPC between extension UI pages (popup, later approval) and the background service worker.
 *
 * Rules:
 * - Bigints travel as decimal strings (chrome messaging is JSON-only).
 * - The UI never receives private keys or the vault key. The only secret it ever sees is the
 *   recovery phrase, during onboarding and after re-entering the password to reveal it.
 */
import type { Address, Hex } from 'viem';
import type { Token } from '@ananth-wallet/networks';

export type MotionPref = 'minimal' | 'off';

export interface Prefs {
  chainId: number;
  selectedAddress: Address | null;
  motion: MotionPref;
  autoLockMinutes: number;
  showTestnets: boolean;
}

export interface AccountInfo {
  address: Address;
  index: number;
  name: string;
}

export interface WalletState {
  initialized: boolean;
  unlocked: boolean;
  /** Empty while locked. */
  accounts: AccountInfo[];
  prefs: Prefs;
}

export interface TokenBalance {
  token: Token;
  /** base units; null if the call failed */
  balance: string | null;
}

export interface Balances {
  chainId: number;
  address: Address;
  native: string;
  tokens: TokenBalance[];
}

export type Asset = { kind: 'native' } | { kind: 'erc20'; address: Address };

export interface SendInput {
  chainId: number;
  from: Address;
  to: string;
  asset: Asset;
  /** Human decimal string, e.g. "1.5". Ignored when `max` is true. */
  amount: string;
  /** Send the full balance (native: minus the max network fee). */
  max: boolean;
}

export interface Warning {
  level: 'info' | 'warning';
  message: string;
}

/** Exactly what will be signed, plus display fields. Shown on the review screen. */
export interface PreparedTx {
  id: string;
  chainId: number;
  from: Address;
  /** Recipient of the funds (for ERC-20, not the tx `to`). */
  recipient: Address;
  asset: { symbol: string; decimals: number; address: Address | null };
  /** base units */
  amount: string;
  tx: {
    to: Address;
    value: string;
    data: Hex | null;
    gas: string;
    maxFeePerGas: string;
    maxPriorityFeePerGas: string;
  };
  /** Upper bound on the fee in native base units: gas * maxFeePerGas (+ L1 data fee). */
  maxFee: string;
  /** L1 data fee for OP-stack chains, included in maxFee. */
  l1Fee: string | null;
  warnings: Warning[];
  expiresAt: number;
}

export type TxStatus = 'pending' | 'confirmed' | 'failed';

export interface TxRecord {
  hash: Hex;
  chainId: number;
  from: Address;
  recipient: Address;
  asset: { symbol: string; decimals: number; address: Address | null };
  amount: string;
  status: TxStatus;
  createdAt: number;
}

export interface SitePermission {
  origin: string;
  accounts: Address[];
  connectedAt: number;
}

/** A dapp request waiting for the user in the approval window. */
export type ApprovalView =
  | { id: string; type: 'connect'; origin: string }
  | { id: string; type: 'switchChain'; origin: string; chainId: number; fromChainId: number };

export interface Api {
  'state:get': { params: null; result: WalletState };
  'onboarding:generate': { params: { words: 12 | 24 }; result: { mnemonic: string } };
  'onboarding:create': { params: { mnemonic: string; password: string }; result: WalletState };
  'wallet:unlock': { params: { password: string }; result: WalletState };
  'wallet:lock': { params: null; result: WalletState };
  'wallet:revealMnemonic': { params: { password: string }; result: { mnemonic: string } };
  'account:add': { params: null; result: WalletState };
  'account:select': { params: { address: Address }; result: WalletState };
  'network:select': { params: { chainId: number }; result: WalletState };
  'prefs:update': {
    params: Partial<Pick<Prefs, 'motion' | 'autoLockMinutes' | 'showTestnets'>>;
    result: WalletState;
  };
  'balances:get': { params: { chainId: number; address: Address }; result: Balances };
  'token:lookup': { params: { chainId: number; address: string }; result: Token };
  /** Re-reads symbol/decimals on-chain; never trusts caller-supplied token metadata. */
  'token:add': { params: { chainId: number; address: string }; result: Token };
  'token:remove': { params: { chainId: number; address: Address }; result: null };
  'tx:prepare': { params: SendInput; result: PreparedTx };
  'tx:confirm': { params: { id: string }; result: { hash: Hex } };
  'tx:discard': { params: { id: string }; result: null };
  'activity:get': { params: { chainId: number; address: Address }; result: TxRecord[] };
  'approval:next': { params: null; result: ApprovalView | null };
  'approval:resolve': {
    params: { id: string; approved: boolean; accounts?: Address[] };
    result: null;
  };
  /** Sent periodically by the open approval window to keep the service worker alive. */
  'approval:ping': { params: null; result: null };
  'sites:list': { params: null; result: SitePermission[] };
  'sites:revoke': { params: { origin: string }; result: null };
}

export type Method = keyof Api;
export type Params<M extends Method> = Api[M]['params'];
export type Result<M extends Method> = Api[M]['result'];

export type UiRequest = { [M in Method]: { method: M; params: Params<M> } }[Method];
export type UiResponse = { ok: true; result: unknown } | { ok: false; error: string };

export async function call<M extends Method>(method: M, params: Params<M>): Promise<Result<M>> {
  const res = (await chrome.runtime.sendMessage({ method, params })) as UiResponse | undefined;
  if (!res) throw new Error('No response from background');
  if (!res.ok) throw new Error(res.error);
  return res.result as Result<M>;
}
