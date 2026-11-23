import { getNetwork, NETWORKS } from '@ananth-wallet/networks';
import {
  generateMnemonic,
  Keyring,
  parseVault,
  revealMnemonic,
  VaultError,
} from '@ananth-wallet/vault';
import type { Address } from 'viem';
import type {
  Method,
  Params,
  Result,
  UiRequest,
  UiResponse,
  WalletState,
} from '../shared/messages';
import { PROVIDER_CHANNEL, type ProviderMessage } from '../shared/provider-protocol';
import { getActivityFor } from './activity';
import { installApprovalWindowTracking, nextApproval, settleApproval } from './approvals';
import { notifyAccountsChanged, notifyChainChanged, trackTab } from './events';
import { listSites, revokeSite } from './permissions';
import { handleProviderRequest, isAllowedOrigin } from './provider';
import { confirmSend, discardPrepared, prepareSend, SendError } from './send';
import {
  getKeyring,
  installAutoLock,
  lock,
  onLockStateChange,
  requireKeyring,
  setUnlocked,
  touch,
} from './session';
import { getPrefs, getStoredVault, sameAddress, setStoredVault, updatePrefs } from './store';
import { addCustomToken, getBalances, lookupToken, removeCustomToken } from './tokens';

// Session storage must never be readable from content scripts (they run inside web pages).
void chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
installAutoLock();
installApprovalWindowTracking();
// Locked wallets expose no accounts (EIP-1193 accountsChanged → []), unlocking restores them.
onLockStateChange(() => void notifyAccountsChanged());

async function hasVault(): Promise<boolean> {
  const stored = await getStoredVault();
  if (stored === undefined) return false;
  parseVault(stored); // a corrupt vault is an error, not "no wallet"
  return true;
}

async function walletState(): Promise<WalletState> {
  const [initialized, keyring, prefs] = await Promise.all([hasVault(), getKeyring(), getPrefs()]);
  const accounts = keyring
    ? keyring.getAccounts().map((a) => ({ ...a, name: `Account ${a.index + 1}` }))
    : [];
  if (
    accounts.length > 0 &&
    !accounts.some((a) => sameAddress(a.address, prefs.selectedAddress ?? ''))
  ) {
    prefs.selectedAddress = accounts[0]!.address;
  }
  return { initialized, unlocked: keyring !== null, accounts, prefs };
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
    await setStoredVault(vault);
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
    const { account, vault } = await (await requireKeyring()).addAccount();
    await setStoredVault(vault);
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
    if (patch.autoLockMinutes !== undefined) {
      const m = patch.autoLockMinutes;
      if (!Number.isInteger(m) || m < 1 || m > 1440)
        throw new Error('Auto-lock must be 1–1440 minutes');
      next.autoLockMinutes = m;
    }
    if (patch.showTestnets !== undefined) {
      next.showTestnets = Boolean(patch.showTestnets);
      const current = getNetwork((await getPrefs()).chainId);
      if (!next.showTestnets && current.testnet) next.chainId = NETWORKS[0]!.chainId;
    }
    await updatePrefs(next);
    if (next.chainId !== undefined) await notifyChainChanged(next.chainId);
    await touch();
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

  'tx:discard': async ({ id }) => {
    discardPrepared(id);
    return null;
  },

  'activity:get': async ({ chainId, address }) => {
    assertKnownChain(chainId);
    return getActivityFor(chainId, address);
  },

  'approval:next': async () => nextApproval(),

  'approval:resolve': async ({ id, approved, accounts }) => {
    if (!approved) {
      settleApproval(id, false);
      return null;
    }
    const view = nextApproval();
    if (view?.id === id && view.type === 'connect') {
      // The user picked accounts in the UI; accept only accounts that are really ours.
      const own = await ownAddresses();
      const picked = (accounts ?? []).filter((a) => own.some((o) => sameAddress(o, a)));
      if (picked.length === 0) throw new Error('Select at least one account');
      settleApproval(id, true, { accounts: picked });
    } else {
      settleApproval(id, true);
    }
    return null;
  },

  'approval:ping': async () => null,

  'sites:list': () => listSites(),

  'sites:revoke': async ({ origin }) => {
    if (await revokeSite(origin)) await notifyAccountsChanged(origin);
    return null;
  },
};

/** Errors safe to show to the user verbatim. Anything else gets a generic message. */
function userMessage(e: unknown): string {
  if (e instanceof VaultError || e instanceof SendError) return e.message;
  if (e instanceof Error && e.message.length < 200) return e.message;
  return 'Something went wrong';
}

chrome.runtime.onMessage.addListener((msg: UiRequest, sender, sendResponse) => {
  // Only our own extension pages (popup), never content scripts or other extensions.
  const ownPage =
    sender.id === chrome.runtime.id &&
    !sender.tab &&
    (sender.url ?? '').startsWith(chrome.runtime.getURL(''));
  if (!ownPage) return false;

  const handler = handlers[msg?.method] as ((p: unknown) => Promise<unknown>) | undefined;
  if (!handler) {
    sendResponse({ ok: false, error: 'Unknown method' } satisfies UiResponse);
    return false;
  }

  void touch();
  handler(msg.params).then(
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
  void handleProviderRequest(origin, msg.request).then(sendResponse);
  return true;
});
