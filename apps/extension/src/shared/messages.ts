/**
 * Typed RPC between extension UI pages (popup, later approval) and the background service worker.
 *
 * Rules:
 * - Bigints travel as decimal strings (chrome messaging is JSON-only).
 * - The UI never receives private keys or the vault key. The only secret it ever sees is the
 *   recovery phrase, during onboarding and after re-entering the password to reveal it.
 */
import type {
  DecodedParam,
  DecodeResult,
  SiweMessage,
  Warning as DecoderWarning,
} from '@ananth-wallet/decoder';
import type { Address, Hex } from 'viem';
import type { NetworkInfo, Token } from '@ananth-wallet/networks';

export type MotionPref = 'minimal' | 'off';

/** Colour theme: follow the operating system, or force light or dark. */
export type ThemePref = 'system' | 'light' | 'dark';

export interface Prefs {
  chainId: number;
  selectedAddress: Address | null;
  motion: MotionPref;
  theme: ThemePref;
  autoLockMinutes: number;
  showTestnets: boolean;
  /**
   * Ask the Sourcify signature API about function selectors the offline database doesn't
   * know. Sends only the 4-byte selector. Off by default.
   */
  onlineLookup: boolean;
  /** Custom account names, by checksummed address. */
  accountNames: Record<string, string>;
}

export interface NetworkFormInput {
  chainId: string;
  name: string;
  rpcUrl: string;
  symbol: string;
  decimals?: string;
  explorerUrl?: string;
  testnet?: boolean;
}

export interface DecoderStatus {
  source: 'database' | 'builtin';
  selectors: number;
  generatedAt: string | null;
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
  /** Built-in and custom networks. */
  networks: NetworkInfo[];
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

export type Warning = DecoderWarning;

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
  fees: FeeContext;
  /** "Max" of the native coin: the amount is the balance minus the most the fee can be. */
  sendsMax: boolean;
  warnings: Warning[];
  expiresAt: number;
}

/** The settings that decide a transaction's network fee (EIP-1559): gas units, and wei. */
export interface FeeSettings {
  gas: string;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
}

/** What the fee settings can be compared with. */
export interface FeeContext {
  /** What the wallet proposed. */
  suggested: FeeSettings;
  /** Gas the simulation needed, without any headroom; null if it could not be simulated. */
  estimatedGas: string | null;
  /** The latest block's base fee per gas when the transaction was prepared. */
  baseFeePerGas: string | null;
  /** True while the settings differ from the suggestion. */
  edited: boolean;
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
  /** Plain-language summary for dapp transactions (e.g. "Swap 1 ETH for at least 3,000 USDC"). */
  summary?: string;
  /** Site that requested it, for dapp transactions. */
  origin?: string;
}

/** A token or NFT that moved in a transaction, read from the receipt's event logs. */
export interface TxTransfer {
  token: Address;
  from: Address;
  to: Address;
  /** Ready to show: "250 TST", "Some Collection #12", or raw units for an unknown token. */
  amount: string;
  /** The token uses a well-known symbol but is not the verified token with that name. */
  copycat: boolean;
}

/** What the chain says about one transaction. Amounts are decimal strings in base units. */
export interface TxDetails {
  /** notFound: the node knows neither the transaction nor a receipt for it. */
  status: TxStatus | 'notFound';
  /** Where it was sent. Null if unknown, or if the transaction deploys a contract. */
  to: Address | null;
  /** The contract it deployed (known once mined). */
  deployed: Address | null;
  nonce: number | null;
  gasLimit: string | null;
  /** The rest is null until the transaction is mined. */
  blockNumber: string | null;
  /** The block's time, in Unix milliseconds. */
  minedAt: number | null;
  confirmations: number | null;
  gasUsed: string | null;
  /** Wei actually paid per unit of gas. */
  gasPrice: string | null;
  /** Total network fee paid, including the L1 data fee on OP-stack networks. */
  fee: string | null;
  l1Fee: string | null;
  transfers: TxTransfer[];
  /** How many more transfers there are than the ones listed. */
  moreTransfers: number;
  /** Names for the addresses above: your accounts, known contracts and tokens. */
  labels: Record<string, string>;
}

export interface SitePermission {
  origin: string;
  accounts: Address[];
  connectedAt: number;
}

