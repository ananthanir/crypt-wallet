import {
  cleanName,
  NETWORKS,
  NetworkInputError,
  parseNetworkInput,
  parseRpcUrl,
} from '@anfinia/networks';
import { hasSelectorDb, selectorCount } from '@anfinia/decoder';
import {
  findNetwork,
  isBuiltin,
  network as getNetwork,
  networkInfos,
  registryReady,
  removeCustomNetwork,
  saveCustomNetwork,
  setRpcOverride,
} from './network-registry';
import { readChainId, verifyRpc } from './rpc';
import { isOwnExtensionPage } from './sender';
import { serialized } from './serial';
import { ensureSelectorDb } from './selector-db';
import { generateMnemonic, Keyring, parseVault, revealMnemonic, VaultError } from '@anfinia/vault';
import type { Address } from 'viem';
import { openExpandedView } from '../shared/expanded';
import type {
  Method,
  NetworkFormInput,
  Params,
  Result,
  UiRequest,
  UiResponse,
  WalletState,
} from '../shared/messages';
import { PROVIDER_CHANNEL, type ProviderMessage } from '../shared/provider-protocol';
import { getActivityFor } from './activity';
import {
  findApproval,
  installApprovalWindowTracking,
  nextApproval,
  setApprovalFees,
  settleApproval,
} from './approvals';
import { notifyAccountsChanged, notifyChainChanged, trackTab } from './events';
import { listSites, revokeSite, setSiteAccounts } from './permissions';
import { handleProviderRequest, isAllowedOrigin } from './provider';
import { getTxDetails } from './receipt';
import { makeResolver } from './resolve';
import {
  confirmSend,
  discardPrepared,
  prepareSend,
  SendError,
  setPreparedFees,
  shortError,
} from './send';
import {
  getKeyring,
  installAutoLock,
  lock,
  onLockStateChange,
  requireKeyring,
  setUnlocked,
  touch,
} from './session';
import {
  accountName,
  clearWalletData,
  getActivity,
  getPrefs,
  getStoredVault,
  sameAddress,
  setStoredVault,
  updatePrefs,
} from './store';
import { addCustomToken, getBalances, lookupToken, removeCustomToken } from './tokens';

// Session storage must never be readable from content scripts (they run inside web pages).
void chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
installAutoLock();
installApprovalWindowTracking();
// Setup happens in a full tab, never in the toolbar popup (which closes when it loses focus,
// a bad place to write down a recovery phrase). Until a wallet exists, the toolbar icon has no
// popup: clicking it fires action.onClicked, which opens (or focuses) the setup tab.
async function syncToolbarPopup(): Promise<void> {
  const hasWallet = (await getStoredVault()) !== undefined;
  await chrome.action.setPopup({ popup: hasWallet ? 'popup.html' : '' });
}
const warn = (e: unknown) => console.warn(e);
void syncToolbarPopup().catch(warn);
chrome.action.onClicked.addListener(() => void openExpandedView().catch(warn));
chrome.runtime.onInstalled.addListener(({ reason }) => {
  void syncToolbarPopup().catch(warn);
  if (reason === 'install') void openExpandedView().catch(warn);
});
chrome.runtime.onStartup.addListener(() => void syncToolbarPopup().catch(warn));
// Locked wallets expose no accounts (EIP-1193 accountsChanged → []), unlocking restores them.
onLockStateChange(() => void notifyAccountsChanged());

async function hasVault(): Promise<boolean> {
  const stored = await getStoredVault();
  if (stored === undefined) return false;
  parseVault(stored); // a corrupt vault is an error, not "no wallet"
  return true;
}

async function walletState(): Promise<WalletState> {
  await registryReady;
  const [initialized, keyring, prefs] = await Promise.all([hasVault(), getKeyring(), getPrefs()]);
  const accounts = keyring
    ? keyring.getAccounts().map((a) => ({ ...a, name: accountName(prefs, a.address, a.index) }))
    : [];
  if (
    accounts.length > 0 &&
    !accounts.some((a) => sameAddress(a.address, prefs.selectedAddress ?? ''))
  ) {
    prefs.selectedAddress = accounts[0]!.address;
  }
  // The selected network may have been removed (custom network deleted elsewhere).
  if (!findNetwork(prefs.chainId)) {
    prefs.chainId = NETWORKS[0]!.chainId;
    await updatePrefs({ chainId: prefs.chainId });
  }
  return { initialized, unlocked: keyring !== null, accounts, prefs, networks: networkInfos() };
}

