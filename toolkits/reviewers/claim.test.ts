import { describe, expect, test } from "bun:test";

import { TOOL_DEADLINE_MS } from "tend";
import type { Garden } from "tend/testing";

import { RegionId } from "../../packages/protocol/src/index";
import {
  drive,
  ok,
  startOf,
  status,
  TEND,
  listsOpen,
  listed,
} from "../github/fixtures";
import { GROUPS } from "./board";
import { ADR_WHY, LOOK_MS, waitsWords } from "./index";
import {
  leave,
  reviewsIn,
  COMMENTS,
  deskRows,
  headOf,
  idOf,
  KIM,
  LINK,
  LOOKED,
  opened,
  planted,
  plantedOn,
  refusal,
  reviewerOn,
  REVIEWS,
  reviewsSent,
  shownAt,
  shownAtWith,
  shownWith,
} from "./fixtures";

const HELD = RegionId.spelled("held");

const ours = (g: Garden) => ({
  reviews: startOf([
    {
      id: "R-ours",
      author: { __typename: "User", login: TEND },
      authorAssociation: "MEMBER",
      state: "APPROVED",
      body: "Fine.",
      commit: { oid: headOf(g, 7, 1) },
    },
  ]),
});

const posting = (g: Garden): void => {
  shownAt(g, 1, "OPEN");
  shownAt(g, 1, "OPEN");
  g.world.http.respond(
    "POST",
    REVIEWS,
    ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }),
  );
};

const onTheDesk = async () => {
  const planting = plantedOn(true, "reviewers.desk");
  await planting.lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
  const reviewer = planting.starts()[0]?.tendy;
  if (reviewer === undefined) throw new Error("no Reviewer started");
  return { ...planting, as: planting.g.tendOf(reviewer) };
};

const keptButUnwritten = async () => {
  const on = await onTheDesk();
  posting(on.g);
  on.g.breakOnce({ keep: "reviewers" }, 1);
  const first = await leave(on.g, on.as, 1, "approve", "Fine.");
  return { ...on, first };
};

const rowsOf = async (g: Garden, lead: Parameters<typeof deskRows>[1]) =>
  (await deskRows(g, lead)).map((row) => [row.group, row.word]);

describe("a post's claim and the hold it posts", () => {
  test("with two gardens on one repository, Approve it on each Reviewer's board posts that Reviewer's own words, never the other's", async () => {
    const planting = planted(true);
    const { g } = planting;
    const other = g.wear("lead");
    reviewsIn(g, idOf(other), "lead");
    for (const toolkit of ["pr", "github"])
      expect(g.carry(idOf(other), "lead", toolkit).kind).toBe("done");
    listsOpen(g.world.http, [
      { ...(listed(7, 1) as object), headRefOid: headOf(g, 7, 1) },
    ]);
    for (const _ of [1, 2, 3]) planting.detailed(opened(7, 1, KIM));
    await g.advance(LOOK_MS);
    await g.acted();
    const reviewers = planting.starts().map((one) => one.tendy);
    const words = [
      "Ann's words: the totals match.",
      "Bo's words: the rounding is right.",
    ];
    for (const [at, reviewer] of reviewers.entries()) {
      const as = g.tendOf(reviewer);
      await as.call("review-approval.hold", {
        reasons: ["critical code"],
        weakSpots: [],
      });
      shownAt(g, 1, "OPEN");
      shownAt(g, 1, "OPEN");
      g.world.http.respond(
        "POST",
        COMMENTS,
        ok({ id: 90 + at, html_url: `${LINK}#issuecomment-${90 + at}` }),
      );
      await leave(g, as, 1, "approve", words[at]!);
    }
    const pressed = [];
    for (const reviewer of [...reviewers].reverse()) {
      posting(g);
      await g.advance(LOOKED);
      pressed.push(
        (
          await g.pressOn(reviewer as never, {
            region: HELD,
            at: 0,
            label: "Approve it",
            tool: "reviewers.approve",
            input: { pullRequest: LINK, head: headOf(g, 7, 1) },
          })
        ).kind,
      );
    }
    expect([
      reviewers.length,
      pressed,
      reviewsSent(g).map(([, , body]) => body),
    ]).toEqual([2, ["done", "done"], [words[1], words[0]]] as never);
  });

  test("a linked machine that never answers keeps no review from being posted on a pull request with a dismissed review: it lands inside the tool's deadline", async () => {
    const { g, as } = await reviewerOn();
    g.link("devbox", { kind: "hangs" });
    const dismissed = {
      reviews: startOf([
        {
          id: "R-ana",
          author: { __typename: "User", login: "ana" },
          authorAssociation: "MEMBER",
          state: "DISMISSED",
          body: "Please revise",
          commit: { oid: headOf(g, 7, 0) },
        },
      ]),
      timelineItems: startOf([
        {
          actor: { __typename: "User", login: TEND },
          previousReviewState: "CHANGES_REQUESTED",
          review: { id: "R-ana" },
        },
      ]),
    };
    shownAtWith(g, 1, dismissed);
    shownAtWith(g, 1, dismissed);
    shownAtWith(g, 1, dismissed);
    g.world.http.respond(
      "POST",
      REVIEWS,
      ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }),
    );
    const { answer } = await drive(
      g,
      leave(g, as, 1, "approve", "Fine."),
      1_000,
      TOOL_DEADLINE_MS,
    );
    expect([answer.kind, reviewsSent(g).length]).toEqual(["done", 1]);
  });

  test("GitHub refusing the Reviewer's own post gives its claim back, and its next post goes through", async () => {
    const { g, as } = await reviewerOn();
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond(
      "POST",
      REVIEWS,
      status(422, [], '{"message": "Validation Failed"}'),
    );
    const first = await leave(g, as, 1, "approve", "Fine.");
    posting(g);
    const second = await leave(g, as, 1, "approve", "Fine.");
    expect([first.kind, second.kind, reviewsSent(g).length]).toEqual([
      "refused",
      "done",
      2,
    ] as never);
  });

  test("a look that finds our review on GitHub at a claimed head writes it as posted, so the board says it waits on the author", async () => {
    const { g, head: lead, look, first } = await keptButUnwritten();
    await look([shownWith(opened(7, 1, KIM), ours(g))]);
    expect([first.kind, await rowsOf(g, lead)]).toEqual([
      "refused",
      [[GROUPS.posted, "Approved by its Reviewer."]],
    ] as never);
  });

  test("a post that finds our review on GitHub at its claimed head writes it as posted too", async () => {
    const { g, as, head: lead } = await keptButUnwritten();
    shownAtWith(g, 1, ours(g));
    shownAtWith(g, 1, ours(g));
    const retried = await leave(g, as, 1, "approve", "Fine.");
    expect([
      retried.kind,
      await rowsOf(g, lead),
      reviewsSent(g).length,
    ]).toEqual([
      "refused",
      [[GROUPS.posted, "Approved by its Reviewer."]],
      1,
    ] as never);
  });

  test("a pull request labelled adr after its Reviewer started is refused its post in words, and posts once the label is gone", async () => {
    const { g, as } = await reviewerOn();
    shownAtWith(g, 1, { labels: { nodes: [{ name: "adr" }] } });
    const labelled = await leave(g, as, 1, "approve", "Fine.");
    posting(g);
    const unlabelled = await leave(g, as, 1, "approve", "Fine.");
    expect([refusal(labelled), unlabelled.kind, reviewsSent(g).length]).toEqual(
      [`invalid: ${waitsWords(ADR_WHY)}`, "done", 1] as never,
    );
  });
});
