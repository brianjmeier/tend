import { afterEach, describe, expect, test } from "bun:test";

import {
  answersOf,
  questionsOf,
  pickedReply,
  RoleId,
  SettingId,
  TendyId,
  type Call,
  type ProposedSettings,
  type SettingEdit,
} from "../../../../packages/protocol/src/index";
import { done, refusal } from "../../../../packages/tend/src/answers";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import {
  fakeLookup,
  fakeRoster,
} from "../../../../packages/tend/src/testing/fakes";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import {
  parseMachineId,
  type MachineId,
} from "../../../../packages/world/src/index";
import { openAsks, type Asks } from "../asks/index";
import { openWriter } from "../state/index";
import {
  CLEARED_TOLD,
  DONE_BEFORE_REFUSED,
  openProposals,
  PROPOSALS_KEY,
  SHOWN_CHANGED,
  type Choice,
  type Decided,
  type Proposals,
} from "./index";

const MAC = parseMachineId("mac") as MachineId;
const reported: string[] = [];
const lives: AbortController[] = [];

afterEach(() => {
  lives.splice(0).forEach((life) => life.abort());
  expect(reported).toEqual([]);
  reported.length = 0;
});

const FERN: RosterEntry = {
  id: TendyId.spelled("t-fern"),
  name: "quiet fern",
  role: RoleId.spelled("builder"),
  parent: TendyId.spelled("t-home"),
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
  restsOn: "nothing",
};

type Held = {
  readonly name: string;
  decided: boolean | null;
  refusal: string | null;
  readonly set: ProposedSettings | null;
  edits: readonly SettingEdit[];
  words: string;
};

const held = (name: string): Held => ({
  name,
  decided: null,
  refusal: null,
  set: null,
  edits: [],
  words: "",
});

type Bench = {
  readonly asks: Asks;
  readonly proposals: Proposals;
  readonly held: Held[];
  readonly told: string[];
  readonly mailed: string[];
  readonly roster: ReturnType<typeof fakeRoster>;
  readonly clock: FakeWorld["clock"];
};

const choiceOf = (one: Held): Choice => ({
  question:
    one.set === null ? `Delete ${one.name} for good?` : `Change ${one.name}?`,
  yes: {
    label: one.set === null ? "Delete" : "Change",
    consequence: "Nothing of it stays.",
  },
  no: {
    label: one.set === null ? "Keep" : "Drop",
    consequence: `${one.name} stays in the archive.`,
  },
  generation: null,
  tells: true,
  settings: one.set,
  decide: async (yes, edits, words): Promise<Decided> => {
    if (one.refusal !== null)
      return { kind: "refused", refusal: refusal("invalid", one.refusal) };
    one.decided = yes;
    one.edits = edits;
    one.words = words;
    return {
      kind: "decided",
      said: edits.map(
        (edit) => `${edit.id}: they set ${JSON.stringify(edit.value)}`,
      ),
    };
  },
});

const bench = async (names: readonly string[]): Promise<Bench> => {
  const fake = fakeWorld(FAKE_START);
  const life = new AbortController();
  lives.push(life);
  const writing = await openWriter(
    fake.world,
    "/tend/state",
    "the proposals test",
  );
  if (writing.kind !== "opened") throw new Error(JSON.stringify(writing));
  const holding: Held[] = names.map(held);
  const told: string[] = [];
  const mailed: string[] = [];
  let asks: Asks | null = null;
  const roster = fakeRoster([FERN]);
  const proposals = openProposals({
    sources: [
      async (tendy) =>
        tendy === FERN.id
          ? holding.filter((one) => one.decided === null).map(choiceOf)
          : [],
    ],
    asks: () => asks,
    tendies: () => [FERN.id],
    tell: async (_tendy, words) => {
      told.push(words);
    },
    clock: fake.world.clock,
    report: (what) => {
      reported.push(what);
    },
  });
  const made = await openAsks({
    machine: MAC,
    world: fake.world,
    writer: writing.writer,
    lookup: fakeLookup(roster),
    mail: async (_from, _to, body) => {
      mailed.push(body);
      return done("mailed", body);
    },
    fyi: async (garden) => done("fyi", garden),
    hold: () => {
      throw new Error("no secret is asked on a proposals card");
    },
    signIn: () => {
      throw new Error("no sign-in is asked on a proposals card");
    },
    signInEnded: async () => {},
    picked: async () => {},
    resume: async (tendy) => done("resumed", tendy),
    holdsPage: () => false,
    pageWords: () => null,
    program: async () => ({ kind: "taken" }),
    programAsks: (async function* () {})(),
    wakes: () => null,
    touched: () => {},
    pick: async () => {
      throw new Error("no option on a proposals card names a tool");
    },
    hasLeft: () => false,
    gone: async () => {
      throw new Error("no proposals card names whom it is for");
    },
    inName: { proposal: proposals, safety: proposals, reminder: proposals },
    overdue: () => {},
    report: (what) => {
      reported.push(what);
    },
    life: life.signal,
  });
  asks = made;
  await proposals.resume();
  return {
    asks: made,
    proposals,
    held: holding,
    told,
    mailed,
    roster,
    clock: fake.clock,
  };
};

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 20; tick += 1)
    await new Promise((resolve) => setImmediate(resolve));
};

