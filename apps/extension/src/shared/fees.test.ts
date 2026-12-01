import { describe, expect, it } from 'vitest';
import {
  feeError,
  feeWarnings,
  likelyFee,
  maxTotalFee,
  parseGasLimit,
  parseGwei,
  toFees,
} from './fees';
import type { FeeContext } from './messages';

const GWEI = 10n ** 9n;
const suggested = { gas: '60000', maxFeePerGas: '3400000000', maxPriorityFeePerGas: '1000000000' };
const context: FeeContext = {
  suggested,
  estimatedGas: '50000',
  baseFeePerGas: '2000000000',
  edited: false,
};
const usual = toFees(suggested);

describe('typed fee values', () => {
  it('reads gwei with up to nine decimals, including zero', () => {
    expect(parseGwei('2.5')).toBe(2_500_000_000n);
    expect(parseGwei(' .000000001 ')).toBe(1n);
    expect(parseGwei('0')).toBe(0n);
    expect(parseGwei('3.')).toBe(3n * GWEI);
    for (const bad of ['', '.', '-1', '1,5', '1e3', '0.0000000001', 'abc']) {
      expect(parseGwei(bad)).toBeNull();
    }
  });

  it('reads a whole gas limit, with or without commas', () => {
    expect(parseGasLimit('21,000')).toBe(21_000n);
    expect(parseGasLimit('21000')).toBe(21_000n);
    for (const bad of ['', '21000.5', '-1', '2e4']) expect(parseGasLimit(bad)).toBeNull();
  });
});

describe('fee rules', () => {
  it('refuses settings no network would accept', () => {
    expect(feeError(usual)).toBeNull();
    expect(feeError({ ...usual, gas: 20_999n })).toMatch(/at least 21,000/);
    expect(feeError({ ...usual, gas: 10n ** 10n })).toMatch(/too high/);
    expect(feeError({ ...usual, maxPriorityFeePerGas: 4n * GWEI })).toMatch(/priority/);
  });

  it('counts the worst case and the likely cost', () => {
    // Worst: the whole limit at the max fee; the L1 fee gets 25% headroom.
    expect(maxTotalFee(usual, 1000n)).toBe(60_000n * 3_400_000_000n + 1250n);
    // Likely: the gas needed, at base fee + tip (3 gwei, under the 3.4 maximum).
    expect(likelyFee(usual, context, 1000n)).toBe(50_000n * 3n * GWEI + 1000n);
    // Never more per gas than the max fee.
    expect(likelyFee({ ...usual, maxFeePerGas: GWEI }, context, null)).toBe(50_000n * GWEI);
  });

  const levels = (changes: Partial<ReturnType<typeof toFees>>) =>
    feeWarnings({ ...usual, ...changes }, context).map((w) => w.level);

  it('has nothing to say about the suggestion, or a sensible bump', () => {
    expect(levels({})).toEqual([]);
    expect(levels({ maxFeePerGas: 10n * GWEI, maxPriorityFeePerGas: 3n * GWEI })).toEqual([]);
  });

  it('flags too little gas as dangerous and a max fee under the base fee as a risk', () => {
    expect(levels({ gas: 49_999n })).toEqual(['danger']);
    expect(levels({ maxFeePerGas: GWEI, maxPriorityFeePerGas: GWEI })).toEqual(['warning']);
  });

  it('flags a likely typo: a tip that makes it cost many times more', () => {
    const typo = feeWarnings(
      { ...usual, maxFeePerGas: 100n * GWEI, maxPriorityFeePerGas: 100n * GWEI },
      context,
    );
    expect(typo).toMatchObject([{ level: 'danger' }]);
    expect(typo[0]!.message).toMatch(/times the suggested fee/);
  });

  it('warns when only the worst case is far higher', () => {
    expect(levels({ maxFeePerGas: 100n * GWEI })).toEqual(['warning']);
  });
});
