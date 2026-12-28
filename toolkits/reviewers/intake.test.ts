import { describe, expect, test } from "bun:test";

import type { PrFacts } from "../github/facts";
import {
  bot,
  handFacts,
  HEAD,
  OLD_HEAD,
  person,
  reviewed,
} from "../github/fixtures";
import { decodeWith } from "tend";

import {
  asksOf,
  compactFacts,
  facts,
  intakeOf as intakeWith,
  roundAt,
  type Facts,
  type Intake,
} from "./intake";

const intakeOf = (one: Facts, taken: readonly string[]): Intake =>
  intakeWith(one, taken, null);

const OWNER = "maple-owner";

const OLIVE = person("olive");

const asked = (changes: Partial<PrFacts>): PrFacts =>
  handFacts({
    tend: OWNER,
    author: OLIVE,
    reviews: [],
    requestedReviewers: [OWNER],
    ...changes,
  });

const unasked = (changes: Partial<PrFacts>): PrFacts =>
  asked({ requestedReviewers: [], ...changes });

const REVIEW: Intake = { kind: "review", round: 0, asks: [] };

const reask = (id: string, body: string) => ({
  id,
  by: OLIVE,
  association: "MEMBER" as const,
  body,
  at: "2026-01-04T09:00:00Z",
  edited: null,
});

describe("which pull requests a review is wanted on", () => {
  test("the owner asked to review it starts one", () => {
    expect(intakeOf(asked({}), [])).toEqual(REVIEW);
  });

  test("the owner asked again under another case of their login starts one", () => {
    expect(
      intakeOf(asked({ requestedReviewers: [OWNER.toUpperCase()] }), []),
    ).toEqual(REVIEW);
  });

  test("the author asking the owner again in a comment starts one, and that comment is taken once", () => {
    const facts = unasked({
      comments: [
        reask("C1", `@${OWNER} could you review again?`),
        reask("C2", "@maple-owner thanks"),
        reask("C3", "another round please"),
      ],
    });
    expect([intakeOf(facts, []), intakeOf(facts, ["C1"])]).toEqual([
      { kind: "review", round: 0, asks: ["C1"] },
      { kind: "out" },
    ]);
  });

  test("another person asking in the author's words is not the author's ask", () => {
    expect(
      intakeOf(
        unasked({
          comments: [
            {
              ...reask("C1", `@${OWNER} re-review please`),
              by: person("basil"),
            },
          ],
        }),
        [],
      ).kind,
    ).toBe("out");
  });

  test("asked again at a head the owner already reviewed starts one more round there", () => {
    expect(
      intakeOf(
        asked({
          reviews: [reviewed("R1", person(OWNER), "CHANGES_REQUESTED", HEAD)],
        }),
        [],
      ),
    ).toEqual({ kind: "review", round: 1, asks: [] });
  });

  test("a bot under the owner's login is not the owner: its review is no round, and asking it is not asking the owner", () => {
    const under = bot(OWNER);
    expect([
      intakeOf(
        asked({ reviews: [reviewed("R1", under, "CHANGES_REQUESTED", HEAD)] }),
        [],
      ),
      intakeOf(unasked({ requestedReviewers: [`${OWNER}[bot]`] }), []).kind,
    ]).toEqual([REVIEW, "out"]);
  });

  test("GitHub still wanting an approval starts one, but not at a head the owner already reviewed", () => {
    expect([
      intakeOf(unasked({ decision: "REVIEW_REQUIRED" }), []),
      intakeOf(
        unasked({
          decision: "REVIEW_REQUIRED",
          reviews: [reviewed("R1", person(OWNER), "APPROVED", HEAD)],
        }),
        [],
      ).kind,
    ]).toEqual([REVIEW, "out"]);
  });

  test("the owner's change request at an older head still standing starts one", () => {
    expect(
      intakeOf(
        unasked({
          reviews: [
            reviewed("R1", person(OWNER), "CHANGES_REQUESTED", OLD_HEAD),
            reviewed("R2", person(OWNER), "COMMENTED", OLD_HEAD),
          ],
        }),
        [],
      ),
    ).toEqual(REVIEW);
  });

  test("the owner's change request dismissed, or followed by the owner's approval, starts none", () => {
    const dismissed = unasked({
      reviews: [reviewed("R1", person(OWNER), "DISMISSED", OLD_HEAD)],
    });
    const approved = unasked({
      reviews: [
        reviewed("R1", person(OWNER), "CHANGES_REQUESTED", OLD_HEAD),
        reviewed("R2", person(OWNER), "APPROVED", OLD_HEAD),
      ],
    });
    expect([intakeOf(dismissed, []).kind, intakeOf(approved, []).kind]).toEqual(
      ["out", "out"],
    );
  });

  test("asked of someone else only, and approved, starts none", () => {
    expect(
      intakeOf(
        unasked({
          requestedReviewers: ["basil"],
          decision: "APPROVED",
          reviews: [reviewed("R1", person("basil"), "APPROVED", HEAD)],
        }),
        [],
      ).kind,
    ).toBe("out");
  });

  test("a draft, the owner's own, a bot's, and one merged or closed start none though asked", () => {
    const shown = [
      asked({ draft: true }),
      asked({ author: person(OWNER) }),
      asked({ author: bot("tidy-bot[bot]") }),
      asked({ author: person("tidy-bot[bot]") }),
      asked({ state: "merged" }),
      asked({ state: "closed" }),
      asked({ tend: null }),
    ];
    expect(shown.map((one) => intakeOf(one, []).kind)).toEqual([
      "out",
      "out",
      "out",
      "out",
      "out",
      "out",
      "out",
    ]);
  });
});