/** Add or update a network after checking its RPC really serves that chain. */
async function addNetwork(input: NetworkFormInput, addedBy: string): Promise<void> {
  let def;
  try {
    def = parseNetworkInput(input);
  } catch (e) {
    if (e instanceof NetworkInputError) throw new SendError(e.message);
    throw e;
  }
  if (isBuiltin(def.chainId)) {
    throw new SendError(
      `Chain ${def.chainId} is built in (${getNetwork(def.chainId).name}). Use "Custom RPC" on it instead.`,
    );
  }
  const { multicall3 } = await verifyRpc(def.rpcUrl, def.chainId).catch((e: Error) => {
    throw new SendError(e.message);
  });
  await saveCustomNetwork({ ...def, multicall3, addedAt: Date.now(), addedBy });
}

/** An RPC URL typed by the user, validated (https, or http on this machine) and normalised. */
function checkedRpcUrl(input: string): string {
  try {
    return parseRpcUrl(input);
  } catch (e) {
    throw new SendError((e as Error).message);
  }
}

async function ownAddresses(): Promise<Address[]> {
  return (await requireKeyring()).getAccounts().map((a) => a.address);
}

function assertKnownChain(chainId: number): void {
  getNetwork(chainId); // throws for unknown networks
}

type Handlers = { [M in Method]: (params: Params<M>) => Promise<Result<M>> };

