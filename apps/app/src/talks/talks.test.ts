import { describe, expect, test } from "bun:test";

import { TendyId } from "../../../../packages/protocol/src/index";
import {
  backyardsFixture,
  FIXTURE_NOW,
  fixture,
} from "../../../../packages/view/src/fake";
import type { Data, Tendy } from "../../../../packages/view/src/index";
import {
  conversationsIn,
  facesWith,
  keptLooked,
  lastMoved,
  lastOf,
  lookedAt,
  metIn,
  othersAsk,
  saidNew,
} from "./talks";

const id = (name: string): TendyId => TendyId.spelled(`t-${name}`);

const [A, B, C, D, E, F] = ["a", "b", "c", "d", "e", "f"].map(id) as [
  TendyId,
  TendyId,
  TendyId,
  TendyId,
  TendyId,
  TendyId,
];

const moved = (data: Data, tendy: TendyId, activeAt: string): Data => ({
  ...data,
  tendies: data.tendies.map((one) =>
    one.id === tendy
      ? { ...one, activeAt: activeAt as Tendy["activeAt"] }
      : one,
  ),
});

const having = (change: Partial<Tendy>): Tendy => ({
  ...fixture().tendies[0]!,
  ...change,
});

describe("the conversations on a phone's list", () => {
  test("the Tendy that moved last comes first, and Home's own Tendy is one of them", () => {
    const data = moved(fixture(), id("moss"), "2026-11-11T11:29:00.000Z");
    const listed = conversationsIn(data);
    const home = data.tendies.find((one) => one.parent === null)!.id;
    expect([listed[0], listed.includes(home)]).toEqual([id("moss"), true]);
  });

  test("a garden that is snoozed and the Backyard that holds it are left out until it wakes", () => {
    const data = backyardsFixture();
    const listed = conversationsIn(data);
    expect(
      [
        ...data.backyards.map((one) => one.garden),
        ...data.snoozes.map((one) => one.garden),
      ].filter((one) => listed.includes(one)),
    ).toEqual([]);
  });

  test("a line says the unsent message first, then what the Tendy last said, then where its work stands, then how it is", () => {
    const standing = {
      kind: "set",
      line: "Nine of twelve are written.",
      at: "2026-11-11T11:20:00.000Z",
    } as Tendy["standing"];
    const tendy = having({ line: "Which map should it use?", standing });
    expect([
      lastOf(tendy, "  Use the tide map ", "Idle"),
      lastOf(tendy, "   ", "Idle"),
      lastOf(having({ line: "", standing }), "", "Idle"),
      lastOf(having({ line: "", standing: { kind: "none" } }), "", "Idle"),
      lastMoved(tendy, FIXTURE_NOW),
    ]).toEqual([
      { kind: "draft", words: "Use the tide map" },
      { kind: "said", words: "Which map should it use?" },
      { kind: "said", words: "Nine of twelve are written." },
      { kind: "said", words: "Idle" },
      "10m",
    ]);
  });
});

test("what a Tendy said reads as plain words, links and code kept as their words, on every line", () => {
  const said = having({
    line: "## Opened [#5221](https://example.com/5221)\nat `a1b2c3d` for **review**",
  });
  expect(lastOf(said, "", "Idle")).toEqual({
    kind: "said",
    words: "Opened #5221 at a1b2c3d for review",
  });
});

test("the press under Needs you names who else asks, two by name and the rest by number", () => {
  expect([
    othersAsk(["Perilla"]),
    othersAsk(["Perilla", "Moss"]),
    othersAsk(["Perilla", "Moss", "Fern"]),
    othersAsk(["Perilla", "Moss", "Fern", "Alder", "Tansy"]),
  ]).toEqual([
    "Perilla asks too",
    "Perilla and Moss ask too",
    "Perilla, Moss and 1 more ask too",
    "Perilla, Moss and 3 more ask too",
  ]);
});

describe("the faces over a page", () => {
  test("at most five stand there, in the list's order, and they keep their places as you go from one to another", () => {
    const listed = [A, B, C, D, E, F];
    const first = facesWith([], listed, B);
    expect([first, facesWith(first, [D, A, B, C, E, F], D)]).toEqual([
      [A, B, C, D, E],
      [A, B, C, D, E],
    ]);
  });

  test("an older conversation takes the last place, and one that ended leaves", () => {
    const listed = [A, B, C, D, E, F];
    expect([
      facesWith([], listed, F),
      facesWith([A, B, C, D, E], [A, C, D, E, F], C),
    ]).toEqual([
      [A, B, C, D, F],
      [A, C, D, E],
    ]);
  });
});

describe("what is new since the person last looked", () => {
  test("a Tendy met for the first time is not new, one that has said something since is, and looking settles it", () => {
    const data = fixture();
    const met = metIn({}, data);
    const before = data.tendies.find((one) => one.line !== "")!;
    const after = { ...before, line: "All twelve are written." };
    expect([
      saidNew({}, before),
      saidNew(met, before),
      saidNew(met, after),
      saidNew(lookedAt(met, after), after),
    ]).toEqual([false, false, true, false]);
  });

  test("a reconnect keeps old marks and remembers the first line from each new Tendy in order", () => {
    const known = having({ id: A, line: "At the harbour." });
    const reply = { ...known, line: "The gate is open." };
    const first = having({ id: C, line: "At the ferry." });
    const later = { ...first, line: "Boarding now." };
    const second = having({ id: B, line: "" });
    const data = { ...fixture(), tendies: [first, reply, second, later] };
    const was = Object.freeze(lookedAt({}, known));
    const met = metIn(was, data);
    expect(Object.keys(met)).toEqual([A, C, B]);
    expect(met).toEqual(lookedAt(lookedAt(was, first), second));
    expect([saidNew(met, reply), saidNew(met, later)]).toEqual([true, true]);
    expect(metIn(met, data)).toBe(met);
  });

  test("what is kept holds none of the words, and a damaged keep is an empty one", () => {
    const met = lookedAt(
      {},
      having({ line: "The harbour gate opens at six." }),
    );
    expect(JSON.stringify(met)).not.toContain("harbour");
    expect([keptLooked(null), keptLooked([1]), keptLooked({ a: 1 })]).toEqual([
      {},
      {},
      {},
    ]);
  });
});
