import { describe, expect, it } from 'vitest';
import {
  cleanName,
  customToNetwork,
  MULTICALL3_ADDRESS,
  NetworkInputError,
  parseChainId,
  parseNetworkInput,
  parseRpcUrl,
  toNetworkInfo,
  withRpcOverride,
} from './custom';
import { getBuiltinNetwork } from './chains';

const base = {
  chainId: '100',
  name: 'Gnosis',
  rpcUrl: 'https://rpc.gnosischain.com',
  symbol: 'xDAI',
};

describe('parseRpcUrl', () => {
  it('accepts https, and http only for this machine', () => {
    expect(parseRpcUrl('https://rpc.example.org')).toBe('https://rpc.example.org');
    expect(parseRpcUrl(' https://rpc.example.org/v1/KEY ')).toBe('https://rpc.example.org/v1/KEY');
    expect(parseRpcUrl('http://127.0.0.1:8545')).toBe('http://127.0.0.1:8545');
    expect(parseRpcUrl('http://localhost:8545/')).toBe('http://localhost:8545');
  });

  it('rejects plain http to other hosts, odd schemes, credentials and garbage', () => {
    for (const bad of [
      'http://rpc.example.org',
      'ws://rpc.example.org',
      'javascript:alert(1)',
      'file:///x',
      'https://user:pw@rpc.example.org',
      'not a url',
      '',
    ]) {
      expect(() => parseRpcUrl(bad), bad).toThrow(NetworkInputError);
    }
  });
});

describe('parseChainId', () => {
  it('accepts decimal and hex', () => {
    expect(parseChainId('100')).toBe(100);
    expect(parseChainId('0x64')).toBe(100);
    expect(parseChainId(31337)).toBe(31337);
  });
  it('rejects zero, negatives, fractions and unsafe numbers', () => {
    for (const bad of ['0', '-1', '1.5', 'abc', 2 ** 60, 0]) {
      expect(() => parseChainId(bad), String(bad)).toThrow(NetworkInputError);
    }
  });
});

describe('parseNetworkInput', () => {
  it('normalises a valid form', () => {
    expect(parseNetworkInput({ ...base, explorerUrl: 'https://gnosisscan.io/' })).toEqual({
      chainId: 100,
      name: 'Gnosis',
      rpcUrl: 'https://rpc.gnosischain.com',
      nativeCurrency: { name: 'xDAI', symbol: 'xDAI', decimals: 18 },
      explorerUrl: 'https://gnosisscan.io',
      testnet: false,
    });
  });

  it('strips invisible and bidi characters from names', () => {
    const rlo = String.fromCodePoint(0x202e);
    const zw = String.fromCodePoint(0x200b);
    const r = parseNetworkInput({ ...base, name: `Gno${zw}sis${rlo}`, symbol: `x${zw}DAI` });
    expect(r.name).toBe('Gnosis');
    expect(r.nativeCurrency.symbol).toBe('xDAI');
  });

  it('caps labels by character, never splitting an emoji', () => {
    const rocket = String.fromCodePoint(0x1f680);
    expect(cleanName(`ab${rocket}cd`, 3)).toBe(`ab${rocket}`);
    expect(cleanName(`ab${rocket}cd`, 3, true)).toBe(`ab${rocket}…`);
    expect(cleanName('  abc  ', 3, true)).toBe('abc');
  });

  it('requires name and symbol, and sane decimals and explorer', () => {
    expect(() => parseNetworkInput({ ...base, name: '  ' })).toThrow(/name/);
    expect(() => parseNetworkInput({ ...base, symbol: '' })).toThrow(/symbol/);
    expect(() => parseNetworkInput({ ...base, decimals: '40' })).toThrow(/decimals/);
    expect(() => parseNetworkInput({ ...base, explorerUrl: 'http://scan.example' })).toThrow(
      /explorer/,
    );
  });
});

describe('network conversion', () => {
  it('builds a viem chain, with Multicall3 only when deployed', () => {
    const def = { ...parseNetworkInput(base), multicall3: true, addedAt: 0, addedBy: 'user' };
    const net = customToNetwork(def);
    expect(net).toMatchObject({
      chainId: 100,
      custom: true,
      rpcUrls: ['https://rpc.gnosischain.com'],
    });
    expect(net.chain.contracts?.multicall3?.address).toBe(MULTICALL3_ADDRESS);
    expect(
      customToNetwork({ ...def, multicall3: false }).chain.contracts?.multicall3,
    ).toBeUndefined();
  });

  it('an RPC override replaces (not adds to) the public RPCs', () => {
    const eth = getBuiltinNetwork(1)!;
    const own = withRpcOverride(eth, 'https://my-node.example');
    expect(own.rpcUrls).toEqual(['https://my-node.example']);
    expect(toNetworkInfo(own, true)).toMatchObject({
      chainId: 1,
      rpcOverridden: true,
      custom: false,
    });
  });
});
