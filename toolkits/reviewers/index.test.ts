import { describe, expect, test } from "bun:test";

import { defineRole, getTendy, refused, type TendyId } from "tend";
import { garden, type Garden } from "tend/testing";

import github from "../github/index";
import {
  submittedReview,
  answer,
  drive,
  ends,
  signedIn,
  startOf,
  status,
  TEND,
} from "../github/fixtures";
import memory from "../memory/index";
import {
  CUT_WHILE_MOVING,
  LEFT_UNTOLD,
  POSTED_UNPROMISED,
  startedAgain,
} from "../review/fixtures";
import review, { otherReviewWords, STANDS_BY_APPROVED } from "../review/index";
import { commented } from "../garden/voice";
import reviewers, {
  BEING_POSTED,
  AUTO_REVIEW,
  briefOf,
  CLOSED_ENDS,
  conflictLine,
  failingLine,
  headMovedWords,
  LOOK_MS,
  NOT_OPEN,
  REVIEWER_ROLE,
  WATCH,
} from "./index";
import {
  post,
  filesAt,
  checksRun,
  reviewsIn,
  REVIEWING,
  localSettings,
  plantedWith,
  pr,
  settingsFor,
  asksForChanges,
  BOT,
  leadOn,
  leave,
  lettersTo,
  lookerOn,
  roundLetter,
  failing,
  headOf,
  oursAt,
  idOf,
  KIM,
  LINK,
  opened,
  planted,
  plantedOn,
  refusal,
  REPOSITORY,
  reviewerOn,
  REVIEWS,
  reviewOpenings,
  reviewsSent,
  ROLES,
  shownAt,
  shownWith,
  SIGNED_IN,
} from "./fixtures";
import { uncarriedHereWords } from "./words";

const briefAt = (
  g: Garden,
  brief: string,
  version: number,
  posted: string | null,
): boolean =>
  [LINK, headOf(g, 7, version), briefOf(posted, false), "review.post"].every(
    (part) => brief.includes(part),
  );

