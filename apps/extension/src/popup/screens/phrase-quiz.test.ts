import { describe, expect, it } from 'vitest';
import { allCorrect, allFilled, firstEmpty, pickPositions, shuffled } from './phrase-quiz';

const WORDS = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima'.split(' ');

describe('phrase quiz', () => {
  it('picks distinct ascending positions in range', () => {
    for (let i = 0; i < 50; i++) {
      const p = pickPositions(3, 12);
      expect(p).toHaveLength(3);
      expect(new Set(p).size).toBe(3);
      expect([...p].sort((a, b) => a - b)).toEqual(p);
      expect(Math.min(...p)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...p)).toBeLessThan(12);
    }
  });

  it('shuffles without losing or adding items', () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8];
    const s = shuffled(items);
    expect([...s].sort()).toEqual(items);
    expect(items).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); // input untouched
  });

  it('finds the next empty hidden slot and whether all are filled', () => {
    expect(firstEmpty([1, 4, 9], {})).toBe(1);
    expect(firstEmpty([1, 4, 9], { 1: 0 })).toBe(4);
    expect(firstEmpty([1, 4, 9], { 1: 0, 4: 2, 9: 1 })).toBeNull();
    expect(allFilled([1, 4], { 1: 0 })).toBe(false);
    expect(allFilled([1, 4], { 1: 0, 4: 1 })).toBe(true);
  });

  it('accepts only the right words in the right slots', () => {
    const positions = [1, 4, 9];
    const choices = ['echo', 'juliet', 'bravo']; // shuffled hidden words
    expect(allCorrect(WORDS, positions, { 1: 2, 4: 0, 9: 1 }, choices)).toBe(true);
    expect(allCorrect(WORDS, positions, { 1: 0, 4: 2, 9: 1 }, choices)).toBe(false); // swapped
    expect(allCorrect(WORDS, positions, { 1: 2, 4: 0 }, choices)).toBe(false); // incomplete
  });

  it('handles a repeated word: either copy is right for its own slot', () => {
    const words = ['test', 'test', 'junk', 'test'];
    const positions = [0, 1];
    const choices = ['test', 'test'];
    expect(allCorrect(words, positions, { 0: 1, 1: 0 }, choices)).toBe(true);
  });
});