describe("what code answers instead of a Reviewer", () => {
  test("conflicts with its base are answered, naming the base", () => {
    expect(
      intakeOf(asked({ mergeable: "CONFLICTING", baseRef: "main" }), []),
    ).toEqual({ kind: "conflicts", base: "main" });
  });

  test("GitHub not yet knowing whether it merges answers nothing and starts none", () => {
    expect(intakeOf(asked({ mergeable: "UNKNOWN" }), [])).toEqual({
      kind: "unknown",
    });
  });

  test("failing checks are answered, naming them", () => {
    expect(
      intakeOf(asked({ ci: "red", failedChecks: ["lint", "unit"] }), []),
    ).toEqual({ kind: "failing", checks: ["lint", "unit"] });
  });

  test("checks still running start one", () => {
    expect(intakeOf(asked({ ci: "running", passedChecks: [] }), [])).toEqual(
      REVIEW,
    );
  });

  test("a pull request no review is wanted on is not answered for its conflicts or checks", () => {
    expect([
      intakeOf(unasked({ mergeable: "CONFLICTING" }), []).kind,
      intakeOf(unasked({ ci: "red", failedChecks: ["unit"] }), []).kind,
    ]).toEqual(["out", "out"]);
  });
});

describe("a label that leaves a pull request to the person", () => {
  const labelled = (
    changes: Partial<PrFacts>,
    taken: readonly string[] = [],
  ): Intake => intakeWith(unasked(changes), taken, "adr");

  const changes = (head: string) =>
    reviewed("R1", person(OWNER), "CHANGES_REQUESTED", head);

  test("waits on them when they are asked, or their change request stands at an older head", () => {
    expect([
      labelled({ requestedReviewers: [OWNER] }),
      labelled({ reviews: [changes(OLD_HEAD)] }),
      labelled({ requestedReviewers: [OWNER], reviews: [changes(HEAD)] }),
    ]).toEqual([
      { kind: "labelled", label: "adr", holds: false, verdicts: 0 },
      { kind: "labelled", label: "adr", holds: true, verdicts: 0 },
      { kind: "labelled", label: "adr", holds: true, verdicts: 1 },
    ]);
  });

  test("does not wait on them when neither holds, whatever GitHub, its conflicts or its checks say", () => {
    expect(
      [
        labelled({ decision: "REVIEW_REQUIRED" }),
        labelled({ reviews: [changes(HEAD)] }),
        labelled({ mergeable: "CONFLICTING" }),
        labelled({ ci: "red" }),
        labelled({ draft: true, requestedReviewers: [OWNER] }),
      ].map((one) => one.kind),
    ).toEqual(["out", "out", "out", "out", "out"]);
  });

  test("the author asking again in a comment waits on them until they review after it, though a round took that ask", () => {
    const comments = [reask("C1", `@${OWNER} please review again`)];
    const before = {
      ...changes(HEAD),
      submittedAt: "2026-01-04T08:00:00Z",
    };
    const after = { ...before, submittedAt: "2026-01-04T10:00:00Z" };
    expect([
      labelled({ comments, reviews: [before] }).kind,
      labelled({ comments, reviews: [after] }).kind,
      labelled({ comments, reviews: [before] }, ["C1"]).kind,
    ]).toEqual(["labelled", "out", "labelled"]);
  });
});

