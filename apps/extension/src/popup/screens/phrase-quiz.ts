/**
 * The "confirm your recovery phrase" quiz: a few words of the phrase are hidden, and the user
 * puts them back by choosing from shuffled word buttons. Pure logic, so it can be tested.
 */

/** `count` distinct random positions in [0, total), ascending. */
export function pickPositions(count: number, total: number): number[] {
  const picked = new Set<number>();
  const rand = new Uint32Array(1);
  while (picked.size < Math.min(count, total)) {
    crypto.getRandomValues(rand);
    picked.add(rand[0]! % total);
  }
  return [...picked].sort((a, b) => a - b);
}

/** Fisher-Yates shuffle with crypto randomness; returns a new array. */
export function shuffled<T>(items: readonly T[]): T[] {
  const out = [...items];
  const rand = new Uint32Array(1);
  for (let i = out.length - 1; i > 0; i--) {
    crypto.getRandomValues(rand);
    const j = rand[0]! % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** `picks` maps a hidden position to the index (in `choices`) of the word placed there. */
export type Picks = Record<number, number | undefined>;

/** The next hidden position that has no word yet, or null when all are filled. */
export function firstEmpty(positions: readonly number[], picks: Picks): number | null {
  return positions.find((p) => picks[p] === undefined) ?? null;
}

export function allFilled(positions: readonly number[], picks: Picks): boolean {
  return positions.every((p) => picks[p] !== undefined);
}

/** True when every hidden position holds the right word. */
export function allCorrect(
  words: readonly string[],
  positions: readonly number[],
  picks: Picks,
  choices: readonly string[],
): boolean {
  return positions.every((p) => {
    const choice = picks[p];
    return choice !== undefined && choices[choice] === words[p];
  });
}
