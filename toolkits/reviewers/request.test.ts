import { describe, expect, test } from "bun:test";

import { RegionId } from "../../packages/protocol/src/index";
import { drive, ends, startOf, submittedReview } from "../github/fixtures";
import { STEPS } from "./progress";
import reviewers, {
  AUTO_REVIEW,
  TAKE_MS,
  WATCH,
  STOPPED,
  headMovedWords,
} from "./index";
import {
  filesAt,
  post,
  headOf,
  idOf,
  KIM,
  LOOKED,
  leave,
  lettersTo,
  LINK,
  opened,
  plantedOn,
  plantedWith,
  settingsFor,
  refusal,
  REPOSITORY,
  REVIEWS,
  reviewsSent,
  reviewsIn,
  roundLetter,
  shownAt,
  shownWith,
} from "./fixtures";

const DISPATCH_READS = 2;

const requested = async (
  planting: ReturnType<typeof plantedOn>,
  version: number,
) => {
  const { g, head, detailed } = planting;
  detailed(opened(7, version, KIM));
  await g.advance(LOOKED);
  const pressed = await g.pressOn(idOf(head), {
    region: RegionId.spelled("manual"),
    at: 0,
    label: "Review PR",
    tool: "reviewers.request",
    input: { pr: "#7" },
  });
  for (let read = 0; read < DISPATCH_READS; read++)
    detailed(opened(7, version, KIM));
  await g.advance(TAKE_MS);
  await g.acted();
  return pressed;
};

const posting = (planting: ReturnType<typeof plantedOn>): void => {
  shownAt(planting.g, 1, "OPEN");
  shownAt(planting.g, 1, "OPEN");
  planting.g.world.http.respond(
    "POST",
    REVIEWS,
    submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
  );
};

