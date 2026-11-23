import { describe, expect, it } from 'vitest';
import { AmountError, formatAmount, parseAmount, shortAddress } from './format';

describe('formatAmount', () => {
  it('formats with separators and trims trailing zeros', () => {
    expect(formatAmount(1_234_567_500_000_000_000_000_000n, 18)).toBe('1,234,567.5');
    expect(formatAmount(1_000_000n, 6)).toBe('1');
    expect(formatAmount(0n, 18)).toBe('0');
  });

  it('truncates rather than rounds', () => {
    expect(formatAmount(1_999_999_999n, 9, 2)).toBe('1.99');
    expect(formatAmount(123_456_789n, 8, 4)).toBe('1.2345');
  });

  it('shows dust as <0.000001 instead of 0', () => {
    expect(formatAmount(1n, 18)).toBe('<0.000001');
    expect(formatAmount(1n, 6, 2)).toBe('<0.01');
  });
});

describe('parseAmount', () => {
  it('parses valid decimals', () => {
    expect(parseAmount('1.5', 18)).toBe(1_500_000_000_000_000_000n);
    expect(parseAmount(' .25 ', 6)).toBe(250_000n);
    expect(parseAmount('2.', 6)).toBe(2_000_000n);
    expect(parseAmount('0.000001', 6)).toBe(1n);
  });

  it('rejects bad input', () => {
    for (const bad of ['', '.', 'abc', '1,000', '-1', '1e18', '0x10', '1.2.3', '0', '0.000']) {
      expect(() => parseAmount(bad, 18), bad).toThrow(AmountError);
    }
  });

  it('rejects more decimals than the token supports', () => {
    expect(() => parseAmount('0.0000001', 6)).toThrow(/max 6/);
  });
});

describe('shortAddress', () => {
  it('shortens', () => {
    expect(shortAddress('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266')).toBe('0xf39F…2266');
  });
});