const handlers: Handlers = {
  'state:get': () => walletState(),

  'onboarding:generate': async ({ words }) => {
    if (await hasVault()) throw new Error('A wallet already exists');
    return { mnemonic: generateMnemonic(words === 24 ? 24 : 12) };
  },

  'onboarding:create': async ({ mnemonic, password }) => {
    // Never overwrite an existing vault from here; that would destroy the user's keys.
    if (await hasVault()) throw new Error('A wallet already exists');
    const { keyring, vault } = await Keyring.create(password, mnemonic);
    await serialized('vault', () => setStoredVault(vault));
    await syncToolbarPopup();
    await setUnlocked(keyring);
    await updatePrefs({ selectedAddress: keyring.getAccounts()[0]!.address });
    return walletState();
  },

  'wallet:unlock': async ({ password }) => {
    await setUnlocked(await Keyring.unlock(await getStoredVault(), password));
    return walletState();
  },

  'wallet:lock': async () => {
    await lock();
    return walletState();
  },

  'wallet:revealMnemonic': async ({ password }) => ({
    mnemonic: await revealMnemonic(await getStoredVault(), password),
  }),

  'account:add': async () => {
    // One at a time, so the vault saved last is the one with the most accounts.
    const { account } = await serialized('vault', async () => {
      const added = await (await requireKeyring()).addAccount();
      await setStoredVault(added.vault);
      return added;
    });
    await updatePrefs({ selectedAddress: account.address });
    return walletState();
  },

  'account:select': async ({ address }) => {
    if (!(await ownAddresses()).some((a) => sameAddress(a, address))) {
      throw new Error('Unknown account');
    }
    await updatePrefs({ selectedAddress: address });
    await notifyAccountsChanged();
    return walletState();
  },

  'network:select': async ({ chainId }) => {
    assertKnownChain(chainId);
    const { chainId: before } = await getPrefs();
    await updatePrefs({ chainId });
    if (before !== chainId) await notifyChainChanged(chainId);
    return walletState();
  },

  'prefs:update': async (patch) => {
    const next: Parameters<typeof updatePrefs>[0] = {};
    if (patch.motion !== undefined) {
      if (patch.motion !== 'minimal' && patch.motion !== 'off') throw new Error('Invalid motion');
      next.motion = patch.motion;
    }
    if (patch.theme !== undefined) {
      if (!['system', 'light', 'dark'].includes(patch.theme)) throw new Error('Invalid theme');
      next.theme = patch.theme;
    }
    if (patch.autoLockMinutes !== undefined) {
      const m = patch.autoLockMinutes;
      if (!Number.isInteger(m) || m < 1 || m > 1440)
        throw new Error('Auto-lock must be 1–1440 minutes');
      next.autoLockMinutes = m;
    }
    if (patch.showTestnets !== undefined) {
      next.showTestnets = Boolean(patch.showTestnets);
      const current = getNetwork((await getPrefs()).chainId);
      if (!next.showTestnets && current.testnet && !current.custom)
        next.chainId = NETWORKS[0]!.chainId;
    }
    if (patch.onlineLookup !== undefined) next.onlineLookup = Boolean(patch.onlineLookup);
    await updatePrefs(next);
    if (next.chainId !== undefined) await notifyChainChanged(next.chainId);
    await touch();
    return walletState();
  },

  'account:rename': async ({ address, name }) => {
    const own = await ownAddresses();
    const match = own.find((a) => sameAddress(a, address));
    if (!match) throw new Error('Unknown account');
    const clean = cleanName(name, 24);
    const { accountNames } = await getPrefs();
    const next = { ...accountNames };
    if (clean) next[match] = clean;
    else delete next[match];
    await updatePrefs({ accountNames: next });
    return walletState();
  },

  'network:add': async (input) => {
    await addNetwork(input, 'user');
    return walletState();
  },

  'network:remove': async ({ chainId }) => {
    if (isBuiltin(chainId)) throw new Error('Built-in networks cannot be removed');
    await removeCustomNetwork(chainId);
    const prefs = await getPrefs();
    if (prefs.chainId === chainId) {
      await updatePrefs({ chainId: NETWORKS[0]!.chainId });
      await notifyChainChanged(NETWORKS[0]!.chainId);
    }
    return walletState();
  },

  'network:setRpc': async ({ chainId, rpcUrl }) => {
    if (rpcUrl === null) {
      await setRpcOverride(chainId, null);
      return walletState();
    }
    const url = checkedRpcUrl(rpcUrl);
    await verifyRpc(url, chainId).catch((e: Error) => {
      throw new SendError(e.message);
    });
    await setRpcOverride(chainId, url);
    return walletState();
  },

  'network:detectChainId': async ({ rpcUrl }) => ({
    chainId: await readChainId(checkedRpcUrl(rpcUrl)).catch((e: Error) => {
      throw new SendError(e.message);
    }),
  }),

  'decoder:status': async () => {
    await ensureSelectorDb();
    let generatedAt: string | null = null;
    if (hasSelectorDb()) {
      try {
        const meta = (await (
          await fetch(chrome.runtime.getURL('data/selectors.meta.json'))
        ).json()) as {
          generatedAt?: string;
        };
        generatedAt = meta.generatedAt ?? null;
      } catch {
        generatedAt = null;
      }
    }
    return {
      source: hasSelectorDb() ? 'database' : 'builtin',
      selectors: selectorCount(),
      generatedAt,
    };
  },

  'wallet:resetWithPhrase': async ({ mnemonic, password }) => {
    // Build the new keyring first: a typo in the phrase or a weak password must not wipe anything.
    const { keyring, vault } = await Keyring.create(password, mnemonic);
    // Through the same lock as account:add, so an account being added to the old wallet
    // can't write its vault over the new one afterwards.
    await serialized('vault', async () => {
      await lock();
      await clearWalletData();
      await setStoredVault(vault);
    });
    await syncToolbarPopup();
    await setUnlocked(keyring);
    await updatePrefs({ selectedAddress: keyring.getAccounts()[0]!.address });
    return walletState();
  },

  'balances:get': async ({ chainId, address }) => {
    assertKnownChain(chainId);
    return getBalances(chainId, address);
  },

  'token:lookup': async ({ chainId, address }) => {
    assertKnownChain(chainId);
    return lookupToken(chainId, address);
  },

  'token:add': async ({ chainId, address }) => {
    assertKnownChain(chainId);
    return addCustomToken(chainId, address);
  },

  'token:remove': async ({ chainId, address }) => {
    await removeCustomToken(chainId, address);
    return null;
  },

  'tx:prepare': async (input) => {
    assertKnownChain(input.chainId);
    return prepareSend(input, await ownAddresses());
  },

  'tx:confirm': ({ id }) => confirmSend(id),

  'tx:setFees': ({ id, fees }) => setPreparedFees(id, fees),

  'approval:setFees': ({ id, fees }) => setApprovalFees(id, fees),

  'tx:discard': async ({ id }) => {
    discardPrepared(id);
    return null;
  },

  'activity:get': async ({ chainId, address }) => {
    assertKnownChain(chainId);
    return getActivityFor(chainId, address);
  },

  'activity:details': async ({ chainId, hash }) => {
    assertKnownChain(chainId);
    const record = (await getActivity()).find((r) => r.chainId === chainId && r.hash === hash);
    if (!record) throw new SendError('That transaction is not in your activity');
    const prefs = await getPrefs();
    const own = (await requireKeyring())
      .getAccounts()
      .map((a) => ({ address: a.address, name: accountName(prefs, a.address, a.index) }));
    return getTxDetails(chainId, record.hash, makeResolver(chainId, own), [
      record.from,
      record.recipient,
    ]).catch((e: unknown) => {
      throw new SendError(`The network did not answer: ${shortError(e)}`);
    });
  },

  'approval:next': async () => nextApproval(),

  'approval:resolve': async ({ id, approved, accounts }) => {
    if (!approved) {
      await settleApproval(id, false);
      return null;
    }
    const view = findApproval(id);
    if (view?.type === 'connect') {
      // The user picked accounts in the UI; accept only accounts that are really ours.
      const own = await ownAddresses();
      const picked = (accounts ?? []).filter((a) => own.some((o) => sameAddress(o, a)));
      if (picked.length === 0) throw new Error('Select at least one account');
      await settleApproval(id, true, { accounts: picked });
    } else {
      await settleApproval(id, true);
    }
    return null;
  },

  'approval:ping': async () => null,

  'sites:list': () => listSites(),

  'sites:revoke': async ({ origin }) => {
    if (await revokeSite(origin)) await notifyAccountsChanged(origin);
    return null;
  },

  'sites:setAccounts': async ({ origin, accounts }) => {
    // Only accounts of this wallet, each once, in the wallet's order.
    const own = await ownAddresses();
    const chosen = own.filter((o) => (accounts ?? []).some((a) => sameAddress(a, o)));
    if (chosen.length === 0)
      throw new SendError('Choose at least one account, or disconnect the site');
    if (!(await setSiteAccounts(origin, chosen))) throw new SendError('This site is not connected');
    // The site learns its new account list at once (accountsChanged).
    await notifyAccountsChanged(origin);
    return listSites();
  },
};

