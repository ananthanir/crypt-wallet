import { describe, expect, it } from 'vitest';
import { serialized } from './serial';

const tick = () => new Promise((r) => setTimeout(r, 1));

describe('serialized', () => {
  it('runs updates of one key one at a time, so none are lost', async () => {
    let stored: number[] = [];
    const append = (n: number) =>
      serialized('k', async () => {
        const read = [...stored];
        await tick();
        stored = [...read, n];
      });
    await Promise.all([append(1), append(2), append(3)]);
    expect(stored).toEqual([1, 2, 3]);
  });

  it('keeps going after a failed update and passes the error to its caller', async () => {
    const order: string[] = [];
    const failing = serialized('e', async () => {
      order.push('a');
      throw new Error('boom');
    });
    const next = serialized('e', async () => {
      order.push('b');
      return 2;
    });
    await expect(failing).rejects.toThrow('boom');
    await expect(next).resolves.toBe(2);
    expect(order).toEqual(['a', 'b']);
  });

  it('does not make different keys wait for each other', async () => {
    let release!: () => void;
    const slow = serialized('x', () => new Promise<void>((r) => (release = r)));
    await expect(serialized('y', async () => 'done')).resolves.toBe('done');
    release();
    await slow;
  });
});
