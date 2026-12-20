import type { Json } from "../../../protocol/src/index";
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
    else values.set(key, next);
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