const shown = (b: Bench): readonly Call[] =>
  b.asks.open().filter((ask) => ask.key === PROPOSALS_KEY);

const questionTexts = (b: Bench): readonly string[] =>
  shown(b).flatMap((ask) => questionsOf(ask).map((one) => one.question));

const answer = (b: Bench, labels: readonly string[]) => {
  const [ask] = shown(b);
  return b.asks.answer(
    {
      ask: ask!.id,
      version: ask!.version,
      replies: labels.map((label) => pickedReply(label, "")),
    },
    "here",
  );
};

describe("what waits on the person's yes stands as one ask in its proposer's name", () => {
  test("three proposals from one Tendy are one ask, a question each; the person's answer decides each by its own pick, the ask closes, and the Tendy gets one letter with every pick", async () => {
    const b = await bench(["Clover", "Sorrel", "Yarrow"]);
    const [ask] = shown(b);
    const before = shown(b).map((one) => [
      one.from,
      one.askedBy,
      questionsOf(one).map((question) =>
        question.options.map((option) => option.label),
      ),
    ]);
    const answered = await answer(b, ["Delete", "Keep", "Delete"]);
    await settle();
    expect(before).toEqual([
      [
        FERN.id,
        "proposal",
        [
          ["Delete", "Keep"],
          ["Delete", "Keep"],
          ["Delete", "Keep"],
        ],
      ],
    ]);
    expect([answered.kind, b.held.map((one) => one.decided), shown(b)]).toEqual(
      ["answered", [true, false, true], []],
    );
    expect(b.mailed).toEqual([
      `[tend answer] ${ask!.id} — asked ${ask!.raisedAt.slice(11, 16)} UTC\n1. Delete Clover for good? → Delete\n2. Delete Sorrel for good? → Keep\n3. Delete Yarrow for good? → Delete`,
    ]);
  });

  test("a set's rows stand on its question; a Change that edits a row hands the set the person's edits and their own words, a Drop hands it no edits, and the letter says under the question what the person changed", async () => {
    const b = await bench(["Clover"]);
    const set: ProposedSettings = {
      kind: "garden",
      garden: FERN.id,
      rows: [
        {
          kind: "setting",
          id: SettingId.spelled("automations"),
          value: "on",
          now: "Off",
          says: null,
        },
      ],
    };
    b.held.push({ ...held("Fern's garden"), set });
    await b.proposals.changed(FERN.id);
    const [ask] = shown(b);
    const edits: readonly SettingEdit[] = [
      { id: SettingId.spelled("automations"), value: "off" },
    ];
    const answered = await b.asks.answer(
      {
        ask: ask!.id,
        version: ask!.version,
        replies: [
          pickedReply("Keep", ""),
          { kind: "edited", labels: ["Change"], words: "not at night", edits },
        ],
      },
      "here",
    );
    await settle();
    expect([
      questionsOf(ask!).map((one) => one.settings),
      answered.kind,
      b.held.map((one) => [one.decided, one.edits, one.words]),
    ]).toEqual([
      [null, set],
      "answered",
      [
        [false, [], ""],
        [true, edits, "not at night"],
      ],
    ]);
    expect(b.mailed).toEqual([
      `[tend answer] ${ask!.id} — asked ${ask!.raisedAt.slice(11, 16)} UTC\n1. Delete Clover for good? → Keep\n2. Change Fern's garden? → Change\n   automations: they set "off"\n   In their words: not at night`,
    ]);
  });

  test("a proposal made while the card waits is one more question on the same card", async () => {
    const b = await bench(["Clover"]);
    const first = shown(b)[0]!.id;
    b.held.push(held("Sorrel"));
    await b.proposals.changed(FERN.id);
    expect([
      shown(b).map((ask) => [ask.id, ask.version]),
      questionTexts(b),
    ]).toEqual([
      [[first, 2]],
      ["Delete Clover for good?", "Delete Sorrel for good?"],
    ]);
  });

  test("an answer to what changed since the card was shown does nothing, says so, and the card is stated again as it stands", async () => {
    const b = await bench(["Clover", "Sorrel"]);
    const [ask] = shown(b);
    b.held[0]!.decided = false;
    const answered = await b.asks.answer(
      {
        ask: ask!.id,
        version: ask!.version,
        replies: [pickedReply("Delete", ""), pickedReply("Delete", "")],
      },
      "here",
    );
    await settle();
    expect([
      answered,
      b.held.map((one) => one.decided),
      questionTexts(b),
    ]).toEqual([
      { kind: "refused", refusal: refusal("invalid", SHOWN_CHANGED) },
      [false, null],
      ["Delete Sorrel for good?"],
    ]);
  });

  test("a decision refused stops the answer there with its words: what was done leaves the card, and the rest waits to be answered again", async () => {
    const b = await bench(["Clover", "Sorrel"]);
    b.held[1]!.refusal = "Sorrel's record could not be kept";
    const answered = await answer(b, ["Delete", "Delete"]);
    await settle();
    expect([
      answered.kind === "refused" && answered.refusal.why,
      b.held.map((one) => one.decided),
      questionTexts(b),
      b.mailed,
    ]).toEqual([
      "Sorrel's record could not be kept",
      [true, null],
      ["Delete Sorrel for good?"],
      [],
    ]);
    expect(b.told).toEqual([
      DONE_BEFORE_REFUSED(
        ["Delete Clover for good? → Delete"],
        "Sorrel's record could not be kept",
      ),
    ]);
  });

  test("when its proposer ends, each proposal is dropped and nobody is told", async () => {
    const b = await bench(["Clover", "Sorrel"]);
    b.roster.remove(FERN.id);
    await settle();
    expect([
      b.held.map((one) => one.decided),
      b.told,
      b.mailed,
      shown(b),
    ]).toEqual([[false, false], [], [], []]);
  });

  test("a proposal made while the card waits gives the card a new time to be answered by, and it is not overdue at the old one", async () => {
    const b = await bench(["Clover"]);
    const day = 24 * 60 * 60 * 1000;
    b.clock.advance(day / 2);
    b.held.push(held("Sorrel"));
    await b.proposals.changed(FERN.id);
    b.clock.advance(day / 2);
    await settle();
    const atTheOld = shown(b).map((ask) => answersOf(ask.wants)?.overdue);
    b.clock.advance(day / 2);
    await settle();
    expect([
      atTheOld,
      shown(b).map((ask) => answersOf(ask.wants)?.overdue),
    ]).toEqual([[false], [true]]);
  });

  test("the person's clear drops each proposal, tells the Tendy once which, and leaves no card", async () => {
    const b = await bench(["Clover", "Sorrel"]);
    await b.asks.dismiss(shown(b)[0]!.id, "here");
    await settle();
    expect([
      b.held.map((one) => one.decided),
      b.told,
      shown(b),
      b.mailed,
    ]).toEqual([
      [false, false],
      [
        CLEARED_TOLD(
          ["Delete Clover for good?", "Delete Sorrel for good?"],
          [],
        ),
      ],
      [],
      [],
    ]);
  });

  test("a clear goes on past a drop that is refused: the Tendy is told what was dropped and what was not, and what was not waits on a card again", async () => {
    const b = await bench(["Clover", "Sorrel", "Yarrow"]);
    b.held[1]!.refusal = "Sorrel moved since";
    await b.asks.dismiss(shown(b)[0]!.id, "here");
    await settle();
    expect([
      b.held.map((one) => one.decided),
      b.told,
      questionTexts(b),
    ]).toEqual([
      [false, null, false],
      [
        CLEARED_TOLD(
          ["Delete Clover for good?", "Delete Yarrow for good?"],
          ["Delete Sorrel for good? (Sorrel moved since)"],
        ),
      ],
      ["Delete Sorrel for good?"],
    ]);
  });

  test("when its proposer ends, a refused drop is reported and the proposals after it are still dropped", async () => {
    const b = await bench(["Clover", "Sorrel", "Yarrow"]);
    b.held[0]!.refusal = "Clover moved since";
    b.roster.remove(FERN.id);
    await settle();
    expect([b.held.map((one) => one.decided), reported.splice(0)]).toEqual([
      [null, false, false],
      [`the proposals of ${FERN.id}, which ended, were not dropped`],
    ]);
  });
});
