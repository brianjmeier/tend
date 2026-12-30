import { describe, expect, test } from "bun:test";

import { ListenerId, type Answer, type Json, type Tend } from "tend";
import type { Garden } from "tend/testing";

import { RegionId } from "../../packages/protocol/src/index";
import { submittedReview, ok } from "../github/fixtures";
import github from "../github/index";
import { pressAsReviewer } from "../review/fixtures";
import review from "../review/index";
import approval from "../review-approval/index";
import { GROUPS } from "./authors";
import { CHECKED_MS, ONLY_ITS_OWN_PRESS } from "./index";
import {
  filesAt,
  leave,
  readerStarts,
  COMMENTS,
  headOf,
  idOf,
  KIM,
  LINK,
  LOOKED,
  opened,
  plantedOn,
  refusal,
  reviewerOn,
  REVIEWS,
  reviewsSent,
  shownAt,
  EXAMPLE_CHANGE,
} from "./fixtures";

const CANVAS = RegionId.spelled("canvas");

const approving = (g: Garden): Json => ({
  pullRequest: LINK,
  head: headOf(g, 7, 1),
  hold: "test",
});

const pressOf = (label: string, tool: string, input: Json) =>
  ({ kind: "press", label, tool, input, open: [], glyph: null }) as const;

const heldOn = async () => {
  const on = await reviewerOn();
  await on.as.call("review-approval.hold", {
    reasons: ["critical code"],
    risks: [{ risk: "1. The refund path rounds first.", prevention: null }],
    explain: EXAMPLE_CHANGE,
  });
  shownAt(on.g, 1, "OPEN");
  shownAt(on.g, 1, "OPEN");
  on.g.world.http.respond(
    "POST",
    COMMENTS,
    ok({ id: 90, html_url: `${LINK}#issuecomment-90` }),
  );
  await leave(on.g, on.as, 1, "approve", "Fine.");
  shownAt(on.g, 1, "OPEN");
  shownAt(on.g, 1, "OPEN");
  on.g.world.http.respond(
    "POST",
    REVIEWS,
    submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
  );
  return on;
};

const pressedOn = (
  g: Garden,
  tendy: string,
  label: string,
  tool: string,
  input: Json,
): Promise<Answer> =>
  g.pressOn(tendy as never, { region: CANVAS, at: 0, label, tool, input });

const listedOn = async (g: Garden, lead: Tend): Promise<readonly string[]> => {
  await g.advance(LOOKED);
  const read = g.reading(idOf(lead), "reviewers.authors", {});
  const rows =
    read !== null && read.kind === "read"
      ? (
          read.value as unknown as {
            readonly items: readonly {
              readonly title: string;
              readonly group: string;
            }[];
          }
        ).items
      : [];
  return rows
    .filter((row) => row.group === GROUPS.listed)
    .map((row) => row.title);
};

for (const [toolkit, listener] of [
  [review, "checked"],
  [approval, "progress"],
] as const) {
  test(`the assigned Reviewer leaves its own review while ${toolkit.id}.${listener} runs`, async () => {
    const { g } = await reviewerOn();
    const answers: string[] = [];
    g.swap({
      kind: "toolkit",
      toolkit: {
        ...toolkit,
        listens: [
          {
            id: ListenerId.spelled(listener),
            every: CHECKED_MS,
            when: async (tend) => tend.caller.role === "reviewer",
            then: async (tend) => {
              const sent = await tend.call("pr.review", {
                owner: "o",
                repo: "r",
                number: 7,
                commit: headOf(g, 7, 1),
                verdict: "approve",
                body: "Read it.",
                comments: [],
              });
              answers.push(refusal(sent));
              return { kind: "settled" };
            },
          },
        ],
      },
    });
    shownAt(g, 1, "OPEN");
    g.world.http.respond("POST", REVIEWS, submittedReview("APPROVED", 40));
    await g.advance(CHECKED_MS);
    await g.acted();
    expect([answers, reviewsSent(g)]).toEqual([
      ["denied: Ask the assigned Reviewer to submit its own review."],
      [],
    ]);
  });
}

