import { describe, expect, it } from 'vitest';
import { phraseJson, phraseLine } from './phrase-export';

const WORDS = 'test test test test test test test test test test test junk';

describe('phrase export', () => {
  it('makes one line with single spaces, whatever whitespace came in', () => {
    expect(phraseLine(WORDS)).toBe(WORDS);
    expect(phraseLine(`  test  test\ntest\ttest test test test test test test test junk \n`)).toBe(
      WORDS,
    );
    expect(phraseLine(WORDS).split(' ')).toHaveLength(12);
  });

  it('puts the same line in the JSON file', () => {
    const json = phraseJson(WORDS);
    expect(JSON.parse(json)).toEqual({ recoveryPhrase: WORDS });
    expect(json.endsWith('\n')).toBe(true);
  });
});
