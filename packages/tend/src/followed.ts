import type { Json } from "../../protocol/src/index";
import { watchingOutside } from "./outside";
import type { Opening, Store } from "./tend";

export type StoreChange = {
  readonly keys: readonly string[];
  readonly listing: "changed" | "same";
};

type ValueOf = (key: string) => Json | null;

export const changeBetween = (
  keys: Iterable<string>,
  before: ValueOf,
  after: ValueOf,
): StoreChange | null => {
  const changed = [...keys].filter((key) => before(key) !== after(key));
  if (changed.length === 0) return null;
  const relisted = changed.some(
    (key) => (before(key) === null) !== (after(key) === null),
  );
  return { keys: changed, listing: relisted ? "changed" : "same" };
};

type Followed = {
  readonly store: Store;
  readonly shows: (change: StoreChange) => boolean;
};

const followed = (store: Store): Followed => {
  const read = new Set<string>();
  let listed = false;
  const reading = (key: string): string => {
    read.add(key);
    return key;
  };
  const listing = <T>(keys: () => T): T => {
    listed = true;
    return keys();
  };
  return {
    store: {
      ...store,
      get: (key) => store.get(reading(key)),
      keys: () => listing(store.keys),
      update: (key, change) => store.update(reading(key), change),
      transact: (change) =>
        store.transact((now) =>
          change({
            get: (key) => now.get(reading(key)),
            keys: () => listing(now.keys),
          }),
        ),
    },
    shows: (change) =>
      (listed && change.listing === "changed") ||
      change.keys.some((key) => read.has(key)),
  };
};

type LastRead<List> = {
  readonly list: List;
  readonly scope: string;
  readonly shows: Followed["shows"];
  state: "reading" | "outdated" | "landed";
};

export type ListRead = {
  readonly opening: Opening;
  readonly landed: () => "current" | "outdated";
};

export type ListReads<List> = {
  begin(list: List, scope: string, opening: Opening): ListRead;
  outdatedBy(scope: string, change: StoreChange): readonly List[];
  forget(key: string): void;
};

export const listReads = <
  List extends { readonly key: string },
>(): ListReads<List> => {
  const lastReads = new Map<string, LastRead<List>>();
  const readOutside = new Set<string>();
  return {
    begin: (list, scope, from) => {
      const { store, shows } = followed(from.store);
      const watched = watchingOutside(from, () => readOutside.add(list.key));
      const read: LastRead<List> = { list, scope, shows, state: "reading" };
      lastReads.set(list.key, read);
      return {
        opening: { ...watched, store },
        landed: () => {
          const isOutdated =
            read.state === "outdated" && !readOutside.has(list.key);
          read.state = "landed";
          return isOutdated ? "outdated" : "current";
        },
      };
    },
    outdatedBy: (scope, change) => {
      const outdated: List[] = [];
      for (const read of lastReads.values()) {
        if (read.scope !== scope || readOutside.has(read.list.key)) continue;
        if (!read.shows(change)) continue;
        if (read.state === "landed") outdated.push(read.list);
        else read.state = "outdated";
      }
      return outdated;
    },
    forget: (key) => {
      lastReads.delete(key);
      readOutside.delete(key);
    },
  };
};
