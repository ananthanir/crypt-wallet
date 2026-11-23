/**
 * Persistent storage (chrome.storage.local) and memory-only session storage (chrome.storage.session).
 * Nothing secret is written to local storage except the encrypted vault.
 */
import { DEFAULT_CHAIN_ID, type Token } from '@ananth-wallet/networks';
import type { EncryptedVault } from '@ananth-wallet/vault';
import type { Address } from 'viem';
import type { Prefs, TxRecord } from '../shared/messages';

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
  autoLockMinutes: 15,
  showTestnets: false,
};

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

export async function updatePrefs(patch: Partial<Prefs>): Promise<Prefs> {
  const next = { ...(await getPrefs()), ...patch };
  await chrome.storage.local.set({ [K.prefs]: next });
  return next;
}

type TokenMap = Record<string, Token[]>;

export async function getCustomTokens(chainId: number): Promise<Token[]> {
  const all = ((await chrome.storage.local.get(K.customTokens))[K.customTokens] ?? {}) as TokenMap;
  return all[chainId] ?? [];
}

export async function setCustomTokens(chainId: number, tokens: Token[]): Promise<void> {
  const all = ((await chrome.storage.local.get(K.customTokens))[K.customTokens] ?? {}) as TokenMap;
  all[chainId] = tokens;
  await chrome.storage.local.set({ [K.customTokens]: all });
}

export async function getActivity(): Promise<TxRecord[]> {
  return ((await chrome.storage.local.get(K.activity))[K.activity] ?? []) as TxRecord[];
}

export async function saveActivity(records: TxRecord[]): Promise<void> {
  await chrome.storage.local.set({ [K.activity]: records.slice(0, MAX_ACTIVITY) });
}

export async function addActivity(record: TxRecord): Promise<void> {
  await saveActivity([record, ...(await getActivity())]);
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
