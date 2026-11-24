/**
 * Run async read-modify-write updates of one storage key one at a time. Without this, two
 * overlapping updates (e.g. a new activity record while pending ones are being refreshed)
 * both read the old value and the second write silently drops the first.
 *
 * Never call `serialized` for a key from inside another `serialized` call for the same key:
 * it would wait for itself.
 */
const tails = new Map<string, Promise<unknown>>();

export function serialized<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const result = (tails.get(key) ?? Promise.resolve()).then(fn);
  const tail = result.catch(() => undefined);
  tails.set(key, tail);
  void tail.then(() => {
    if (tails.get(key) === tail) tails.delete(key);
  });
  return result;
}
