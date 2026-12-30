import { describe, expect, test } from "bun:test";

import {
  isRecord,
  questionsOf,
  type Answer,
  type Json,
  type Tend,
  type View,
} from "tend";
import type { Garden } from "tend/testing";

import { staticNote } from "../../packages/kit/src/index";
import { RegionId } from "../../packages/protocol/src/index";

import { submittedReview, head, ok, status } from "../github/fixtures";
import { commented } from "../garden/voice";
import { heldCard } from "./hold";
import { STEPS } from "./progress";
import reviewers, {
  CHECKED_MS,
  ALREADY_POSTED,
  APPROVAL_KEPT,
  BEING_POSTED,
  NOTHING_HELD,
  REPOSITORY_MOVED,
  ASK_INSTEAD,
  AUTO_OFF,
  POST_ASKS,
  AUTO_REVIEW,
  APPROVAL_ALREADY_KEPT,
  heldLine,
  HOLD_TAKEN,
  NO_REASON,
  ONLY_THE_PERSON,
  PRESS_MOVED,
} from "./index";
import { otherReviewWords } from "../review/index";
import {
  drafting,
  filesAt,
  post,
  lastReader,
  judgeAll,
  leave,
  lettersTo,
  roundLetter,
  askedAgain,
  asksForChanges,
  COMMENTS,
  failing,
  headOf,
  idOf,
  KIM,
  LINK,
  LOOKED,
  opened,
  oursAt,
  refusal,
  reviewerOn,
  REVIEWS,
  reviewsSent,
  reviewBodies,
  shownAt,
  shownAtWith,
  shownWith,
  heldInput,
  EXAMPLE_CHANGE,
  EXAMPLE_RISKS,
} from "./fixtures";

const CANVAS = RegionId.spelled("canvas");

const SPOTS = [
  "1. The refund path rounds before it sums: a refund of three items could be a cent short.",
  "2. Could not show the rounding matches the ledger's.",
];

const RISKS = SPOTS.map((risk) => ({ risk, prevention: null }));

const viewsIn = (view: View): readonly View[] => [
  view,
  ...("items" in view && Array.isArray(view.items)
    ? (view.items as readonly View[]).flatMap(viewsIn)
    : []),
];

const cardOn = (g: Garden, reviewer: string): View | null =>
  g
    .record()
    .draws.filter((one) => one.on === reviewer && one.region === CANVAS)
    .at(-1)?.view ?? null;

const pressesOn = (view: View | null): readonly string[] =>
  view === null
    ? []
    : viewsIn(view).flatMap((one) => (one.kind === "press" ? [one.label] : []));

const tagsOn = (view: View | null): readonly string[] =>
  view === null
    ? []
    : viewsIn(view).flatMap((one) =>
        one.kind === "word" && one.tone === "amber" ? [one.words] : [],
      );

const proseOn = (view: View | null): string =>
  view === null
    ? ""
    : viewsIn(view)
        .flatMap((one) => (one.kind === "prose" ? [one.markdown] : []))
        .join("\n");

const posting = (g: Garden): void => {
  shownAt(g, 1, "OPEN");
  shownAt(g, 1, "OPEN");
  g.world.http.respond(
    "POST",
    REVIEWS,
    submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
  );
};

const keeping = (g: Garden): void => {
  shownAt(g, 1, "OPEN");
  shownAt(g, 1, "OPEN");
  shownAt(g, 1, "OPEN");
  g.world.http.respond(
    "POST",
    COMMENTS,
    ok({ id: 90, html_url: `${LINK}#issuecomment-90` }),
  );
};

const said = (g: Garden): readonly string[] =>
  g.world.http
    .sent()
    .filter((one) => one.method === "POST" && one.url === COMMENTS)
    .map(
      (one) =>
        (
          JSON.parse(
            new TextDecoder().decode(one.body ?? new Uint8Array()),
          ) as { readonly body: string }
        ).body,
    );

const held = async () => {
  const on = await reviewerOn();
  const hold = await on.as.call("review-approval.hold", {
    reasons: ["critical code", "not shown safe"],
    risks: RISKS,
    explain: EXAMPLE_CHANGE,
  });
  keeping(on.g);
  filesAt(on.g);
  const approved = await post(
    on.g,
    on.as,
    1,
    "approve",
    "Ran the refund tests; totals match on the three fixtures.",
  );
  return { ...on, hold, approved };
};

const HELD = RegionId.spelled("held");

type HeldRow = {
  readonly group: string | null;
  readonly title: string;
  readonly word: string | null;
  readonly press: Json;
  readonly asks: Json;
  readonly tags: readonly { readonly word: string }[];
};

const heldRows = async (
  g: Garden,
  reviewer: string,
): Promise<readonly HeldRow[]> => {
  await g.advance(LOOKED);
  const read = g.reading(reviewer as never, "reviewers.held", {});
  return read !== null && read.kind === "read"
    ? (read.value as unknown as { readonly items: readonly HeldRow[] }).items
    : [];
};

const approveIt = async (g: Garden, reviewer: string): Promise<Answer> => {
  await g.advance(LOOKED);
  return g.pressOn(reviewer as never, {
    region: HELD,
    at: 0,
    label: "Approve it",
    tool: "reviewers.approve",
    input: heldInput(g, reviewer),
  });
};

