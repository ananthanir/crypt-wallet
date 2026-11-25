/**
 * Persistent storage (chrome.storage.local) and memory-only session storage (chrome.storage.session).
 * Nothing secret is written to local storage except the encrypted vault.
 */
import { DEFAULT_CHAIN_ID, type Token } from '@ananth-wallet/networks';
import type { EncryptedVault } from '@ananth-wallet/vault';
import type { Address } from 'viem';
import type { Prefs, TxRecord } from '../shared/messages';
import { serialized } from './serial';

const K = {
  vault: 'vault',
  prefs: 'prefs',
  customTokens: 'customTokens',
  activity: 'activity',
  sessionKey: 'sessionKey',
} as const;

export const DEFAULT_PREFS: Prefs = {
  chainId: DEFAULT_CHAIN_ID,
  selectedAddress: null,
  motion: 'minimal',
  theme: 'system',
  autoLockMinutes: 15,
  showTestnets: false,
  onlineLookup: false,
  accountNames: {},
};

/** The user's name for an account, or "Account N". */
export function accountName(prefs: Prefs, address: string, index: number): string {
  const key = Object.keys(prefs.accountNames).find((k) => sameAddress(k, address));
  return (key && prefs.accountNames[key]) || `Account ${index + 1}`;
}

/**
 * Forget everything tied to the old wallet before replacing it (forgot-password reset):
 * site permissions, activity and session. Networks, tokens and preferences stay.
 */
export async function clearWalletData(): Promise<void> {
  await serialized(K.activity, () => chrome.storage.local.remove(K.activity));
  await serialized(SITE_PERMISSIONS_KEY, () => chrome.storage.local.remove(SITE_PERMISSIONS_KEY));
  await updatePrefs({ selectedAddress: null, accountNames: {} });
  await clearSessionKey();
}

/** Storage key of the per-site permissions (see permissions.ts). */
export const SITE_PERMISSIONS_KEY = 'sitePermissions';

const MAX_ACTIVITY = 200;

export async function getStoredVault(): Promise<unknown> {
  return (await chrome.storage.local.get(K.vault))[K.vault];
}

export async function setStoredVault(vault: EncryptedVault): Promise<void> {
  await chrome.storage.local.set({ [K.vault]: vault });
}

export async function getPrefs(): Promise<Prefs> {
  const stored = (await chrome.storage.local.get(K.prefs))[K.prefs] as Partial<Prefs> | undefined;
  return { ...DEFAULT_PREFS, ...stored };
}

export function updatePrefs(patch: Partial<Prefs>): Promise<Prefs> {
  return serialized(K.prefs, async () => {
    const next = { ...(await getPrefs()), ...patch };
    await chrome.storage.local.set({ [K.prefs]: next });
    return next;
  });
}

type TokenMap = Record<string, Token[]>;

async function allCustomTokens(): Promise<TokenMap> {
  return ((await chrome.storage.local.get(K.customTokens))[K.customTokens] ?? {}) as TokenMap;
}

export async function getCustomTokens(chainId: number): Promise<Token[]> {
  return (await allCustomTokens())[chainId] ?? [];
}

/** Replace one chain's custom tokens with `update(current)`. */
export function updateCustomTokens(
  chainId: number,
  update: (current: Token[]) => Token[],
): Promise<void> {
  return serialized(K.customTokens, async () => {
    const all = await allCustomTokens();
    all[chainId] = update(all[chainId] ?? []);
    await chrome.storage.local.set({ [K.customTokens]: all });
  });
}

export async function getActivity(): Promise<TxRecord[]> {
  return ((await chrome.storage.local.get(K.activity))[K.activity] ?? []) as TxRecord[];
}

/** Rewrite the activity list with `update(current)`; newest first, capped. */
export function updateActivity(update: (current: TxRecord[]) => TxRecord[]): Promise<void> {
  return serialized(K.activity, async () => {
    const next = update(await getActivity());
    await chrome.storage.local.set({ [K.activity]: next.slice(0, MAX_ACTIVITY) });
  });
}

export function addActivity(record: TxRecord): Promise<void> {
  return updateActivity((all) => [record, ...all]);
}

export function sameAddress(a: Address | string, b: Address | string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

// --- memory-only session (survives service-worker restarts, cleared when the browser closes) ---

export async function getSessionKey(): Promise<string | undefined> {
  return (await chrome.storage.session.get(K.sessionKey))[K.sessionKey] as string | undefined;
}

export async function setSessionKey(key: string): Promise<void> {
  await chrome.storage.session.set({ [K.sessionKey]: key });
}

export async function clearSessionKey(): Promise<void> {
  await chrome.storage.session.remove(K.sessionKey);
}
