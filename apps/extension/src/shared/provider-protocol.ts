/**
 * Wire protocol between the three provider layers:
 *
 *   web page (inpage.js, MAIN world)
 *     ⇅ window.postMessage
 *   content script (content.js, ISOLATED world)
 *     ⇅ chrome.runtime.sendMessage / chrome.tabs.sendMessage
 *   background service worker
 *
 * Kept dependency-free: inpage.js is injected into every page, so it must stay tiny.
 */

export const PAGE_TO_CONTENT = 'ananth-wallet:to-content';
export const CONTENT_TO_PAGE = 'ananth-wallet:to-page';
export const PROVIDER_CHANNEL = 'ananth-wallet:provider';
export const EVENT_CHANNEL = 'ananth-wallet:event';

export interface RpcRequest {
  method: string;
  params?: unknown;
}

export interface RpcErrorShape {
  code: number;
  message: string;
  data?: unknown;
}

export type RpcResponse = { result: unknown } | { error: RpcErrorShape };

/** page → content */
export interface PageRequestMessage {
  target: typeof PAGE_TO_CONTENT;
  id: number;
  request: RpcRequest;
}

/** content → page */
export type PageResponseMessage =
  | { target: typeof CONTENT_TO_PAGE; id: number; response: RpcResponse }
  | { target: typeof CONTENT_TO_PAGE; event: ProviderEvent; data: unknown };

/** content → background */
export interface ProviderMessage {
  channel: typeof PROVIDER_CHANNEL;
  request: RpcRequest;
}

export type ProviderEvent = 'accountsChanged' | 'chainChanged' | 'connect' | 'disconnect';

/** background → content */
export interface EventMessage {
  channel: typeof EVENT_CHANNEL;
  /**
   * The origin this event is meant for. The tab may have navigated elsewhere since the
   * background last heard from it; the content script drops events for any other origin.
   */
  origin: string;
  event: ProviderEvent;
  data: unknown;
}

/** EIP-1193 / EIP-1474 error codes. */
export const RpcErrors = {
  userRejected: (m = 'User rejected the request') => ({ code: 4001, message: m }),
  unauthorized: (m = 'Not connected. Call eth_requestAccounts first.') => ({
    code: 4100,
    message: m,
  }),
  unsupported: (method: string) => ({
    code: 4200,
    message: `ananth-wallet does not support ${method} yet`,
  }),
  disconnected: (m = 'Wallet is unavailable. Please try again.') => ({ code: 4900, message: m }),
  unrecognizedChain: (chainId: string) => ({
    code: 4902,
    message: `Unrecognized chain ID ${chainId}`,
  }),
  invalidParams: (m: string) => ({ code: -32602, message: m }),
  internal: (m = 'Internal error') => ({ code: -32603, message: m }),
  pending: (m = 'A request of this type is already pending. Check the wallet window.') => ({
    code: -32002,
    message: m,
  }),
} satisfies Record<string, (...a: string[]) => RpcErrorShape>;

export class ProviderRpcError extends Error {
  code: number;
  data?: unknown;
  constructor({ code, message, data }: RpcErrorShape) {
    super(message);
    this.name = 'ProviderRpcError';
    this.code = code;
    if (data !== undefined) this.data = data;
  }
}
