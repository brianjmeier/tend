import type { Json } from "../../../protocol/src/index";
import { changeBetween, type StoreChange } from "../followed";
import type { Store, Stored, Written } from "../tend";

export type Reads = { readonly gets: number; readonly scans: number };

export type MemoryStore = Store & {
  readonly values: ReadonlyMap<string, Json>;
  readonly reads: () => Reads;
  readonly commits: () => number;
};

export type Seed = { readonly [key: string]: Json };

const WRITTEN: Written = { kind: "written" };

const CLOSED: Written = { kind: "closed" };

export const memoryStore = (seed: Seed, broken: () => boolean): MemoryStore => {
  const values = new Map<string, Json>(Object.entries(seed));
  const counted = { gets: 0, scans: 0, commits: 0 };
  const set = (key: string, next: Json | null): void => {
    if (next === null) values.delete(key);
    else if (JSON.stringify(values.get(key)) !== JSON.stringify(next))
      values.set(key, next);
  };
  const read = (key: string): Json | null => {
    counted.gets += 1;
    return values.get(key) ?? null;
  };
  const keys = (): readonly string[] => {
    counted.scans += 1;
    return [...values.keys()].sort();
  };
  const snapshot: Stored = { get: read, keys };
  return {
    values,
    reads: () => ({ gets: counted.gets, scans: counted.scans }),
    commits: () => counted.commits,
    get: async (key) => read(key),
    put: async (key, value) => {
      if (broken()) return CLOSED;
      set(key, value);
      return WRITTEN;
    },
    remove: async (key) => {
      if (broken()) return CLOSED;
      set(key, null);
      return WRITTEN;
    },
    keys: async () => keys(),
    update: async (key, change) => {
      if (broken()) return CLOSED;
      set(key, change(values.get(key) ?? null));
      return WRITTEN;
    },
    transact: async (change) => {
      if (broken()) return CLOSED;
      for (const [key, next] of change(snapshot)) set(key, next);
      counted.commits += 1;
      return WRITTEN;
    },
  };
};

export const toldStore = (
  store: MemoryStore,
  told: (change: StoreChange) => void,
): Store => {
  const telling = async (write: () => Promise<Written>): Promise<Written> => {
    const before = new Map(store.values);
    const written = await write();
    const after = store.values;
    const change = changeBetween(
      new Set([...before.keys(), ...after.keys()]),
      (key) => before.get(key) ?? null,
      (key) => after.get(key) ?? null,
    );
    if (change !== null) told(change);
    return written;
  };
  return {
    get: store.get,
    keys: store.keys,
    put: (key, value) => telling(() => store.put(key, value)),
    remove: (key) => telling(() => store.remove(key)),
    update: (key, change) => telling(() => store.update(key, change)),
    transact: (change) => telling(() => store.transact(change)),
  };
};
