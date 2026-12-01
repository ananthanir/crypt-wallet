/**
 * Content script bridge (ISOLATED world). Relays page requests to the background and
 * background events to the page. Does no wallet logic of its own.
 */
import {
  CONTENT_TO_PAGE,
  EVENT_CHANNEL,
  PAGE_TO_CONTENT,
  PROVIDER_CHANNEL,
  RpcErrors,
  type EventMessage,
  type PageRequestMessage,
  type PageResponseMessage,
  type ProviderMessage,
  type RpcResponse,
} from '../shared/provider-protocol';

export interface BridgeDeps {
  win: Window;
  /** Send a request to the background and get its response. */
  sendToBackground: (msg: ProviderMessage) => Promise<RpcResponse | undefined>;
  /** Subscribe to events pushed by the background. */
  onBackgroundEvent: (handler: (msg: EventMessage) => void) => void;
  /**
   * False once this script's extension has been reloaded, updated or removed. Chrome leaves
   * the old content script in open tabs, cut off from the extension, and only a page reload
   * brings in the new one.
   */
  isAlive: () => boolean;
}

const MAX_METHOD_LENGTH = 100;
const CUT_OFF = 'ananth-wallet was updated or reloaded. Refresh this page to reconnect.';

export function startBridge({
  win,
  sendToBackground,
  onBackgroundEvent,
  isAlive,
}: BridgeDeps): void {
  const toPage = (msg: PageResponseMessage) => win.postMessage(msg, win.location.origin);

  let pageTold = false;
  /** The answer once cut off; the first time, the page also gets a `disconnect` event. */
  const cutOff = (): RpcResponse => {
    if (!pageTold) {
      pageTold = true;
      toPage({ target: CONTENT_TO_PAGE, event: 'disconnect', data: null });
    }
    return { error: RpcErrors.disconnected(CUT_OFF) };
  };

  win.addEventListener('message', (e: MessageEvent) => {
    if (e.source !== win) return;
    const msg = e.data as PageRequestMessage | undefined;
    if (!msg || msg.target !== PAGE_TO_CONTENT) return;
    const { id, request } = msg;
    if (typeof id !== 'number' || !request || typeof request.method !== 'string') return;

    const reply = (response: RpcResponse) => toPage({ target: CONTENT_TO_PAGE, id, response });

    if (request.method.length > MAX_METHOD_LENGTH) {
      reply({ error: RpcErrors.invalidParams('Method name too long') });
      return;
    }
    let params: unknown;
    try {
      // Drop anything non-JSON (functions, DOM nodes, getters) before it leaves the page.
      params =
        request.params === undefined ? undefined : JSON.parse(JSON.stringify(request.params));
    } catch {
      reply({ error: RpcErrors.invalidParams('params must be JSON-serializable') });
      return;
    }

    if (!isAlive()) {
      reply(cutOff());
      return;
    }
    const failed = () => reply(isAlive() ? { error: RpcErrors.disconnected() } : cutOff());
    try {
      sendToBackground({
        channel: PROVIDER_CHANNEL,
        request: { method: request.method, params },
      }).then((res) => reply(res ?? { error: RpcErrors.disconnected() }), failed);
    } catch {
      // Once cut off, chrome.runtime.sendMessage throws at once ("Extension context
      // invalidated") instead of returning a rejected promise.
      failed();
    }
  });

  onBackgroundEvent((msg) => {
    if (msg?.channel !== EVENT_CHANNEL) return;
    // Never relay one site's account info to a different site that now occupies this tab.
    if (msg.origin !== win.location.origin) return;
    toPage({ target: CONTENT_TO_PAGE, event: msg.event, data: msg.data });
  });
}
