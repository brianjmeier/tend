import { describe, expect, test } from "bun:test";

import type { PrFacts } from "../github/facts";
import {
  handFacts,
  HEAD,
  OLD_HEAD,
  person,
  reviewed,
} from "../github/fixtures";
import {
  agreed,
  agreementHolds,
  decodeAgreement,
  holdsOf,
  NO_AGREEMENT,
  ourReview,
  owesProof,
  pressStands,
  saidYes,
  shownAt,
  termsId,
  type Agreement,
  type Judging,
  type Older,
  type OurReview,
  type Terms,
} from "./agreement";
import { DEFAULT_RULINGS } from "./rulings";

const NOW = Date.parse("2026-01-05T10:00:00Z");

const DEMO = { kind: "shown", what: "a demo" } as const;

const TERMS: Terms = {
  proof: [DEMO, { kind: "check", check: "test" }],
  needsYou: [],
  safe: [],
  by: "tendy:t-1",
  at: NOW,
};

const MIGRATION = {
  covers: "hazard:adds a migration",
  what: "adds a migration",
  look: "the lock it takes",
};

const GREEN: Partial<PrFacts> = {
  draft: true,
  ci: "green",
  passedChecks: ["test"],
  mergeable: "MERGEABLE",
  reviews: [],
};

const APPROVED: Partial<PrFacts> = {
  ...GREEN,
  draft: false,
  reviews: [reviewed("R1", person("kim"), "APPROVED", HEAD)],
};

const shown = (agreement: Agreement, head: string): Agreement =>
  shownAt(agreement, {
    what: "a demo",
    head,
    evidence: "https://github.com/o/r/pull/1#issuecomment-1",
    by: "tendy:t-1",
    at: NOW,
  });

const review = (
  kind: OurReview["kind"],
  head: string,
): Omit<OurReview, "terms"> => ({
  kind,
  head,
  round: 1,
  by: "t-2",
  garden: "t-head",
});

const asked = (agreement: Agreement, head: string): Agreement =>
  ourReview(agreement, review("asked", head));

const accepted = (agreement: Agreement, head: string): Agreement =>
  ourReview(asked(agreement, head), review("accepted", head));

const NAMED = agreed(NO_AGREEMENT, TERMS);

const PROVED = accepted(shown(NAMED, HEAD), HEAD);

const judging = (
  agreement: Agreement,
  facts: Partial<PrFacts>,
  over: Partial<Judging> = {},
): Judging => ({
  agreement,
  facts: handFacts(facts),
  rulings: DEFAULT_RULINGS,
  now: NOW,
  turn: [],
  needs: [],
  cleared: [],
  older: [],
  unread: null,
  ...over,
});

const PREVIEW: Older = {
  by: "a preview round",
  reasons: [{ kind: "hand", by: "person", at: NOW }],
  at: NOW,
  ends: "it is shown at the head",
  waits: { kind: "lift", hold: owesProof("a preview round") },
};

const leavesDraft = (one: Judging): boolean =>
  holdsOf(one).every((hold) => hold.holds !== "draft");

const merges = (one: Judging): boolean => holdsOf(one).length === 0;

const first = (one: Judging): readonly [string, string] | null => {
  const [hold] = holdsOf(one);
  return hold === undefined ? null : [hold.who, hold.line];
};

