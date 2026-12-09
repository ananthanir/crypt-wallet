import { describe, expect, it, vi } from 'vitest';
import { startBridge } from '../content/bridge';
import { isAllowedOrigin } from '../background/provider';
import { orderAccounts } from '../background/permissions';
import {
  EVENT_CHANNEL,
  type EventMessage,
  type ProviderMessage,
  type RpcResponse,
} from '../shared/provider-protocol';
import { announce, createProvider, installWindowEthereum, WALLET_NAME } from './provider';

/** Minimal window: postMessage dispatches an async 'message' event whose source is itself. */
class FakeWindow extends EventTarget {
  location = { origin: 'https://dapp.example' };
  postMessage(data: unknown) {
    queueMicrotask(() => {
      const e = new Event('message');
      Object.defineProperties(e, { data: { value: data }, source: { value: this } });
      this.dispatchEvent(e);
    });
  }
}

function setup(respond: (m: ProviderMessage) => RpcResponse | undefined) {
  const win = new FakeWindow();
  const sent: ProviderMessage[] = [];
  let push: (m: EventMessage) => void = () => {};
  startBridge({
    win: win as unknown as Window,
    sendToBackground: async (m) => {
      sent.push(m);
      return respond(m);
    },
    onBackgroundEvent: (h) => (push = h),
    isAlive: () => true,
  });
  const provider = createProvider(win as never);
  return { win, provider, sent, push: (m: EventMessage) => push(m) };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('inpage provider ↔ content bridge', () => {
  it('round-trips a request and emits connect once the chain is known', async () => {
    const { provider, sent } = setup((m) =>
      m.request.method === 'eth_chainId' ? { result: '0x1' } : { result: null },
    );
    const onConnect = vi.fn();
    provider.on('connect', onConnect);
    expect(await provider.request({ method: 'eth_chainId' })).toBe('0x1');
    expect(onConnect).toHaveBeenCalledWith({ chainId: '0x1' });
    expect(provider.isConnected()).toBe(true);
    expect(sent[0]!.request).toEqual({ method: 'eth_chainId', params: undefined });
  });

  it('rejects with EIP-1193 error codes', async () => {
    const { provider } = setup(() => ({
      error: { code: 4001, message: 'User rejected the request' },
    }));
    await expect(provider.request({ method: 'eth_requestAccounts' })).rejects.toMatchObject({
      code: 4001,
      message: 'User rejected the request',
    });
  });

  it('treats a missing background response as disconnected (4900)', async () => {
    const { provider } = setup(() => undefined);
    await expect(provider.request({ method: 'eth_accounts' })).rejects.toMatchObject({
      code: 4900,
    });
  });

  it('validates request arguments before sending', async () => {
    const { provider, sent } = setup(() => ({ result: null }));
    await expect(provider.request({} as never)).rejects.toMatchObject({ code: -32602 });
    await expect(
      provider.request({ method: 'eth_call', params: 'x' as never }),
    ).rejects.toMatchObject({
      code: -32602,
    });
    expect(sent).toHaveLength(0);
  });

  it('rejects params that cannot be sent as JSON', async () => {
    const { provider, sent } = setup(() => ({ result: null }));
    await expect(provider.request({ method: 'eth_call', params: [1n] })).rejects.toMatchObject({
      code: -32602,
    });
    expect(sent).toHaveLength(0);
  });

  it('relays events for this origin and drops events meant for another origin', async () => {
    const { provider, push } = setup(() => ({ result: '0x1' }));
    const onAccounts = vi.fn();
    provider.on('accountsChanged', onAccounts);
    push({
      channel: EVENT_CHANNEL,
      origin: 'https://other.example',
      event: 'accountsChanged',
      data: ['0xabc'],
    });
    push({
      channel: EVENT_CHANNEL,
      origin: 'https://dapp.example',
      event: 'accountsChanged',
      data: [],
    });
    await flush();
    expect(onAccounts).toHaveBeenCalledTimes(1);
    expect(onAccounts).toHaveBeenCalledWith([]);
  });

  it('emits chainChanged only after connect and only on a real change', async () => {
    const { provider, push } = setup(() => ({ result: '0x1' }));
    const onChain = vi.fn();
    provider.on('chainChanged', onChain);
    await provider.request({ method: 'eth_chainId' });
    const ev = (data: string) =>
      push({ channel: EVENT_CHANNEL, origin: 'https://dapp.example', event: 'chainChanged', data });
    ev('0x1');
    ev('0x2105');
    await flush();
    expect(onChain.mock.calls).toEqual([['0x2105']]);
  });

  it('a throwing dapp listener does not break other listeners', async () => {
    const { provider, push } = setup(() => ({ result: '0x1' }));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const good = vi.fn();
    provider.on('accountsChanged', () => {
      throw new Error('dapp bug');
    });
    provider.on('accountsChanged', good);
    push({
      channel: EVENT_CHANNEL,
      origin: 'https://dapp.example',
      event: 'accountsChanged',
      data: [],
    });
    await flush();
    expect(good).toHaveBeenCalled();
    err.mockRestore();
  });

  it('lets dapps add their own properties (Uniswap sets autoRefreshOnNetworkChange)', () => {
    const { provider } = setup(() => ({ result: null }));
    // Test files are ES modules, so this runs in strict mode like a dapp's bundle: on a frozen
    // object the assignment would throw "object is not extensible".
    expect(() => {
      (provider as unknown as Record<string, unknown>).autoRefreshOnNetworkChange = false;
    }).not.toThrow();
    expect((provider as unknown as Record<string, unknown>).autoRefreshOnNetworkChange).toBe(false);
  });
});

describe('a tab left open while the extension is reloaded or updated', () => {
  /**
   * The content script left behind in the tab: Chrome clears its runtime id, and
   * chrome.runtime.sendMessage then throws at once instead of returning a rejected promise.
   */
  function leftBehind() {
    const win = new FakeWindow();
    let alive = true;
    const send = vi.fn((): Promise<RpcResponse> => {
      if (!alive) throw new Error('Extension context invalidated.');
      return Promise.resolve({ result: '0x1' });
    });
    startBridge({
      win: win as unknown as Window,
      sendToBackground: send,
      onBackgroundEvent: () => {},
      isAlive: () => alive,
    });
    return { provider: createProvider(win as never), send, reload: () => (alive = false) };
  }
  /** A dapp must get an answer; a request left hanging fails the test quickly. */
  const answered = <T>(request: Promise<T>) =>
    Promise.race([
      request,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('no reply')), 300)),
    ]);
  const refresh = { code: 4900, message: expect.stringMatching(/refresh this page/i) };

  it('answers every request with "refresh this page" instead of throwing or hanging', async () => {
    const { provider, send, reload } = leftBehind();
    await provider.request({ method: 'eth_chainId' });
    const sentBefore = send.mock.calls.length;
    reload();
    await expect(answered(provider.request({ method: 'eth_accounts' }))).rejects.toMatchObject(
      refresh,
    );
    await expect(answered(provider.request({ method: 'eth_chainId' }))).rejects.toMatchObject(
      refresh,
    );
    expect(send).toHaveBeenCalledTimes(sentBefore); // it no longer tries to reach the wallet
  });

  it('tells the page once that the wallet has disconnected', async () => {
    const { provider, reload } = leftBehind();
    const onDisconnect = vi.fn();
    provider.on('disconnect', onDisconnect);
    await provider.request({ method: 'eth_chainId' });
    expect(provider.isConnected()).toBe(true);
    reload();
    await answered(provider.request({ method: 'eth_accounts' })).catch(() => {});
    await answered(provider.request({ method: 'eth_accounts' })).catch(() => {});
    await flush();
    expect(onDisconnect).toHaveBeenCalledTimes(1);
    expect(provider.isConnected()).toBe(false);
  });

  it('also copes if the extension goes while a request is being sent', async () => {
    const win = new FakeWindow();
    let alive = true;
    startBridge({
      win: win as unknown as Window,
      sendToBackground: () => {
        alive = false;
        throw new Error('Extension context invalidated.');
      },
      onBackgroundEvent: () => {},
      isAlive: () => alive,
    });
    const provider = createProvider(win as never);
    await expect(answered(provider.request({ method: 'eth_accounts' }))).rejects.toMatchObject(
      refresh,
    );
  });
});

