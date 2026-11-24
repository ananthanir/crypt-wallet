import { describe, expect, it } from 'vitest';
import { impersonatedToken, symbolSkeleton } from './tokens';

const REAL_USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const FAKE = '0x1111111111111111111111111111111111111111';
const cyr = (cp: number) => String.fromCodePoint(cp);

describe('copycat tokens', () => {
  it('sees through case, spacing, dots and look-alike letters', () => {
    expect(symbolSkeleton('usdc')).toBe('USDC');
    expect(symbolSkeleton('U.S.D C')).toBe('USDC');
    expect(symbolSkeleton(`USD${cyr(0x0421)}`)).toBe('USDC'); // Cyrillic Es
    expect(symbolSkeleton('WB7C')).toBe('WB7C');
  });

  it('flags a token copying a verified symbol, pointing at the real one', () => {
    expect(impersonatedToken(1, FAKE, 'USDC')).toEqual({ symbol: 'USDC', real: REAL_USDC });
    expect(impersonatedToken(1, FAKE, `U${cyr(0x0405)}DC`)).toEqual({
      symbol: 'USDC',
      real: REAL_USDC,
    });
  });

  it('does not flag the verified token itself, or ordinary symbols', () => {
    expect(impersonatedToken(1, REAL_USDC, 'USDC')).toBeNull();
    expect(impersonatedToken(1, REAL_USDC.toLowerCase(), 'USDC')).toBeNull();
    expect(impersonatedToken(1, FAKE, 'UNI')).toBeNull();
    expect(impersonatedToken(1, FAKE, 'USDC.e')).toBeNull();
  });

  it('flags well-known symbols on chains with no verified token, and ETH as a token', () => {
    expect(impersonatedToken(1337, FAKE, 'USDT')).toEqual({ symbol: 'USDT', real: null });
    expect(impersonatedToken(1, FAKE, 'ETH')).toEqual({ symbol: 'ETH', real: null });
  });
});
