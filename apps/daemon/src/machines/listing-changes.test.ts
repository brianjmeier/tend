import { describe, expect, test } from "bun:test";

import type { Json } from "../../../../packages/protocol/src/index";
import type { MachineId } from "../../../../packages/world/src/index";
import { seededRandom } from "../../../../packages/world/src/fake";
import {
  askedSince,
  listingRead,
  listingsSent,
  type ListingHeld,
  type ListingsSent,
} from "./listing-changes";

type Listing = { readonly [key: string]: Json };

const home = "local" as MachineId;
const READS = { reads: "stalls" } as const;

const overWire = (value: Json): Json => JSON.parse(JSON.stringify(value));

const read = (held: ListingHeld | null, answer: Json): ListingHeld => {
  const got = listingRead(held, overWire(answer));
  if (got.kind === "refused") throw new Error(got.why);
  return got.value;
};

const asks = (
  sent: ListingsSent,
  held: ListingHeld | null,
  listing: Listing,
): Json => sent.answer(home, askedSince(READS, held), listing);

const line = (id: string, words = ""): Listing => ({
  id,
  line: words,
  board: { places: [], note: "a".repeat(10_000) },
});

const listingWith = (live: readonly Json[]): Listing => ({
  live: [...live],
  settings: live.map((one) => ({
    garden: (one as Listing).id!,
    values: [{ id: "agents.sound", value: "b".repeat(25_000) }],
  })),
  backyard: null,
});

const sizeOf = (value: Json): number => JSON.stringify(value).length;

describe("a machine that holds a listing is sent what changed since", () => {
  test("a change to one Tendy among eighty sends under 1 KB of a listing of over 2 MB, and reads back as the whole listing", () => {
    const sent = listingsSent("i-one");
    const live = Array.from({ length: 80 }, (_, n) => line(`t-${n}`));
    const first = asks(sent, null, listingWith(live));
    const held = read(null, first);
    const now = listingWith(
      live.map((one, n) => (n === 40 ? line("t-40", "Tests pass.") : one)),
    );
    const answer = asks(sent, held, now);
    expect(sizeOf(first)).toBeGreaterThan(2_000_000);
    expect(sizeOf(answer)).toBeLessThan(1_000);
    expect(read(held, answer).listing).toEqual(now);
  });

  test("a Tendy that ends at the top of the list sends the order, not the rows after it", () => {
    const sent = listingsSent("i-one");
    const live = Array.from({ length: 80 }, (_, n) => line(`t-${n}`));
    const held = read(null, asks(sent, null, listingWith(live)));
    const now = listingWith(live.slice(1));
    const answer = asks(sent, held, now);
    expect(sizeOf(answer)).toBeLessThan(5_000);
    expect(read(held, answer).listing).toEqual(now);
  });

  test("a drawn region, an answered ask and one page of several are each sent alone when they change", () => {
    const sent = listingsSent("i-one");
    const words = "w".repeat(10_000);
    const listing = (view: string): Listing => ({
      drawn: ["canvas", "aside"].map((region) => ({
        by: "t-a",
        region,
        view: region === "aside" ? view : words,
      })),
      answered: ["a-1", "a-2"].map((id) => ({
        ask: { id, context: words },
        answer: id === "a-2" ? view : "",
      })),
      pages: ["plan", "notes"].map((page) => ({
        tendy: "t-a",
        page,
        title: page === "notes" ? view : words,
      })),
    });
    const held = read(null, asks(sent, null, listing("before")));
    const now = listing("after");
    const answer = asks(sent, held, now);
    expect(sizeOf(answer)).toBeLessThan(1_000);
    expect(read(held, answer).listing).toEqual(now);
  });

  test("a row changed in place after it was sent is still sent as changed", () => {
    const sent = listingsSent("i-one");
    const row = { id: "t-a", line: "before" };
    const held = read(null, asks(sent, null, { live: [row] }));
    row.line = "after";
    const answer = asks(sent, held, { live: [row] });
    expect(read(held, answer).listing).toEqual({
      live: [{ id: "t-a", line: "after" }],
    });
  });

  test("asked again before its answer landed, it is answered from the listing the reader still holds, and the next ask from whichever answer landed", () => {
    const sent = listingsSent("i-one");
    const held = read(null, asks(sent, null, { live: [line("t-a", "1")] }));
    const early = asks(sent, held, { live: [line("t-a", "2")] });
    const late = asks(sent, held, { live: [line("t-a", "3")] });
    expect(read(held, late).listing).toEqual({ live: [line("t-a", "3")] });
    const next = { live: [line("t-a", "4")] };
    const after = asks(sent, read(held, early), next);
    expect(sizeOf(after)).toBeLessThan(1_000);
    expect(read(read(held, early), after).listing).toEqual(next);
  });

  test("a daemon that started again sends the whole listing to a reader that holds one from before", () => {
    const held = read(
      null,
      asks(listingsSent("i-one"), null, { live: [line("t-a")] }),
    );
    const now = { live: [line("t-b")] };
    const answer = asks(listingsSent("i-two"), held, now);
    expect(answer).toMatchObject({ kind: "whole", listing: now });
    expect(read(held, answer).listing).toEqual(now);
  });
});

