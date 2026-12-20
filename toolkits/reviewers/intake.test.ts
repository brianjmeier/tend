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
import { intakeOf, type Intake } from "./intake";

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

  test("a draft, the owner's own, a bot's, one labelled adr, and one merged or closed start none though asked", () => {
    const shown = [
      asked({ draft: true }),
      asked({ author: person(OWNER) }),
      asked({ author: bot("tidy-bot[bot]") }),
      asked({ author: person("tidy-bot[bot]") }),
      asked({ labels: ["ADR"] }),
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
