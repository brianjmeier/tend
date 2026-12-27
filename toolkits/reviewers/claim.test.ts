import { describe, expect, test } from "bun:test";

import { TOOL_DEADLINE_MS } from "tend";
import type { Garden } from "tend/testing";

import { RegionId } from "../../packages/protocol/src/index";
import {
  submittedReview,
  answer,
  drive,
  flush,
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
  SIGNED_IN,
  shownWith,
} from "./fixtures";

const HELD = RegionId.spelled("held");

const unconfirmed =
  "Review submission unconfirmed. Open the Reviewer to resolve it after checking GitHub.";

const submittedBody = (g: Garden): string => {
  const request = g.world.http
    .sent()
    .find((one) => one.method === "POST" && one.url === REVIEWS);
  if (!request?.body) throw Error("Missing original review submission");
  const sent = JSON.parse(new TextDecoder().decode(request.body));
  expect(sent.event).toBe("APPROVE");
  expect(typeof sent.body).toBe("string");
  return sent.body;
};

const observed = (g: Garden, state = "APPROVED", body = submittedBody(g)) => ({
  reviews: startOf([
    {
      id: "R-ours",
      author: { __typename: "User", login: TEND },
      authorAssociation: "MEMBER",
      state,
      body,
      commit: { oid: headOf(g, 7, 1) },
    },
  ]),
});

