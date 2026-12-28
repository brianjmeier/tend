import { describe, expect, test } from "bun:test";

import type { Json } from "../../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  seededRandom,
} from "../../../../packages/world/src/fake";
import {
  openWriter,
  type Doc,
  type PartKey,
  type Writer,
} from "../state/index";
import type { StoreChange } from "../../../../packages/tend/src/followed";
import { storeOver, toldStoreOver } from "./stores";

const writerHolding = (): {
  readonly writer: Writer;
  readonly commits: () => number;
} => {
  const parts = new Map<PartKey, Json>();
  let revision = 0;
  const doc = (): Doc => {
    const now = new Map(parts);
    return {
      revision,
      part: (key) => now.get(key) ?? null,
      keys: () => [...now.keys()],
    };
  };
  const writer: Writer = {
    doc,
    commit: async (change) => {
      for (const [key, value] of change(doc())) {
        if (value === null) parts.delete(key);
        else parts.set(key, value);
      }
      revision += 1;
      return doc();
    },
    watch: () => undefined,
    close: async () => undefined,
  };
  return { writer, commits: () => revision };
};

describe("a toolkit's store changes several of its keys in one commit", () => {
  test("transact reads the keys it sees and writes all of its changes as one revision, and another toolkit's keys stay out of sight", async () => {
    const { writer, commits } = writerHolding();
    const pr = storeOver(writer, ["tools", "pr"]);
    const other = storeOver(writer, ["tools", "other"]);
    await pr.put("pr:o/r#1", { waits: [] });
    await other.put("pr:o/r#9", { waits: ["hidden"] });
    const before = commits();
    const seen: string[] = [];
    await pr.transact((now) => {
      seen.push(...now.keys());
      return new Map<string, Json | null>([
        ["pr:o/r#1", null],
        ["pr:o/r#2", { waits: [1] }],
      ]);
    });
    expect([
      seen,
      commits() - before,
      await pr.keys(),
      await pr.get("pr:o/r#2"),
      await other.get("pr:o/r#9"),
    ]).toEqual([
      ["pr:o/r#1"],
      1,
      ["pr:o/r#2"],
      { waits: [1] },
      { waits: ["hidden"] },
    ]);
  });
});

test("a store tells which of its keys a write changed, and nothing for one that left them as they were", async () => {
  const told: StoreChange[] = [];
  const store = toldStoreOver(await stateWriter(), ["tools", "pr"], (change) =>
    told.push(change),
  );
  await store.put("o/r#1", { waits: [] });
  await store.put("o/r#1", { waits: [] });
  await store.update("o/r#1", () => ({ waits: [1] }));
  await store.transact(
    () =>
      new Map<string, Json | null>([
        ["o/r#1", { waits: [1] }],
        ["o/r#2", 2],
      ]),
  );
  await store.remove("o/r#3");
  await store.remove("o/r#2");
  expect(told).toEqual([
    { keys: ["o/r#1"], listing: "changed" },
    { keys: ["o/r#1"], listing: "same" },
    { keys: ["o/r#2"], listing: "changed" },
    { keys: ["o/r#2"], listing: "changed" },
  ]);
});

const stateWriter = async (): Promise<Writer> => {
  const { files, clock, world } = fakeWorld(FAKE_START);
  const place = { files, clock, databases: world.databases };
  const opened = await openWriter(place, "/home/someone/tend/state", "a test");
  if (opened.kind !== "opened") throw new Error("the state did not open");
  return opened.writer;
};

// Counts every key read out of the document's key lists.
const countingKeys = (writer: Writer) => {
  const counted = new WeakMap<readonly PartKey[], readonly PartKey[]>();
  let reads = 0;
  const watched = (listing: readonly PartKey[]): readonly PartKey[] => {
    const known = counted.get(listing);
    if (known !== undefined) return known;
    const proxy = new Proxy(listing, {
      get: (target, at, self) => {
        if (typeof at === "string" && /^\d+$/.test(at)) reads += 1;
        return Reflect.get(target, at, self) as unknown;
      },
    });
    counted.set(listing, proxy);
    return proxy;
  };
  const seen = (doc: Doc): Doc => ({ ...doc, keys: () => watched(doc.keys()) });
  return {
    reads: () => reads,
    writer: {
      ...writer,
      doc: () => seen(writer.doc()),
      commit: (change) => writer.commit((doc) => change(seen(doc))),
    } satisfies Writer,
  };
};

