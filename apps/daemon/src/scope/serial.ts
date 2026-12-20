export type Serial = ReturnType<typeof serially<never>>;

const settled = (): void => {};

// A turn without a key waits for every lane and becomes the predecessor of all new lanes.
export const serially = <Key = never>() => {
  let tail = Promise.resolve();
  const lanes = new Map<Key, Promise<void>>();
  const drain = (): Promise<void> =>
    lanes.size === 0
      ? tail
      : Promise.all([tail, ...lanes.values()]).then(settled);

  const run = <T>(work: () => Promise<T>): Promise<T> => {
    const result = drain().then(work);
    lanes.clear();
    tail = result.then(settled, settled);
    return result;
  };

  const on = <T>(key: Key, work: () => Promise<T>): Promise<T> => {
    const result = (lanes.get(key) ?? tail).then(work);
    const finish = (): void => {
      if (lanes.get(key) === done) lanes.delete(key);
    };
    const done = result.then(finish, finish);
    lanes.set(key, done);
    return result;
  };

  return Object.assign(run, {
    on,
    drain,
    pending: (key: Key) => lanes.get(key),
  });
};

// Some owners replace work in flight rather than joining it. Only its own completion may clear a key.
export const inFlight = <Key, Value>() => {
  const pending = new Map<Key, Promise<Value>>();
  const track = (key: Key, result: Promise<Value>): void => {
    pending.set(key, result);
    const finish = (): void => {
      if (pending.get(key) === result) pending.delete(key);
    };
    void result.then(finish, finish);
  };
  return { track, pending: pending as ReadonlyMap<Key, Promise<Value>> };
};

export const singleFlight = <Key, Value>() => {
  const pending = new Map<Key, Promise<Value>>();

  // Release the key when the work settles, not a turn later when the shared promise adopts its result.
  const start = async (
    key: Key,
    work: () => Promise<Value>,
  ): Promise<Value> => {
    try {
      return await work();
    } finally {
      pending.delete(key);
    }
  };

  const run = (key: Key, work: () => Promise<Value>): Promise<Value> => {
    const current = pending.get(key);
    if (current !== undefined) return current;
    const flight = Promise.withResolvers<Value>();
    pending.set(key, flight.promise);
    flight.resolve(start(key, work));
    return flight.promise;
  };

  return { run, pending: pending as ReadonlyMap<Key, Promise<Value>> };
};
