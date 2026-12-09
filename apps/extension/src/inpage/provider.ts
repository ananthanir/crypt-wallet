/**
 * The EIP-1193 provider exposed to web pages, plus EIP-6963 discovery.
 * Runs in the page's own JS world, so treat everything here as public: no secrets, no trust.
 * It only forwards requests to the content script and relays events back.
 */
import {
  CONTENT_TO_PAGE,
  PAGE_TO_CONTENT,
  ProviderRpcError,
  RpcErrors,
  type PageRequestMessage,
  type PageResponseMessage,
  type ProviderEvent,
  type RpcResponse,
} from '../shared/provider-protocol';
import { WALLET_ICON } from './wallet-icon';

export const WALLET_NAME = 'Anfinia';
/**
 * EIP-6963 reverse-DNS id. Should be a domain you control; replace before publishing.
 * Dapps use it to remember which wallet the user picked.
 */
export const WALLET_RDNS = 'io.github.anfinia';
export { WALLET_ICON };

type Listener = (...args: unknown[]) => void;

export interface Eip1193Provider {
  readonly isAnfinia: true;
  request(args: { method: string; params?: unknown }): Promise<unknown>;
  on(event: string, listener: Listener): Eip1193Provider;
  once(event: string, listener: Listener): Eip1193Provider;
  removeListener(event: string, listener: Listener): Eip1193Provider;
  off(event: string, listener: Listener): Eip1193Provider;
  isConnected(): boolean;
  /** Legacy (pre-EIP-1193) dapps. */
  enable(): Promise<unknown>;
}

interface Win {
  postMessage(message: unknown, targetOrigin: string): void;
  addEventListener(type: 'message', l: (e: MessageEvent) => void): void;
  addEventListener(type: string, l: (e: Event) => void): void;
  dispatchEvent(e: Event): boolean;
  location: { origin: string };
}

export function createProvider(win: Win): Eip1193Provider {
  let nextId = 1;
  const pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: unknown) => void }
  >();
  const listeners = new Map<string, Set<Listener>>();
  let connected = false;
  let chainId: string | null = null;
  let probing: Promise<void> | null = null;

  const emit = (event: string, ...args: unknown[]) => {
    for (const l of [...(listeners.get(event) ?? [])]) {
      try {
        l(...args);
      } catch (e) {
        console.error(e); // a dapp listener throwing must not break the provider
      }
    }
  };

  const setChain = (id: string) => {
    if (!connected) {
      connected = true;
      chainId = id;
      emit('connect', { chainId: id });
    } else if (id !== chainId) {
      chainId = id;
      emit('chainChanged', id);
    }
  };

  win.addEventListener('message', (e: MessageEvent) => {
    if ((e.source as unknown) !== win) return;
    const msg = e.data as PageResponseMessage | undefined;
    if (!msg || msg.target !== CONTENT_TO_PAGE) return;

    if ('id' in msg) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      const res = msg.response as RpcResponse;
      if ('error' in res) p.reject(new ProviderRpcError(res.error));
      else p.resolve(res.result);
      return;
    }

    const event = msg.event as ProviderEvent;
    if (event === 'chainChanged' && typeof msg.data === 'string') setChain(msg.data);
    else if (event === 'accountsChanged' && Array.isArray(msg.data))
      emit('accountsChanged', msg.data);
    else if (event === 'disconnect') {
      connected = false;
      emit('disconnect', new ProviderRpcError(RpcErrors.disconnected()));
    }
  });

  const send = (method: string, params?: unknown): Promise<unknown> => {
    const id = nextId++;
    const message: PageRequestMessage = {
      target: PAGE_TO_CONTENT,
      id,
      request: { method, params },
    };
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try {
        win.postMessage(message, win.location.origin);
      } catch {
        // e.g. DataCloneError when params contain functions or DOM nodes
        pending.delete(id);
        reject(new ProviderRpcError(RpcErrors.invalidParams('params must be JSON-serializable')));
      }
    });
  };

  const provider: Eip1193Provider = {
    isAnfinia: true,

    async request(args) {
      if (!args || typeof args !== 'object' || typeof args.method !== 'string' || !args.method) {
        throw new ProviderRpcError(RpcErrors.invalidParams('Expected { method: string, params? }'));
      }
      const { method, params } = args;
      if (params !== undefined && (typeof params !== 'object' || params === null)) {
        throw new ProviderRpcError(RpcErrors.invalidParams('params must be an array or object'));
      }
      const result = await send(method, params);
      if (method === 'eth_chainId' && typeof result === 'string') setChain(result);
      else if (!connected && !probing) {
        // One probe at a time, however many requests a dapp fires while loading.
        probing = send('eth_chainId')
          .then(
            (id) => void (typeof id === 'string' && setChain(id)),
            () => {},
          )
          .finally(() => {
            probing = null;
          });
      }
      return result;
    },

    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(listener);
      return provider;
    },
    once(event, listener) {
      const wrapped: Listener = (...a) => {
        provider.removeListener(event, wrapped);
        listener(...a);
      };
      return provider.on(event, wrapped);
    },
    removeListener(event, listener) {
      listeners.get(event)?.delete(listener);
      return provider;
    },
    off(event, listener) {
      return provider.removeListener(event, listener);
    },
    isConnected: () => connected,
    enable: () => provider.request({ method: 'eth_requestAccounts' }),
  };

  // Deliberately not frozen. Dapps written for MetaMask add their own properties to the
  // provider (for example `autoRefreshOnNetworkChange = false`), and module code runs in strict
  // mode, so on a frozen object that assignment throws and takes the whole page down. The
  // provider holds no secrets and the page can already reach it, so freezing protected nothing.
  return provider;
}

/** EIP-6963: announce now, and again whenever a dapp asks. */
export function announce(win: Win, provider: Eip1193Provider, uuid: string): void {
  const info = Object.freeze({ uuid, name: WALLET_NAME, icon: WALLET_ICON, rdns: WALLET_RDNS });
  const detail = Object.freeze({ info, provider });
  const doAnnounce = () =>
    win.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
  win.addEventListener('eip6963:requestProvider', doAnnounce);
  doAnnounce();
}

/**
 * Legacy `window.ethereum`. Only set if no other wallet already claimed it, so we never
 * break another installed wallet. Modern dapps use EIP-6963 and see every wallet anyway.
 */
export function installWindowEthereum(win: object, provider: Eip1193Provider): boolean {
  if ('ethereum' in win && (win as { ethereum?: unknown }).ethereum) return false;
  // Writable, like a plain `window.ethereum = provider`. Other wallets set the global with a
  // plain assignment, which throws on a read-only property (MetaMask then logs "encountered an
  // error setting the global Ethereum provider"). With this, whichever wallet assigns last
  // wins, and every wallet stays reachable through EIP-6963 either way.
  Object.defineProperty(win, 'ethereum', {
    value: provider,
    configurable: true,
    enumerable: false,
    writable: true,
  });
  return true;
}
