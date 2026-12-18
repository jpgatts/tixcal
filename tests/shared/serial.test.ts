import { describe, expect, it } from 'vitest';
import { serial } from '../../src/shared/serial';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('serial', () => {
  it('runs the tasks of a same key one after the other', async () => {
    const inTurn = serial();
    let stored: string[] = [];
    // Read, wait, write whole: the change that would be lost without a queue.
    const add = (item: string) =>
      inTurn('list', async () => {
        const read = stored;
        await tick();
        stored = [...read, item];
      });
    await Promise.all([add('a'), add('b'), add('c')]);
    expect(stored).toEqual(['a', 'b', 'c']);
  });

  it('goes on after a failed task, which still fails for its caller', async () => {
    const inTurn = serial();
    const failed = inTurn('key', async () => {
      throw new Error('no');
    });
    const next = inTurn('key', async () => 'done');
    await expect(failed).rejects.toThrow('no');
    await expect(next).resolves.toBe('done');
  });

  it('does not hold one key behind another', async () => {
    const inTurn = serial();
    let release: () => void = () => {};
    const slow = inTurn('a', () => new Promise<void>((resolve) => (release = resolve)));
    await expect(inTurn('b', async () => 'b')).resolves.toBe('b');
    release();
    await slow;
  });
});