/** A dapp transaction exactly as it will be signed, plus its decoded explanation. */
export interface TxApproval {
  chainId: number;
  from: Address;
  to: Address | null;
  value: string;
  data: Hex | null;
  gas: string;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
  /** gas * maxFeePerGas (+ L1 data fee), native base units */
  maxFee: string;
  l1Fee: string | null;
  fees: FeeContext;
  summary: string;
  warnings: Warning[];
  decoded: DecodeResult;
  /** Address → human label (your accounts, known contracts, tokens). */
  labels: Record<string, string>;
}

/** A dapp request waiting for the user in the approval window. */
export type ApprovalView =
  | { id: string; type: 'connect'; origin: string }
  | { id: string; type: 'switchChain'; origin: string; chainId: number; fromChainId: number }
  | {
      id: string;
      type: 'addChain';
      origin: string;
      network: {
        chainId: number;
        name: string;
        rpcUrl: string;
        nativeCurrency: { name: string; symbol: string; decimals: number };
        explorerUrl: string | null;
      };
      /** Name from the bundled chain list, to spot a dapp mislabelling a chain. */
      knownName: string | null;
      warnings: Warning[];
    }
  | { id: string; type: 'transaction'; origin: string; tx: TxApproval }
  | {
      id: string;
      type: 'signMessage';
      origin: string;
      from: Address;
      chainId: number;
      text: string | null;
      raw: Hex;
      summary: string;
      warnings: Warning[];
      siwe: SiweMessage | null;
      labels: Record<string, string>;
    }
  | {
      id: string;
      type: 'signTypedData';
      origin: string;
      from: Address;
      chainId: number;
      primaryType: string;
      domain: Record<string, string>;
      fields: DecodedParam[];
      summary: string;
      warnings: Warning[];
      labels: Record<string, string>;
    };

/** An approval request before the background assigns its id. */
export type ApprovalInput = ApprovalView extends infer V
  ? V extends { id: string }
    ? Omit<V, 'id'>
    : never
  : never;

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
    params: Partial<
      Pick<Prefs, 'motion' | 'theme' | 'autoLockMinutes' | 'showTestnets' | 'onlineLookup'>
    >;
    result: WalletState;
  };
  'account:rename': { params: { address: Address; name: string }; result: WalletState };
  /** Verifies the RPC answers with the right chain ID before saving. */
  'network:add': { params: NetworkFormInput; result: WalletState };
  'network:remove': { params: { chainId: number }; result: WalletState };
  /** Use your own RPC for a built-in network (null = back to the defaults). */
  'network:setRpc': { params: { chainId: number; rpcUrl: string | null }; result: WalletState };
  /** Ask an RPC which chain it serves, to fill in the "Add a network" form. */
  'network:detectChainId': { params: { rpcUrl: string }; result: { chainId: number } };
  'decoder:status': { params: null; result: DecoderStatus };
  /** Forgot password: replace the vault with one imported from the recovery phrase. */
  'wallet:resetWithPhrase': { params: { mnemonic: string; password: string }; result: WalletState };
  'balances:get': { params: { chainId: number; address: Address }; result: Balances };
  'token:lookup': { params: { chainId: number; address: string }; result: Token };
  /** Re-reads symbol/decimals on-chain; never trusts caller-supplied token metadata. */
  'token:add': { params: { chainId: number; address: string }; result: Token };
  'token:remove': { params: { chainId: number; address: Address }; result: null };
  'tx:prepare': { params: SendInput; result: PreparedTx };
  'tx:confirm': { params: { id: string }; result: { hash: Hex } };
  'tx:discard': { params: { id: string }; result: null };
  /** Change the fee of a prepared send; returns what will now be signed. */
  'tx:setFees': { params: { id: string; fees: FeeSettings }; result: PreparedTx };
  /** The same for a dapp transaction waiting for approval. */
  'approval:setFees': { params: { id: string; fees: FeeSettings }; result: ApprovalView };
  'activity:get': { params: { chainId: number; address: Address }; result: TxRecord[] };
  /** The receipt of one transaction in the wallet's activity. */
  'activity:details': { params: { chainId: number; hash: Hex }; result: TxDetails };
  'approval:next': { params: null; result: ApprovalView | null };
  'approval:resolve': {
    params: { id: string; approved: boolean; accounts?: Address[] };
    result: null;
  };
  /** Sent periodically by the open approval window to keep the service worker alive. */
  'approval:ping': { params: null; result: null };
  'sites:list': { params: null; result: SitePermission[] };
  'sites:revoke': { params: { origin: string }; result: null };
  /** Change which accounts a connected site may see; returns the updated list. */
  'sites:setAccounts': {
    params: { origin: string; accounts: Address[] };
    result: SitePermission[];
  };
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
