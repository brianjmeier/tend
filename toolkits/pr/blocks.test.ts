import { describe, expect, test } from "bun:test";

import {
  bot,
  handFacts,
  HEAD,
  OLD_HEAD,
  person,
  reviewed,
  TEND,
} from "../github/fixtures";
import {
  BLOCK_FORMS,
  blockedRefusal,
  blocksView,
  byWords,
  changedNote,
  inert,
  judge,
  lifted,
  movedNote,
  parseBlock,
  pressedBlock,
  withProof,
  withReason,
  type Doers,
  type Names,
} from "./blocks";
import {
  answeredWords,
  NOTHING_DONE,
  owedOf,
  adrMergesWords,
  ADR_WORDS,
  CHANGES_WORDS,
  STACKED_WORDS,
  STILL_DRAFT_WORDS,
  UNKEPT_METHOD,
  type Done,
  type Shown,
  type Stops,
  type Write,
} from "./owed";
import {
  NOT_BLOCKED,
  setOf,
  type Block,
  type Blocked,
  type SetBlock,
} from "./record";

const names: Names = (hand) =>
  ({
    person: "the person",
    tend: "Tend",
    "tendy:t-1": "Fern",
    "tendy:t-2": "Moss",
  })[hand] ?? "a Tendy that has ended";

const doers: Doers = (name) =>
  ({
    person: { hand: "person", startedBy: null },
    Fern: { hand: "tendy:t-1", startedBy: null },
    Moss: { hand: "tendy:t-2", startedBy: "tendy:t-1" },
  })[name] ?? null;

const PERSON_PRESSES = { hand: "person", startedBy: null };

const blockOf = (written: string): Block => {
  const read = parseBlock(written, 7, doers);
  if (read.kind !== "block") throw new Error(read.why);
  return read.block;
};

const set = (written: string, by: string): SetBlock =>
  setOf(blockOf(written), [
    { kind: "hand", by, at: Date.parse("2026-01-04T09:00:00Z") },
  ]);

const book = (
  sets: readonly SetBlock[],
  changes: Partial<Blocked>,
): Blocked => ({
  ...NOT_BLOCKED,
  blocks: sets,
  unmet: sets.map((one) => one.block),
  ...changes,
});

const OPEN: Stops = {
  stacked: false,
  adr: false,
  changes: false,
  draftBlocks: [],
};

const shown = (changes: Partial<Shown>): Shown => ({
  head: HEAD,
  draft: false,
  queued: false,
  autoMerge: false,
  autoMergeMethod: null,
  ...changes,
});

const allMet = (blocked: Blocked) =>
  judge(blocked, handFacts({}), new Set([4]));

const owed = (
  blocked: Blocked | null,
  judged: ReturnType<typeof judge>,
  seen: Shown,
  stops: Stops,
) => owedOf(blocked, judged, seen, stops, names);

describe("what blocks a pull request, written", () => {
  test("each kind reads from its words, and anything else is refused naming the kinds", () => {
    expect(
      [
        "#4",
        "gar-12",
        "check: e2e",
        "preview",
        "testRecord",
        "approvals: 2",
        "review: @kim-dev",
        "person: decide the naming",
        "Fern: rebase it",
      ].map(blockOf),
    ).toEqual([
      { kind: "pr", pr: 4 },
      { kind: "ticket", ticket: "GAR-12" },
      { kind: "check", check: "e2e" },
      { kind: "preview" },
      { kind: "testRecord" },
      { kind: "approvals", count: 2 },
      { kind: "review", login: "kim-dev" },
      {
        kind: "action",
        doer: "person",
        what: "decide the naming",
        startedBy: null,
      },
      { kind: "action", doer: "tendy:t-1", what: "rebase it", startedBy: null },
    ]);
    expect(blockOf("Moss: rebase it")).toEqual({
      kind: "action",
      doer: "tendy:t-2",
      what: "rebase it",
      startedBy: "tendy:t-1",
    });
    const soon = parseBlock("soon", 7, doers);
    expect(soon.kind === "refused" ? soon.why : "").toContain(BLOCK_FORMS);
  });

  test("a pull request blocked by itself, no approvals, a doer nobody is and words with markup are refused", () => {
    expect(
      [
        "#7",
        "#",
        "approvals: 0",
        "review: ",
        "review: o/kitchen",
        "Sage: water it",
        "person: <b>x</b>",
        "check: one\ntwo",
      ].filter((one) => parseBlock(one, 7, doers).kind !== "refused"),
    ).toEqual([]);
  });

  test("each block is shown as it is written, with the doer's name", () => {
    expect(
      ["#4", "GAR-12", "check: e2e", "approvals: 2", "Fern: rebase it"].map(
        (one) => byWords(blockOf(one), names),
      ),
    ).toEqual([
      "#4",
      "GAR-12",
      "check: e2e",
      "approvals: 2",
      "Fern: rebase it",
    ]);
  });

  test("on the Draft press, plain words become an action for the presser, while words naming a doer nobody is are refused", () => {
    const sage = pressedBlock("Sage: water it", 7, doers, PERSON_PRESSES);
    expect([
      pressedBlock("#4", 7, doers, PERSON_PRESSES),
      pressedBlock("waiting on legal", 7, doers, PERSON_PRESSES),
      sage.kind === "refused" ? sage.why : sage,
    ]).toEqual([
      { kind: "block", block: { kind: "pr", pr: 4 } },
      {
        kind: "block",
        block: {
          kind: "action",
          doer: "person",
          what: "waiting on legal",
          startedBy: null,
        },
      },
      '"Sage" names no doer: a doer is person or the name of a Tendy on the roster',
    ]);
  });
});

