import { describe, expect, test } from "bun:test";

import { submittedReview } from "../github/fixtures";
import { commented } from "../garden/voice";
import type { Json, Tend } from "tend";

import { notTheNewestWords } from "../review/index";
import reviewers, {
  CHECKED_MS,
  LOOK_MS,
  headMovedWords,
  REPOSITORY_MOVED,
  STOPPED,
  STOPPED_LETTER,
} from "./index";
import { GROUPS } from "./board";
import { LIVE } from "./checklist";
import { STEPS } from "./progress";
import { UNKNOWN_WHY } from "./words";
import {
  conflictLine,
  failingLine,
  AUTO_OFF,
  AUTO_REVIEW,
  CLEAR_LETTER,
  waitLetter,
  waitsWords,
} from "./index";
import {
  post,
  drafting,
  leave,
  lettersTo,
  roundLetter,
  askedAgain,
  deskRows,
  filesAt,
  headOf,
  idOf,
  judgeAll,
  startIt,
  planted,
  failing,
  KIM,
  LINK,
  opened,
  plantedOn,
  refusal,
  reviewerOn,
  REVIEWS,
  reviewsSent,
  shownAt,
  shownAtWith,
  shownWith,
} from "./fixtures";

const pressStarted = async () => {
  const planting = plantedOn(false, "reviewers.desk");
  await planting.look([opened(7, 1, KIM)]);
  await startIt(planting.g, planting.head);
  await planting.lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
  const reviewer = planting.starts()[0]?.tendy;
  if (reviewer === undefined) throw new Error("no Reviewer started");
  return { ...planting, reviewer, as: planting.g.tendOf(reviewer) };
};

const posting = (g: Parameters<typeof shownAt>[0]): void => {
  shownAt(g, 1, "OPEN");
  shownAt(g, 1, "OPEN");
  g.world.http.respond(
    "POST",
    REVIEWS,
    submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
  );
};

