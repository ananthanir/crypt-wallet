import { afterEach, describe, expect, it, vi } from 'vitest';
import { readChainId, verifyRpc } from './rpc';

/** Stand in for an RPC server: every JSON-RPC call gets `result`. */
function rpcAnswers(result: unknown) {
  const methods: string[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const { id, method } = JSON.parse(init.body as string) as { id: number; method: string };
    methods.push(method);
    return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), {
      headers: { 'Content-Type': 'application/json' },
    });
  });
  return methods;
}

afterEach(() => vi.unstubAllGlobals());

describe('readChainId', () => {
  it('asks eth_chainId and returns the number', async () => {
    const methods = rpcAnswers('0x539');
    await expect(readChainId('http://127.0.0.1:8545')).resolves.toBe(1337);
    expect(methods).toEqual(['eth_chainId']);
  });

  it('explains an RPC that does not answer', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(readChainId('https://rpc.example')).rejects.toThrow(/did not respond/);
  });

  it('rejects a chain ID of zero', async () => {
    rpcAnswers('0x0');
    await expect(readChainId('https://rpc.example')).rejects.toThrow(/invalid chain ID/);
  });
});

describe('verifyRpc', () => {
  it('refuses an RPC that serves another chain', async () => {
    rpcAnswers('0x1');
    await expect(verifyRpc('https://rpc.example', 100)).rejects.toThrow(
      'The RPC is for chain 1, not chain 100.',
    );
  });
});