describe("who removes a block", () => {
  const setting = (
    by: string,
    person: boolean,
    started: readonly string[] = [],
  ) => ({ by, person, started, at: 1, names, live: () => true });
  const ended = (by: string, person: boolean) => ({
    by,
    person,
    started: [],
    at: 1,
    names,
    live: (hand: string) => hand !== "tendy:t-2",
  });
  const left = (changed: ReturnType<typeof lifted>) =>
    changed.kind === "blocked"
      ? changed.blocked.blocks.map((one) => one.block)
      : changed.why;

  test("a Tendy removes a block it set, never another hand's: that is refused naming who set it", () => {
    const blocked = book(
      [set("preview", "tendy:t-1"), set("#4", "tendy:t-2")],
      {},
    );
    expect(
      left(lifted(blocked, blockOf("preview"), setting("tendy:t-1", false))),
    ).toEqual([{ kind: "pr", pr: 4 }]);
    expect(
      left(lifted(blocked, blockOf("#4"), setting("tendy:t-1", false))),
    ).toBe(
      'only the person, whoever set it or the Tendy that started its setter removes "#4"; Moss set it: keep it, or ask the person',
    );
  });

  test("the Tendy that started a block's setter removes it too, and no other Tendy does", () => {
    const blocked = book([set("GAR-12", "tendy:t-2")], {});
    expect(
      left(
        lifted(
          blocked,
          blockOf("GAR-12"),
          setting("tendy:t-1", false, ["tendy:t-2"]),
        ),
      ),
    ).toEqual([]);
    expect(
      lifted(
        blocked,
        blockOf("GAR-12"),
        setting("tendy:t-1", false, ["tendy:t-3"]),
      ).kind,
    ).toBe("refused");
  });

  test("an action is marked done by its doer or the person, never by its setter", () => {
    const blocked = book([set("Moss: rebase it", "tendy:t-1")], {});
    const action = blockOf("Moss: rebase it");
    expect(left(lifted(blocked, action, setting("tendy:t-1", false)))).toBe(
      'only Moss or the person marks "Moss: rebase it" done',
    );
    expect(left(lifted(blocked, action, setting("tendy:t-2", false)))).toEqual(
      [],
    );
    expect(left(lifted(blocked, action, setting("person", true)))).toEqual([]);
  });

  test("an action for the person is lifted by the person, its setter or the Tendy that started its setter, and by no other Tendy", () => {
    const blocked = book([set("person: try the new page", "tendy:t-1")], {});
    const action = blockOf("person: try the new page");
    expect([
      left(lifted(blocked, action, setting("tendy:t-1", false))),
      left(lifted(blocked, action, setting("tendy:t-2", false, ["tendy:t-1"]))),
      left(lifted(blocked, action, setting("person", true))),
      left(lifted(blocked, action, setting("tendy:t-3", false))),
    ]).toEqual([
      [],
      [],
      [],
      'only the person marks "the person: try the new page" done',
    ]);
  });

  test("an action whose doer has ended is marked done by the person or the Tendy that started its doer, never by its setter", () => {
    const blocked = book([set("Moss: rebase it", "tendy:t-3")], {});
    const action = blockOf("Moss: rebase it");
    expect(left(lifted(blocked, action, ended("tendy:t-3", false)))).toBe(
      '"Moss: rebase it" is for a Tendy that has ended, so only the person or Fern, which started it, marks it done',
    );
    expect(left(lifted(blocked, action, ended("tendy:t-1", false)))).toEqual(
      [],
    );
    expect(left(lifted(blocked, action, ended("person", true)))).toEqual([]);
  });

  test("a check is removed by the person only, even by the Tendy that set it", () => {
    const blocked = book([set("check: e2e", "tendy:t-1")], {});
    expect(
      left(lifted(blocked, blockOf("check: e2e"), setting("tendy:t-1", false))),
    ).toBe(
      '"check: e2e" lifts by itself when its check passes at the head; removing it by hand is the person\'s',
    );
    expect(
      left(lifted(blocked, blockOf("check: e2e"), setting("person", true))),
    ).toEqual([]);
  });

  test("the same hand setting its wait again renews it from then, keeping one reason; an older setting changes nothing", () => {
    const blocked = withReason(book([], {}), blockOf("GAR-12"), {
      kind: "hand",
      by: "tendy:t-1",
      at: 5,
    });
    const again = (at: number) =>
      withReason(blocked, blockOf("GAR-12"), {
        kind: "hand",
        by: "tendy:t-1",
        at,
      }).blocks[0]!.reasons;
    expect([again(9), again(3)]).toEqual([
      [{ kind: "hand", by: "tendy:t-1", at: 9 }],
      [{ kind: "hand", by: "tendy:t-1", at: 5 }],
    ]);
  });

  test("a block kept keeps its setter, one added counts open until a keep judges it, and a change unjudges the head", () => {
    const blocked = book([set("preview", "tendy:t-1")], {
      unmet: [],
      judgedAt: HEAD,
    });
    const moved = withReason(blocked, blockOf("testRecord"), {
      kind: "hand",
      by: "person",
      at: 1,
    });
    expect([
      moved.blocks.map((one) => one.reasons.map((reason) => reason.by)),
      moved.unmet,
      moved.judgedAt,
    ]).toEqual([[["tendy:t-1"], ["person"]], [{ kind: "testRecord" }], null]);
  });

  test("the same hand adding the same block again adds nothing, and another hand's reason stands beside it", () => {
    const blocked = book([set("#4", "tendy:t-1")], {
      unmet: [],
      judgedAt: HEAD,
    });
    const again = withReason(blocked, blockOf("#4"), {
      kind: "hand",
      by: "tendy:t-1",
      at: 9,
    });
    const person = withReason(again, blockOf("#4"), {
      kind: "hand",
      by: "person",
      at: 9,
    });
    expect([
      again,
      person.blocks.map((one) => one.reasons.map((reason) => reason.by)),
      person.judgedAt,
    ]).toEqual([blocked, [["tendy:t-1", "person"]], HEAD]);
  });

  test("a Tendy lifting its own reason leaves another's standing, saying who still holds it; the person's lift takes every reason", () => {
    const blocked = withReason(
      book([set("#4", "tendy:t-1")], {}),
      blockOf("#4"),
      { kind: "hand", by: "person", at: 9 },
    );
    const fern = lifted(blocked, blockOf("#4"), setting("tendy:t-1", false));
    if (fern.kind !== "blocked") throw new Error(fern.why);
    expect([
      fern.blocked.blocks.map((one) => one.reasons),
      left(lifted(fern.blocked, blockOf("#4"), setting("tendy:t-1", false))),
      left(lifted(blocked, blockOf("#4"), setting("person", true))),
    ]).toEqual([
      [[{ kind: "hand", by: "person", at: 9 }]],
      'only the person, whoever set it or the Tendy that started its setter removes "#4"; the person set it: keep it, or ask the person',
      [],
    ]);
  });

  test("a Tendy never lifts a train's reason with pr.unblock: lifting its own reason leaves the train's", () => {
    const train = { kind: "train" as const, by: "tendy:t-1", at: 2, steps: [] };
    const both = withReason(
      book([set("#4", "tendy:t-1")], {}),
      blockOf("#4"),
      train,
    );
    const fern = lifted(both, blockOf("#4"), setting("tendy:t-1", false));
    if (fern.kind !== "blocked") throw new Error(fern.why);
    expect(fern.blocked.blocks[0]?.reasons).toEqual([train]);
  });

  test("a proof is recorded only for a block the pull request has", () => {
    const proof = {
      kind: "preview" as const,
      head: HEAD,
      link: "https://github.com/o/r/pull/7#issuecomment-1",
      by: "tendy:t-1",
      at: 1,
    };
    expect(withProof(book([set("testRecord", "person")], {}), proof)).toEqual({
      kind: "refused",
      why: "does not wait for preview: add it with pr.block first",
    });
    expect(withProof(book([set("preview", "person")], {}), proof).kind).toBe(
      "blocked",
    );
  });
});