describe("who has a change, and what it waits for", () => {
  test.each([
    [
      "in review with no proof named, its tender names it",
      judging(asked(NO_AGREEMENT, OLD_HEAD), GREEN),
      ["tender", "names the proof"],
    ],
    [
      "a proof shown only at an older head is owed again",
      judging(accepted(shown(NAMED, OLD_HEAD), OLD_HEAD), GREEN),
      ["tender", "owes its proof: a demo"],
    ],
    [
      "a proof kept as a block before agreements is still owed",
      judging(NO_AGREEMENT, GREEN, { older: [PREVIEW] }),
      ["tender", "owes its proof: a preview round"],
    ],
    [
      "terms of its own, proved and accepted, end no proof kept as a block",
      judging(PROVED, APPROVED, { older: [PREVIEW] }),
      ["tender", "owes its proof: a preview round"],
    ],
    [
      "a proof is owed where our Reviewer never took the change, too",
      judging(NAMED, GREEN),
      ["tender", "owes its proof: a demo"],
    ],
    [
      "proved and asked, our Reviewer has it",
      judging(asked(shown(NAMED, HEAD), HEAD), GREEN),
      ["ourReviewer", "round 1"],
    ],
    [
      "our Reviewer asked for changes, so its tender has it",
      judging(
        ourReview(asked(shown(NAMED, HEAD), HEAD), review("changes", HEAD)),
        GREEN,
      ),
      ["tender", "changes asked, round 1"],
    ],
    [
      "accepted while its checks run",
      judging(PROVED, { ...GREEN, ci: "running", passedChecks: [] }),
      ["ci", "CI running"],
    ],
    [
      "accepted while its checks fail",
      judging(PROVED, { ...GREEN, ci: "red", passedChecks: [] }),
      ["tender", "CI failing"],
    ],
    [
      "a check agreed as proof that never ran is not passed by a green CI",
      judging(PROVED, { ...GREEN, passedChecks: ["lint"] }),
      ["ci", "test to pass"],
    ],
    [
      "accepted and green, waiting its turn",
      judging(PROVED, GREEN, { turn: ["#41"] }),
      ["turn", "after #41"],
    ],
    [
      "ready, with no approval on GitHub",
      judging(PROVED, { ...GREEN, draft: false }),
      ["reviewer", "approval on GitHub"],
    ],
    [
      "ready, asked of a person",
      judging(PROVED, {
        ...GREEN,
        draft: false,
        requestedReviewers: ["kim"],
      }),
      ["reviewer", "kim to approve"],
    ],
    [
      "approved, with the person's yes open",
      judging(PROVED, APPROVED, {
        needs: [MIGRATION],
      }),
      ["person", "your yes: adds a migration"],
    ],
    [
      "queued to merge",
      judging(PROVED, { ...APPROVED, queuePosition: 2 }),
      ["queue", "2nd in queue"],
    ],
  ] as const)("%s", (_name, one, expected) => {
    expect(first(one)).toEqual([...expected]);
  });

  test("with nobody asked, the review bot has it until it reads the head, and then people on GitHub do", () => {
    const rulings = { ...DEFAULT_RULINGS, reviewBot: "lint-bot" };
    const at = (facts: Partial<PrFacts>) =>
      first(judging(PROVED, { ...GREEN, draft: false, ...facts }, { rulings }));
    expect([
      at({}),
      at({ requestedReviewers: ["kim"] }),
      at({ reviews: [reviewed("R1", person("lint-bot"), "COMMENTED", HEAD)] }),
    ]).toEqual([
      ["bot", "reads it"],
      ["reviewer", "kim to approve"],
      ["reviewer", "approval on GitHub"],
    ]);
  });

  test("changes asked on GitHub name who asked", () => {
    expect(
      first(
        judging(PROVED, {
          ...GREEN,
          draft: false,
          reviews: [reviewed("R1", person("kim"), "CHANGES_REQUESTED", HEAD)],
        }),
      ),
    ).toEqual(["reviewer", "changes asked by kim"]);
  });

  test("proved, accepted, green and approved, nothing holds it", () => {
    expect(holdsOf(judging(PROVED, APPROVED))).toEqual([]);
  });
});

test("a proof that both the terms and an older hold wait for is owed once", () => {
  const terms: Terms = {
    ...TERMS,
    proof: [{ kind: "shown", what: PREVIEW.by }],
  };
  expect(
    holdsOf(
      judging(agreed(NO_AGREEMENT, terms), APPROVED, { older: [PREVIEW] }),
    ).map((one) => one.line),
  ).toEqual(["owes its proof: a preview round"]);
});