describe("a store lists its keys", () => {
  test("the document's keys are read once for as long as none is added or removed, whichever store of that scope asks", async () => {
    const counting = countingKeys(await stateWriter());
    const pr = storeOver(counting.writer, ["tools", "pr"]);
    const other = storeOver(counting.writer, ["tools", "other"]);
    for (let at = 0; at < 20; at += 1) await pr.put(`pr:o/r#${at}`, at);
    await other.put("one", 1);

    const before = counting.reads();
    for (let ask = 0; ask < 10; ask += 1) {
      await pr.put("pr:o/r#1", ask + 100);
      await pr.keys();
      await storeOver(counting.writer, ["tools", "pr"]).keys();
    }
    expect(counting.reads() - before).toBe(21);
    await other.keys();
    expect(counting.reads() - before).toBe(42);
    await other.put("two", 2);
    await pr.keys();
    expect(counting.reads() - before).toBe(64);
  });

  test("what one caller does to its list never reaches the next", async () => {
    const pr = storeOver(await stateWriter(), ["tools", "pr"]);
    await pr.put("b", 1);
    await pr.put("a", 1);
    const first = (await pr.keys()) as string[];
    first.reverse().push("c");
    const second = await pr.keys();
    expect([second, second === (await pr.keys())]).toEqual([["a", "b"], false]);
    await pr.transact((now) => {
      (now.keys() as string[]).length = 0;
      expect(now.keys()).toEqual(["a", "b"]);
      return new Map();
    });
  });

  test("over drawn changes landing one by one or together, every store and every transaction lists exactly the keys it holds, in order", async () => {
    const random = seededRandom(20261227n);
    const below = (n: number): number => {
      const bytes = new Uint8Array(4);
      random.fill(bytes);
      return new DataView(bytes.buffer).getUint32(0, true) % n;
    };
    const writer = await stateWriter();
    const scopes = [
      ["tools", "pr"],
      ["tools", "pr2"],
      ["tools", "p/r"],
      ["listeners", "store", "t-1"],
    ].map((scope) => ({
      store: storeOver(writer, scope),
      holds: new Set<string>(),
    }));
    const names = [
      ..."aZ9.-é😀/\ud800",
      "x.0",
      "x.061",
      "a/b",
      "",
      ...Array.from({ length: 12 }, (_, at) => `pr:acme/garden#${at}`),
    ];
    const wrong: unknown[] = [];
    const check = (
      listed: readonly string[],
      holds: ReadonlySet<string>,
      where: string,
    ) => {
      const expected = [...holds].sort();
      if (JSON.stringify(listed) !== JSON.stringify(expected))
        wrong.push([where, listed, expected]);
    };
    for (let round = 0; round < 300; round += 1) {
      const together = Array.from({ length: 1 + below(4) }, () => {
        const { store, holds } = scopes[below(scopes.length)]!;
        const changes = Array.from(
          { length: below(4) },
          () => [names[below(names.length)]!, below(2) ? round : null] as const,
        );
        return store.transact((now) => {
          check(now.keys(), holds, `transaction in round ${round}`);
          for (const [name, value] of changes)
            if (value === null) holds.delete(name);
            else holds.add(name);
          return new Map(changes);
        });
      });
      await Promise.all(together);
      for (const { store, holds } of scopes)
        check(await store.keys(), holds, `after round ${round}`);
    }
    expect(wrong.slice(0, 3)).toEqual([]);
    await writer.close();
  });

  test("a key list the document has let go of is let go of here too", async () => {
    const gone: WeakRef<readonly PartKey[]>[] = [];
    const { writer } = writerHolding();
    const store = storeOver(
      {
        ...writer,
        doc: () => {
          const doc = writer.doc();
          const listing = doc.keys();
          gone.push(new WeakRef(listing));
          return { ...doc, keys: () => listing };
        },
      },
      ["tools", "pr"],
    );
    await store.put("pr:o/r#1", 1);
    for (let ask = 0; ask < 200; ask += 1) await store.keys();
    await new Promise((resolve) => setImmediate(resolve));
    Bun.gc(true);
    expect(gone).toHaveLength(200);
    expect(gone.filter((one) => one.deref() !== undefined).length).toBeLessThan(
      20,
    );
  });
});