describe("reviewers, carried by the Lookout of a garden, reviews what others open in its repository", () => {
  test("carrying both PR toolkits offers the garden's actions and keeps the internal receivers off its tool list", () => {
    const { g, head } = planted(true);
    expect(g.carry(idOf(head), "lead", "pr").kind).toBe("done");
    const lead = getTendy(head.roster(), idOf(head))!;
    const calls = g.holds(lead).tools.map((one) => String(one.call));
    expect(calls).toContain("pr.assignReview");
    expect(calls).toContain("reviewers.request");
    const receivers = [
      "pr.handedIn",
      "pr.reviewed",
      "pr.judged",
      "reviewers.progress",
      "reviewers.reviewed",
      "reviewers.finishCheck",
      "reviewers.hold",
    ];
    expect(calls.filter((call) => receivers.includes(call))).toEqual([]);
  });

  test("the watcher reads its own garden even when Home has watching and Auto Review off", async () => {
    let watched = "";
    const settings = settingsFor((garden, id, inherited) => {
      const here =
        garden === watched && [WATCH, AUTO_REVIEW].includes(id)
          ? id === WATCH
            ? true
            : "o/r"
          : inherited;
      return { here, now: here };
    });
    const { g, head, lookStarting, starts } = plantedWith(
      false,
      "reviewers.desk",
      settings,
    );
    watched = idOf(head);
    g.choose(WATCH, false);
    g.chooseIn(idOf(head), WATCH, true);
    g.chooseIn(idOf(head), AUTO_REVIEW, "o/r");
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    expect(starts()).toHaveLength(1);
  });

  test.each([
    { name: "an inherited approval", here: null, now: "o/r" },
    {
      name: "an approval for a different repository",
      here: "o/other",
      now: "o/other",
    },
    { name: "a legacy switch", here: true, now: true },
  ])("$name cannot authorize automatic review here", async ({ here, now }) => {
    const settings = settingsFor((_garden, id, inherited) =>
      id === AUTO_REVIEW ? { here, now } : { here: inherited, now: inherited },
    );
    const { lookStarting, starts } = plantedWith(
      true,
      "reviewers.desk",
      settings,
    );
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    expect(starts()).toHaveLength(0);
  });

  test("inheriting a watch does not start another watcher", async () => {
    const settings = settingsFor((_garden, id, now) => ({
      here: id === WATCH ? null : now,
      now,
    }));
    const { starts, lookStarting } = plantedWith(
      true,
      "reviewers.desk",
      settings,
    );
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    expect(starts()).toHaveLength(0);
  });

  test("a direct Reviewer cannot post after the Lookout clears its local Watch and inherits true", async () => {
    let inherited = false;
    const settings = settingsFor((_garden, id, now) => ({
      here: inherited && id === WATCH ? null : now,
      now,
    }));
    const { g, lookStarting, starts } = plantedWith(
      true,
      "reviewers.desk",
      settings,
    );
    const pull = opened(7, 1, KIM);
    await lookStarting([pull], [pull]);
    const as = g.tendOf(starts()[0]!.tendy);
    inherited = true;
    await g.advance(LOOK_MS);
    await g.acted();
    for (let read = 0; read < 3; read++) shownAt(g, 1, "OPEN");
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 91, LINK),
    );
    const posted = await leave(g, as, 1, "approve", "Ran the kettle tests.");
    expect(reviewsSent(g)).toEqual([]);
    expect(refusal(posted)).toStartWith("invalid:");
  });

  test.each([
    "git@github.com:another/r.git",
    "",
    "git@elsewhere.invalid:o/r.git",
  ])(
    "a changed or unavailable origin %s blocks posting even before the next look",
    async (origin) => {
      const { g, as } = await reviewerOn();
      g.choose("repository", "/work/r");
      g.world.processes.scriptArgs(
        "git",
        ["-C", "/work/r", "remote"],
        ends(origin ? 0 : 1, origin),
      );
      shownAt(g, 1, "OPEN");
      g.world.http.respond(
        "POST",
        REVIEWS,
        submittedReview("APPROVED", 91, LINK),
      );
      const posted = await leave(g, as, 1, "approve", "Tests passed.");
      expect(posted.kind).toBe("refused");
      expect(reviewsSent(g)).toEqual([]);
    },
  );

  test("a push between listing and assignment cannot give the Reviewer a different head from the one being tracked", async () => {
    const { g, lookStarting, starts, reviewer } = await reviewerOn();
    await lookStarting([opened(7, 2, KIM)], [opened(7, 3, KIM)]);
    expect(g.standsAt(reviewer)).toBe(headOf(g, 7, 1));
    expect(lettersTo(g, reviewer)).toEqual([]);
    await lookStarting([opened(7, 3, KIM)], [opened(7, 3, KIM)]);
    expect(starts()).toHaveLength(1);
    expect(g.standsAt(reviewer)).toBe(headOf(g, 7, 3));
    expect(lettersTo(g, reviewer)).toEqual([roundLetter(g, 2, 3)]);
  });

  test("a stalled list defers the review quietly and the next successful look starts it", async () => {
    const { g, starts, lookStarting } = planted(true);
    for (const _ of [1, 2]) {
      g.world.http.respondNever("POST", "https://api.github.com/graphql");
      await g.advance(LOOK_MS);
      const { waited } = await drive(g, g.acted(), 500, 55_000);
      expect(waited).toBeLessThan(60_000);
    }
    expect(starts()).toHaveLength(0);
    const looks = (await g.acted()).filter((one) => one.listener === "look");
    expect(looks.map((one) => one.outcome.kind)).toEqual([
      "settled",
      "settled",
    ]);
    const first = opened(7, 1, KIM);
    await lookStarting([first], [first]);
    expect(starts()).toHaveLength(1);
  });

  test("a stuck repository lookup keeps the pending review and recovers on the next look", async () => {
    const { g, lookStarting, starts, living } = planted(true);
    const first = opened(7, 1, KIM);
    const second = opened(8, 1, KIM);
    await lookStarting([first], [first]);
    const before = living();
    expect(before).toHaveLength(1);
    g.choose("repository", "/source");
    const args = ["-C", "/source", "remote", "get-url", "origin"];
    g.world.processes.scriptOnce("git", args, { kind: "runs" });
    const { waited } = await drive(g, g.advance(LOOK_MS), 500, 19_500);
    expect(waited).toBeGreaterThan(0);
    expect(living()).toEqual(before);
    g.world.processes.scriptArgs("git", args, ends(0, REPOSITORY));
    await lookStarting([first], []);
    expect(living()).toEqual(before);
    g.choose("repository", REPOSITORY);
    await lookStarting([first, second], [second]);
    expect(starts()).toHaveLength(2);
    expect(living()).toContain(before[0]!);
  });

  test("a Reviewer it starts leaves its review with review.post alone: its own call of pr.review or pr.reply is refused, and its brief names neither", async () => {
    const { g, as, starts } = await reviewerOn();
    const ref = { owner: "o", repo: "r", number: 7 };
    const own = await as.call("pr.review", {
      ...ref,
      commit: headOf(g, 7, 1),
      verdict: "approve",
      body: "Fine.",
      comments: [],
    });
    const replied = await as.call("pr.reply", {
      ...ref,
      replies: [{ outcome: "comment", body: "Fine." }],
    });
    const brief = starts()[0]?.brief ?? "";
    expect([
      refusal(own),
      refusal(replied),
      brief.includes("pr.review"),
      brief.includes("pr.reply"),
      brief.includes("review.post"),
    ]).toEqual([
      "denied: reviewer does not pick pr.review",
      "denied: reviewer does not pick pr.reply",
      false,
      false,
      true,
    ] as never);
  });

  test("with Auto Review on, a pull request nobody asked the owner to review starts none", async () => {
    const { look, starts } = planted(true);
    await look([
      shownWith(opened(7, 1, KIM), {
        reviewRequests: { nodes: [{ requestedReviewer: { login: "quince" } }] },
      }),
    ]);
    expect(starts()).toEqual([]);
  });

  test("a pull request with conflicts is told so once over three looks and starts none; once they are resolved, one starts", async () => {
    const { look, lookStarting, lookAnswering, starts, said } = planted(true);
    const conflicting = shownWith(opened(7, 1, KIM), {
      mergeable: "CONFLICTING",
    });
    await lookAnswering(conflicting);
    await look([conflicting]);
    await look([conflicting]);
    const before = starts().length;
    await lookStarting([opened(7, 2, KIM)], [opened(7, 2, KIM)]);
    expect([said(), before, starts().length]).toEqual([
      [commented(conflictLine("main"))],
      0,
      1,
    ] as never);
  });

  test("a pull request GitHub has not yet said merges cleanly is told nothing and starts none", async () => {
    const { look, starts, said } = planted(true);
    await look([shownWith(opened(7, 1, KIM), { mergeable: "UNKNOWN" })]);
    await look([shownWith(opened(7, 1, KIM), { mergeable: "UNKNOWN" })]);
    expect([said(), starts()]).toEqual([[], []] as never);
  });

  test("failing checks are named once per head, again at a new head still failing, and once they pass one starts", async () => {
    const { g, look, lookStarting, lookAnswering, starts, said } =
      planted(true);
    await lookAnswering(
      shownWith(opened(7, 1, KIM), failing(["unit", "lint"])),
    );
    await look([shownWith(opened(7, 1, KIM), failing(["unit", "lint"]))]);
    await lookAnswering(shownWith(opened(7, 2, KIM), failing(["unit"])));
    const before = starts().length;
    await lookStarting([opened(7, 3, KIM)], [opened(7, 3, KIM)]);
    expect([said(), before, starts().length]).toEqual([
      [
        commented(failingLine(["lint", "unit"], headOf(g, 7, 1))),
        commented(failingLine(["unit"], headOf(g, 7, 2))),
      ],
      0,
      1,
    ] as never);
  });

  test("with Auto Review off nothing is posted and nothing starts, however many looks", async () => {
    const { look, starts, said } = planted(false);
    await look([
      opened(7, 1, KIM),
      shownWith(opened(8, 1, KIM), { mergeable: "CONFLICTING" }),
      shownWith(opened(9, 1, KIM), failing(["unit"])),
    ]);
    await look([
      opened(7, 1, KIM),
      shownWith(opened(8, 1, KIM), { mergeable: "CONFLICTING" }),
      shownWith(opened(9, 1, KIM), failing(["unit"])),
    ]);
    expect([said(), starts()]).toEqual([[], []] as never);
  });

  test("a pull request another login opened starts one Reviewer inside the Lookout's garden through pr.assignReview, its checkout at the head, briefed on that pull request alone, once however often the listener looks", async () => {
    const { g, head, look, lookStarting, starts } = planted(true);
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    await look([opened(7, 1, KIM)]);
    await look([opened(7, 1, KIM)]);
    const parents = starts().map(
      (one) =>
        g.roster.roster().entries.find((entry) => entry.id === one.tendy)
          ?.parent ?? null,
    );
    expect([
      starts().map((one) => [briefAt(g, one.brief, 1, null), one.tells]),
      parents,
      starts().map((one) => g.standsAt(one.tendy)),
    ]).toEqual([[[true, "nobody"]], [idOf(head)], [headOf(g, 7, 1)]] as never);
  });

  test("one the signed-in login opened, and one a bot opened, start none", async () => {
    const { look, starts } = planted(true);
    await look([opened(7, 1, SIGNED_IN)]);
    await look([opened(7, 1, BOT)]);
    await look([
      opened(7, 1, { __typename: "User", login: TEND.toUpperCase() }),
    ]);
    expect(starts()).toEqual([]);
  });

  test("a moved head tells the living Reviewer the work changed and starts none; once that Reviewer has ended, the next moved head starts a new one, and the same head again starts no third", async () => {
    const { g, look, lookStarting, starts, living, reviewer } =
      await reviewerOn();
    await lookStarting([opened(7, 2, KIM)], [opened(7, 2, KIM)]);
    const toldOnce = lettersTo(g, reviewer);
    await g.leave(reviewer, { kind: "tendy", tendy: g.home });
    await look([opened(7, 2, KIM)]);
    const afterEnded = starts().length;
    await lookStarting([opened(7, 3, KIM)], [opened(7, 3, KIM)]);
    await look([opened(7, 3, KIM)]);
    expect([toldOnce, afterEnded, starts().length, living().length]).toEqual([
      [roundLetter(g, 2, 2)],
      1,
      2,
      1,
    ] as never);
  });

  const approvedOnce = async () => {
    const at = await reviewerOn();
    for (let read = 0; read < 2; read++) shownAt(at.g, 1, "OPEN");
    at.g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 91, LINK),
    );
    expect(
      (await leave(at.g, at.as, 1, "approve", "Ran the kettle tests.")).kind,
    ).toBe("done");
    return at;
  };

  test("a moved head whose look Tend cuts while the checkout moves reaches the Reviewer at the next look, once", async () => {
    const { g, queue, detailed, look, lookStarting, starts, reviewer } =
      await approvedOnce();
    const moved = opened(7, 2, KIM);
    g.swap({ kind: "toolkit", toolkit: CUT_WHILE_MOVING });
    queue([moved]);
    detailed(moved);
    await g.advance(LOOK_MS);
    await drive(g, g.acted(), 5_000, 90_000);
    expect(lettersTo(g, reviewer)).toEqual([]);
    g.swap({ kind: "toolkit", toolkit: review });
    await lookStarting([moved], [moved]);
    await look([moved]);
    await look([moved]);
    expect(lettersTo(g, reviewer)).toEqual([roundLetter(g, 2, 2)]);
    expect([starts().length, g.standsAt(reviewer)]).toEqual([
      1,
      headOf(g, 7, 2),
    ]);
  });

  test("a Reviewer whose approval an earlier version kept without a wait waits for the next head once a look finds the pull request open", async () => {
    const { g, as, look, reviewer } = await reviewerOn();
    g.swap({ kind: "toolkit", toolkit: POSTED_UNPROMISED });
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
    );
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    expect((await leave(g, as, 1, "approve", "Fine.")).kind).toBe("done");
    g.swap({ kind: "toolkit", toolkit: review });
    const before = g.promised(reviewer);
    await look([opened(7, 1, KIM)]);
    expect([before, g.promised(reviewer).map((one) => one.words)]).toEqual([
      [],
      [STANDS_BY_APPROVED],
    ] as never);
    expect(lettersTo(g, reviewer)).toEqual([]);
  });

  test("a moved head an earlier version kept without telling the Reviewer is given at the first look after the update, once", async () => {
    const { g, look, lookStarting, starts, reviewer } = await approvedOnce();
    const moved = opened(7, 2, KIM);
    g.swap({ kind: "toolkit", toolkit: LEFT_UNTOLD });
    await lookStarting([moved], [moved]);
    expect(lettersTo(g, reviewer)).toEqual([]);
    g.swap({ kind: "toolkit", toolkit: startedAgain() });
    g.restart();
    await look([moved]);
    await look([moved]);
    expect(lettersTo(g, reviewer)).toEqual([roundLetter(g, 2, 2)]);
    expect(starts()).toHaveLength(1);
  });

  test("a moved head an earlier version kept without telling the Reviewer is not given once the pull request is back at the head it approved", async () => {
    const { g, look, lookStarting, reviewer } = await approvedOnce();
    const moved = opened(7, 2, KIM);
    g.swap({ kind: "toolkit", toolkit: LEFT_UNTOLD });
    await lookStarting([moved], [moved]);
    g.swap({ kind: "toolkit", toolkit: startedAgain() });
    g.restart();
    await look([opened(7, 1, KIM)]);
    expect(lettersTo(g, reviewer)).toEqual([]);
  });

  test("a moved head an earlier version kept without telling the Reviewer is dropped where the pull request merged before the update", async () => {
    const { g, look, lookStarting, reviewer } = await approvedOnce();
    const moved = opened(7, 2, KIM);
    g.swap({ kind: "toolkit", toolkit: LEFT_UNTOLD });
    await lookStarting([moved], [moved]);
    g.swap({ kind: "toolkit", toolkit: review });
    await look([]);
    expect(lettersTo(g, reviewer)).toEqual([]);
    expect(getTendy(g.roster.roster(), reviewer)).toBeNull();
  });

  test("a pull request reviewed, closed and opened again at the same head gets a living Reviewer at the next look", async () => {
    const { g, as, look, lookStarting, starts, living } = await reviewerOn();
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
    );
    expect(
      (await leave(g, as, 1, "approve", "abc1234: ran the kettle tests.")).kind,
    ).toBe("done");
    await look([{ ...opened(7, 1, KIM), state: "CLOSED" }]);
    await lookStarting(
      [opened(7, 1, KIM)],
      [opened(7, 1, KIM), opened(7, 1, KIM)],
    );
    expect([starts().length, living().length]).toEqual([2, 1]);
  });

  test("a merged or closed pull request starts none, and its living Reviewer is ended", async () => {
    const { g, look, starts, living, reviewer } = await reviewerOn();
    await look(
      [
        opened(8, 1, KIM),
        { ...opened(9, 1, KIM), state: "MERGED" },
        { ...opened(10, 1, KIM), state: "CLOSED" },
      ].slice(1),
    );
    const ends = g
      .record()
      .ends.filter((one) => one.tendy === reviewer)
      .map((one) => one.why);
    expect([starts().length, living(), ends]).toEqual([
      1,
      [],
      [CLOSED_ENDS],
    ] as never);
  });

  test("with listeners off the listener does not look: nothing is asked of GitHub and nothing starts; on again, it looks", async () => {
    const { g, look, detailed, starts } = planted(true);
    g.choose("listeners", "off");
    await look([opened(7, 1, KIM)]);
    const sentOff = g.world.http.sent().length;
    detailed(opened(7, 1, KIM));
    g.choose("listeners", "on");
    await g.advance(LOOK_MS);
    await g.acted();
    expect([sentOff, starts().length]).toEqual([0, 1]);
  });

  test("the started Reviewer's approve is an approval on GitHub, pinned to the commit its checkout stands at, opening with Tendy's line for the verdict and the commit, then its words (AFTER-220)", async () => {
    const { g, as, reviewer } = await reviewerOn();
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
    );
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    const approved = await leave(
      g,
      as,
      1,
      "approve",
      "abc1234: ran the kettle tests.",
    );
    expect([
      g.standsAt(reviewer as TendyId),
      approved.kind,
      reviewsSent(g),
    ]).toEqual([
      headOf(g, 7, 1),
      "done",
      [["APPROVE", headOf(g, 7, 1), "abc1234: ran the kettle tests."]],
    ] as never);
    expect(reviewOpenings(g)).toEqual([
      `🌱 Tendy read \`${headOf(g, 7, 1).slice(0, 7)}\` and approves.`,
    ]);
  });

  test("the started Reviewer's ask for changes is a request for changes on GitHub, pinned to the commit it read", async () => {
    const { g, as } = await reviewerOn();
    const asked = await asksForChanges(
      g,
      as,
      "abc1234\nsrc/kettle.ts:1 boils dry.",
    );
    expect([asked.kind, reviewsSent(g)]).toEqual([
      "done",
      [
        [
          "REQUEST_CHANGES",
          headOf(g, 7, 1),
          "abc1234\nsrc/kettle.ts:1 boils dry.",
        ],
      ],
    ] as never);
    expect(reviewOpenings(g)).toEqual([
      `🌱 Tendy read \`${headOf(g, 7, 1).slice(0, 7)}\` and asks for changes.`,
    ]);
  });

  test("a second, different review at the same head and round is refused in words, the same one again answers as before, and GitHub is called once", async () => {
    const { g, as } = await reviewerOn();
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
    );
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    const first = await leave(g, as, 1, "approve", "Fine.");
    const again = await leave(
      g,
      as,
      1,
      "changes",
      "On second thought.\nsrc/kettle.ts:1 boils dry.",
    );
    const same = await leave(g, as, 1, "approve", "Fine.");
    expect([
      refusal(again),
      same,
      reviewsSent(g).map(([event]) => event),
    ]).toEqual([
      `invalid: ${otherReviewWords(headOf(g, 7, 1), 1)}`,
      first,
      ["APPROVE"],
    ] as never);
  });

  test("a lost local receipt remains unconfirmed even when a review appears on retry", async () => {
    const { g, as } = await reviewerOn();
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
    );
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    await checksRun(g, as, 1);
    filesAt(g);
    g.breakOnce({ keep: "reviewers" }, 2);
    const first = await post(g, as, 1, "approve", "Fine.");
    expect(await g.keys("memory")).toEqual([]);
    oursAt(g, 1);
    filesAt(g);
    const retried = await post(g, as, 1, "approve", "Fine.");
    expect(await g.keys("memory")).toEqual([]);
    expect([refusal(first), refusal(retried), reviewsSent(g).length]).toEqual([
      "unreachable: The local decision and pending memory could not be confirmed.",
      `invalid: ${BEING_POSTED}`,
      1,
    ] as never);
  });

  test("a Lookout whose own garden's Reviewer carries no Review approval starts no Reviewer, and says which carry to add and where", async () => {
    const g: Garden = garden({
      toolkits: [...REVIEWING, github, pr, review, memory, localSettings],
      roles: [leadOn("board.garden"), ...ROLES],
    });
    signedIn(g.world.processes, "t0ken");
    g.choose("repository", REPOSITORY);
    g.choose(AUTO_REVIEW, "o/r");
    g.choose(WATCH, true);
    const lead = g.wear("lead");
    expect(g.carry(idOf(lead), "lead", "reviewers").kind).toBe("done");
    const { lookStarting, starts } = lookerOn(g);
    const outcomes = await lookStarting(
      [opened(7, 1, KIM)],
      [opened(7, 1, KIM)],
    );
    expect([
      starts(),
      JSON.stringify(outcomes).includes(
        uncarriedHereWords([{ role: "reviewer", name: "Review approval" }]),
      ),
    ]).toEqual([[], true] as never);
  });

  test("a Lookout whose Reviewer of a pull request another assigner also holds has ended counts its next round from its own reviews, not the other's", async () => {
    const g: Garden = garden({
      toolkits: [...REVIEWING, github, pr, review, memory, localSettings],
      roles: [
        leadOn("board.garden"),
        defineRole({
          id: "other",
          tools: ["pr.assignReview"],
          listens: [],
          skills: [],
          settings: [],
          secrets: [],
          board: "board.garden",
          helpers: [],
          carries: [],
          worksIn: { kind: "folder" },
          programTools: "all",
          palette: "role-1",
          offeredFirst: false,
        }),
        ...ROLES,
      ],
    });
    signedIn(g.world.processes, "t0ken");
    g.choose("repository", REPOSITORY);
    g.choose(AUTO_REVIEW, "o/r");
    g.choose(WATCH, true);
    const lead = g.wear("lead");
    reviewsIn(g, idOf(lead), "lead");
    const { look, lookStarting, detailed, starts } = lookerOn(g);
    detailed(opened(7, 1, KIM));
    expect(
      (
        await g.wear("other").call("pr.assignReview", {
          owner: "o",
          repo: "r",
          number: 7,
          role: REVIEWER_ROLE,
          round: 5,
          reviewer: null,
          expectedHead: { kind: "current" },
          more: "",
          then: { kind: "post" },
        })
      ).kind,
    ).toBe("done");
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    const first = starts().at(-1)!.tendy;
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
    );
    expect((await leave(g, g.tendOf(first), 1, "approve", "Fine.")).kind).toBe(
      "done",
    );
    await look([{ ...opened(7, 1, KIM), state: "CLOSED" }]);
    await lookStarting(
      [opened(7, 1, KIM)],
      [opened(7, 1, KIM), opened(7, 1, KIM)],
    );
    const second = starts().at(-1)!.tendy;
    await lookStarting([opened(7, 2, KIM)], [opened(7, 2, KIM)]);
    expect([
      starts().length,
      second === first,
      lettersTo(g, second).map((one) => [
        one.slice(0, one.indexOf(":")),
        one.endsWith(headOf(g, 7, 2)),
      ]),
    ]).toEqual([3, false, [["Round 3", true]]] as never);
  });

  test("a Reviewer started on a new head after the last one ended is briefed with the head of the last review posted", async () => {
    const { g, lookStarting, starts, reviewer, as } = await reviewerOn();
    await asksForChanges(g, as, "abc1234\nsrc/kettle.ts:1 boils dry.");
    await g.leave(reviewer, { kind: "tendy", tendy: g.home });
    await lookStarting([opened(7, 2, KIM)], [opened(7, 2, KIM)]);
    expect(
      starts().map((one, at) =>
        briefAt(g, one.brief, at + 1, at === 0 ? null : headOf(g, 7, 1)),
      ),
    ).toEqual([true, true]);
  });

  test("a review is posted only at the head its checkout stands at, and only while the pull request is open: a moved head puts its checkout there and posts nothing, and a merged one posts nothing", async () => {
    const { g, as, reviewer } = await reviewerOn();
    shownAt(g, 2, "OPEN");
    shownAt(g, 2, "OPEN");
    const moved = await leave(g, as, 1, "approve", "Looks fine.");
    const stands = g.standsAt(reviewer as TendyId);
    shownAt(g, 2, "MERGED");
    const merged = await leave(g, as, 2, "approve", "Looks fine.");
    expect([refusal(moved), stands, refusal(merged), reviewsSent(g)]).toEqual([
      `invalid: ${headMovedWords(headOf(g, 7, 2))}`,
      headOf(g, 7, 2),
      `gone: ${NOT_OPEN}`,
      [],
    ] as never);
  });
});