describe("a review is posted only while one is still due", () => {
  test("a review stopped by CI owes no result until the same head can be reviewed again", async () => {
    const { g, as, look, reviewer } = await reviewerOn();
    const owing = () =>
      g.roster.roster().entries.find((one) => one.id === reviewer)?.owing;
    expect(owing()).toBe("open");
    shownAtWith(g, 1, failing(["unit"]));
    const checks = await leave(
      g,
      as,
      1,
      "changes",
      "Fix it.\nsrc/kettle.ts:1 boils dry.",
    );
    expect(refusal(checks)).toContain("unit");
    expect(owing()).toBe("nothing");
    expect(reviewsSent(g)).toEqual([]);
    await look([opened(7, 1, KIM)]);
    expect(owing()).toBe("open");
    expect(lettersTo(g, reviewer)).toContain(CLEAR_LETTER);
  });

  test("a draft, a conflict or failing checks at post time refuse the post in words saying what it waits for, and nothing reaches GitHub", async () => {
    const { g, as } = await reviewerOn();
    shownAtWith(g, 1, { isDraft: true });
    const draft = await leave(g, as, 1, "approve", "Fine.");
    shownAtWith(g, 1, { mergeable: "CONFLICTING" });
    const conflicts = await leave(g, as, 1, "approve", "Fine.");
    shownAtWith(g, 1, failing(["lint", "unit"]));
    const checks = await leave(
      g,
      as,
      1,
      "changes",
      "Fix it.\nsrc/kettle.ts:1 boils dry.",
    );
    expect([
      refusal(draft),
      refusal(conflicts),
      refusal(checks),
      reviewsSent(g),
    ]).toEqual([
      `invalid: ${waitsWords("it is a draft")}`,
      `invalid: ${waitsWords("it conflicts with `main`")}`,
      `invalid: ${waitsWords(`the checks lint and unit fail at \`${headOf(g, 7, 1).slice(0, 7)}\``)}`,
      [],
    ] as never);
  });

  test("when the listener answers a head its living Reviewer reads, the Reviewer is told once that it waits and why, and told again once it can be reviewed", async () => {
    const { g, look, lookAnswering, reviewer } = await reviewerOn();
    await lookAnswering(
      shownWith(opened(7, 1, KIM), { mergeable: "CONFLICTING" }),
    );
    await look([shownWith(opened(7, 1, KIM), { mergeable: "CONFLICTING" })]);
    await look([opened(7, 1, KIM)]);
    await look([opened(7, 1, KIM)]);
    expect(
      g
        .record()
        .mails.filter((one) => one.to === reviewer)
        .map((one) => one.body),
    ).toEqual([waitLetter("it conflicts with `main`"), CLEAR_LETTER]);
  });

  test("an assigned review resumes after unknown mergeability clears even if the original request is gone", async () => {
    const { g, as, look, reviewer, starts } = await reviewerOn();
    shownAtWith(g, 1, { mergeable: "UNKNOWN" });
    const delayed = await leave(g, as, 1, "approve", "Fine.");
    expect(refusal(delayed)).toContain("does not yet know");
    const current = shownWith(opened(7, 1, KIM), {
      reviewDecision: "CHANGES_REQUESTED",
      reviewRequests: { nodes: [] },
    });
    await look([shownWith(current, { mergeable: "UNKNOWN" })]);
    await look([shownWith(current, failing(["unit"]))]);
    await look([shownWith(current, { isDraft: true })]);
    await look([shownWith(current, { isCrossRepository: true })]);
    await look([{ ...current, version: 2 }]);
    g.choose(AUTO_REVIEW, "off");
    await look([current]);
    expect(lettersTo(g, reviewer)).toEqual([]);
    g.choose(AUTO_REVIEW, "o/r");
    await look([current]);
    await look([current]);
    expect(lettersTo(g, reviewer)).toEqual([CLEAR_LETTER]);
    expect(starts()).toHaveLength(1);
    expect(reviewsSent(g)).toEqual([]);
  });

  const reporting = async (live = true) => {
    const planting = await reviewerOn();
    const { g, as, reviewer } = planting;
    g.choose(LIVE, live);
    return {
      ...planting,
      report: (step: string) =>
        as.call("review-approval.progress", {
          head: headOf(g, 7, 1),
          step,
          state: "done",
          line: `Read ${step.toLowerCase()} in src/kettle.ts`,
        }),
      owing: () =>
        g.roster.roster().entries.find((one) => one.id === reviewer)?.owing,
    };
  };

  test("a delayed progress report cannot erase the next round's unfinished checks", async () => {
    const { g, as, head, report, queue, detailed, reviewer } =
      await reporting(false);
    const key = idOf(head) + "/o/r#7";
    const progress = reviewers.tools.progress;
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const call = (tend: Tend, input: Parameters<typeof progress.call>[1]) =>
      progress.call(
        {
          ...tend,
          store: {
            ...tend.store,
            get: async (name) => {
              const value = await tend.store.get(name);
              if (name === key) {
                entered.resolve();
                await release.promise;
              }
              return value;
            },
          },
        },
        input,
      );
    g.swap({
      kind: "toolkit",
      toolkit: {
        ...reviewers,
        tools: { ...reviewers.tools, progress: { ...progress, call } },
      },
    });
    await g.advance(LOOK_MS - CHECKED_MS);
    await g.acted();
    const delayed = report(STEPS[0]);
    await entered.promise;
    g.swap({ kind: "toolkit", toolkit: reviewers });
    const again = askedAgain(g, 1);
    const pull = shownWith(opened(7, 1, KIM), again);
    queue([pull]);
    detailed(pull);
    await g.advance(CHECKED_MS);
    await g.acted();
    expect(lettersTo(g, reviewer)).toEqual([roundLetter(g, 2, 1)]);
    expect((await report(STEPS[1])).kind).toBe("done");
    release.resolve();
    const late = await delayed;

    for (let i = 0; i < 3; i++) shownAtWith(g, 1, again);
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 41, LINK),
    );
    filesAt(g);
    const early = await post(g, as, 1, "approve", "Too early.");
    expect(reviewsSent(g)).toEqual([]);
    expect(late.kind).toBe("refused");
    expect(refusal(early)).toContain(STEPS[0]);
    expect(refusal(early)).not.toContain(STEPS[1]);
    for (const step of STEPS.slice(0, -1)) {
      if (step !== STEPS[1]) expect((await report(step)).kind).toBe("done");
    }
    filesAt(g);
    expect((await post(g, as, 1, "approve", "Finished.")).kind).toBe("done");
    expect(reviewsSent(g)).toHaveLength(1);
  });

  const PAUSED = `invalid: ${waitsWords(UNKNOWN_WHY)}`;

  test("a review paused at its first step says so at the next one and owes no result, and goes on once a look finds GitHub knows", async () => {
    const { g, as, look, reviewer, report, owing } = await reporting();
    shownAtWith(g, 1, { mergeable: "UNKNOWN" });
    const first = await report(STEPS[0]);
    const owed = [owing()];
    shownAtWith(g, 1, { mergeable: "UNKNOWN" });
    const second = await report(STEPS[1]);
    shownAtWith(g, 1, { mergeable: "UNKNOWN" });
    const posted = await post(g, as, 1, "approve", "Fine.");
    owed.push(owing());
    await look([opened(7, 1, KIM)]);
    owed.push(owing());
    g.choose(LIVE, false);
    const third = await report(STEPS[1]);
    expect([
      first.kind === "done" ? first.done.delayed : first,
      refusal(second),
      refusal(posted),
      owed,
      lettersTo(g, reviewer),
      refusal(third),
    ]).toEqual([
      waitsWords(UNKNOWN_WHY),
      PAUSED,
      PAUSED,
      ["nothing", "nothing", "open"],
      [CLEAR_LETTER],
      "done",
    ] as never);
  });

  test("a review a look finds waiting owes no result while it waits, and owes it again once it can be reviewed", async () => {
    const { g, look, lookAnswering, reviewer, owing } = await reporting();
    await lookAnswering(
      shownWith(opened(7, 1, KIM), { mergeable: "CONFLICTING" }),
    );
    await g.advance(CHECKED_MS);
    await g.acted();
    const paused = owing();
    await look([opened(7, 1, KIM)]);
    expect([paused, owing(), lettersTo(g, reviewer)]).toEqual([
      "nothing",
      "open",
      [waitLetter("it conflicts with `main`"), CLEAR_LETTER],
    ]);
  });

  test("a review with findings left after its pause ended, before any look, is not asked for again while its findings are checked", async () => {
    const { g, as, look, reviewer } = await reviewerOn();
    shownAtWith(g, 1, { mergeable: "UNKNOWN" });
    await leave(g, as, 1, "approve", "Fine.");
    const left = await drafting(
      g,
      as,
      "changes",
      "Fix it.\nsrc/kettle.ts:1 boils dry.",
    );
    await look([opened(7, 1, KIM)]);
    expect([
      left.kind,
      lettersTo(g, reviewer),
      g.roster.roster().entries.find((one) => one.id === reviewer)?.owing,
    ]).toEqual(["done", [], "nothing"] as never);
  });

  test("a paused review goes on at the Reviewer's next step once GitHub knows, before any look, and it owes its result again", async () => {
    const { g, as, reviewer, report, owing } = await reporting();
    shownAtWith(g, 1, { mergeable: "UNKNOWN" });
    await report(STEPS[0]);
    g.choose(LIVE, false);
    shownAt(g, 1, "OPEN");
    const kinds = [];
    for (const step of STEPS.slice(1, -1))
      kinds.push((await report(step)).kind);
    const owed = owing();
    posting(g);
    const posted = await leave(g, as, 1, "approve", "Fine.");
    expect([
      new Set(kinds),
      lettersTo(g, reviewer),
      owed,
      refusal(posted),
      reviewsSent(g).map(([event]) => event),
    ]).toEqual([
      new Set(["done"]),
      [CLEAR_LETTER],
      "open",
      "done",
      ["APPROVE"],
    ] as never);
  });

  test("with Auto Review turned off, a Reviewer it started is refused its post in words, and posts once it is on again", async () => {
    const { g, as } = await reviewerOn();
    g.choose(AUTO_REVIEW, "off");
    shownAt(g, 1, "OPEN");
    const off = await leave(g, as, 1, "approve", "Fine.");
    g.choose(AUTO_REVIEW, "o/r");
    posting(g);
    const on = await leave(g, as, 1, "approve", "Fine.");
    expect([
      refusal(off),
      on.kind,
      reviewsSent(g).map(([event]) => event),
    ]).toEqual([`invalid: ${AUTO_OFF}`, "done", ["APPROVE"]] as never);
  });

  test("a Reviewer the person started from the board posts with Auto Review off", async () => {
    const {
      g,
      head: lead,
      look,
      lookStarting,
      starts,
    } = plantedOn(false, "reviewers.desk");
    await look([opened(7, 1, KIM)]);
    await startIt(g, lead);
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    const reviewer = starts()[0]?.tendy;
    if (reviewer === undefined) throw new Error("no Reviewer started");
    const as = g.tendOf(reviewer);
    posting(g);
    const posted = await leave(g, as, 1, "approve", "Fine.");
    expect([posted.kind, reviewsSent(g).map(([event]) => event)]).toEqual([
      "done",
      ["APPROVE"],
    ] as never);
  });

  test("when the author asks again at the same head while its Reviewer lives, that Reviewer is given the head again at the next round, and it posts once more", async () => {
    const { g, as, look, lookStarting, reviewer, starts } = await reviewerOn();
    posting(g);
    await leave(g, as, 1, "approve", "Fine.");
    await lookStarting(
      [shownWith(opened(7, 1, KIM), askedAgain(g, 1))],
      [shownWith(opened(7, 1, KIM), askedAgain(g, 1))],
    );
    await look([shownWith(opened(7, 1, KIM), askedAgain(g, 1))]);
    shownAtWith(g, 1, askedAgain(g, 1));
    shownAtWith(g, 1, askedAgain(g, 1));
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 41, `${LINK}#pullrequestreview-41`),
    );
    const again = await leave(g, as, 1, "approve", "Still fine.");
    expect([
      starts().length,
      lettersTo(g, reviewer),
      again.kind,
      reviewsSent(g).map(([event]) => event),
    ]).toEqual([
      1,
      [roundLetter(g, 2, 1)],
      "done",
      ["APPROVE", "APPROVE"],
    ] as never);
  });

  test("a manual return to a settled head offers Start only for a later round", async () => {
    const { g, head, look, lookStarting, as, reviewer } = await pressStarted();
    posting(g);
    expect((await leave(g, as, 1, "approve", "Fine.")).kind).toBe("done");
    const b = opened(7, 2, KIM);
    await look([b]);
    expect((await startIt(g, head)).kind).toBe("done");
    await lookStarting([b], [b]);
    shownAt(g, 2, "OPEN");
    shownAt(g, 2, "OPEN");
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 41, LINK),
    );
    expect((await leave(g, as, 2, "approve", "Fine.")).kind).toBe("done");
    const before = lettersTo(g, reviewer);
    const a = opened(7, 1, KIM);
    await look([a]);
    expect(await deskRows(g, head)).toMatchObject([
      { group: GROUPS.posted, word: "Approved by its Reviewer." },
    ]);
    expect((await startIt(g, head)).kind).toBe("refused");
    expect(lettersTo(g, reviewer)).toEqual(before);

    const next = shownWith(a, askedAgain(g, 1));
    await look([next]);
    expect((await startIt(g, head)).kind).toBe("done");
    await lookStarting([next], [next]);
    expect(lettersTo(g, reviewer).at(-1)).toBe(roundLetter(g, 3, 1));
    expect(reviewsSent(g)).toHaveLength(2);
  });

  for (const visible of [true, false])
    for (const first of ["look", "post"])
      test(`an unfinished B pauses on return to settled A and resumes on B, first seen at ${first} with A’s review ${visible ? "visible" : "omitted"}`, async () => {
        const { g, as, look, lookStarting, reviewer } = await reviewerOn();
        const owing = () =>
          g.roster.roster().entries.find((one) => one.id === reviewer)?.owing;
        posting(g);
        expect((await leave(g, as, 1, "approve", "Fine.")).kind).toBe("done");
        const b = opened(7, 2, KIM);
        await lookStarting([b], [b]);
        expect(owing()).toBe("open");
        const facts: Record<string, Json> = visible
          ? {
              reviews: askedAgain(g, 1).reviews!,
              reviewRequests: { nodes: [] },
            }
          : {};
        const a = shownWith(opened(7, 1, KIM), facts);
        if (first === "look") {
          await look([a]);
          await g.advance(CHECKED_MS);
          await g.acted();
        } else {
          shownAtWith(g, 1, facts);
          const attempt = await leave(g, as, 2, "approve", "Fine.");
          expect(refusal(attempt)).toContain("paused");
        }
        expect(owing()).toBe("nothing");
        const before = lettersTo(g, reviewer);
        await look([a]);
        expect(lettersTo(g, reviewer)).toEqual(before);
        expect(reviewsSent(g)).toHaveLength(1);
        await look([b]);
        expect(lettersTo(g, reviewer)).toEqual([...before, CLEAR_LETTER]);
        expect(owing()).toBe("open");
        shownAt(g, 2, "OPEN");
        shownAt(g, 2, "OPEN");
        g.world.http.respond(
          "POST",
          REVIEWS,
          submittedReview("APPROVED", 41, LINK),
        );
        expect((await leave(g, as, 2, "approve", "Fine.")).kind).toBe("done");
        expect(reviewsSent(g).map(([, commit]) => commit)).toEqual([
          headOf(g, 7, 1),
          headOf(g, 7, 2),
        ]);
      });

  test("with Auto Review off, when the head moves under a Reviewer the person started, it is told once not to post, the row offers Start again, and its post is refused in those words", async () => {
    const { g, head: lead, look, reviewer, as } = await pressStarted();
    await look([opened(7, 2, KIM)]);
    await look([opened(7, 2, KIM)]);
    const rows = await deskRows(g, lead);
    shownAt(g, 2, "OPEN");
    shownAt(g, 2, "OPEN");
    const moved = await post(g, as, 1, "approve", "Fine.");
    shownAt(g, 2, "OPEN");
    filesAt(g);
    const posted = await post(g, as, 2, "approve", "Fine.");
    expect([
      lettersTo(g, reviewer),
      rows.map((row) => [row.group, row.press?.label]),
      refusal(moved),
      refusal(posted),
      reviewsSent(g),
    ]).toEqual([
      [STOPPED_LETTER, roundLetter(g, 2, 2)],
      [[GROUPS.notStarted, "Start its review"]],
      `invalid: ${headMovedWords(headOf(g, 7, 2))}`,
      `invalid: ${STOPPED}`,
      [],
    ] as never);
  });

  test("pressing Start again tells the same living Reviewer to read again, and it posts once at that head", async () => {
    const {
      g,
      head: lead,
      look,
      lookStarting,
      reviewer,
      as,
      starts,
    } = await pressStarted();
    await look([opened(7, 2, KIM)]);
    await startIt(g, lead);
    await lookStarting([opened(7, 2, KIM)], [opened(7, 2, KIM)]);
    const moved = await leave(g, as, 1, "approve", "Fine.");
    shownAt(g, 2, "OPEN");
    shownAt(g, 2, "OPEN");
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
    );
    const posted = await leave(g, as, 2, "approve", "Fine.");
    expect([
      starts().length,
      lettersTo(g, reviewer),
      refusal(moved),
      posted.kind,
      reviewsSent(g).map(([event, commit]) => [event, commit]),
    ]).toEqual([
      1,
      [STOPPED_LETTER, roundLetter(g, 2, 2)],
      `invalid: ${notTheNewestWords(headOf(g, 7, 1), headOf(g, 7, 2))}`,
      "done",
      [["APPROVE", headOf(g, 7, 2)]],
    ] as never);
  });

  test("with Auto Review off, the author asking again at the pressed head stops the Reviewer the same way, until the person presses again", async () => {
    const { g, head: lead, look, reviewer, as } = await pressStarted();
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
    );
    await leave(g, as, 1, "approve", "Fine.");
    await look([shownWith(opened(7, 1, KIM), askedAgain(g, 1))]);
    const rows = await deskRows(g, lead);
    expect([
      lettersTo(g, reviewer),
      rows.map((row) => [row.group, row.press?.label]),
    ]).toEqual([
      [STOPPED_LETTER],
      [[GROUPS.notStarted, "Start its review"]],
    ] as never);
  });

  test("a Reviewer whose pull request no review is due on any more still posts its request for changes", async () => {
    const { g, as } = await reviewerOn();
    shownAtWith(g, 1, { reviewRequests: { nodes: [] } });
    filesAt(g);
    const asked = await leave(
      g,
      as,
      1,
      "changes",
      "abc1234\nsrc/kettle.ts:1 boils dry.",
    );
    await g.advance(CHECKED_MS);
    await g.acted();
    await judgeAll(g, ["needs-change"]);
    shownAtWith(g, 1, { reviewRequests: { nodes: [] } });
    shownAtWith(g, 1, { reviewRequests: { nodes: [] } });
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("CHANGES_REQUESTED", 41, `${LINK}#pullrequestreview-41`),
    );
    await g.advance(CHECKED_MS);
    await g.acted();
    expect([asked.kind, reviewsSent(g).map(([event]) => event)]).toEqual([
      "done",
      ["REQUEST_CHANGES"],
    ] as never);
  });

  test("a Reviewer refused because Auto Review was off owes nothing meanwhile, and is told once when Auto Review is on again", async () => {
    const { g, as, look, reviewer } = await reviewerOn();
    g.choose(AUTO_REVIEW, "off");
    shownAt(g, 1, "OPEN");
    await leave(g, as, 1, "approve", "Fine.");
    const owing = () =>
      g.roster.roster().entries.find((one) => one.id === reviewer)?.owing;
    const off = owing();
    g.choose(AUTO_REVIEW, "o/r");
    await look([opened(7, 1, KIM)]);
    await look([opened(7, 1, KIM)]);
    expect([off, owing()]).toEqual(["nothing", "open"]);
    expect(lettersTo(g, reviewer)).toEqual([CLEAR_LETTER]);
  });

  test("a post for a pull request of a repository the garden no longer looks at is refused in words, and GitHub is not called", async () => {
    const { g, as } = await reviewerOn();
    g.choose("repository", "https://github.com/o/elsewhere");
    shownAt(g, 1, "OPEN");
    const posted = await leave(
      g,
      as,
      1,
      "changes",
      "Fix it.\nsrc/kettle.ts:1 boils dry.",
    );
    expect([refusal(posted), reviewsSent(g)]).toEqual([
      `invalid: ${REPOSITORY_MOVED}`,
      [],
    ] as never);
  });

  test("asks to review again already on a pull request the garden first sees are taken as old, and only a later one starts a Reviewer", async () => {
    const { g, look, lookStarting, starts } = planted(true);
    await look([shownWith(opened(7, 1, KIM), askedAgain(g, 1))]);
    const old = starts().length;
    const later = askedAgain(g, 1);
    const again = shownWith(opened(7, 1, KIM), {
      ...later,
      comments: {
        nodes: [
          ...(later["comments"] as { readonly nodes: readonly Json[] }).nodes,
          {
            id: "C-later",
            author: KIM,
            body: "@tend-agent re-review please",
            createdAt: "2026-01-05T09:00:00Z",
          },
        ],
      },
    });
    await lookStarting([again], [again]);
    expect([old, starts().length]).toEqual([0, 1]);
  });

  test("a press on a pull request the garden first sees does not count its old asks as new", async () => {
    const { g, head: lead, look, starts } = plantedOn(false, "reviewers.desk");
    await look([shownWith(opened(7, 1, KIM), askedAgain(g, 1))]);
    const rows = await deskRows(g, lead);
    await look([shownWith(opened(7, 1, KIM), askedAgain(g, 1))]);
    expect([rows.map((row) => row.press), starts().length]).toEqual([
      [],
      0,
    ] as never);
  });

  test("at one head, a conflict, then failing checks, then the conflict again tell the author each line once", async () => {
    const { g, lookAnswering, said } = planted(true);
    await lookAnswering(
      shownWith(opened(7, 1, KIM), { mergeable: "CONFLICTING" }),
    );
    await lookAnswering(shownWith(opened(7, 1, KIM), failing(["unit"])));
    await lookAnswering(
      shownWith(opened(7, 1, KIM), { mergeable: "CONFLICTING" }),
    );
    expect(said()).toEqual([
      commented(conflictLine("main")),
      commented(failingLine(["unit"], headOf(g, 7, 1))),
    ]);
  });

  test("once the garden's repository changes, the Reviewers of the one before are ended at the next look", async () => {
    const { g, look, living } = await reviewerOn();
    const before = living().length;
    g.choose("repository", "https://github.com/o/elsewhere");
    await look([]);
    expect([before, living().length]).toEqual([1, 0]);
  });
});