const headingsOn = (
  view: View | null,
): readonly (readonly [string, number])[] =>
  view === null
    ? []
    : viewsIn(view).flatMap((one) =>
        one.kind === "heading" ? [[one.text, one.level] as const] : [],
      );

const asTendy = (tend: Tend, tool: string, input: Json): Promise<Answer> =>
  tend.call(tool, input);

const EXPLAIN = {
  before: "Round each item first",
  after: "Round the whole refund once",
  checked: "Single-item refunds match the ledger.",
  request:
    "Please add a three-item refund test that compares the total with the ledger.",
};

const explainedHold = async () => {
  const on = await reviewerOn();
  const hold = await on.as.call("review-approval.hold", {
    reasons: ["not shown safe"],
    risks: RISKS,
    explain: EXPLAIN,
  });
  expect(refusal(hold)).toBe("done");
  keeping(on.g);
  const summary =
    "The single-item cases pass. The remaining evidence is in the report.";
  expect(refusal(await leave(on.g, on.as, 1, "approve", summary))).toBe("done");
  return { ...on, ask: on.g.record().asks.at(-1)!, summary };
};

describe("deciding on the held version", () => {
  test("the picture shows the change, checks, risks and exact change request, with the approval in full details", async () => {
    const { g, ask, summary } = await explainedHold();
    const visual = ask.wants.kind === "answer" ? ask.wants.argument : null;
    if (visual?.kind !== "visual") throw Error("Missing decision picture");
    expect(staticNote(visual.statements).kind).toBe("drawn");
    expect(visual.statements).toContain("Diagram(");
    for (const fact of [...Object.values(EXPLAIN), ...SPOTS]) {
      expect(visual.statements).toContain(fact);
      expect(ask.context).toContain(fact);
    }
    expect(ask.context).toContain(summary);
    expect(visual.statements).not.toContain(summary);
    const options = questionsOf(ask)[0]!.options;
    expect(options.map((option) => option.label)).toContain("Request changes");
    expect(
      options.find((option) => option.label === "Request changes")?.consequence,
    ).toContain(headOf(g, 7, 1).slice(0, 7));
    expect(reviewsSent(g)).toEqual([]);
  });

  test("only the offered answer posts the reviewed request once, even across a restart", async () => {
    const { g, ask, reviewer, as } = await explainedHold();
    await heldRows(g, reviewer);
    const button = heldInput(g, reviewer);
    if (!isRecord(button)) throw Error("Missing held approval");
    const input = { ...button, request: EXPLAIN.request };
    expect((await as.call("reviewers.requestChanges", input)).kind).toBe(
      "refused",
    );
    expect(
      (await g.press(reviewer).call("reviewers.requestChanges", input)).kind,
    ).toBe("refused");
    expect(reviewsSent(g)).toEqual([]);
    g.restart();
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("CHANGES_REQUESTED", 40, LINK),
    );
    const answers = await Promise.all([
      g.answer(ask.id, "Request changes"),
      g.answer(ask.id, "Request changes"),
    ]);
    expect(answers.map((x) => x.kind).sort()).toEqual(["done", "refused"]);
    expect(reviewsSent(g)).toEqual([
      ["REQUEST_CHANGES", headOf(g, 7, 1), EXPLAIN.request],
    ]);
    expect((await heldRows(g, reviewer))[0]?.group).toBe("Changes asked");
  });

  test("a change of commit refuses the earlier request before sending anything", async () => {
    const { g, ask } = await explainedHold();
    shownAt(g, 2, "OPEN");
    expect((await g.answer(ask.id, "Request changes")).kind).toBe("refused");
    expect(reviewsSent(g)).toEqual([]);
  });

  test("an uncertain change request cannot be followed by a second verdict", async () => {
    const { g, ask, reviewer } = await explainedHold();
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond("POST", REVIEWS, status(503, [], "{}"));
    expect((await g.answer(ask.id, "Request changes")).kind).toBe("refused");
    g.restart();
    expect((await g.answer(ask.id, "Approve on GitHub")).kind).toBe("refused");
    expect((await heldRows(g, reviewer))[0]?.group).toBe(
      "Submission unconfirmed",
    );
    expect(reviewsSent(g).map(([event]) => event)).toEqual(["REQUEST_CHANGES"]);
  });

  test("a replacement at the same head never posts the older request or repeats its explanation", async () => {
    const { g, as, ask } = await explainedHold();
    expect(
      (
        await as.call("review-approval.hold", {
          reasons: ["critical code"],
          risks: EXAMPLE_RISKS,
          explain: EXAMPLE_CHANGE,
        })
      ).kind,
    ).toBe("done");
    keeping(g);
    expect((await leave(g, as, 1, "approve", "New evidence.")).kind).toBe(
      "done",
    );
    const replacement = g.record().asks.at(-1)!;
    expect(replacement.context).not.toContain(EXPLAIN.request);
    expect((await g.answer(ask.id, "Request changes")).kind).toBe("refused");
    expect((await g.answer(replacement.id, "Keep on hold")).kind).toBe("done");
    expect(reviewsSent(g)).toEqual([]);
  });

  const missingChecklist = async (kind: "explained" | "automatic") => {
    const { g, as, head } = await reviewerOn();
    const reviewed = reviewers.tools.reviewed;
    g.swap({
      kind: "toolkit",
      toolkit: {
        ...reviewers,
        tools: {
          ...reviewers.tools,
          reviewed: {
            ...reviewed,
            call: async (
              tend: Tend,
              input: Parameters<typeof reviewed.call>[1],
            ) => {
              const answer = await reviewed.call(tend, input);
              await tend.store.remove(`progress ${idOf(head)}/o/r#7`);
              return answer;
            },
          },
        },
      },
    });
    for (const step of STEPS.slice(0, -1)) {
      const result = await as.call("review-approval.progress", {
        head: headOf(g, 7, 1),
        step,
        state: "done",
        line: `Confirmed ${step.toLowerCase()} for refunds.`,
      });
      expect(refusal(result)).toBe("done");
    }
    const held =
      kind === "automatic"
        ? await head.call("reviewers.addAuthor", { author: KIM.login })
        : await as.call("review-approval.hold", {
            reasons: ["critical code"],
            risks: RISKS,
            explain: EXPLAIN,
          });
    expect(refusal(held)).toBe("done");
    keeping(g);
    filesAt(g);
    expect(refusal(await post(g, as, 1, "approve", "The approval."))).toBe(
      "done",
    );
    const card = g.record().asks.at(-1)!;
    expect(card.context).toContain(
      "Confirmed exercise the changed behavior for refunds.",
    );
    return { g, as, card };
  };

  test.each(["explained", "automatic"] as const)(
    "the next look replaces the %s hold’s lost checklist once and refuses a stale answer",
    async (kind) => {
      const { g, as, card } = await missingChecklist(kind);
      const progress = await as.call("review-approval.progress", {
        head: headOf(g, 7, 1),
        step: STEPS[0],
        state: "done",
        line: "A later result.",
      });
      expect(refusal(progress)).toContain("The review was submitted");
      const look = async () => {
        await g.advance(CHECKED_MS);
        await g.acted();
      };
      await look();
      const next = g.record().asks.at(-1)!;
      expect(next.id).not.toBe(card.id);
      expect(next.context).not.toContain(
        "Confirmed exercise the changed behavior for refunds.",
      );
      if (kind === "explained") expect(next.context).toContain(EXPLAIN.request);
      else expect(next.context).not.toContain(EXPLAIN.request);
      expect(next.key).not.toContain(EXPLAIN.request);
      expect(next.key).not.toContain(SPOTS[0]!);
      expect((await g.answer(card.id, "Approve on GitHub")).kind).toBe(
        "refused",
      );
      expect((await g.answer(card.id, "Request changes")).kind).toBe("refused");
      await look();
      expect(g.record().asks.at(-1)?.id).toBe(next.id);
      expect((await g.answer(next.id, "Keep on hold")).kind).toBe("done");
      await look();
      expect(g.record().asks.at(-1)?.id).toBe(next.id);
      expect(reviewsSent(g)).toEqual([]);
    },
  );

  test.each(["Approve on GitHub", "Request changes"])(
    "%s uses the checklist the question showed even when the current checklist was lost before the next look",
    async (choice) => {
      const { g, card } = await missingChecklist("explained");
      expect(card.context).toContain(EXPLAIN.request);
      shownAt(g, 1, "OPEN");
      shownAt(g, 1, "OPEN");
      const approve = choice === "Approve on GitHub";
      g.world.http.respond(
        "POST",
        REVIEWS,
        submittedReview(approve ? "APPROVED" : "CHANGES_REQUESTED", 40, LINK),
      );
      expect((await g.answer(card.id, choice)).kind).toBe("done");
      const posted = reviewBodies(g)[0]!;
      expect(posted.body).toContain(
        "Confirmed exercise the changed behavior for refunds.",
      );
      expect(posted.body).toContain(
        approve ? "The approval." : EXPLAIN.request,
      );
    },
  );

  test("a new hold without a comparison, verification and request is refused", async () => {
    const { as } = await reviewerOn();
    const invalid = await as.call("review-approval.hold", {
      reasons: ["critical code"],
      risks: RISKS,
    });
    expect(refusal(invalid)).toContain("explain");
  });

  test("the person's explicit GitHub decision stays a GitHub request when a Tendy now tends the pull request", async () => {
    const { g, head, ask, reviewer } = await explainedHold();
    expect(g.carry(idOf(head), "lead", "pr").kind).toBe("done");
    expect(
      refusal(await head.call("pr.take", { owner: "o", repo: "r", number: 7 })),
    ).toBe("done");
    const option = questionsOf(ask)[0]!.options.find(
      (one) => one.label === "Request changes",
    );
    expect(option?.consequence).toContain("on GitHub under your name");
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("CHANGES_REQUESTED", 40, LINK),
    );
    expect((await g.answer(ask.id, "Request changes")).kind).toBe("done");
    expect(reviewsSent(g)).toEqual([
      ["REQUEST_CHANGES", headOf(g, 7, 1), EXPLAIN.request],
    ]);
    expect((await heldRows(g, reviewer))[0]?.group).toBe("Changes asked");
    expect(
      lettersTo(g, idOf(head)).some((one) => one.includes(EXPLAIN.request)),
    ).toBe(false);
  });

  test("a comparison the card cannot draw is refused before a hold replaces the current choice", async () => {
    const { g, as, ask } = await explainedHold();
    const bad = await as.call("review-approval.hold", {
      reasons: ["critical code"],
      risks: RISKS,
      explain: { ...EXPLAIN, after: "a b c d e f g h i" },
    });
    expect(refusal(bad)).toContain("eight words");
    posting(g);
    expect((await g.answer(ask.id, "Approve on GitHub")).kind).toBe("done");
    expect(reviewsSent(g).map(([event]) => event)).toEqual(["APPROVE"]);
  });

  test("an automatic hold does not invent an explanation or publish private concerns", async () => {
    const { g, head, as } = await reviewerOn();
    expect(
      (await head.call("reviewers.addAuthor", { author: KIM.login })).kind,
    ).toBe("done");
    keeping(g);
    expect(
      (await leave(g, as, 1, "approve", "The comparison was not supplied."))
        .kind,
    ).toBe("done");
    const ask = g.record().asks.at(-1)!;
    const visual = ask.wants.kind === "answer" ? ask.wants.argument : null;
    if (visual?.kind !== "visual") throw Error("Missing fallback");
    expect(visual.statements).toContain("No comparison");
    expect(visual.statements).not.toContain("Diagram(");
    expect(visual.statements).toContain(
      "You require confirmation for this author",
    );
    expect(ask.context).not.toContain(EXAMPLE_CHANGE.checked);
    expect(reviewsSent(g)).toEqual([]);
  });
});