describe("judging what blocks it", () => {
  test("a pull request block ends once that pull request merged", () => {
    const blocked = book([set("#4", "person")], {});
    expect([
      judge(blocked, handFacts({}), new Set())[0]?.met,
      judge(blocked, handFacts({}), new Set([4]))[0]?.met,
    ]).toEqual([false, true]);
  });

  test("approvals count only at the head, never Tend's own nor the author's", () => {
    const blocked = book([set("approvals: 2", "person")], {});
    const met = (facts: ReturnType<typeof handFacts>) =>
      judge(blocked, facts, new Set())[0]?.met;
    const ana = reviewed("R1", person("ana"), "APPROVED", HEAD);
    expect(
      met(
        handFacts({
          reviews: [ana, reviewed("R2", person("kim"), "APPROVED", HEAD)],
        }),
      ),
    ).toBe(true);
    expect(
      met(
        handFacts({
          reviews: [ana, reviewed("R2", person("kim"), "APPROVED", OLD_HEAD)],
        }),
      ),
    ).toBe(false);
    expect(
      met(
        handFacts({
          reviews: [ana, reviewed("R2", person(TEND), "APPROVED", HEAD)],
        }),
      ),
    ).toBe(false);
    expect(
      met(
        handFacts({
          reviews: [ana, reviewed("R2", person("robin"), "APPROVED", HEAD)],
        }),
      ),
    ).toBe(false);
  });

  test("a review ends once that person approves or asks for changes after it was set, whichever head that is of, allowing a minute between the clocks, never on a comment, an earlier one, another's, a bot's of that name or one not submitted", () => {
    const blocked = {
      ...book([], {}),
      blocks: [
        setOf(blockOf("review: kim"), [
          {
            kind: "hand" as const,
            by: "person",
            at: Date.parse("2026-01-05T09:05:00Z"),
          },
        ]),
      ],
    };
    const met = (...reviews: readonly ReturnType<typeof reviewed>[]) =>
      judge(blocked, handFacts({ reviews }), new Set())[0]?.met;
    const kim = person("kim");
    expect([
      met(reviewed("R9", kim, "COMMENTED", HEAD)),
      met(reviewed("R9", person("Kim"), "CHANGES_REQUESTED", OLD_HEAD)),
      met(reviewed("R4", kim, "APPROVED", HEAD)),
      met(reviewed("R1", kim, "APPROVED", HEAD)),
      met(reviewed("R9", person("ana"), "APPROVED", HEAD)),
      met(reviewed("R9", bot("kim"), "APPROVED", HEAD)),
      met(reviewed("R9", kim, "PENDING", HEAD)),
      met(),
    ]).toEqual([false, true, true, false, false, false, false, false]);
  });

  test("a preview ends only at the head it was recorded at, a check once it passed, and a ticket or an action never by judging", () => {
    const proofs = [
      {
        kind: "preview" as const,
        head: OLD_HEAD,
        link: "l",
        by: "person",
        at: 1,
      },
    ];
    const blocked = book(
      [
        set("preview", "person"),
        set("check: e2e", "person"),
        set("GAR-12", "person"),
        set("person: launch first", "person"),
      ],
      { proofs },
    );
    expect(
      judge(blocked, handFacts({}), new Set()).map((one) => one.met),
    ).toEqual([false, false, false, false]);
    expect(
      judge(
        blocked,
        handFacts({ head: OLD_HEAD, passedChecks: ["e2e"] }),
        new Set(),
      ).map((one) => one.met),
    ).toEqual([true, true, false, false]);
  });
});

