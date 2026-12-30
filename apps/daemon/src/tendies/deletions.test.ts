import { afterEach, describe, expect, test } from "bun:test";

import {
  PERSON,
  pickedReply,
  placeWordsOf,
  questionsOf,
  RoleId,
  TendyId,
  type Call,
  type Hand,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import {
  fakeLookup,
  fakeRoster,
} from "../../../../packages/tend/src/testing/fakes";
import { staysWords } from "../../../../packages/view/src/fill";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import {
  parseMachineId,
  type MachineId,
} from "../../../../packages/world/src/index";
import { openAsks, type Asks, type InName } from "../asks/index";
import { SHOWN_CHANGED } from "../proposals/index";
import { openWriter } from "../state/index";
import { deletionCards } from "./deletions";
import type { DeletionWaiting } from "./index";

const MAC = parseMachineId("mac") as MachineId;
const reported: string[] = [];
const lives: AbortController[] = [];

afterEach(() => {
  lives.splice(0).forEach((life) => life.abort());
  expect(reported.splice(0)).toEqual([]);
});

const gardenOf = (id: string, name: string): RosterEntry => ({
  id: TendyId.spelled(id),
  name,
  role: RoleId.spelled("gardener"),
  parent: null,
  machine: MAC,
  worktree: null,
  state: { kind: "idle" },
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 0,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
});

const FERN = gardenOf("t-fern", "quiet fern");
const MOSS = gardenOf("t-moss", "slow moss");

const ended = (
  name: string,
  more: Partial<DeletionWaiting> = {},
): DeletionWaiting => ({
  tendy: TendyId.spelled(`t-${name.toLowerCase()}`),
  name,
  garden: FERN.id,
  why: `${name} is checked`,
  result: null,
  leaves: { kind: "nothing" },
  machine: MAC,
  unchecked: false,
  ...more,
});

const NOT_OURS: InName = {
  answering: async () => {
    throw new Error("the card was handed on");
  },
  clearing: () => {
    throw new Error("the card was handed on");
  },
  ended: () => {
    throw new Error("the card was handed on");
  },
};

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 10; tick += 1)
    await new Promise((resolve) => setImmediate(resolve));
};

const bench = async (first: readonly DeletionWaiting[]) => {
  const fake = fakeWorld(FAKE_START);
  const life = new AbortController();
  lives.push(life);
  const writing = await openWriter(fake.world, "/tend/state", "a test");
  if (writing.kind !== "opened") throw new Error(JSON.stringify(writing));
  const waiting = [...first];
  const did: string[] = [];
  const reached: string[] = [];
  const shown: Call[] = [];
  const stuck = new Set<TendyId>();
  let home: TendyId | null = FERN.id;
  const answered = (what: string) => async (tendy: TendyId, by: Hand) => {
    expect(by).toEqual(PERSON);
    const at = waiting.findIndex((one) => one.tendy === tendy);
    if (stuck.has(tendy))
      return refused("unreachable", `${waiting[at]!.name} is stuck`);
    const [gone] = waiting.splice(at, 1);
    did.push(`${what} ${gone!.name}`);
    cards.changed();
    return done(what, tendy);
  };
  let asks: Asks | null = null;
  const cards = deletionCards({
    roster: {
      root: () => home,
      deletionsWaiting: () => [...waiting],
      forget: answered("deleted"),
      keepEnded: answered("kept"),
    },
    named: (tendy) =>
      [FERN, MOSS].find((one) => one.id === tendy)?.name ?? "nobody",
    asks: () => asks,
    clock: fake.world.clock,
    report: (what) => {
      reported.push(what);
    },
  });
  const roster = fakeRoster([FERN, MOSS]);
  const inName = cards.reminders(NOT_OURS);
  asks = await openAsks({
    machine: MAC,
    world: fake.world,
    writer: writing.writer,
    lookup: fakeLookup(roster),
    mail: async (_from, _to, body) => {
      reached.push(body);
      return done("mailed", body);
    },
    fyi: async (garden, words) => {
      reached.push(words);
      return done("fyi", garden);
    },
    hold: () => {
      throw new Error("no secret is asked on this card");
    },
    signIn: () => {
      throw new Error("no sign-in is asked on this card");
    },
    signInEnded: async () => {},
    picked: async () => {},
    resume: async (tendy) => {
      reached.push(`resumed ${tendy}`);
      return done("resumed", tendy);
    },
    holdsPage: () => false,
    pageWords: () => null,
    program: async () => ({ kind: "taken" }),
    programAsks: (async function* () {})(),
    wakes: () => null,
    touched: () => {
      shown.push(...(asks?.open() ?? []));
    },
    pick: async () => {
      throw new Error("no option on this card names a tool");
    },
    hasLeft: () => false,
    gone: async () => {
      throw new Error("this card names nobody it is for");
    },
    inName: { proposal: inName, safety: inName, reminder: inName },
    overdue: () => {},
    report: (what) => {
      reported.push(what);
    },
    life: life.signal,
  });
  cards.changed();
  await settle();
  const made = asks;
  const card = (garden = FERN.id): Call | null =>
    made.open().find((ask) => ask.from === garden) ?? null;
  return {
    asks: made,
    did,
    shown,
    reached,
    stuck,
    roster,
    again: () => inName.ended({ ...made.open()[0]!, key: "ended-tendies" }),
    joins: (one: DeletionWaiting) => {
      waiting.push(one);
      cards.changed();
    },
    homeIs: async (next: TendyId | null) => {
      home = next;
      cards.changed();
      await settle();
    },
    changed: async () => {
      cards.changed();
      await settle();
    },
    card,
    now: async (next: readonly DeletionWaiting[]) => {
      waiting.splice(0, waiting.length, ...next);
      cards.changed();
      await settle();
    },
    answer: async (ask: Call, labels: readonly string[]) => {
      const read = await made.answer(
        {
          ask: ask.id,
          version: ask.version,
          replies: labels.map((label) => pickedReply(label, "")),
        },
        "here",
      );
      await settle();
      return read.kind === "refused" ? read.refusal.why : "answered";
    },
  };
};