describe('EIP-6963 and window.ethereum', () => {
  it('announces on load and again when a dapp requests providers', () => {
    const win = new FakeWindow();
    const provider = createProvider(win as never);
    const seen: { info: { name: string; rdns: string; uuid: string; icon: string } }[] = [];
    win.addEventListener('eip6963:announceProvider', (e) => seen.push((e as CustomEvent).detail));
    announce(win as never, provider, 'uuid-1');
    win.dispatchEvent(new Event('eip6963:requestProvider'));
    expect(seen).toHaveLength(2);
    expect(seen[0]!.info).toMatchObject({ name: WALLET_NAME, uuid: 'uuid-1' });
    expect(seen[0]!.info.icon.startsWith('data:image/svg+xml;base64,')).toBe(true);
    expect(Object.isFrozen(seen[0])).toBe(true);
  });

  it('does not overwrite another wallet on window.ethereum', () => {
    const other = { isOther: true };
    const taken = { ethereum: other };
    expect(installWindowEthereum(taken, {} as never)).toBe(false);
    expect(taken.ethereum).toBe(other);

    const free = {} as { ethereum?: unknown };
    const p = createProvider(new FakeWindow() as never);
    expect(installWindowEthereum(free, p)).toBe(true);
    expect(free.ethereum).toBe(p);
  });

  it('lets another wallet take window.ethereum with a plain assignment', () => {
    // MetaMask does `window.ethereum = provider`, which throws in strict mode when the
    // property is read-only.
    const win = {} as { ethereum?: unknown };
    installWindowEthereum(win, createProvider(new FakeWindow() as never));
    const other = { isMetaMask: true };
    expect(() => {
      win.ethereum = other;
    }).not.toThrow();
    expect(win.ethereum).toBe(other);
  });
});

describe('background helpers', () => {
  const A = '0x00000000000000000000000000000000000000aA' as const;
  const B = '0x00000000000000000000000000000000000000bB' as const;
  const C = '0x00000000000000000000000000000000000000cC' as const;

  it('orders permitted accounts with the selected one first and drops removed ones', () => {
    expect(orderAccounts([A, B], [A, B], B)).toEqual([B, A]);
    expect(orderAccounts([A, B], [A, B], C)).toEqual([A, B]);
    expect(orderAccounts([A, C], [A, B], null)).toEqual([A]);
  });

  it('allows only plain http(s) origins', () => {
    expect(isAllowedOrigin('https://remix.ethereum.org')).toBe(true);
    expect(isAllowedOrigin('http://localhost:8080')).toBe(true);
    for (const bad of [
      undefined,
      '',
      'null',
      'file://',
      'chrome-extension://abc',
      'https://x.org/path',
      'javascript:alert(1)',
    ]) {
      expect(isAllowedOrigin(bad), String(bad)).toBe(false);
    }
  });
});
