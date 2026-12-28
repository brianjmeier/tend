import { describe, expect, test } from "bun:test";

import type { Json } from "../../protocol/src/index";
import { changeBetween, listReads, type StoreChange } from "./followed";
import type { Opening, Store } from "./tend";
import { memoryStore } from "./testing/store";

const SHOP = "shop";

const LIST = { key: "shelf" };

const BREAD: StoreChange = { keys: ["bread"], listing: "same" };

const BOTH: StoreChange = { keys: ["milk", "bread"], listing: "same" };

const listing = (key: string): StoreChange => ({
  keys: [key],
  listing: "changed",
});

const OPENING = {
  store: memoryStore({ bread: 1, milk: 2 }, () => false),
  host: { roster: () => null, fetch: () => null, onMachine: () => null },
  world: { clock: null, http: null, files: null },
  resources: () => null,
} as unknown as Opening;

const begun = () => {
  const lists = listReads<typeof LIST>();
  const begin = () => lists.begin(LIST, SHOP, OPENING);
  return { lists, begin };
};

const after = async (read: (store: Store) => Promise<unknown>) => {
  const { lists, begin } = begun();
  const one = begin();
  await read(one.opening.store);
  one.landed();
  return (change: StoreChange) => lists.outdatedBy(SHOP, change).length === 1;
};

describe("which lists a change in a store outdates", () => {
  test("one that read a changed key, however it read it, and none that read another", async () => {
    const ways: readonly ((store: Store) => Promise<unknown>)[] = [
      (store) => store.get("bread"),
      (store) => store.update("bread", (now) => now),
      (store) =>
        store.transact((now) => {
          now.get("bread");
          return new Map<string, Json>();
        }),
    ];
    for (const way of ways) {
      const outdates = await after(way);
      expect([
        outdates(BREAD),
        outdates(BOTH),
        outdates(listing("milk")),
      ]).toEqual([true, true, false]);
    }
  });

  test("one that went over the keys, for a key added or removed, and not for a value it never read", async () => {
    const ways: readonly ((store: Store) => Promise<unknown>)[] = [
      (store) => store.keys(),
      (store) =>
        store.transact((now) => {
          now.keys();
          return new Map<string, Json>();
        }),
    ];
    for (const way of ways) {
      const outdates = await after(way);
      expect([outdates(listing("eggs")), outdates(BREAD)]).toEqual([
        true,
        false,
      ]);
    }
  });

  test("a read under way answers for itself when it lands, once, and is not named before", async () => {
    const { lists, begin } = begun();
    const one = begin();
    await one.opening.store.get("bread");
    const named = lists.outdatedBy(SHOP, BREAD);
    expect([named, one.landed(), one.landed()]).toEqual([
      [],
      "outdated",
      "current",
    ]);
  });

  test("none that ever read something outside Tend, by any way out, while one that asks Tend itself stays", async () => {
    const outdatedOnce = async (
      reads: (opening: Opening) => unknown,
    ): Promise<readonly unknown[]> => {
      const { lists, begin } = begun();
      const first = begin();
      await first.opening.store.get("bread");
      reads(first.opening);
      first.landed();
      const after = lists.outdatedBy(SHOP, BREAD).length;
      const second = begin();
      await second.opening.store.get("bread");
      lists.outdatedBy(SHOP, BREAD);
      return [after, second.landed()];
    };
    const outside: readonly ((opening: Opening) => unknown)[] = [
      (opening) => opening.host.fetch,
      (opening) => opening.host.onMachine,
      (opening) => opening.world.http,
      (opening) => opening.world.files,
      (opening) => opening.resources?.("using", {} as never, {} as never),
    ];
    const inside: readonly ((opening: Opening) => unknown)[] = [
      (opening) => opening.host.roster,
      (opening) => opening.world.clock,
    ];
    expect(await Promise.all(outside.map(outdatedOnce))).toEqual(
      outside.map(() => [0, "current"]),
    );
    expect(await Promise.all(inside.map(outdatedOnce))).toEqual(
      inside.map(() => [1, "outdated"]),
    );
  });

  test("none in another scope, and none that was forgotten", async () => {
    const { lists, begin } = begun();
    const one = begin();
    await one.opening.store.get("bread");
    one.landed();
    const elsewhere = lists.outdatedBy("another shop", BREAD);
    const here = lists.outdatedBy(SHOP, BREAD);
    lists.forget(LIST.key);
    expect([elsewhere, here, lists.outdatedBy(SHOP, BREAD)]).toEqual([
      [],
      [LIST],
      [],
    ]);
  });
});

test("what changed between two states of a store are the keys whose value is another, and whether any came or went", () => {
  const loaf = { slices: 8 };
  const before: Record<string, Json> = { bread: loaf, milk: 1 };
  const between = (after: Record<string, Json>) =>
    changeBetween(
      ["bread", "milk", "eggs"],
      (key) => before[key] ?? null,
      (key) => after[key] ?? null,
    );
  expect([
    between({ bread: loaf, milk: 1 }),
    between({ bread: loaf, milk: 2 }),
    between({ bread: loaf, milk: 1, eggs: 6 }),
    between({ bread: loaf }),
  ]).toEqual([
    null,
    { keys: ["milk"], listing: "same" },
    { keys: ["eggs"], listing: "changed" },
    { keys: ["milk"], listing: "changed" },
  ]);
});