const posting = (g: Garden, version = 1): void => {
  shownAt(g, version, "OPEN");
  shownAt(g, version, "OPEN");
  g.world.http.respond(
    "POST",
    REVIEWS,
    submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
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
      submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
    );
    const work = leave(g, as, 1, "approve", "Fine.");
    const { answer, waited } = await drive(
      g,
      work,
      1_000,
      TOOL_DEADLINE_MS,
      async () => {
        await flush();
        // Advance until dispatch. Once the scripted POST has answered,
        // only local work remains, including a native digest that cannot
        // run on the fake clock. Wait for it without inventing a delay.
        if (reviewsSent(g).length > 0) await work;
      },
    );
    expect(waited).toBeLessThan(TOOL_DEADLINE_MS);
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
    expect(await g.keys("memory")).toEqual([]);
    posting(g);
    const second = await leave(g, as, 1, "approve", "Fine.");
    expect([first.kind, second.kind, reviewsSent(g).length]).toEqual([
      "refused",
      "done",
      2,
    ] as never);
    expect(await g.keys("memory")).toContain("garden " + idOf(as));
  });

  test("a failed read inside pr.review allows another attempt at the same head when no review was submitted", async () => {
    const { g, as } = await reviewerOn();
    shownAt(g, 1, "OPEN");
    answer(g.world.http, status(503, [], "{}"));
    const first = await leave(g, as, 1, "approve", "Fine.");
    expect(first.kind).toBe("refused");
    expect(reviewsSent(g)).toHaveLength(0);
    expect(await g.keys("memory")).toEqual([]);
    posting(g);
    const retried = await leave(g, as, 1, "approve", "Fine.");
    expect(retried.kind).toBe("done");
    expect(reviewsSent(g)).toEqual([["APPROVE", headOf(g, 7, 1), "Fine."]]);
    expect(await g.keys("memory")).toContain("garden " + idOf(as));
  });

  test("a submission left unconfirmed at the old head allows review of a new head", async () => {
    const { g, as, lookStarting } = await reviewerOn();
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond("POST", REVIEWS, status(503, [], "{}"));
    const first = await leave(g, as, 1, "approve", "First.");
    expect(refusal(first)).toStartWith("unreachable:");
    expect(await g.keys("memory")).toEqual([]);
    await lookStarting([opened(7, 2, KIM)], [opened(7, 2, KIM)]);
    posting(g, 2);
    const next = await leave(g, as, 2, "approve", "Second.");
    expect(next.kind).toBe("done");
    expect(reviewsSent(g)).toEqual([
      ["APPROVE", headOf(g, 7, 1), "First."],
      ["APPROVE", headOf(g, 7, 2), "Second."],
    ]);
    expect(await g.keys("memory")).toContain("garden " + idOf(as));
  });

  for (const code of [408, 499, 500, 503])
    test(`HTTP ${code} and an empty review list cannot authorize repeating a possibly accepted post`, async () => {
      const { g, as } = await reviewerOn();
      shownAt(g, 1, "OPEN");
      shownAt(g, 1, "OPEN");
      g.world.http.respond("POST", REVIEWS, status(code, [], "{}"));
      const first = await leave(g, as, 1, "approve", "Fine.");
      expect(refusal(first)).toStartWith("unreachable:");
      expect(reviewsSent(g)).toHaveLength(1);
      // Supply a successful response for an unintended second submission.
      posting(g);
      const retried = await leave(g, as, 1, "approve", "Fine.");
      expect([
        retried.kind,
        reviewsSent(g).length,
        await g.keys("memory"),
      ]).toEqual(["refused", 1, []]);
    });

  for (const mismatch of ["body", "verdict"] as const)
    test(`a review under the shared login with a different ${mismatch} cannot settle the posting claim`, async () => {
      const { g, as, head: lead, look, first } = await keptButUnwritten();
      expect(first.kind).toBe("refused");
      const other =
        mismatch === "body"
          ? observed(g, "APPROVED", "An unrelated approval.")
          : observed(g, "CHANGES_REQUESTED");
      await look([shownWith(opened(7, 1, KIM), other)]);
      shownAtWith(g, 1, other);
      shownAtWith(g, 1, other);
      const retried = await leave(g, as, 1, "approve", "Fine.");
      expect({
        board: await rowsOf(g, lead),
        reply: retried.kind,
        posts: reviewsSent(g).length,
        memories: await g.keys("memory"),
      }).toEqual({
        board: [[GROUPS.reading, unconfirmed]],
        reply: "refused",
        posts: 1,
        memories: [],
      });
    });

  test("an exact echo seen by the Lookout cannot identify the writer under a shared login", async () => {
    const { g, head: lead, look, first } = await keptButUnwritten();
    await look([shownWith(opened(7, 1, KIM), observed(g))]);
    expect(first.kind).toBe("refused");
    expect(await rowsOf(g, lead)).toEqual([[GROUPS.reading, unconfirmed]]);
    expect(reviewsSent(g)).toHaveLength(1);
    expect(await g.keys("memory")).toEqual([]);
  });

  test("an exact echo on retry prevents a second post without crediting this Reviewer", async () => {
    const { g, as, head: lead } = await keptButUnwritten();
    const echo = observed(g);
    shownAtWith(g, 1, echo);
    shownAtWith(g, 1, echo);
    const retried = await leave(g, as, 1, "approve", "Fine.");
    expect(retried.kind).toBe("refused");
    expect(await rowsOf(g, lead)).toEqual([[GROUPS.reading, unconfirmed]]);
    expect(reviewsSent(g)).toHaveLength(1);
    expect(await g.keys("memory")).toEqual([]);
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

test.each([
  undefined,
  "2024-02-29T23:59:59Z",
  "2026-01-01T00:00:00.123456+05:30",
  "2026-12-31T23:59:59-03:00",
])(
  "an approval receipt can omit its timestamp or specify an instant (%s)",
  async (submitted_at) => {
    const { g, as } = await reviewerOn();
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    const body = JSON.stringify({ id: 40, state: "APPROVED", submitted_at });
    g.world.http.respond("POST", REVIEWS, status(201, [], body));
    expect((await leave(g, as, 1, "approve", "Reviewed.")).kind).toBe("done");
    expect(reviewsSent(g)).toHaveLength(1);
  },
);

for (const [name, code, body] of [
  ...[
    "1",
    "2026-01-01",
    "2026-01-01T12:00:00",
    "2026-02-29T12:00:00Z",
    "2026-02-31T12:00:00-03:00",
    "2026-01-01T24:00:00Z",
    "2026-01-01T00:00:00+24:00",
  ].map(
    (submitted_at) =>
      [
        `dated ${submitted_at}`,
        201,
        JSON.stringify({ id: 40, state: "APPROVED", submitted_at }),
      ] as const,
  ),
  ["empty", 204, ""],
  ["missing a review", 202, "{}"],
  ["pending", 201, '{"id":40,"state":"PENDING"}'],
  ["a comment", 201, '{"id":40,"state":"COMMENTED"}'],
  ["at another head", 200, '{"id":40,"state":"APPROVED","commit_id":"other"}'],
  [
    "missing a submission time",
    200,
    '{"id":40,"state":"APPROVED","submitted_at":null}',
  ],
] as const)
  test(
    "a successful HTTP reply that is " +
      name +
      " cannot confirm an approval or authorize a retry",
    async () => {
      const { g, as } = await reviewerOn();
      shownAt(g, 1, "OPEN");
      shownAt(g, 1, "OPEN");
      g.world.http.respond("POST", REVIEWS, status(code, [], body));
      const first = await leave(g, as, 1, "approve", "Reviewed.");
      expect(refusal(first)).toStartWith("unreachable:");
      expect(await g.keys("memory")).toEqual([]);
      posting(g);
      expect(refusal(await leave(g, as, 1, "approve", "Reviewed."))).toContain(
        "unconfirmed",
      );
      expect(reviewsSent(g)).toHaveLength(1);
    },
  );

test("a review id alone cannot confirm an approval", async () => {
  const { g, as } = await reviewerOn();
  shownAt(g, 1, "OPEN");
  shownAt(g, 1, "OPEN");
  g.world.http.respond("POST", REVIEWS, ok({ id: 42, html_url: LINK }));
  expect(refusal(await leave(g, as, 1, "approve", "Reviewed."))).toStartWith(
    "unreachable:",
  );
  expect(await g.keys("memory")).toEqual([]);
});

test("an approval cannot silently become a comment if the posting account owns this pull", async () => {
  const { g, as } = await reviewerOn();
  shownAt(g, 1, "OPEN");
  shownAtWith(g, 1, { author: SIGNED_IN });
  g.world.http.respond("POST", REVIEWS, submittedReview("COMMENTED", 40, LINK));
  const posted = await leave(g, as, 1, "approve", "Reviewed.");
  expect(reviewsSent(g)).toEqual([]);
  expect(refusal(posted)).toContain("own pull request");
  expect(await g.keys("memory")).toEqual([]);
});