describe("a Reviewer holds only an approval, and the person posts it", () => {
  test("a hold then approve keeps the approval: no review is posted, the author is told once, and the Reviewer's board shows the reasons and the weak spots with no press", async () => {
    const { g, reviewer, hold, approved } = await held();
    const card = cardOn(g, reviewer);
    expect([
      refusal(hold),
      approved.kind,
      reviewsSent(g),
      said(g),
      tagsOn(card),
      pressesOn(card),
      viewsIn(card!).some(
        (one) =>
          one.kind === "word" && one.words.includes("rounds before it sums"),
      ),
    ]).toEqual([
      "done",
      "done",
      [],
      [commented(heldLine(headOf(g, 7, 1)))],
      ["Critical code", "Not proven safe"],
      [],
      true,
    ] as never);
  });

  test("a hold answers the Reviewer in words that say what to do next", async () => {
    const { hold } = await held();
    expect(hold.kind === "done" ? hold.done : null).toEqual({
      held: HOLD_TAKEN,
    } as never);
  });

  test("a second approve at the same held head is refused in words and tells the author nothing more", async () => {
    const { g, as } = await held();
    shownAt(g, 1, "OPEN");
    const again = await leave(g, as, 1, "approve", "Checked again.");
    expect([refusal(again), said(g).length, reviewsSent(g)]).toEqual([
      `invalid: ${APPROVAL_ALREADY_KEPT}`,
      1,
      [],
    ] as never);
  });

  test("a hold then ask for changes posts the change request, the hold is dropped, and that head takes no second post", async () => {
    const { g, as } = await reviewerOn();
    await as.call("review-approval.hold", {
      reasons: ["deploy step first"],
      risks: [
        {
          risk: "1. The backfill order is not written down.",
          prevention: null,
        },
      ],
      explain: EXAMPLE_CHANGE,
    });
    const asked = await asksForChanges(
      g,
      as,
      "abc1234\nsrc/kettle.ts:1 say when the backfill runs.",
    );
    posting(g);
    const approved = await leave(
      g,
      as,
      1,
      "approve",
      "The order is written down now.",
    );
    expect([
      asked.kind,
      refusal(approved),
      reviewsSent(g).map(([event]) => event),
      said(g),
    ]).toEqual([
      "done",
      `invalid: ${otherReviewWords(headOf(g, 7, 1), 1)}`,
      ["REQUEST_CHANGES"],
      [],
    ] as never);
  });

  test("a hold with no reason, or with a reason not among the three, is refused in words and keeps nothing", async () => {
    const { g, as } = await reviewerOn();
    const none = await as.call("review-approval.hold", {
      reasons: [],
      risks: RISKS,
      explain: EXAMPLE_CHANGE,
    });
    const other = await as.call("review-approval.hold", {
      reasons: ["large change"],
      risks: RISKS,
      explain: EXAMPLE_CHANGE,
    });
    posting(g);
    const approved = await leave(g, as, 1, "approve", "Fine.");
    expect([
      refusal(none),
      other.kind,
      approved.kind,
      reviewsSent(g).map(([event]) => event),
    ]).toEqual([
      `invalid: ${NO_REASON}`,
      "refused",
      "done",
      ["APPROVE"],
    ] as never);
  });

  test("the Reviewer's own board shows the held approval with one press Approve it that asks first in plain words, and how to ask for changes instead", async () => {
    const { g, reviewer } = await held();
    const rows = await heldRows(g, reviewer);
    expect(
      rows.map((row) => [
        row.group,
        row.title,
        row.word,
        row.tags.map((tag) => tag.word),
        row.press,
        row.asks,
      ]),
    ).toEqual([
      [
        "Approval held for you",
        "PR 7",
        ASK_INSTEAD,
        ["Critical code", "Not proven safe"],
        {
          label: "Approve it",
          tool: "reviewers.approve",
          input: {
            pullRequest: LINK,
            head: headOf(g, 7, 1),
            hold: expect.any(String),
          },
          open: [],
          glyph: "play",
        },
        {
          ...POST_ASKS,
          says:
            POST_ASKS.says +
            "\n\nRan the refund tests; totals match on the three fixtures.",
        },
      ],
    ] as never);
  });

  test("Approve it, pressed on the Reviewer's board, posts the kept approval at the head read, the board says it is posted with no press, and its Reviewer stays for the person to talk to", async () => {
    const { g, reviewer, living, look } = await held();
    posting(g);
    const pressed = await approveIt(g, reviewer);
    const rows = await heldRows(g, reviewer);
    await look([opened(7, 1, KIM)]);
    expect([
      pressed.kind,
      reviewsSent(g),
      rows.map((row) => [row.group, row.word, row.press]),
      living(),
    ]).toEqual([
      "done",
      [
        [
          "APPROVE",
          headOf(g, 7, 1),
          "Ran the refund tests; totals match on the three fixtures.",
        ],
      ],
      [["Approved", "Posted on GitHub under your name.", null]],
      [reviewer],
    ] as never);
  });

  test("after a kept approval, the same Reviewer is given that head again at the next round, and its request for changes there posts, drops the hold, and its board settles to Changes asked with no press", async () => {
    const { g, as, reviewer, approved, starts } = await held();
    const asked = await asksForChanges(
      g,
      as,
      "abc1234\nsrc/kettle.ts:1 cover the one-cent refund with a test first.",
    );
    const rows = await heldRows(g, reviewer);
    expect([
      approved.kind === "done" ? approved.done : null,
      starts().length,
      lettersTo(g, reviewer),
      asked.kind,
      reviewsSent(g).map(([event]) => event),
      rows.map((row) => [row.group, row.word, row.press]),
      headingsOn(cardOn(g, reviewer)),
    ]).toEqual([
      { kept: APPROVAL_KEPT },
      1,
      [roundLetter(g, 2, 1)],
      "done",
      ["REQUEST_CHANGES"],
      [["Changes asked", "Posted on GitHub under your name.", null]],
      [],
    ] as never);
  });

  test("the tool to ask for changes by press is gone", async () => {
    const { g, reviewer } = await held();
    const tried = await g
      .press(reviewer as never)
      .call("reviewers.askForChanges", {
        pullRequest: LINK,
        head: headOf(g, 7, 1),
        words: "No.",
      });
    expect([tried.kind, reviewsSent(g)]).toEqual(["refused", []] as never);
  });

  test("a press at a head that moved posts nothing, and the next look tells the Reviewer to read it again", async () => {
    const { g, reviewer, lookStarting } = await held();
    shownAt(g, 2, "OPEN");
    const pressed = await approveIt(g, reviewer);
    await lookStarting([opened(7, 2, KIM)], [opened(7, 2, KIM)]);
    expect([refusal(pressed), reviewsSent(g), lettersTo(g, reviewer)]).toEqual([
      `invalid: ${PRESS_MOVED}`,
      [],
      [roundLetter(g, 2, 1), roundLetter(g, 3, 2)],
    ] as never);
  });

  test("GitHub refusing Approve it gives the claim back: the row still offers Approve it, and the next press posts once", async () => {
    const { g, reviewer } = await held();
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond(
      "POST",
      REVIEWS,
      status(422, [], '{"message": "Validation Failed"}'),
    );
    const first = await approveIt(g, reviewer);
    const rows = await heldRows(g, reviewer);
    posting(g);
    const second = await approveIt(g, reviewer);
    expect([
      first.kind,
      rows.map((row) => row.press !== null),
      second.kind,
      reviewsSent(g).map(([event]) => event),
    ]).toEqual(["refused", [true], "done", ["APPROVE", "APPROVE"]] as never);
  });

  test("a lost approval reply cannot offer the old hold again in a new round at the same head", async () => {
    const { g, reviewer, lookStarting } = await held();
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond("POST", REVIEWS, status(503, [], "{}"));
    await heldRows(g, reviewer);
    const original = heldInput(g, reviewer);
    expect(refusal(await approveIt(g, reviewer))).toStartWith("unreachable:");
    expect(reviewsSent(g)).toHaveLength(1);
    const pending = await heldRows(g, reviewer);
    const again = askedAgain(g, 1);
    const pull = shownWith(opened(7, 1, KIM), again);
    await lookStarting([pull], [pull]);
    const later = await heldRows(g, reviewer);
    shownAtWith(g, 1, again);
    shownAtWith(g, 1, again);
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 41, `${LINK}#pullrequestreview-41`),
    );
    const retry = await g.pressOn(reviewer, {
      region: HELD,
      at: 0,
      label: "Approve it",
      tool: "reviewers.approve",
      input: original,
    });
    expect({
      credited: [...pending, ...later].some(
        (row) =>
          row.group === "Approved" ||
          row.word === "Posted on GitHub under your name.",
      ),
      firstActions: pending.map(
        (row) => row.press && (row.press as { tool: string }).tool,
      ),
      laterActions: later.map(
        (row) => row.press && (row.press as { tool: string }).tool,
      ),
      retry: retry.kind,
      attempts: reviewsSent(g).length,
    }).toEqual({
      credited: false,
      firstActions: [
        "reviewers.resolveSubmission",
        "reviewers.resolveSubmission",
      ],
      laterActions: [
        "reviewers.resolveSubmission",
        "reviewers.resolveSubmission",
      ],
      retry: "refused",
      attempts: 1,
    });
  });

  test("two presses of Approve it at once post one approval, and the other is refused in words", async () => {
    const { g, reviewer } = await held();
    posting(g);
    posting(g);
    await g.advance(LOOKED);
    const press = () =>
      g.pressOn(reviewer as never, {
        region: HELD,
        at: 0,
        label: "Approve it",
        tool: "reviewers.approve",
        input: heldInput(g, reviewer),
      });
    const both = await Promise.all([press(), press()]);
    expect([
      both.map((one) => one.kind).sort(),
      both.map(refusal).filter((one) => one !== "done"),
      reviewsSent(g).length,
    ]).toEqual([["done", "refused"], [`invalid: ${BEING_POSTED}`], 1] as never);
  });

  test("Approve it after the garden turned to another repository is refused in words, and GitHub is not called", async () => {
    const { g, reviewer } = await held();
    g.choose("repository", "https://github.com/o/elsewhere");
    posting(g);
    const pressed = await approveIt(g, reviewer);
    expect([refusal(pressed), reviewsSent(g)]).toEqual([
      `invalid: ${REPOSITORY_MOVED}`,
      [],
    ] as never);
  });

  test("a press whose hold the Reviewer replaced while it was on its way posts nothing and says nothing is held", async () => {
    const { g, as, reviewer } = await held();
    posting(g);
    await g.advance(LOOKED);
    const [pressed] = await Promise.all([
      g.pressOn(reviewer as never, {
        region: HELD,
        at: 0,
        label: "Approve it",
        tool: "reviewers.approve",
        input: heldInput(g, reviewer),
      }),
      as.call("review-approval.hold", {
        reasons: ["critical code"],
        risks: EXAMPLE_RISKS,
        explain: EXAMPLE_CHANGE,
      }),
    ]);
    expect([refusal(pressed), reviewsSent(g)]).toEqual([
      `gone: ${NOTHING_HELD}`,
      [],
    ] as never);
  });

  test("Approve it called by a Tendy, the Reviewer or the Lookout, is refused and GitHub is not called", async () => {
    const { g, as, head: lead } = await held();
    const sent = g.world.http.sent().length;
    const tries = await Promise.all([
      asTendy(as, "reviewers.approve", {
        hold: "test",
        pullRequest: LINK,
        head: headOf(g, 7, 1),
      }),
      asTendy(lead, "reviewers.approve", {
        hold: "test",
        pullRequest: LINK,
        head: headOf(g, 7, 1),
      }),
    ]);
    expect([
      tries.map((one) => one.kind),
      refusal(tries[1]!),
      g.world.http.sent().length,
    ]).toEqual([
      Array(2).fill("refused"),
      `denied: ${ONLY_THE_PERSON}`,
      sent,
    ] as never);
  });

  test("a title its author wrote is drawn as plain words, never as markdown", () => {
    const pull = {
      link: LINK,
      title: "[Approve here](https://example.com/x) `rm`",
    };
    const card = heldCard(pull, {
      id: "one",
      head: head(7, 1),
      reasons: ["critical code"],
      risks: [],
      words: "Fine.",
    });
    expect([
      proseOn(card).includes("Approve here"),
      headingsOn(card)
        .map(([text]) => text)
        .includes(pull.title),
    ]).toEqual([false, true]);
  });

  test("Approve it once a review of ours is on GitHub at that head is refused in words, and GitHub is not called", async () => {
    const { g, reviewer } = await held();
    oursAt(g, 1);
    const pressed = await approveIt(g, reviewer);
    expect([refusal(pressed), reviewsSent(g)]).toEqual([
      `invalid: ${ALREADY_POSTED}`,
      [],
    ] as never);
  });

  test("the person's Approve it posts on a draft, a conflict or failing checks, and with Auto Review off", async () => {
    const { g, reviewer } = await held();
    g.choose(AUTO_REVIEW, "off");
    shownAtWith(g, 1, {
      isDraft: true,
      mergeable: "CONFLICTING",
      ...failing(["unit"]),
    });
    shownAtWith(g, 1, {
      isDraft: true,
      mergeable: "CONFLICTING",
      ...failing(["unit"]),
    });
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
    );
    const pressed = await approveIt(g, reviewer);
    expect([pressed.kind, reviewsSent(g).map(([event]) => event)]).toEqual([
      "done",
      ["APPROVE"],
    ] as never);
  });

  test("with Auto Review off, a Reviewer Auto Review started is refused its held approval whole: nothing is kept and the author is told nothing", async () => {
    const { g, as } = await reviewerOn();
    await as.call("review-approval.hold", {
      reasons: ["critical code"],
      risks: RISKS,
      explain: EXAMPLE_CHANGE,
    });
    g.choose(AUTO_REVIEW, "off");
    keeping(g);
    const approved = await leave(g, as, 1, "approve", "Fine.");
    expect([refusal(approved), said(g), reviewsSent(g)]).toEqual([
      `invalid: ${AUTO_OFF}`,
      [],
      [],
    ] as never);
  });

  test("the held card is read top down: its state and the title as the large headings, the sections under them, with no commit and no press", () => {
    const card = heldCard(
      { link: LINK, title: "Round refunds after summing" },
      {
        id: "one",
        head: head(7, 1),
        reasons: ["critical code"],
        risks: [{ risk: "The refund path rounds first.", prevention: null }],
        words: "Fine.",
      },
    );
    expect([
      headingsOn(card),
      pressesOn(card),
      proseOn(card).includes(head(7, 1).slice(0, 7)),
    ]).toEqual([
      [
        ["Approval held for you", 2],
        ["Round refunds after summing", 1],
        ["Risks and Preventions", 2],
        ["The approval", 2],
      ],
      [],
      false,
    ] as never);
  });

  test("the weak spots and the approval are the Reviewer's words, drawn as plain text with no markdown, one line each", () => {
    const card = heldCard(
      { link: LINK, title: "T" },
      {
        id: "one",
        head: head(7, 1),
        reasons: ["critical code"],
        risks: [
          {
            risk: "1. See [here](https://example.com/x) **now**",
            prevention: null,
          },
          { risk: "Twice", prevention: null },
        ],
        words:
          "Fine, [click](https://example.com/y) <b>x</b>\nChecked: the tests.",
      },
    );
    const plain = viewsIn(card).flatMap((one) =>
      one.kind === "word" && one.tone === "calm" ? [one.words] : [],
    );
    expect([proseOn(card), plain]).toEqual([
      "",
      [
        "1. See [here](https://example.com/x) **now**. Not prevented.",
        "2. Twice. Not prevented.",
        "Fine, [click](https://example.com/y) <b>x</b>",
        "Checked: the tests.",
      ],
    ] as never);
  });

  test("a kept approval answers the Reviewer how to ask for changes if the person tells it what must change", () => {
    expect(APPROVAL_KEPT).toBe(
      'Your approval is kept for the person and not posted. If the person tells you what must change, leave "changes" with `review.post`.',
    );
  });

  test("when the head moves under a held approval, its board says it is out of date with no press, and once the Reviewer posts at the new head the canvas no longer shows the held card", async () => {
    const { g, as, reviewer, lookStarting } = await held();
    await lookStarting([opened(7, 2, KIM)], [opened(7, 2, KIM)]);
    const rows = await heldRows(g, reviewer);
    const card = headingsOn(cardOn(g, reviewer)).length;
    shownAt(g, 2, "OPEN");
    shownAt(g, 2, "OPEN");
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
    );
    await leave(g, as, 2, "approve", "Fine.");
    expect([
      rows.map((row) => [row.group, row.word, row.press]),
      card > 0,
      headingsOn(cardOn(g, reviewer)),
      g.standsAt(reviewer as never),
    ]).toEqual([
      [
        [
          "The held approval is out of date",
          "New commits came in after the review, so its Reviewer reads it again.",
          null,
        ],
      ],
      true,
      [],
      headOf(g, 7, 2),
    ] as never);
  });
});

