/**
 * Push EIP-1193 events (accountsChanged, chainChanged) to open dapp tabs.
 *
 * Tabs are remembered in chrome.storage.session when they first talk to us, so events still
 * reach them after the service worker restarts. Each event carries the target origin and the
 * content script drops it if the tab has navigated to a different site.
 */
import { numberToHex } from 'viem';
import { EVENT_CHANNEL, type EventMessage, type ProviderEvent } from '../shared/provider-protocol';
import { accountsForOrigin, getSite } from './permissions';
import { serialized } from './serial';

const KEY = 'providerTabs';
const cache = new Map<number, string>();

async function loadTabs(): Promise<Record<string, string>> {
  return ((await chrome.storage.session.get(KEY))[KEY] ?? {}) as Record<string, string>;
}

function updateTabs(update: (tabs: Record<string, string>) => void): Promise<void> {
  return serialized(KEY, async () => {
    const tabs = await loadTabs();
    update(tabs);
    await chrome.storage.session.set({ [KEY]: tabs });
  });
}

export async function trackTab(tabId: number, origin: string): Promise<void> {
  if (cache.get(tabId) === origin) return;
  cache.set(tabId, origin);
  await updateTabs((tabs) => {
    tabs[tabId] = origin;
  });
}

async function forget(tabIds: string[]): Promise<void> {
  if (tabIds.length === 0) return;
  for (const id of tabIds) cache.delete(Number(id));
  await updateTabs((tabs) => {
    for (const id of tabIds) delete tabs[id];
  });
}

async function send(tabId: number, origin: string, event: ProviderEvent, data: unknown) {
  const msg: EventMessage = { channel: EVENT_CHANNEL, origin, event, data };
  try {
    await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 });
    return true;
  } catch {
    return false; // tab closed or content script gone
  }
}

async function broadcast(
  build: (origin: string) => Promise<{ event: ProviderEvent; data: unknown } | null>,
  onlyOrigin?: string,
): Promise<void> {
  const dead: string[] = [];
  await Promise.all(
    Object.entries(await loadTabs()).map(async ([tabId, origin]) => {
      if (onlyOrigin && origin !== onlyOrigin) return;
      const e = await build(origin);
      if (e && !(await send(Number(tabId), origin, e.event, e.data))) dead.push(tabId);
    }),
  );
  await forget(dead);
}

/**
 * Re-send connected sites their current accounts (after lock/unlock or account switch).
 * Sites that never connected get nothing. Pass `revokedOrigin` right after disconnecting a
 * site so it learns its accounts are now [].
 */
export function notifyAccountsChanged(revokedOrigin?: string): Promise<void> {
  return broadcast(async (origin) => {
    if (origin !== revokedOrigin && !(await getSite(origin))) return null;
    return { event: 'accountsChanged', data: await accountsForOrigin(origin) };
  }, revokedOrigin);
}

export function notifyChainChanged(chainId: number): Promise<void> {
  const hex = numberToHex(chainId);
  return broadcast(async () => ({ event: 'chainChanged', data: hex }));
}
