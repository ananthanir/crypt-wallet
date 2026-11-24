import { describe, expect, it } from 'vitest';
import { lookupKnownChain } from './known-chains';
import { listedToken } from './listed-tokens';

describe('chain snapshot', () => {
  it('knows major chains and has no RPC URLs', () => {
    expect(lookupKnownChain(1)).toMatchObject({
      chainId: 1,
      nativeCurrency: { symbol: 'ETH', decimals: 18 },
    });
    expect(lookupKnownChain(8453)?.name).toMatch(/Base/);
    expect(lookupKnownChain(11155111)?.testnet).toBe(true);
    expect(lookupKnownChain(100)?.testnet).toBe(false); // Gnosis lists a faucet but is a mainnet
    expect(lookupKnownChain(987654321987)).toBeNull();
    expect(JSON.stringify(lookupKnownChain(1))).not.toMatch(/rpc/i);
  });
});

describe('token snapshot', () => {
  it('finds tokens case-insensitively with correct decimals', () => {
    expect(listedToken(1, '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48')).toMatchObject({
      symbol: 'USDC',
      decimals: 6,
    });
    expect(listedToken(1, '0xdAC17F958D2ee523a2206206994597C13D831ec7')).toMatchObject({
      symbol: 'USDT',
      decimals: 6,
    });
    expect(listedToken(1, '0x0000000000000000000000000000000000000001')).toBeNull();
    expect(listedToken(999999, '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48')).toBeNull();
  });
});
