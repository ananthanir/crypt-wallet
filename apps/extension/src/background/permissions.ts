/** Per-origin dapp permissions, persisted in chrome.storage.local. */
import type { Address } from 'viem';
import type { SitePermission } from '../shared/messages';
import { rejectPending, signerOf } from './approvals';
import { getKeyring } from './session';
import { serialized } from './serial';
import { getPrefs, sameAddress, SITE_PERMISSIONS_KEY as KEY } from './store';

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

export function grantSite(origin: string, accounts: Address[]): Promise<void> {
  return serialized(KEY, async () => {
    const map = await load();
    // Re-approving (e.g. after a lock) keeps when the site first connected.
    map[origin] = { origin, accounts, connectedAt: map[origin]?.connectedAt ?? Date.now() };
    await save(map);
  });
}

/**
 * Change which accounts a connected site may see. False if the site isn't connected. The
 * site's waiting requests for accounts it no longer has are rejected.
 */
export function setSiteAccounts(origin: string, accounts: Address[]): Promise<boolean> {
  return serialized(KEY, async () => {
    const map = await load();
    const site = map[origin];
    if (!site) return false;
    map[origin] = { ...site, accounts }; // keeps when it first connected
    await save(map);
    rejectPending((v) => {
      const signer = signerOf(v);
      return v.origin === origin && !!signer && !accounts.some((a) => sameAddress(a, signer));
    });
    return true;
  });
}

/** Disconnect a site. Its waiting requests, of every kind, are rejected. */
export function revokeSite(origin: string): Promise<boolean> {
  return serialized(KEY, async () => {
    const map = await load();
    if (!map[origin]) return false;
    delete map[origin];
    await save(map);
    rejectPending((v) => v.origin === origin);
    return true;
  });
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