describe("what a keep owes (581a0e2bda, eeb329f39, PULL-10)", () => {
  const blocked = book([set("preview", "person")], {});
  const took = (...accepted: readonly Write[]): Done => ({
    accepted,
    answeredNo: [],
  });

  test("while anything blocks it it owes auto-merge off and a draft, approved or not, says what blocks it, and records them only once GitHub took them", () => {
    const owes = owed(
      blocked,
      judge(blocked, handFacts({}), new Set()),
      shown({ autoMerge: true, autoMergeMethod: "REBASE" }),
      OPEN,
    );
    const both = owes.next(blocked, took("autoMergeOff", "draft"));
    const refused = owes.next(blocked, NOTHING_DONE);
    expect([
      owes.writes,
      owes.waits,
      both?.drafted,
      both?.requeue,
      both?.requeueMethod,
      both?.judgedAt,
      refused?.drafted,
      refused?.requeue,
    ]).toEqual([
      ["autoMergeOff", "draft"],
      ["waits for preview"],
      true,
      true,
      "REBASE",
      HEAD,
      false,
      false,
    ]);
  });

  test("once nothing blocks it it owes the ready of the draft it made and auto-merge on again, and nothing is left owed once both went through", () => {
    const drafted = book([set("#4", "person")], {
      drafted: true,
      requeue: true,
      requeueMethod: "SQUASH",
    });
    const owes = owed(drafted, allMet(drafted), shown({ draft: true }), OPEN);
    expect([
      owes.writes,
      owes.waits,
      owes.next(drafted, took("ready", "autoMergeOn"))?.drafted,
      owes.next(drafted, took("ready", "autoMergeOn"))?.requeue,
      owes.next(drafted, NOTHING_DONE)?.drafted,
      owes.next(drafted, NOTHING_DONE)?.requeue,
    ]).toEqual([["ready", "autoMergeOn"], [], false, false, true, true]);
  });

  test("a draft it did not make stays a draft once nothing blocks it", () => {
    const ended = book([set("#4", "person")], {});
    expect(
      owed(ended, allMet(ended), shown({ draft: true }), OPEN).writes,
    ).toEqual([]);
  });

  test("its own gates keeping it a draft is said, the ready is still owed, and auto-merge stays off while it stays a draft", () => {
    const ended = book([set("#4", "person")], {
      drafted: true,
      requeue: true,
      requeueMethod: "SQUASH",
    });
    const owes = owed(ended, allMet(ended), shown({ draft: true }), {
      ...OPEN,
      draftBlocks: ["CI is still running at the head"],
    });
    expect([
      owes.writes,
      owes.waits,
      owes.next(ended, NOTHING_DONE)?.drafted,
      owes.next(ended, NOTHING_DONE)?.requeue,
    ]).toEqual([
      [],
      [
        "ready: its gates keep it a draft: CI is still running at the head",
        STILL_DRAFT_WORDS,
      ],
      true,
      true,
    ]);
  });

  test("a stack keeps auto-merge off once the pull request is ready", () => {
    const ended = book([set("#4", "person")], {
      requeue: true,
      requeueMethod: "SQUASH",
    });
    const owes = owed(ended, allMet(ended), shown({}), {
      ...OPEN,
      stacked: true,
    });
    expect([
      owes.writes,
      owes.waits,
      owes.next(ended, NOTHING_DONE)?.requeue,
    ]).toEqual([[], [STACKED_WORDS], true]);
  });

  test("waiting only for a person's review it stays open: out of the queue with auto-merge off, and a draft it made for something else is readied for that review, once auto-merge is off", () => {
    const sets = [set("review: kim", "person")];
    const unmet = (blocked: Blocked) =>
      judge(blocked, handFacts({}), new Set());
    const open = book(sets, {});
    const made = book(sets, {
      drafted: true,
      requeue: true,
      requeueMethod: "SQUASH",
    });
    const writes = (blocked: Blocked, one: Shown, stops: Stops) =>
      owed(blocked, unmet(blocked), one, stops).writes;
    const readied = owed(made, unmet(made), shown({ draft: true }), OPEN);
    expect([
      writes(open, shown({ queued: true, autoMerge: true }), OPEN),
      writes(made, shown({ draft: true, autoMerge: true }), OPEN),
      readied.writes,
      readied.next(made, took("ready"))?.drafted,
      readied.next(made, took("ready"))?.requeue,
      writes(made, shown({ draft: true }), { ...OPEN, draftBlocks: ["red"] }),
      writes(open, shown({ draft: true }), OPEN),
    ]).toEqual([
      ["dequeue", "autoMergeOff"],
      ["autoMergeOff"],
      ["ready"],
      false,
      true,
      [],
      [],
    ]);
  });

  test("waiting on work that lands first beside a person's review it stays ready for that review, held from merging, while that wait alone still makes it a draft (PULL-5)", () => {
    const review = set("review: kim", "person");
    const lands = [set("#4", "person"), set("GAR-12", "person")];
    const both = book([review, ...lands], {});
    const alone = book(lands, {});
    const made = book([review, ...lands], {
      drafted: true,
      requeue: true,
      requeueMethod: "SQUASH",
    });
    const writes = (blocked: Blocked, one: Shown) =>
      owed(blocked, judge(blocked, handFacts({}), new Set()), one, OPEN).writes;
    const judged = judge(both, handFacts({}), new Set());
    expect([
      writes(both, shown({ queued: true, autoMerge: true })),
      writes(both, shown({})),
      writes(made, shown({ draft: true })),
      writes(alone, shown({})),
      blockedRefusal(7, both, HEAD, names)?.includes("leave draft"),
      blocksView(both.blocks, names).map((one) => one.keepsDraft),
      movedNote(judged, "draft", HEAD, names),
    ]).toEqual([
      ["dequeue", "autoMergeOff"],
      [],
      ["ready"],
      ["draft"],
      false,
      [false, false, false],
      null,
    ]);
  });

  test("waiting for a person's review it does become a draft when GitHub will not turn its auto-merge off, since nothing else would hold it", () => {
    const stuck = book([set("review: kim", "person")], {
      answeredNo: [{ write: "autoMergeOff", head: HEAD, why: "no" }],
    });
    const unmet = judge(stuck, handFacts({}), new Set());
    expect([
      owed(stuck, unmet, shown({ autoMerge: true }), OPEN).writes,
      owed(stuck, unmet, shown({}), OPEN).writes,
    ]).toEqual([["draft"], []]);
  });

  test("waiting for a person's review it does become a draft when GitHub will not take it out of the merge queue, which could merge it before that review", () => {
    const stuck = book([set("review: kim", "person")], {
      answeredNo: [{ write: "dequeue", head: HEAD, why: "no" }],
    });
    const unmet = judge(stuck, handFacts({}), new Set());
    expect([
      owed(stuck, unmet, shown({ queued: true }), OPEN).writes,
      owed(stuck, unmet, shown({}), OPEN).writes,
    ]).toEqual([["draft"], []]);
  });

  test("a change request that stands once every wait has ended keeps auto-merge off, still owed, though the draft it made is readied", () => {
    const ended = book([set("#4", "person")], {
      drafted: true,
      requeue: true,
      requeueMethod: "SQUASH",
    });
    const owes = owed(ended, allMet(ended), shown({ draft: true }), {
      ...OPEN,
      changes: true,
    });
    expect([
      owes.writes,
      owes.waits,
      owes.next(ended, took("ready"))?.requeue,
    ]).toEqual([["ready"], [CHANGES_WORDS], true]);
  });

  test("an ADR it made a draft stays one while its auto-merge is on, since GitHub could merge it without the person", () => {
    const ended = book([set("#4", "person")], { drafted: true });
    const owes = owed(
      ended,
      allMet(ended),
      shown({ draft: true, autoMerge: true }),
      { ...OPEN, adr: true },
    );
    expect([owes.writes, owes.waits]).toEqual([
      [],
      [adrMergesWords("its auto-merge is still on")],
    ]);
  });

  test("an ADR it made a draft is readied, and its auto-merge stays off for the person", () => {
    const ended = book([set("#4", "person")], {
      drafted: true,
      requeue: true,
      requeueMethod: "SQUASH",
    });
    const owes = owed(ended, allMet(ended), shown({ draft: true }), {
      ...OPEN,
      adr: true,
    });
    expect([owes.writes, owes.waits]).toEqual([["ready"], [ADR_WORDS]]);
  });

  test("a queued pull request that is blocked is taken out of the merge queue before anything else, and kept to go back in once nothing blocks it", () => {
    const owes = owed(
      blocked,
      judge(blocked, handFacts({}), new Set()),
      shown({ queued: true }),
      OPEN,
    );
    const out = owes.next(blocked, took("dequeue", "draft"));
    expect([
      owes.writes,
      out?.requeue,
      out?.requeueMethod,
      owes.next(blocked, took("draft"))?.requeue,
    ]).toEqual([["dequeue", "draft"], true, "SQUASH", false]);
  });

  test("taken out of the queue with auto-merge on, the way auto-merge merged is the one kept", () => {
    const owes = owed(
      blocked,
      judge(blocked, handFacts({}), new Set()),
      shown({ queued: true, autoMerge: true, autoMergeMethod: "REBASE" }),
      OPEN,
    );
    expect([
      owes.writes,
      owes.next(blocked, took("dequeue", "autoMergeOff", "draft"))
        ?.requeueMethod,
    ]).toEqual([["dequeue", "autoMergeOff", "draft"], "REBASE"]);
  });

  test("a dequeue GitHub answered no at this head is not sent again at it", () => {
    const refused = book([set("preview", "person")], {
      answeredNo: [
        { write: "dequeue", head: HEAD, why: "GitHub answered HTTP 422" },
      ],
    });
    expect(
      owed(
        refused,
        judge(refused, handFacts({}), new Set()),
        shown({ queued: true }),
        OPEN,
      ).writes,
    ).toEqual(["draft"]);
  });

  test("auto-merge whose way was never kept is said and given up, not owed for ever", () => {
    const ended = book([set("#4", "person")], {
      requeue: true,
      requeueMethod: null,
    });
    const owes = owed(ended, allMet(ended), shown({}), OPEN);
    expect([owes.writes, owes.waits, owes.next(ended, NOTHING_DONE)]).toEqual([
      [],
      [UNKEPT_METHOD],
      expect.objectContaining({ requeue: false }),
    ]);
  });

  test("blocks removed with nothing left to undo leave nothing behind", () => {
    expect(
      owed(NOT_BLOCKED, [], shown({}), OPEN).next(NOT_BLOCKED, NOTHING_DONE),
    ).toBeNull();
  });

  test("a draft Tend made that the person readied is left as it is, while auto-merge shown on is turned off again whenever something is unmet, and goes back on by the method it was turned off with", () => {
    const waited = book([set("preview", "person")], {
      drafted: true,
      requeue: true,
      requeueMethod: "SQUASH",
    });
    const once = owed(
      waited,
      judge(waited, handFacts({}), new Set()),
      shown({ autoMerge: true, autoMergeMethod: "MERGE" }),
      OPEN,
    );
    expect([
      once.writes,
      once.next(waited, { accepted: ["autoMergeOff"], answeredNo: [] })
        ?.requeueMethod,
    ]).toEqual([["autoMergeOff"], "MERGE"]);
  });

  test("after a dequeue went through and auto-merge off failed, the next keep sends auto-merge off again, and keeps the method GitHub showed", () => {
    const waited = book([set("preview", "person")], {
      drafted: true,
      requeue: false,
    });
    const first = owed(
      waited,
      judge(waited, handFacts({}), new Set()),
      shown({ queued: true, autoMerge: true, autoMergeMethod: "REBASE" }),
      OPEN,
    );
    const afterFirst = first.next(waited, {
      accepted: ["dequeue"],
      answeredNo: [],
    });
    if (afterFirst === null) throw new Error("the keep forgot the block");
    const second = owed(
      afterFirst,
      judge(afterFirst, handFacts({}), new Set()),
      shown({ draft: true, autoMerge: true, autoMergeMethod: "REBASE" }),
      OPEN,
    );
    expect([
      first.writes,
      afterFirst.requeue,
      second.writes,
      second.next(afterFirst, { accepted: ["autoMergeOff"], answeredNo: [] })
        ?.requeueMethod,
    ]).toEqual([["dequeue", "autoMergeOff"], true, ["autoMergeOff"], "REBASE"]);
  });

  test("a write GitHub answered no to is not owed again at that head, is said, and is owed again once the head moves", () => {
    const no = {
      write: "draft" as const,
      head: HEAD,
      why: "GitHub answered no",
    };
    const refused = book([set("preview", "person")], { answeredNo: [no] });
    const atHead = owed(
      refused,
      judge(refused, handFacts({}), new Set()),
      shown({}),
      OPEN,
    );
    const moved = owed(
      refused,
      judge(refused, handFacts({ head: OLD_HEAD }), new Set()),
      { ...shown({}), head: OLD_HEAD },
      OPEN,
    );
    expect([
      atHead.writes,
      atHead.waits.includes(answeredWords(no)),
      moved.writes,
    ]).toEqual([[], true, ["draft"]]);
  });

  test("auto-merge on that GitHub answered no to gives the requeue up instead of owing it for ever", () => {
    const ended = book([set("#4", "person")], {
      requeue: true,
      requeueMethod: "SQUASH",
    });
    const owes = owed(ended, allMet(ended), shown({}), OPEN);
    const kept = owes.next(ended, {
      accepted: [],
      answeredNo: [
        {
          write: "autoMergeOn",
          head: HEAD,
          why: "Pull request is in clean status",
        },
      ],
    });
    expect([owes.writes, kept?.requeue, kept?.requeueMethod]).toEqual([
      ["autoMergeOn"],
      false,
      null,
    ]);
  });

  test("what a keep took is applied to the record as it is now: blocks the person removed meanwhile are not brought back, and the draft it made is still Tend's", () => {
    const owes = owed(
      blocked,
      judge(blocked, handFacts({}), new Set()),
      shown({}),
      OPEN,
    );
    const kept = owes.next(NOT_BLOCKED, took("draft"));
    expect([kept?.blocks, kept?.drafted]).toEqual([[], true]);
  });
});

