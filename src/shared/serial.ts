// One at a time, per key.
//
// The background answers several messages at once, and a value kept in
// storage is updated by reading it, waiting, then writing it whole: two such
// updates running together lose the first one's change. Running the updates of
// a same key one after the other keeps every change.

export type Serial = <T>(key: string, task: () => Promise<T>) => Promise<T>;

/** Runs the tasks given the same key one after the other, in the order given; a failed task does not stop the next. */
export function serial(): Serial {
  const tails = new Map<string, Promise<unknown>>();
  return <T>(key: string, task: () => Promise<T>): Promise<T> => {
    const previous = tails.get(key) ?? Promise.resolve();
    const result = previous.then(task, task);
    const tail = result.catch(() => {});
    tails.set(key, tail);
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return result;
  };
}
