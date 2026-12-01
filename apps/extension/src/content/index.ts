// Content script (ISOLATED world), top frame only (see manifest.json).
import type { EventMessage, ProviderMessage, RpcResponse } from '../shared/provider-protocol';
import { startBridge } from './bridge';

startBridge({
  win: window,
  sendToBackground: (msg: ProviderMessage) =>
    chrome.runtime.sendMessage(msg) as Promise<RpcResponse | undefined>,
  onBackgroundEvent: (handler) =>
    chrome.runtime.onMessage.addListener((msg: EventMessage, sender) => {
      if (sender.id === chrome.runtime.id && !sender.tab) handler(msg);
      return false;
    }),
  // Chrome clears runtime.id in a content script left over from before a reload or update.
  isAlive: () => !!chrome.runtime?.id,
});