describe("what holds the draft and what holds the merge", () => {
  test("the person's yes holds the merge and never the draft", () => {
    const one = judging(PROVED, APPROVED, {
      needs: [MIGRATION],
    });
    expect([leavesDraft(one), merges(one)]).toEqual([true, false]);
  });

  test("the yes holds a draft only while GitHub's approvals and checks are in: with either missing it leaves draft", () => {
    const drafted = { ...APPROVED, draft: true };
    const holds = (facts: Partial<PrFacts>): boolean =>
      !agreementHolds(
        judging(PROVED, { ...drafted, ...facts }, { needs: [MIGRATION] }),
      ).some((one) => one.holds === "draft" && one.who === "person");
    expect([
      holds({}),
      holds({ reviews: [] }),
      holds({ decision: "REVIEW_REQUIRED" }),
      holds({ ci: "running" }),
      holds({ draft: false }),
    ]).toEqual([false, true, true, true, true]);
  });

  test("a missing proof, our Reviewer, red checks and its turn each hold the draft", () => {
    expect(
      [
        judging(asked(NAMED, HEAD), GREEN),
        judging(asked(shown(NAMED, HEAD), HEAD), GREEN),
        judging(PROVED, { ...GREEN, ci: "red" }),
        judging(PROVED, GREEN, { turn: ["#41"] }),
      ].map(leavesDraft),
    ).toEqual([false, false, false, false]);
  });

  test("it lands without the person once its agreed proof is in", () => {
    const one = judging(PROVED, APPROVED);
    expect([leavesDraft(one), merges(one)]).toEqual([true, true]);
  });

  test("a change our Reviewer never took lands on GitHub's word alone", () => {
    const one = judging(NO_AGREEMENT, APPROVED);
    expect([leavesDraft(one), merges(one)]).toEqual([true, true]);
  });
});

describe("the person's yes", () => {
  const SECOND = {
    covers: "hazard:drops a table",
    what: "drops a table",
    look: "what still reads it",
  };

  test("a yes to what was asked lets it merge, and holds again for something new", () => {
    const said = saidYes(PROVED, [MIGRATION.covers], NOW);
    expect([
      merges(judging(said, APPROVED, { needs: [MIGRATION] })),
      first(judging(said, APPROVED, { needs: [MIGRATION, SECOND] })),
    ]).toEqual([true, ["person", "your yes: drops a table"]]);
  });

  test("not yet gives the change back to its tender at that head, and asks again at the next", () => {
    const said = { ...PROVED, notYet: { head: HEAD, at: NOW } };
    const next = accepted(shown(said, OLD_HEAD), OLD_HEAD);
    expect([
      first(judging(said, APPROVED, { needs: [MIGRATION] })),
      first(
        judging(
          next,
          {
            ...APPROVED,
            head: OLD_HEAD,
            reviews: [reviewed("R1", person("kim"), "APPROVED", OLD_HEAD)],
          },
          { needs: [MIGRATION] },
        ),
      ),
    ]).toEqual([
      ["tender", "you said not yet: adds a migration"],
      ["person", "your yes: adds a migration"],
    ]);
  });
});