describe("the refusal a merge, close, ready or auto-merge press meets (53bec6d78)", () => {
  test("names what blocks it, and counts an at-head block open at a head no keep has judged", () => {
    const met = book([set("preview", "person"), set("#4", "person")], {
      unmet: [],
      judgedAt: OLD_HEAD,
    });
    expect(blockedRefusal(7, met, OLD_HEAD, names)).toBeNull();
    expect(blockedRefusal(7, met, HEAD, names)).toStartWith(
      "#7 waits for preview: it does not merge, close, leave draft or turn auto-merge on, for anyone, the person included",
    );
    expect(blockedRefusal(7, null, HEAD, names)).toBeNull();
  });

  test("pr.view's list says each open block, who set it, when and what ends it", () => {
    expect(blocksView([set("GAR-12", "tendy:t-1")], names)).toEqual([
      {
        by: "GAR-12",
        setBy: "Fern",
        reasons: ["Fern set it"],
        at: "2026-01-04T09:00:00.000Z",
        ends: "GAR-12 closes: done, canceled, a duplicate or gone",
        byThePerson: false,
        keepsDraft: true,
      },
    ]);
  });
});

describe("the comments Tend posts (06264d13f4)", () => {
  const blocked = book(
    [
      set("person: launch on tuesday, see https://example.test", "tendy:t-1"),
      set("#4", "person"),
    ],
    {},
  );
  const judged = judge(blocked, handFacts({}), new Set());

  test("a draft names each block, who set it and when, and what ends it", () => {
    expect(movedNote(judged, "draft", HEAD, names)?.words).toBe(
      [
        "🌱 Tendy here. I moved this pull request to draft: it is blocked, and a draft is what keeps GitHub from merging it.",
        "- an action for the person, set by Fern at 2026-01-04T09:00:00.000Z",
        "- #4, set by the person at 2026-01-04T09:00:00.000Z",
        "It goes back to ready once the person marks the action done and #4 merges.",
      ].join("\n"),
    );
  });

  test("auto-merge changes post nothing, and neither does a draft nothing blocks", () => {
    expect([
      movedNote(judged, "autoMergeOff", HEAD, names),
      movedNote(judged, "autoMergeOn", HEAD, names),
      movedNote([], "draft", HEAD, names),
    ]).toEqual([null, null, null]);
  });

  test("never carry an action's words, a mention or a link a caller supplied", () => {
    const mentioning: Names = (hand) =>
      hand === "tendy:t-1" ? "@ana https://example.test" : names(hand);
    const words = [
      movedNote(judged, "draft", HEAD, mentioning)?.words,
      changedNote("tendy:t-1", 1, [], blocked, [], mentioning)?.words,
    ].join("\n");
    expect(words).not.toContain("tuesday");
    expect(words).not.toContain("@ana");
    expect(words).not.toContain("https://");
    expect(inert("@ana https://x")).toBe("@\u200bana https:\u200b//x");
  });

  test("a change says what changed and what blocks the pull request now", () => {
    const now = book([set("#4", "person"), set("preview", "tendy:t-2")], {
      unmet: [{ kind: "preview" }],
    });
    expect(
      changedNote("tendy:t-2", 1, [set("#4", "person")], now, [], names)?.words,
    ).toBe(
      "🌱 Tendy here. Moss changed what blocks this pull request: added a preview round at this head. It waits for a preview round at this head.",
    );
    expect(
      changedNote("person", 1, [set("#4", "person")], book([], {}), [], names)
        ?.words,
    ).toBe(
      "🌱 Tendy here. The person changed what blocks this pull request: removed #4. Nothing blocks it now.",
    );
    expect(
      changedNote(
        "person",
        1,
        [set("#4", "person")],
        book([set("#4", "person")], {}),
        [],
        names,
      ),
    ).toBeNull();
  });

  test("a block its setter's starter removed says it was removed for the setter", () => {
    expect(
      changedNote(
        "tendy:t-1",
        1,
        [set("preview", "tendy:t-2")],
        book([], {}),
        ["tendy:t-2"],
        names,
      )?.words,
    ).toBe(
      "🌱 Tendy here. Fern changed what blocks this pull request: removed a preview round at this head for Moss. Nothing blocks it now.",
    );
  });
});