describe("the person asks for a review from the garden's form", () => {
  test("with Auto Review off, a pull request asked for by number gets its Reviewer at the next take", async () => {
    const planting = plantedOn(false, "reviewers.desk");
    const pressed = await requested(planting, 1);
    expect([refusal(pressed), planting.starts().length]).toEqual([
      "done",
      1,
    ] as never);
  });

  const switched = async () => {
    let automatic = "";
    const planting = plantedWith(
      false,
      "reviewers.desk",
      settingsFor((garden, id, value) => {
        const here = id === AUTO_REVIEW && garden === automatic ? "o/r" : value;
        return { here, now: here };
      }),
    );
    const { g, starts } = planting;
    expect((await requested(planting, 1)).kind).toBe("done");
    const reviewer = starts()[0]!.tendy;
    const other = g.wear("lead");
    automatic = idOf(other);
    reviewsIn(g, idOf(other), "lead");
    for (const toolkit of ["pr", "github"])
      expect(g.carry(idOf(other), "lead", toolkit).kind).toBe("done");
    g.chooseIn(idOf(other), AUTO_REVIEW, "o/r");
    return { planting, reviewer, other };
  };

  test.each([false, true])(
    "a new automatic owner cannot duplicate an outstanding manual round (restart: %s)",
    async (restart) => {
      const { planting, reviewer, other } = await switched();
      const { g, starts, lookStarting } = planting;
      if (restart) g.restart();
      const pull = opened(7, 1, KIM);
      await lookStarting([pull], [pull]);
      expect(starts().map((one) => one.tendy)).toEqual([reviewer]);
      const again = await g.pressOn(idOf(other), {
        region: RegionId.spelled("manual"),
        at: 0,
        label: "Review PR",
        tool: "reviewers.request",
        input: { pr: "#7" },
      });
      expect(refusal(again)).toContain("already");
      const next = opened(7, 2, KIM);
      await lookStarting([next], [next]);
      expect(starts()).toHaveLength(2);
      expect(
        g.roster.roster().entries.find((row) => row.id === starts()[1]!.tendy)
          ?.parent,
      ).toBe(idOf(other));
      posting(planting);
      expect(
        (await leave(g, g.tendOf(reviewer), 1, "approve", "Tests passed."))
          .kind,
      ).toBe("refused");
      expect(reviewsSent(g)).toEqual([]);
    },
  );

  test.each([false, true])(
    "a returning owner cannot move its Reviewer onto a round held elsewhere (restart: %s)",
    async (restart) => {
      const { planting, reviewer, other } = await switched();
      const { g, starts, lookStarting } = planting;
      const next = opened(7, 2, KIM);
      await lookStarting([next], [next]);
      const second = starts()[1]!.tendy;
      if (restart) g.restart();
      g.chooseIn(idOf(other), WATCH, false);
      const submit = () =>
        leave(
          g,
          g.tendOf(reviewer),
          1,
          "approve",
          "Checked the original commit.",
        );
      shownAt(g, 2, "OPEN");
      shownAt(g, 2, "OPEN");
      const blocked = await submit();
      expect(g.standsAt(reviewer)).toBe(headOf(g, 7, 1));
      expect(g.standsAt(second)).toBe(headOf(g, 7, 2));
      expect(refusal(blocked)).toContain("already");
      expect(lettersTo(g, reviewer)).toEqual([]);
      await g.leave(second, { kind: "tendy", tendy: idOf(other) });
      shownAt(g, 2, "OPEN");
      expect(refusal(await submit())).toBe(
        `invalid: ${headMovedWords(headOf(g, 7, 2))}`,
      );
      expect(g.standsAt(reviewer)).toBe(headOf(g, 7, 2));
      expect(lettersTo(g, reviewer)).toEqual([roundLetter(g, 2, 2)]);
      shownAt(g, 2, "OPEN");
      const denied = await leave(
        g,
        g.tendOf(reviewer),
        2,
        "approve",
        "Checked the new commit.",
      );
      expect(refusal(denied)).toBe(`invalid: ${STOPPED}`);
      expect(reviewsSent(g)).toEqual([]);
      expect(starts()).toHaveLength(2);
    },
  );

  test("a second garden cannot queue a duplicate manual request for the same checkout", async () => {
    const planting = plantedOn(false, "reviewers.desk");
    const { g } = planting;
    const other = g.wear("lead");
    reviewsIn(g, idOf(other), "lead");
    const folder = "/work/r";
    g.clone(folder);
    expect((await other.chooseRepository("own", folder)).kind).toBe("done");
    g.world.processes.scriptArgs(
      "git",
      ["-C", folder, "remote"],
      ends(0, "git@github.com:O/R.git"),
    );
    await g.advance(LOOKED);
    const duplicate = await g.pressOn(idOf(other), {
      region: RegionId.spelled("manual"),
      at: 0,
      label: "Review PR",
      tool: "reviewers.request",
      input: { pr: "#7" },
    });
    expect(refusal(duplicate)).toContain("handles reviews for");
    expect((await requested(planting, 1)).kind).toBe("done");
    expect(planting.starts()).toHaveLength(1);
  });

  test("asking again once the pull request moved hands the living Reviewer the new head as its next round, and starts no other", async () => {
    const planting = plantedOn(false, "reviewers.desk");
    await requested(planting, 1);
    const reviewer = planting.starts()[0]!.tendy;
    posting(planting);
    expect(
      (
        await leave(
          planting.g,
          planting.g.tendOf(reviewer),
          1,
          "approve",
          "Fine.",
        )
      ).kind,
    ).toBe("done");
    const again = await requested(planting, 2);
    expect([
      refusal(again),
      planting.starts().map((one) => one.tendy),
      lettersTo(planting.g, reviewer),
    ]).toEqual(["done", [reviewer], [roundLetter(planting.g, 2, 2)]] as never);
  });

  test("a request whose repository git is slow to name when its review would start is not told that the repository moved", async () => {
    const { g, head, detailed, starts } = plantedOn(false, "reviewers.desk");
    const args = ["-C", "/source", "remote", "get-url", "origin"];
    g.choose("repository", "/source");
    g.world.processes.scriptArgs("git", args, ends(0, REPOSITORY));
    detailed(opened(7, 1, KIM));
    await g.advance(LOOKED);
    const pressed = await g.pressOn(idOf(head), {
      region: RegionId.spelled("manual"),
      at: 0,
      label: "Review PR",
      tool: "reviewers.request",
      input: { pr: "#7" },
    });
    expect(refusal(pressed)).toBe("done");
    g.world.processes.scriptOnce("git", args, { kind: "runs" });
    await drive(g, g.advance(TAKE_MS), 500, 19_500);
    await g.advance(LOOKED);
    const shown = g.reading(idOf(head), "reviewers.manual", {});
    expect(JSON.stringify(shown)).toContain("Turn on watching for this garden");
    expect(starts()).toEqual([]);
  });

  test("only the person's own press asks for one", async () => {
    const planting = plantedOn(false, "reviewers.desk");
    const asked = await planting.head.call("reviewers.request", { pr: "#7" });
    expect(refusal(asked)).toStartWith("denied:");
  });

  test("a manual request compacts the newly added PR and any uncompacted pull already saved on the board", async () => {
    const planting = plantedOn(false, "reviewers.desk");
    const { g, head, detailed } = planting;
    const garden = idOf(head);
    const big = "w".repeat(25_000);
    const legacy = {
      repository: "o/r",
      pulls: [
        {
          number: 99,
          url: "https://github.com/o/r/pull/99",
          title: "PR 99",
          head: headOf(g, 99, 1),
          headRef: "pr-99",
          fork: false,
          state: "open",
          author: { login: "kim", bot: false },
          tend: "maple",
          draft: false,
          labels: [],
          baseRef: "main",
          mergeable: "MERGEABLE",
          decision: "REVIEW_REQUIRED",
          ci: "green",
          failedChecks: [],
          requestedReviewers: ["basil"],
          reviews: [
            {
              by: { login: "basil", bot: false },
              state: "COMMENTED",
              head: headOf(g, 99, 1),
              submittedAt: null,
            },
          ],
          comments: [
            {
              id: "C-legacy",
              by: { login: "ci-bot[bot]", bot: true },
              body: big,
              at: null,
            },
          ],
        },
      ],
    };
    let seeded = false;
    let storedBoard: unknown = null;
    g.swap({
      kind: "toolkit",
      toolkit: {
        ...reviewers,
        listens: reviewers.listens.map((one) =>
          String(one.id) === "take"
            ? {
                ...one,
                then: async (tend, seen) => {
                  if (!seeded) {
                    seeded = true;
                    await tend.store.put(`${garden}/board`, legacy);
                  }
                  const result = await one.then(tend, seen);
                  storedBoard = await tend.store.get(`${garden}/board`);
                  return result;
                },
              }
            : one,
        ),
      },
    });
    const noisy = shownWith(opened(7, 1, KIM), {
      comments: startOf([
        {
          id: "C-ci",
          author: { __typename: "Bot", login: "ci-bot[bot]" },
          authorAssociation: "NONE",
          body: big,
          createdAt: "2026-01-04T08:00:00Z",
          lastEditedAt: null,
        },
      ]),
    });
    await g.advance(LOOKED);
    detailed(noisy);
    const pressed = await g.pressOn(garden, {
      region: RegionId.spelled("manual"),
      at: 0,
      label: "Review PR",
      tool: "reviewers.request",
      input: { pr: "#7" },
    });
    expect(refusal(pressed)).toBe("done");
    detailed(noisy);
    detailed(noisy);
    await g.advance(TAKE_MS);
    await g.acted();
    await g.advance(LOOKED);
    expect(storedBoard).not.toBeNull();
    expect(JSON.stringify(storedBoard).length).toBeLessThan(2_000);
    expect(
      (storedBoard as { pulls: readonly { number: number }[] }).pulls.map(
        (one) => one.number,
      ),
    ).toEqual([7, 99]);
  });
});

