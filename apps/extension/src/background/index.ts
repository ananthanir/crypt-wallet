import { parseVault, type Keyring } from '@ananth-wallet/vault';
import type { UiRequest, UiResponse, WalletState } from '../shared/messages';

const VAULT_KEY = 'vault';

/** Unlocked keyring, held only in this service worker's memory. Wired up in step 2. */
const session: { keyring: Keyring | null } = { keyring: null };

async function hasVault(): Promise<boolean> {
  const { [VAULT_KEY]: stored } = await chrome.storage.local.get(VAULT_KEY);
  if (stored === undefined) return false;
  parseVault(stored); // throws on a corrupt vault rather than silently treating it as absent
  return true;
}

async function handle(req: UiRequest): Promise<unknown> {
  switch (req.type) {
    case 'wallet:getState': {
      const state: WalletState = {
        initialized: await hasVault(),
        unlocked: session.keyring !== null && !session.keyring.isLocked,
      };
      return state;
    }
  }
}

chrome.runtime.onMessage.addListener((msg: UiRequest, sender, sendResponse) => {
  // Only accept messages from our own extension pages (popup, approval), never content scripts.
  if (sender.id !== chrome.runtime.id || sender.tab) return false;
  handle(msg).then(
    (result) => sendResponse({ ok: true, result } satisfies UiResponse<unknown>),
    (e: unknown) =>
      sendResponse({
        ok: false,
        error: e instanceof Error ? e.message : 'Unknown error',
      } satisfies UiResponse<unknown>),
  );
  return true; // async response
});