const drawn = (ask: Call | null) =>
  (ask === null ? [] : questionsOf(ask)).map((one) => [
    one.question,
    ...one.options.map(({ label, consequence, whole }) => [
      label,
      consequence,
      whole?.label ?? null,
    ]),
  ]);

describe("the card that asks whether ended Tendies are deleted for good", () => {
  test("one that ended is one question with the end's why and its result, and what never was pushed", async () => {
    const leaves = { kind: "commits", ref: "refs/tend/clover" } as const;
    const b = await bench([
      ended("Clover", {
        result: {
          id: "r-1" as never,
          outcome: "done",
          words: "Ten jars.\nTwo are cracked.",
          at: "2026-01-01T00:00:00.000Z" as never,
        },
        leaves,
      }),
    ]);
    expect(questionsOf(b.card()!).map((one) => one.ownWords)).toEqual(["none"]);
    expect(drawn(b.card())).toEqual([
      [
        [
          "Delete Clover for good?",
          "Why it ended: Clover is checked",
          "Its result, done: Ten jars. Two are cracked.",
          "Its commits were never pushed to a branch.",
        ].join("\n"),
        ["Delete", staysWords(leaves, placeWordsOf(MAC)), null],
        ["Keep", "Clover stays in the archive.", null],
      ],
    ]);
  });

  test("changes that were never committed and a checkout that could not be removed are said too", async () => {
    const b = await bench([
      ended("Clover", {
        leaves: { kind: "changes", ref: "refs/tend/a", commits: null },
      }),
      ended("Sorrel", {
        leaves: { kind: "changes", ref: "refs/tend/b", commits: "refs/tend/c" },
      }),
      ended("Yarrow", {
        leaves: { kind: "checkout", at: "/trees/y", why: "it is locked" },
      }),
      ended("Aster", { unchecked: true }),
    ]);
    expect(
      drawn(b.card()).map(([question]) => String(question).split("\n").at(-1)),
    ).toEqual([
      "Its last changes were never committed.",
      "Its last changes were never committed, and its commits were never pushed to a branch.",
      "Its folder could not be removed, so work in it may never have been pushed.",
      "Tend could not check whether all its work was pushed.",
    ]);
  });

  test("those of every garden stand on one card in Home, each one from further in says which garden it grew in, and each answer has its form for all of them", async () => {
    const b = await bench([
      ended("Clover"),
      ended("Sorrel"),
      ended("Yarrow", { garden: MOSS.id }),
    ]);
    const labels = (ask: Call | null) =>
      drawn(ask).map(([, ...options]) =>
        options.map((one) => [one[0], one[2]]),
      );
    const forAll = [
      ["Delete", "Delete all 3"],
      ["Keep", "Keep all 3"],
    ];
    expect([
      labels(b.card()),
      drawn(b.card()).map(([question]) => question),
      b.asks.open().map((ask) => ask.from),
    ]).toEqual([
      [forAll, forAll, forAll],
      [
        "Delete Clover for good?\nWhy it ended: Clover is checked",
        "Delete Sorrel for good?\nWhy it ended: Sorrel is checked",
        "Delete Yarrow for good?\nIt grew in slow moss.\nWhy it ended: Yarrow is checked",
      ],
      [FERN.id],
    ] as never);
  });

  test("each is deleted or kept by its own pick, the card leaves, and no letter goes out and nobody is resumed", async () => {
    const b = await bench([
      ended("Clover"),
      ended("Sorrel", { garden: MOSS.id }),
      ended("Yarrow", { garden: MOSS.id }),
    ]);
    const before = b.did.length;
    const said = await b.answer(b.card()!, ["Delete", "Keep", "Delete"]);
    expect([before, said, b.did, b.asks.open(), b.reached]).toEqual([
      0,
      "answered",
      ["deleted Clover", "kept Sorrel", "deleted Yarrow"],
      [],
      [],
    ]);
  });

  test("clearing the card without answering keeps each one, and tells nobody", async () => {
    const b = await bench([
      ended("Clover"),
      ended("Sorrel", { garden: MOSS.id }),
    ]);
    await b.asks.dismiss(b.card()!.id, "here");
    await settle();
    expect([b.did, b.asks.open(), b.reached]).toEqual([
      ["kept Clover", "kept Sorrel"],
      [],
      [],
    ]);
  });

  test("one more that ended joins the card, and an answer to the card as it was is refused and deletes nothing", async () => {
    const b = await bench([ended("Clover")]);
    const was = b.card()!;
    await b.now([ended("Clover"), ended("Sorrel")]);
    const now = b.card()!;
    const said = await b.answer(was, ["Delete"]);
    expect([now.id, questionsOf(now).length, said, b.did]).toEqual([
      was.id,
      2,
      expect.stringContaining("changed"),
      [],
    ] as never);
  });

  test("an answer that comes before the card shows what changed is refused, and the card then shows it", async () => {
    const b = await bench([ended("Clover")]);
    const was = b.card()!;
    const moving = b.now([ended("Clover", { why: "it was moved" })]);
    const said = await b.answer(was, ["Delete"]);
    await moving;
    expect([said, b.did, drawn(b.card())[0]?.[0]]).toEqual([
      SHOWN_CHANGED,
      [],
      "Delete Clover for good?\nWhy it ended: it was moved",
    ]);
  });

  test("one that could not be deleted is said and waits on alone, and the others are done", async () => {
    const b = await bench([ended("Clover"), ended("Sorrel"), ended("Yarrow")]);
    b.stuck.add(TendyId.spelled("t-clover"));
    const said = await b.answer(b.card()!, ["Delete", "Delete", "Keep"]);
    expect([
      said,
      b.did,
      drawn(b.card()).map(([question]) => question),
    ]).toEqual([
      "Clover is stuck",
      ["deleted Sorrel", "kept Yarrow"],
      ["Delete Clover for good?\nWhy it ended: Clover is checked"],
    ]);
  });

  test("whenever another Tendy ends while the card is being answered, no card asks again about one already deleted", async () => {
    const ticked = async (ticks: number): Promise<void> => {
      for (let tick = 0; tick < ticks; tick += 1) await Promise.resolve();
    };
    const again: string[] = [];
    for (let before = 0; before < 12; before += 1)
      for (let after = 0; after < 12; after += 1) {
        const b = await bench([ended("Clover")]);
        const was = b.card()!;
        b.again();
        await ticked(before);
        const answering = b.answer(was, ["Delete"]);
        await ticked(after);
        b.joins(ended("Sorrel"));
        await answering;
        await settle();
        const asked = b.shown
          .filter((one) => one.id !== was.id)
          .flatMap((one) => questionsOf(one).map((each) => each.question));
        if (
          b.did.includes("deleted Clover") &&
          asked.some((question) => question.includes("Clover"))
        )
          again.push(`${before} before, ${after} after`);
      }
    expect(again).toEqual([]);
  });

  test("a garden out of sight when its card is due gets it once the garden is back, though nothing else changed", async () => {
    const b = await bench([]);
    b.roster.remove(FERN.id);
    await b.now([ended("Clover")]);
    const unseen = b.asks.open().length;
    b.roster.put(FERN);
    await b.changed();
    expect([unseen, drawn(b.card()).length]).toEqual([0, 1]);
  });

  test("a card left open in another garden gives way to the one in Home, and nothing is kept or deleted by that", async () => {
    const b = await bench([ended("Clover")]);
    await b.homeIs(MOSS.id);
    expect([b.card(), drawn(b.card(MOSS.id)).length, b.did]).toEqual([
      null,
      1,
      [],
    ]);
  });

  test("while Home is out of reach the card stands as it was", async () => {
    const b = await bench([ended("Clover")]);
    const was = b.card();
    await b.homeIs(null);
    expect([b.card(), b.did]).toEqual([was, []]);
  });
});