describe("a press is one arming on GitHub", () => {
  // Everything that can happen to a change's arming, by whoever does it, in Tend or on GitHub.
  const STEPS = [
    "person arms",
    "another arms",
    "arming joins the queue",
    "arming ends",
    "push",
    "person says yes on the card",
  ] as const;

  type World = {
    readonly kept: Agreement;
    readonly log: PrFacts["arms"]["log"];
    readonly armed: "no" | "auto-merge" | "queued";
    readonly head: string;
    /** What must hold, told from the steps alone. */
    readonly personsArming: boolean;
    readonly pressedHead: string | null;
    readonly cardYes: boolean;
  };

  const START: World = {
    kept: asked(shown(NAMED, HEAD), HEAD),
    log: [],
    armed: "no",
    head: HEAD,
    personsArming: false,
    pressedHead: null,
    cardYes: false,
  };

  const logged = (world: World, ends: boolean): World["log"] => [
    ...world.log,
    { id: `E${world.log.length + 1}`, ends },
  ];

  const armedNow = (world: World): World =>
    world.armed === "no"
      ? { ...world, armed: "auto-merge", log: logged(world, false) }
      : world;

  const after = (world: World, step: (typeof STEPS)[number]): World => {
    if (step === "person arms")
      return armedNow({
        ...world,
        kept: {
          ...world.kept,
          pressed: {
            head: world.head,
            after: world.log.at(-1)?.id ?? null,
            covers: [MIGRATION.covers],
          },
        },
        personsArming: true,
        pressedHead: world.head,
      });
    if (step === "another arms") return armedNow(world);
    if (step === "arming joins the queue")
      return world.armed === "auto-merge"
        ? { ...world, armed: "queued", log: logged(world, false) }
        : world;
    if (step === "arming ends")
      return world.armed === "no"
        ? world
        : {
            ...world,
            armed: "no",
            log: logged(world, true),
            personsArming: false,
          };
    if (step === "push")
      return { ...world, head: world.head === HEAD ? OLD_HEAD : HEAD };
    return {
      ...world,
      kept: saidYes(world.kept, [MIGRATION.covers], NOW),
      cardYes: true,
    };
  };

  const heldBy = (world: World): readonly string[] =>
    holdsOf(
      judging(
        world.kept,
        {
          ...APPROVED,
          head: world.head,
          autoMerge: world.armed === "auto-merge",
          queuePosition: world.armed === "queued" ? 1 : null,
          arms: { log: world.log, whole: true },
        },
        { needs: [MIGRATION] },
      ),
    ).map((one) => one.who);

  const LONGEST = 5;

  test("in every order of five things that can happen, our Reviewer is passed only by the person's own arming at that head, and the yes is theirs only by that arming or the card", () => {
    const wrong: string[] = [];
    const walk = (world: World, steps: readonly string[]): void => {
      const held = heldBy(world);
      const passes = world.personsArming && world.pressedHead === world.head;
      if (
        held.includes("ourReviewer") === passes ||
        held.includes("person") === (world.personsArming || world.cardYes)
      )
        wrong.push(steps.join(", "));
      if (steps.length < LONGEST)
        for (const step of STEPS) walk(after(world, step), [...steps, step]);
    };
    walk(START, []);
    expect(wrong.slice(0, 5)).toEqual([]);
  });

  test("an arming GitHub no longer shows is over, though its log does not say so yet", () => {
    const { kept, log } = after(START, "person arms");
    const at = (autoMerge: boolean) =>
      pressStands(kept, handFacts({ autoMerge, arms: { log, whole: true } }));
    expect([at(true), at(false)]).toEqual([true, false]);
  });

  test("a log that does not reach back to the press leaves it standing for nothing", () => {
    const pressed = after(START, "person arms");
    const cut = { log: [{ id: "E60", ends: false }], whole: false };
    expect(
      pressStands(pressed.kept, handFacts({ autoMerge: true, arms: cut })),
    ).toBe(false);
  });
});

describe("an acceptance is of terms at a head", () => {
  test("changing the terms ends it at the same head", () => {
    const loosened = agreed(PROVED, {
      ...TERMS,
      proof: [{ kind: "check", check: "test" }],
    });
    expect(first(judging(loosened, GREEN))).toEqual(["ourReviewer", "round 1"]);
  });

  test("naming the same terms again, by another hand, keeps it", () => {
    const again = agreed(PROVED, { ...TERMS, by: "tendy:t-9", at: NOW + 1 });
    expect(leavesDraft(judging(again, GREEN))).toBe(true);
  });

  test("terms changed while our Reviewer read are not what it accepted", () => {
    const changed = agreed(asked(shown(NAMED, HEAD), HEAD), {
      ...TERMS,
      proof: [DEMO],
    });
    const late = ourReview(changed, review("accepted", HEAD));
    expect(leavesDraft(judging(late, GREEN))).toBe(false);
  });

  test("a push ends it", () => {
    expect(leavesDraft(judging(PROVED, { ...GREEN, head: OLD_HEAD }))).toBe(
      false,
    );
  });

  test("one given before terms were kept stands for its own head", () => {
    const before = accepted(NO_AGREEMENT, HEAD);
    expect([
      leavesDraft(judging(before, GREEN)),
      leavesDraft(judging(before, { ...GREEN, head: OLD_HEAD })),
    ]).toEqual([true, false]);
  });
});

describe("what is kept reads back", () => {
  test("an agreement survives the store", () => {
    const kept = JSON.parse(JSON.stringify(PROVED));
    expect(decodeAgreement("agreed:o/r:x", kept)).toEqual({
      kind: "kept",
      agreement: PROVED,
    });
  });

  test("nothing kept is no agreement, and what does not read is refused", () => {
    expect([
      decodeAgreement("agreed:o/r:x", null),
      decodeAgreement("agreed:o/r:x", { terms: 4 }).kind,
    ]).toEqual([{ kind: "kept", agreement: NO_AGREEMENT }, "refused"]);
  });

  test("the terms' id leaves out who named them and when", () => {
    expect(termsId({ ...TERMS, by: "x", at: 1 })).toBe(termsId(TERMS));
  });
});