describe("a Reviewer that reported its checks finishes them before it posts", () => {
  test("a post with checks still open is refused and nothing reaches GitHub; once each is reported, it posts", async () => {
    const planting = plantedOn(false, "reviewers.desk");
    await requested(planting, 1);
    const as = planting.g.tendOf(planting.starts()[0]!.tendy);
    const head = headOf(planting.g, 7, 1);
    const report = (step: string) =>
      as.call("review-approval.progress", {
        head,
        step,
        state: "done",
        line: `Read ${step.toLowerCase()} in src/kettle.ts`,
      });
    expect((await report(STEPS[0])).kind).toBe("done");
    posting(planting);
    filesAt(planting.g);
    const early = await post(planting.g, as, 1, "approve", "Fine.");
    const earlySent = reviewsSent(planting.g).length;
    for (const step of STEPS.slice(1, -1))
      expect((await report(step)).kind).toBe("done");
    posting(planting);
    filesAt(planting.g);
    const finished = await post(planting.g, as, 1, "approve", "Fine.");
    expect([
      refusal(early).startsWith(
        "invalid: Use review-approval.progress to finish these checks before posting.",
      ),
      earlySent,
      refusal(finished),
      reviewsSent(planting.g).map(([event]) => event),
    ]).toEqual([true, 0, "done", ["APPROVE"]] as never);
  });
});