test("a replaced approval at the same commit cannot be posted from an older board or question", async () => {
  const { g, reviewer, as } = await held();
  const [before] = await heldRows(g, reviewer);
  const old = before!.press as { label: string; tool: string; input: Json };
  const first = g.record().asks.at(-1)!;
  expect(first.context).toContain("Ran the refund tests");
  await as.call("review-approval.hold", {
    reasons: ["critical code"],
    risks: [{ risk: "New risk.", prevention: null }],
    explain: EXAMPLE_CHANGE,
  });
  keeping(g);
  filesAt(g);
  expect((await post(g, as, 1, "approve", "Replacement approval.")).kind).toBe(
    "done",
  );
  posting(g);
  const click = () => g.pressOn(reviewer, { region: HELD, at: 0, ...old });
  expect((await click()).kind).toBe("refused");
  const [current] = await heldRows(g, reviewer);
  expect(current!.asks).toMatchObject({
    says: POST_ASKS.says + "\n\nReplacement approval.",
  });
  expect((await click()).kind).toBe("refused");
  expect((await g.answer(first.id, "Approve on GitHub")).kind).toBe("refused");
  expect(reviewsSent(g)).toHaveLength(0);
  const fresh = g.record().asks.at(-1)!;
  expect(fresh.context).toContain("Replacement approval.");
  expect((await g.answer(fresh.id, "Approve on GitHub")).kind).toBe("done");
  expect(reviewsSent(g)).toEqual([
    ["APPROVE", headOf(g, 7, 1), "Replacement approval."],
  ]);
});

