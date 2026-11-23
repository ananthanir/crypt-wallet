/** Per-origin dapp permissions, persisted in chrome.storage.local. */
import type { Address } from 'viem';
import type { SitePermission } from '../shared/messages';
import { getKeyring } from './session';
import { getPrefs, sameAddress } from './store';

const KEY = 'sitePermissions';
type PermissionMap = Record<string, SitePermission>;

async function load(): Promise<PermissionMap> {
  return ((await chrome.storage.local.get(KEY))[KEY] ?? {}) as PermissionMap;
}

async function save(map: PermissionMap): Promise<void> {
  await chrome.storage.local.set({ [KEY]: map });
}

export async function listSites(): Promise<SitePermission[]> {
  return Object.values(await load()).sort((a, b) => b.connectedAt - a.connectedAt);
}

export async function getSite(origin: string): Promise<SitePermission | undefined> {
  return (await load())[origin];
}

export async function grantSite(origin: string, accounts: Address[]): Promise<void> {
  const map = await load();
  map[origin] = { origin, accounts, connectedAt: Date.now() };
  await save(map);
}

export async function revokeSite(origin: string): Promise<boolean> {
  const map = await load();
  if (!map[origin]) return false;
  delete map[origin];
  await save(map);
  return true;
}

/**
 * Accounts a site may see: its permitted accounts that still exist in this wallet,
 * with the currently selected account first if permitted (dapps treat [0] as "the" account).
 */
export function orderAccounts(
  permitted: Address[],
  own: Address[],
  selected: Address | null,
): Address[] {
  const valid = permitted.filter((p) => own.some((o) => sameAddress(o, p)));
  const sel = selected ? valid.find((a) => sameAddress(a, selected)) : undefined;
  return sel ? [sel, ...valid.filter((a) => a !== sel)] : valid;
}

/** What `eth_accounts` returns for an origin. Empty while locked or not connected. */
export async function accountsForOrigin(origin: string): Promise<Address[]> {
  const keyring = await getKeyring();
  if (!keyring) return [];
  const site = await getSite(origin);
  if (!site) return [];
  const { selectedAddress } = await getPrefs();
  return orderAccounts(
    site.accounts,
    keyring.getAccounts().map((a) => a.address),
    selectedAddress,
  );
}