/** Errors safe to show to the user verbatim. Anything else gets a generic message. */
function userMessage(e: unknown): string {
  if (e instanceof VaultError || e instanceof SendError) return e.message;
  if (e instanceof Error && e.message.length < 200) return e.message;
  return 'Something went wrong';
}

/**
 * Requests that pages make on their own: timed refreshes, the approval window's keep-alive,
 * and plain reads. They don't show that anyone is there, so they don't restart the auto-lock
 * timer; otherwise a wallet tab left open would keep the wallet unlocked indefinitely.
 */
const PASSIVE: ReadonlySet<string> = new Set<Method>([
  'state:get',
  'approval:ping',
  'approval:next',
  'balances:get',
  'activity:get',
  'activity:details',
  'sites:list',
  'decoder:status',
]);

chrome.runtime.onMessage.addListener((msg: UiRequest, sender, sendResponse) => {
  // Only our own extension pages (popup, approval window, expanded tab), never content
  // scripts or other extensions. See sender.ts.
  if (!isOwnExtensionPage(sender, chrome.runtime.id, chrome.runtime.getURL(''))) return false;

  const method = msg?.method;
  const handler =
    typeof method === 'string' && Object.hasOwn(handlers, method)
      ? (handlers[method] as (p: unknown) => Promise<unknown>)
      : undefined;
  if (!handler) {
    sendResponse({ ok: false, error: 'Unknown method' } satisfies UiResponse);
    return false;
  }

  if (!PASSIVE.has(method)) void touch();
  registryReady
    .then(() => handler(msg.params))
    .then(
      (result) => sendResponse({ ok: true, result } satisfies UiResponse),
      (e: unknown) => {
        if (!(e instanceof VaultError || e instanceof SendError)) console.error(msg.method, e);
        sendResponse({ ok: false, error: userMessage(e) } satisfies UiResponse);
      },
    );
  return true; // async response
});

// Dapp requests relayed by our content script. The origin comes from Chrome, not the page.
chrome.runtime.onMessage.addListener((msg: ProviderMessage, sender, sendResponse) => {
  if (msg?.channel !== PROVIDER_CHANNEL) return false;
  const fromOurContentScript =
    sender.id === chrome.runtime.id && sender.tab?.id !== undefined && sender.frameId === 0;
  const origin = sender.origin;
  if (!fromOurContentScript || !isAllowedOrigin(origin)) return false;
  if (!msg.request || typeof msg.request.method !== 'string') return false;

  void trackTab(sender.tab!.id!, origin);
  void registryReady.then(() => handleProviderRequest(origin, msg.request)).then(sendResponse);
  return true;
});