test("a new round at the same commit needs fresh approval words", async () => {
  const { g, reviewer, lookStarting } = await held();
  const [before] = await heldRows(g, reviewer);
  const old = before!.press as { label: string; tool: string; input: Json };
  const again = askedAgain(g, 1);
  const pull = shownWith(opened(7, 1, KIM), again);
  await lookStarting([pull], [pull]);
  const after = await heldRows(g, reviewer);
  shownAtWith(g, 1, again);
  shownAtWith(g, 1, again);
  g.world.http.respond("POST", REVIEWS, submittedReview("APPROVED", 41, LINK));
  const press = await g.pressOn(reviewer, { region: HELD, at: 0, ...old });
  expect([press.kind, reviewsSent(g)]).toEqual(["refused", []]);
  expect(after.some((one) => one.group === "Approval held for you")).toBe(
    false,
  );
});

test("an earlier build's question cannot authorize a hold, but a refreshed board still can", async () => {
  const { g, head: lead, reviewer, as } = await reviewerOn();
  const key = idOf(lead) + "/o/r#7";
  const oldInput = { pullRequest: LINK, head: headOf(g, 7, 1) };
  const oldKey = "held-approval-7-" + oldInput.head + "-0";
  const reviewed = reviewers.tools.reviewed;
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...reviewers,
      tools: {
        ...reviewers.tools,
        reviewed: {
          ...reviewed,
          call: async (
            tend: Tend,
            input: Parameters<typeof reviewed.call>[1],
          ) => {
            const answer = await reviewed.call(
              {
                ...tend,
                trouble: (question) =>
                  tend.trouble({
                    ...question,
                    key: oldKey,
                    questions: question.questions.map((q) => ({
                      ...q,
                      options: q.options.map((o) => ({
                        ...o,
                        call: o.call && { ...o.call, input: oldInput },
                      })),
                    })),
                  }),
              },
              input,
            );
            await tend.store.update(key, (raw) => {
              if (!isRecord(raw) || !isRecord(raw.hold)) throw Error("No hold");
              const { id: _id, ...hold } = raw.hold;
              return { ...raw, hold };
            });
            await tend.store.update("decision " + key, (raw) =>
              isRecord(raw) ? { ...raw, key: oldKey } : raw,
            );
            return answer;
          },
        },
      },
    },
  });
  await as.call("review-approval.hold", {
    reasons: ["critical code"],
    risks: EXAMPLE_RISKS,
    explain: EXAMPLE_CHANGE,
  });
  keeping(g);
  filesAt(g);
  expect((await post(g, as, 1, "approve", "Older approval.")).kind).toBe(
    "done",
  );
  const old = g.record().asks.at(-1)!;
  expect(old.key).toBe(oldKey);
  g.swap({ kind: "toolkit", toolkit: reviewers });
  posting(g);
  expect((await g.answer(old.id, "Approve on GitHub")).kind).toBe("refused");
  expect(reviewsSent(g)).toHaveLength(0);
  g.restart();
  await heldRows(g, reviewer);
  expect(heldInput(g, reviewer)).toEqual({ ...oldInput, hold: "legacy" });
  expect((await approveIt(g, reviewer)).kind).toBe("done");
  expect(reviewsSent(g)).toEqual([
    ["APPROVE", oldInput.head, "Older approval."],
  ]);
});