test("facts the last version kept, with no times on reviews and comments, still read", () => {
  const { reviews, comments, ...rest } = asked({
    reviews: [reviewed("R1", person(OWNER), "APPROVED", HEAD)],
    comments: [reask("C1", "Thanks")],
  });
  const read = decodeWith(facts, {
    ...rest,
    reviews: reviews.map(({ submittedAt: _at, ...one }) => one),
    comments: comments.map(({ at: _at, ...one }) => one),
  } as never);
  expect(read).toMatchObject({
    kind: "decoded",
    value: { reviews: [{ submittedAt: null }], comments: [{ at: null }] },
  });
});

describe("compacting pull request facts for the board snapshot", () => {
  test("drops non-reask comments, shrinks matching re-ask bodies, and trims unrelated reviews, reviewers and checks without changing intake or round counts", () => {
    const bigLog = "x".repeat(20_000);
    const full: Facts = unasked({
      requestedReviewers: ["basil", OWNER.toUpperCase(), "team/core"],
      ci: "green",
      failedChecks: ["stale-check"],
      reviews: [
        reviewed("R-other", person("basil"), "APPROVED", HEAD),
        reviewed("R-bot", bot("tidy-bot[bot]"), "COMMENTED", HEAD),
        reviewed("R-pending", person(OWNER), "PENDING", HEAD),
        reviewed("R-old-comment", person(OWNER), "COMMENTED", OLD_HEAD),
        {
          ...reviewed(
            "R-old-changes",
            person(OWNER),
            "CHANGES_REQUESTED",
            OLD_HEAD,
          ),
          submittedAt: "2026-01-04T08:00:00Z",
        },
        {
          ...reviewed("R-head-comment", person(OWNER), "COMMENTED", HEAD),
          submittedAt: "2026-01-04T09:30:00Z",
        },
      ],
      comments: [
        {
          ...reask("C-bot", `Build report:\n${bigLog}`),
          by: bot("ci-bot[bot]"),
          at: "2026-01-04T07:00:00Z",
        },
        {
          ...reask("C-other", `@${OWNER} review again please\n${bigLog}`),
          by: person("basil"),
          at: "2026-01-04T07:30:00Z",
        },
        {
          ...reask("C-chatter", `Updated screenshots:\n${bigLog}`),
          at: "2026-01-04T08:30:00Z",
        },
        {
          ...reask(
            "C-ask",
            `${bigLog}\n@${OWNER.toUpperCase()} could you review again?`,
          ),
          at: "2026-01-04T09:00:00Z",
        },
      ],
    });

    const trimmed = compactFacts(full);
    const decoded = decodeWith(facts, trimmed as never);
    expect(decoded.kind).toBe("decoded");
    expect(JSON.stringify(trimmed).length).toBeLessThan(1_500);
    expect(trimmed.failedChecks).toEqual([]);
    expect(trimmed.requestedReviewers).toEqual([OWNER]);
    expect(trimmed.reviews.map((one) => [one.state, one.head])).toEqual([
      ["CHANGES_REQUESTED", OLD_HEAD],
      ["COMMENTED", HEAD],
    ]);
    expect(trimmed.comments).toHaveLength(1);
    expect(trimmed.comments[0]!.id).toBe("C-ask");
    expect(trimmed.comments[0]!.at).toBe("2026-01-04T09:00:00Z");
    expect(trimmed.comments[0]!.body.length).toBeLessThan(64);

    for (const taken of [[], ["C-ask"]] as const) {
      for (const leaves of [null, "adr"] as const) {
        expect(intakeWith(trimmed, taken, leaves)).toEqual(
          intakeWith(full, taken, leaves),
        );
      }
      expect(asksOf(trimmed, OWNER, taken)).toEqual(asksOf(full, OWNER, taken));
    }
    expect(roundAt(trimmed)).toBe(roundAt(full));
  });

  test("preserves failed checks when CI is red and clears comments, reviews and reviewers when tend is null", () => {
    const red = compactFacts(
      asked({ ci: "red", failedChecks: ["lint", "unit"] }),
    );
    expect(red.failedChecks).toEqual(["lint", "unit"]);

    const unsigned = compactFacts(
      asked({
        tend: null,
        requestedReviewers: [OWNER],
        reviews: [reviewed("R1", person(OWNER), "APPROVED", HEAD)],
        comments: [reask("C1", `@${OWNER} review again`)],
      }),
    );
    expect([
      unsigned.requestedReviewers,
      unsigned.reviews,
      unsigned.comments,
    ]).toEqual([[], [], []]);
  });
});
