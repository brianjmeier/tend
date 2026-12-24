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
  decodeAgreement,
  holdsOf,
  NO_AGREEMENT,
  ourReview,
  pressedAt,
  saidNotYet,
  saidYes,
  shownAt,
  termsId,
  unpressed,
  type Agreement,
  type Judging,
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
  carried: [],
  unread: null,
  ...over,
});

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
      judging(NO_AGREEMENT, GREEN, { carried: ["a preview round"] }),
      ["tender", "owes its proof: a preview round"],
    ],
    [
      "terms of its own replace a proof kept as a block",
      judging(asked(shown(NAMED, HEAD), HEAD), GREEN, {
        carried: ["a preview round"],
      }),
      ["ourReviewer", "round 1"],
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

describe("what holds the draft and what holds the merge", () => {
  test("the person's yes holds the merge and never the draft", () => {
    const one = judging(PROVED, APPROVED, {
      needs: [MIGRATION],
    });
    expect([leavesDraft(one), merges(one)]).toEqual([true, false]);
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

describe("a press that lands a change", () => {
  const OPEN = asked(shown(NAMED, HEAD), HEAD);
  const pressed = pressedAt(OPEN, [MIGRATION.covers], HEAD, NOW);
  const holds = (kept: Agreement, facts: Partial<PrFacts>) =>
    holdsOf(
      judging(kept, { ...APPROVED, ...facts }, { needs: [MIGRATION] }),
    ).map((one) => one.who);

  test("passes our Reviewer and the yes at its head, while GitHub holds it", () => {
    expect([
      holds(pressed, { autoMerge: true }),
      holds(pressed, {}),
      holds(pressed, { autoMerge: true, head: OLD_HEAD }).includes(
        "ourReviewer",
      ),
    ]).toEqual([[], ["ourReviewer"], true]);
  });

  test("taken back, or answered with not yet, leaves nothing of itself, and a yes given before it stands", () => {
    const before = saidYes(OPEN, ["choice:a look"], NOW);
    const both = pressedAt(before, [MIGRATION.covers], HEAD, NOW);
    expect([unpressed(both), saidNotYet(both, HEAD, NOW)]).toEqual([
      before,
      { ...before, notYet: { head: HEAD, at: NOW } },
    ]);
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