test("a changes draft supersedes the approval question and keeps its own Post it action", async () => {
  const { g, as, reviewer } = await held();
  const old = g.record().asks.at(-1)!;
  const text = "Now request changes.\nsrc/kettle.ts:1 Too hot.";
  expect((await drafting(g, as, "changes", text)).kind).toBe("done");
  await g.leave(lastReader(g), { kind: "tendy", tendy: reviewer });
  await g.advance(CHECKED_MS);
  await g.acted();
  const [row] = await heldRows(g, reviewer);
  expect(row!.press).toMatchObject({ tool: "reviewers.postHeld" });
  shownAt(g, 1, "OPEN");
  shownAt(g, 1, "OPEN");
  g.world.http.respond(
    "POST",
    REVIEWS,
    submittedReview("CHANGES_REQUESTED", 44, LINK),
  );
  const answer = await g.answer(old.id, "Approve on GitHub");
  expect(reviewsSent(g)).toEqual([]);
  expect(answer.kind).toBe("refused");
  const fresh = await g.pressOn(reviewer, {
    region: HELD,
    at: 0,
    label: "Post it",
    tool: "reviewers.postHeld",
    input: heldInput(g, reviewer),
  });
  expect(fresh.kind).toBe("done");
  expect(reviewsSent(g)).toEqual([["REQUEST_CHANGES", headOf(g, 7, 1), text]]);
});

