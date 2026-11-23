/**
 * Messages between extension UI (popup/approval) and the background service worker.
 * The UI never receives secrets: only public state such as addresses.
 */
export type UiRequest = { type: 'wallet:getState' };

export interface WalletState {
  /** A vault exists in storage (wallet has been created or imported). */
  initialized: boolean;
  /** The keyring is unlocked in background memory. */
  unlocked: boolean;
}

export type UiResponse<T> = { ok: true; result: T } | { ok: false; error: string };

export async function sendToBackground<T>(req: UiRequest): Promise<T> {
  const res = (await chrome.runtime.sendMessage(req)) as UiResponse<T> | undefined;
  if (!res) throw new Error('No response from background');
  if (!res.ok) throw new Error(res.error);
  return res.result;
}