describe("a wait several hands hold is worded for all of them", () => {
  const NINE = Date.parse("2026-01-04T09:00:00Z");
  const TEN = Date.parse("2026-01-04T10:00:00Z");
  const heldBy = (
    written: string,
    ...hands: readonly (readonly [string, number])[]
  ): SetBlock => {
    const [first, ...more] = hands.map(([by, at]) => ({
      kind: "hand" as const,
      by,
      at,
    }));
    if (first === undefined) throw new Error("no hand");
    return setOf(blockOf(written), [first, ...more]);
  };

  test("a draft names every hand that holds a wait, whichever came first", () => {
    const noteOf = (held: SetBlock): string =>
      movedNote(
        judge(book([held], {}), handFacts({}), new Set()),
        "draft",
        HEAD,
        names,
      )?.words.split("\n")[1] ?? "";
    expect([
      noteOf(heldBy("#4", ["tendy:t-1", NINE], ["person", TEN])),
      noteOf(heldBy("#4", ["person", NINE], ["tendy:t-1", TEN])),
    ]).toEqual([
      "- #4, set by Fern at 2026-01-04T09:00:00.000Z and the person at 2026-01-04T10:00:00.000Z",
      "- #4, set by the person at 2026-01-04T09:00:00.000Z and Fern at 2026-01-04T10:00:00.000Z",
    ]);
  });

  test("a wait the starter removed says whom it was removed for, whichever reason came first", () => {
    const removed = (held: SetBlock): string | undefined =>
      changedNote("tendy:t-1", 1, [held], book([], {}), ["tendy:t-2"], names)
        ?.words;
    const words =
      "🌱 Tendy here. Fern changed what blocks this pull request: removed a preview round at this head for Moss. Nothing blocks it now.";
    expect([
      removed(heldBy("preview", ["tendy:t-2", NINE], ["tendy:t-1", TEN])),
      removed(heldBy("preview", ["tendy:t-1", NINE], ["tendy:t-2", TEN])),
    ]).toEqual([words, words]);
  });

  test("pr.view says a wait stands since its earliest reason, whatever order the reasons were kept in", () => {
    const held = setOf(blockOf("#4"), [
      { kind: "hand", by: "tendy:t-1", at: TEN },
      { kind: "train", by: "tendy:t-2", at: NINE, steps: [] },
    ]);
    expect(blocksView([held], names)[0]?.at).toBe("2026-01-04T09:00:00.000Z");
  });
});
