import { describe, expect, test } from "bun:test";

import { RegionId } from "../../packages/protocol/src/index";
import { drive, ends, submittedReview } from "../github/fixtures";
import { STEPS } from "./progress";
import { TAKE_MS } from "./index";
import {
  headOf,
  idOf,
  KIM,
  LOOKED,
  leave,
  lettersTo,
  LINK,
  opened,
  plantedOn,
  refusal,
  REPOSITORY,
  REVIEWS,
  reviewsSent,
  roundLetter,
  shownAt,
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
    g.world.processes.scriptOnce("git", args, ends(0, REPOSITORY));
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
    const early = await leave(planting.g, as, 1, "approve", "Fine.");
    const earlySent = reviewsSent(planting.g).length;
    for (const step of STEPS.slice(1, -1))
      expect((await report(step)).kind).toBe("done");
    posting(planting);
    const finished = await leave(planting.g, as, 1, "approve", "Fine.");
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