describe("the Lookout's lists when GitHub refuses a look", () => {
  const LISTS = ["reviewers.pulls", "reviewers.authors"] as const;

  test("with its GitHub read refused, the pull requests, the closer look and a Reviewer's decision keep the rows they last read and say why, and the next good look reads them again", async () => {
    const { g, head, queue, lookStarting, starts } = plantedOn(
      true,
      "reviewers.desk",
    );
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    await g.advance(60_000);
    const garden = idOf(head);
    const reviewer = starts()[0]?.tendy ?? garden;
    const kinds = () => [
      ...LISTS.map((name) => g.reading(garden, name, {})?.kind ?? null),
      g.reading(reviewer, "reviewers.held", {})?.kind ?? null,
    ];
    const before = kinds();
    await g.advance(LOOK_MS);
    await g.acted();
    await g.advance(60_000);
    const whys = [
      ...LISTS.map((name) => g.reading(garden, name, {})),
      g.reading(reviewer, "reviewers.held", {}),
    ].map((read) => (read?.kind === "kept" ? read.why : (read?.kind ?? null)));
    const after = kinds();
    queue([opened(7, 1, KIM)]);
    await g.advance(LOOK_MS);
    await g.acted();
    await g.advance(2 * 60_000);
    expect([
      before,
      after,
      new Set(whys).size,
      whys[0]?.startsWith(
        "GitHub refused the last look at the pull requests: ",
      ),
    ]).toEqual([["read", "read", "read"], ["kept", "kept", "kept"], 1, true]);
    expect(kinds()).toEqual(["read", "read", "read"]);
  });

  const cancelled = "the call was cancelled: the daemon is stopping";
  const refusedPulls = async (g: Garden, why: string) => {
    const pulls = {
      ...github.tools.pulls,
      call: async () => refused("unreachable", why),
    };
    g.swap({
      kind: "toolkit",
      toolkit: { ...github, tools: { ...github.tools, pulls } },
    });
    await g.advance(LOOK_MS);
    await g.acted();
  };

  const watched = async () => {
    const { g, head, lookStarting, starts } = plantedOn(true, "reviewers.desk");
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    await g.advance(60_000);
    const garden = idOf(head);
    const reviewer = starts()[0]!.tendy;
    const rows = () =>
      [
        ...LISTS.map((name) => g.reading(garden, name, {})),
        g.reading(reviewer, "reviewers.held", {}),
      ].map((read) => (read?.kind === "read" ? read.value : read?.kind));
    return { g, garden, rows, before: rows(), starts };
  };

  test("shutdown leaves the last completed look intact and grants no new review permission", async () => {
    const { g, garden, rows, before, starts } = await watched();
    expect(await g.keys("reviewers")).toContain(`${garden}/auto`);
    await refusedPulls(g, cancelled);
    g.restart();
    await g.advance(60_000);
    expect(rows()).toEqual(before);
    const keys = await g.keys("reviewers");
    expect(keys).not.toContain(`${garden}/refused`);
    expect(keys).not.toContain(`${garden}/auto`);
    expect(starts()).toHaveLength(1);
    expect(reviewsSent(g)).toEqual([]);
  });

  test("shutdown does not replace a real GitHub refusal", async () => {
    const { g, head } = plantedOn(false, "reviewers.desk");
    const why = "the server could not be reached";
    await refusedPulls(g, why);
    await refusedPulls(g, cancelled);
    const garden = idOf(head);
    await g.advance(60_000);
    await g.again(garden, LISTS[0], {});
    expect(g.reading(garden, LISTS[0], {})).toMatchObject({
      why: `GitHub refused the last look at the pull requests: ${why}`,
    });
  });

  test("the board can read its saved rows after an earlier release stored a shutdown cancellation", async () => {
    const { g, garden, rows, before } = await watched();
    const key = `${garden}/refused`;
    const look = reviewers.listens.find((one) => one.id === "look")!;
    g.swap({
      kind: "toolkit",
      toolkit: {
        ...reviewers,
        listens: [
          {
            ...look,
            then: async (tend) => {
              await tend.store.put(key, { why: cancelled, until: null });
              return { kind: "settled" };
            },
          },
        ],
      },
    });
    await g.advance(LOOK_MS);
    await g.acted();
    expect(await g.keys("reviewers")).toContain(key);
    g.swap({ kind: "toolkit", toolkit: reviewers });
    g.choose(WATCH, false);
    g.restart();
    await g.advance(60_000);
    expect(rows()).toEqual(before);
  });

  test("with GitHub asking to rest, the lists keep their rows and rest until the time GitHub named, and Again under the rest answers until when and reads nothing", async () => {
    const { g, head, lookStarting } = plantedOn(true, "reviewers.desk");
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    await g.advance(60_000);
    const garden = idOf(head);
    answer(g.world.http, status(403, [["Retry-After", "600"]], ""));
    const window = g.clock.now();
    await g.advance(LOOK_MS);
    await g.acted();
    await g.advance(60_000);
    const rests = LISTS.map((name) => {
      const read = g.reading(garden, name, {});
      return read?.kind === "kept" ? read.rests : (read?.kind ?? null);
    });
    const again = await g.again(garden, "reviewers.pulls", {});
    const until = again.kind === "resting" ? Date.parse(again.until) : 0;
    expect([
      rests,
      again.kind,
      until > window + 600_000 && until <= window + LOOK_MS + 600_000,
    ]).toEqual([
      [new Date(until).toISOString(), new Date(until).toISOString()],
      "resting",
      true,
    ]);
  });

  test("the saved board snapshot strips unrelated comments and reviews and shrinks re-ask bodies while keeping re-ask intake working", async () => {
    const { g, head, look } = plantedOn(false, "reviewers.desk");
    const garden = idOf(head);
    const big = "z".repeat(25_000);
    const quiet = shownWith(opened(7, 1, KIM), {
      reviewRequests: { nodes: [] },
      reviewDecision: "APPROVED",
    });
    const noisy = shownWith(quiet, {
      reviews: startOf([
        {
          id: "R-other",
          author: { __typename: "User", login: "basil" },
          authorAssociation: "MEMBER",
          state: "COMMENTED",
          submittedAt: "2026-01-04T07:00:00Z",
          body: big,
          commit: { oid: headOf(g, 7, 1) },
        },
      ]),
      comments: startOf([
        {
          id: "C-ci",
          author: { __typename: "Bot", login: "ci-bot[bot]" },
          authorAssociation: "NONE",
          body: `CI log:\n${big}`,
          createdAt: "2026-01-04T08:00:00Z",
          lastEditedAt: null,
        },
        {
          id: "C-reask",
          author: KIM,
          body: `${big}\n@${TEND} please review again`,
          createdAt: "2026-01-04T09:00:00Z",
          lastEditedAt: null,
        },
      ]),
    });

    let storedBoard: unknown = null;
    g.swap({
      kind: "toolkit",
      toolkit: {
        ...reviewers,
        publishes: reviewers.publishes.map((one) =>
          one.name === "pulls"
            ? {
                ...one,
                read: async (tend, params) => {
                  storedBoard = await tend.store.get(`${garden}/board`);
                  return one.read(tend, params);
                },
              }
            : one,
        ),
      },
    });

    await look([quiet]);
    await look([noisy]);
    await g.advance(60_000);
    expect(storedBoard).not.toBeNull();
    expect(JSON.stringify(storedBoard).length).toBeLessThan(2_000);
    const reading = g.reading(garden, "reviewers.pulls", {});
    expect(reading?.kind).toBe("read");
    const items =
      reading?.kind === "read"
        ? ((
            reading.value as {
              items: readonly { id: string; press: unknown }[];
            }
          ).items ?? [])
        : [];
    expect(items).toMatchObject([
      { id: "#7", press: { tool: "reviewers.start" } },
    ]);
  });
});
