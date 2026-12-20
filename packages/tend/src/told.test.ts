import { describe, expect, test } from "bun:test";

import { TendyId, type Answer, type Json } from "../../protocol/src/index";
import { done, queued, refused } from "./answers";
import { shownKey } from "./shown";
import type { Store, Tend, Written } from "./tend";
import { tellOnce } from "./told";

const MOSS = TendyId.spelled("tendy-moss");

type Told = { readonly to: TendyId; readonly words: string };

const shelf = (
  keeps: Written,
): { readonly store: Store; readonly kept: Map<string, Json> } => {
  const kept = new Map<string, Json>();
  const write = (key: string, value: Json | null): Written => {
    if (keeps.kind !== "written") return keeps;
    if (value === null) kept.delete(key);
    else kept.set(key, value);
    return keeps;
  };
  const store: Store = {
    get: async (key) => kept.get(key) ?? null,
    put: async (key, value) => write(key, value),
    remove: async (key) => write(key, null),
    keys: async () => [...kept.keys()],
    update: async (key, change) => write(key, change(kept.get(key) ?? null)),
    transact: async (change) => {
      for (const [key, value] of change({
        get: (key) => kept.get(key) ?? null,
        keys: () => [...kept.keys()],
      }))
        await write(key, value);
      return { kind: "written" };
    },
  };
  return { store, kept };
};

const hand = (
  mailed: Answer,
  keeps: Written,
): {
  readonly tend: Pick<Tend, "mail" | "store">;
  readonly said: Told[];
  readonly kept: Map<string, Json>;
} => {
  const said: Told[] = [];
  const { store, kept } = shelf(keeps);
  return {
    said,
    kept,
    tend: {
      store,
      mail: async (to, words) => {
        said.push({ to, words });
        return mailed;
      },
    },
  };
};

const WRITTEN: Written = { kind: "written" };

describe("a thing a toolkit tells a Tendy once", () => {
  test("is mailed the first time and kept, so the same entry is not mailed again", async () => {
    const g = hand(done("mailed", "letter-1"), WRITTEN);
    const first = await tellOnce(
      g.tend,
      "kettle:told",
      MOSS,
      "kettle 4: boiled",
      "The kettle boiled.",
    );
    const again = await tellOnce(
      g.tend,
      "kettle:told",
      MOSS,
      "kettle 4: boiled",
      "The kettle boiled.",
    );
    expect([first, again, g.said, g.kept.get("kettle:told")]).toEqual([
      { kind: "told" },
      { kind: "before" },
      [{ to: MOSS, words: "The kettle boiled." }],
      ["kettle 4: boiled"],
    ]);
  });

  test("another entry in the same book is mailed, and each book keeps its own entries", async () => {
    const g = hand(done("mailed", "letter-1"), WRITTEN);
    await tellOnce(
      g.tend,
      "kettle:told",
      MOSS,
      "kettle 4: boiled",
      "The kettle boiled.",
    );
    await tellOnce(
      g.tend,
      "kettle:told",
      MOSS,
      "kettle 5: boiled",
      "The other kettle boiled.",
    );
    await tellOnce(
      g.tend,
      "shed:told",
      MOSS,
      "kettle 4: boiled",
      "The shed heard the kettle.",
    );
    expect([
      g.said.map((one) => one.words),
      g.kept.get("kettle:told"),
      g.kept.get("shed:told"),
    ]).toEqual([
      [
        "The kettle boiled.",
        "The other kettle boiled.",
        "The shed heard the kettle.",
      ],
      ["kettle 4: boiled", "kettle 5: boiled"],
      ["kettle 4: boiled"],
    ]);
  });

  test("a letter that is refused is not kept as told, and says why, so the next look tells it again", async () => {
    const g = hand(refused("gone", "tendy-moss has ended"), WRITTEN);
    const first = await tellOnce(
      g.tend,
      "kettle:told",
      MOSS,
      "kettle 4: boiled",
      "The kettle boiled.",
    );
    expect([first, g.kept.has("kettle:told")]).toEqual([
      { kind: "unsaid", why: "tendy-moss has ended" },
      false,
    ]);
  });

  test("a letter that waits to be let through is not kept as told", async () => {
    const g = hand(queued("the gate", "gate"), WRITTEN);
    expect(
      await tellOnce(
        g.tend,
        "kettle:told",
        MOSS,
        "kettle 4: boiled",
        "The kettle boiled.",
      ),
    ).toEqual({ kind: "unsaid", why: "the letter waits to be let through" });
  });

  test("a letter that was mailed and could not be kept says so, since it may be told again", async () => {
    const g = hand(done("mailed", "letter-1"), { kind: "closed" });
    expect([
      await tellOnce(
        g.tend,
        "kettle:told",
        MOSS,
        "kettle 4: boiled",
        "The kettle boiled.",
      ),
      g.said.length,
    ]).toEqual([{ kind: "unkept" }, 1]);
  });

  test("a book keeps its latest 200 entries, so the oldest may be told again", async () => {
    const g = hand(done("mailed", "letter-1"), WRITTEN);
    for (let kettle = 0; kettle < 201; kettle += 1)
      await tellOnce(
        g.tend,
        "kettle:told",
        MOSS,
        `kettle ${kettle}`,
        "It boiled.",
      );
    const oldest = await tellOnce(
      g.tend,
      "kettle:told",
      MOSS,
      "kettle 0",
      "It boiled.",
    );
    const newest = await tellOnce(
      g.tend,
      "kettle:told",
      MOSS,
      "kettle 200",
      "It boiled.",
    );
    expect([oldest, newest]).toEqual([{ kind: "told" }, { kind: "before" }]);
  });
});

describe("the key of words as a Tendy was shown them", () => {
  test("is 16 hex characters, the same for the same words and another for any change", () => {
    expect([
      shownKey("The lock waits."),
      shownKey("The lock waits.") === shownKey("The lock waits."),
      shownKey("The lock waits.") === shownKey("The lock waits!"),
    ]).toEqual(["d0b473eb17dfc0bc", true, false]);
  });
});