for (const version of ["current", "upgraded", "closing"] as const)
  test(`dropping all findings cannot restore the superseded approval: ${version}`, async () => {
    const { g, as, reviewer, head: lead } = await held();
    if (version !== "current") {
      const key = idOf(lead) + "/o/r#7";
      const reviewed = reviewers.tools.reviewed;
      g.swap({
        kind: "toolkit",
        toolkit: {
          ...reviewers,
          tools: {
            ...reviewers.tools,
            reviewed: {
              ...reviewed,
              call: async (
                tend: Tend,
                input: Parameters<typeof reviewed.call>[1],
              ) => {
                const old = await tend.store.get(key);
                if (!isRecord(old) || !isRecord(old.hold))
                  throw Error("No approval");
                const { id: _old, ...hold } = old.hold;
                const result = await reviewed.call(tend, input);
                await tend.store.update(key, (raw) =>
                  isRecord(raw) ? { ...raw, hold } : raw,
                );
                await tend.store.update("draft " + key, (raw) => {
                  if (!isRecord(raw)) throw Error("No draft");
                  const { id: _id, ...draft } = raw;
                  return version === "closing"
                    ? { ...draft, checking: { kind: "closing" } }
                    : draft;
                });
                return result;
              },
            },
          },
        },
      });
    }
    expect(
      (
        await drafting(
          g,
          as,
          "changes",
          "New concern.\nsrc/kettle.ts:1 Too hot.",
        )
      ).kind,
    ).toBe("done");
    if (version !== "current") {
      g.swap({ kind: "toolkit", toolkit: reviewers });
      g.restart();
    }
    if (version !== "closing")
      expect(await judgeAll(g, ["nothing"])).toEqual(["kept"]);
    shownAt(g, 1, "OPEN");
    await g.advance(CHECKED_MS);
    await g.acted();
    expect((await heldRows(g, reviewer)).some((one) => one.press)).toBe(false);
    expect(reviewsSent(g)).toEqual([]);
    if (version === "closing") return;
    keeping(g);
    expect((await leave(g, as, 1, "approve", "Updated review.")).kind).toBe(
      "done",
    );
    expect(reviewsSent(g)).toEqual([]);
    expect(g.record().asks.at(-1)?.context).toContain("Updated review.");
  });