test("each row goes by the name released daemons know it by, so another version changes the same row", () => {
  const rows = (words: string): Listing => ({
    live: [{ id: "t-a", line: words }],
    archived: [{ id: "t-old", why: words }],
    settings: [
      { garden: "t-a", values: [{ id: "agents.sound", value: words }] },
    ],
    asks: [{ id: "c-1", from: "t-a", context: words }],
    answered: [{ ask: { id: "c-2", from: "t-a" }, words }],
    drawn: [{ by: "t-a", region: "canvas", view: words }],
    pages: [{ tendy: "t-a", page: "plan", format: words }],
    threads: [{ id: "th-1", tendy: "t-a", body: words }],
    descriptions: [{ tendy: "t-a", text: words }],
    views: [{ garden: "t-a", id: "v-1", view: words }],
    roles: [{ id: "builder", name: words }],
    snoozes: [{ garden: "t-a", until: words }],
  });
  const sent = listingsSent("i-one");
  const held = read(null, asks(sent, null, rows("before")));
  const answer = asks(sent, held, rows("after")) as unknown as {
    readonly change: {
      readonly changed: readonly {
        readonly key: string;
        readonly to: { readonly changed: readonly { readonly key: string }[] };
      }[];
    };
  };
  expect(
    answer.change.changed.map((part) => [
      part.key,
      part.to.changed.map((row) => row.key),
    ]),
  ).toEqual([
    ["live", ["t-a"]],
    ["archived", ["t-old"]],
    ["settings", ["t-a"]],
    ["asks", ["c-1"]],
    ["answered", ["c-2"]],
    ["drawn", ["t-a/canvas"]],
    ["pages", ["t-a/plan"]],
    ["threads", ["th-1/t-a"]],
    ["descriptions", ["t-a"]],
    ["views", ["v-1/t-a"]],
    ["roles", ["builder"]],
    ["snoozes", ["t-a"]],
  ]);
});

describe("a daemon from before changes were sent", () => {
  test("is answered with the listing itself when it asks", () => {
    const listing = { live: [line("t-a")] };
    expect(listingsSent("i-one").answer(home, READS, listing)).toEqual(listing);
  });

  test("answers with the listing itself, which is read, and is then asked for whole listings", () => {
    const held = read(null, { live: [line("t-a")] });
    expect(held.listing).toEqual({ live: [line("t-a")] });
    expect(askedSince(READS, held)).toEqual({ ...READS, since: null });
  });
});

describe("a change that does not fit what is held is refused", () => {
  const held: ListingHeld = { at: "i/1", listing: { live: [line("t-a")] } };
  const changing = (from: string, change: Json): Json => ({
    kind: "changed",
    from,
    at: "i/2",
    change,
  });
  const set: Json = { kind: "set", value: "x" };

  test.each([
    ["another listing", changing("i/9", set)],
    [
      "a row that is not held",
      changing("i/1", {
        kind: "fields",
        gone: [],
        changed: [
          { key: "live", to: { kind: "rows", order: ["t-z"], changed: [] } },
        ],
      }),
    ],
    [
      "fields of a part that is not held",
      changing("i/1", {
        kind: "fields",
        gone: [],
        changed: [
          { key: "asks", to: { kind: "fields", gone: [], changed: [] } },
        ],
      }),
    ],
    ["a change in no shape it reads", changing("i/1", { kind: "swap" })],
  ])("%s", (_what, answer) => {
    expect(listingRead(held, answer).kind).toBe("refused");
  });
});

test("over any run of listings, applying each change gives the listing the sender had, to the byte", () => {
  const random = seededRandom(11n);
  const below = (n: number): number => {
    const bytes = new Uint8Array(2);
    random.fill(bytes);
    return ((bytes[0]! << 8) | bytes[1]!) % n;
  };
  const KEYS = ["id", "garden", "line", "__proto__", "7", "constructor"];
  const drawn = (depth: number): Json => {
    const pick = below(depth > 0 ? 7 : 4);
    if (pick === 0) return null;
    if (pick === 1) return below(3);
    if (pick === 2) return ["", "a", "b"][below(3)]!;
    if (pick === 3) return below(2) === 0;
    if (pick === 4)
      return Array.from({ length: below(4) }, () => drawn(depth - 1));
    if (pick === 5)
      return Array.from({ length: below(4) }, () => ({
        id: `t-${below(5)}`,
        words: drawn(depth - 1),
      }));
    return Object.fromEntries(
      Array.from({ length: below(4) }, () => [
        KEYS[below(KEYS.length)]!,
        drawn(depth - 1),
      ]),
    );
  };
  const wrong: string[] = [];
  for (let run = 0; run < 300; run += 1) {
    const sent = listingsSent("i-one");
    let held: ListingHeld | null = null;
    for (let step = 0; step < 6; step += 1) {
      const listing: Listing = {
        live: drawn(3),
        settings: drawn(3),
        backyard: drawn(2),
      };
      held = read(held, asks(sent, held, listing));
      if (JSON.stringify(held.listing) !== JSON.stringify(listing))
        wrong.push(JSON.stringify(listing));
    }
  }
  expect(wrong).toEqual([]);
});