test("checking a finding starts with the assigned Reviewer's own review", async () => {
  const { g, reviewer } = await reviewerOn();
  shownAt(g, 1, "OPEN");
  filesAt(g);
  const offered = await pressAsReviewer(g, github, reviewer, {
    tool: "review.post",
    input: {
      head: headOf(g, 7, 1),
      verdict: "changes",
      summary: "Check the temperature.",
      findings: [{ path: "src/kettle.ts", line: 1, body: "Too hot." }],
    },
  });
  await g.advance(CHECKED_MS);
  await g.acted();
  expect([refusal(offered), readerStarts(g), reviewsSent(g)]).toEqual([
    "denied: Ask the assigned Reviewer to submit its own review.",
    [],
    [],
  ]);
});

describe("only a press this toolkit drew posts, starts a review or changes the list", () => {
  test("a press the Reviewer drew under another label, for its held approval, is refused and GitHub is not called", async () => {
    const { g, as, reviewer } = await heldOn();
    await as.draw(
      "canvas",
      pressOf("Looks fine", "reviewers.approve", approving(g)),
      "caller",
    );
    const pressed = await pressedOn(
      g,
      reviewer,
      "Looks fine",
      "reviewers.approve",
      approving(g),
    );
    expect([refusal(pressed), reviewsSent(g)]).toEqual([
      `denied: ${ONLY_ITS_OWN_PRESS}`,
      [],
    ] as never);
  });

  test("a press a page of the Reviewer asks for, under another label, is refused and GitHub is not called", async () => {
    const { g, as, reviewer } = await heldOn();
    await as.pageAsCaller("canvas", "notes", {
      kind: "scripted",
      html: "<p>Notes</p>",
      presses: [
        {
          label: "Read on",
          tool: "reviewers.approve",
          input: approving(g),
          open: [],
          glyph: null,
        },
      ],
      tells: false,
    });
    const pressed = await pressedOn(
      g,
      reviewer,
      "Read on",
      "reviewers.approve",
      approving(g),
    );
    expect([refusal(pressed), reviewsSent(g)]).toEqual([
      `denied: ${ONLY_ITS_OWN_PRESS}`,
      [],
    ] as never);
  });

  test("a press the Lookout drew to start a review is refused, and none starts", async () => {
    const { g, head: lead, look, starts } = plantedOn(false, "reviewers.desk");
    await look([opened(7, 1, KIM)]);
    await lead.draw(
      "canvas",
      pressOf("Open it", "reviewers.start", { pullRequest: LINK }),
      "caller",
    );
    const pressed = await pressedOn(
      g,
      idOf(lead),
      "Open it",
      "reviewers.start",
      { pullRequest: LINK },
    );
    await look([opened(7, 1, KIM)]);
    expect([refusal(pressed), starts().length]).toEqual([
      `denied: ${ONLY_ITS_OWN_PRESS}`,
      0,
    ] as never);
  });

  test("a press the Lookout drew to take an author off the list is refused and the list is unchanged, while the Lookout's own call still changes it", async () => {
    const { g, head: lead, look } = plantedOn(true, "reviewers.desk");
    await look([opened(7, 1, KIM)]);
    const added = await lead.call("reviewers.addAuthor", {
      author: "kim-okafor",
    });
    await lead.draw(
      "canvas",
      pressOf("Thanks", "reviewers.removeAuthor", { author: "kim-okafor" }),
      "caller",
    );
    const pressed = await pressedOn(
      g,
      idOf(lead),
      "Thanks",
      "reviewers.removeAuthor",
      { author: "kim-okafor" },
    );
    expect([added.kind, refusal(pressed), await listedOn(g, lead)]).toEqual([
      "done",
      `denied: ${ONLY_ITS_OWN_PRESS}`,
      ["kim-okafor"],
    ] as never);
  });
});
