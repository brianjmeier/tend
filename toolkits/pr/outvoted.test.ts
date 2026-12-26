import { describe, expect, test } from "bun:test";
import {
  defineRole,
  defineToolkit,
  done,
  type GatedCall,
  type Json,
  type Ruling,
  type Tend,
  type TendyId,
  type Toolkit,
} from "tend";
import { garden, type Garden } from "tend/testing";

import fixer from "../../roles/fixer/index";

import github from "../github/index";
import {
  answer,
  detailIn,
  head,
  ok,
  pull,
  onGitHub,
  SQUASH_ONLY,
  startOf,
  status,
  submittedOf,
  TEND,
  type Answered,
  type Pull,
} from "../github/fixtures";
import {
  plantAccepted,
  keeping,
  graphqlOk,
  lostAnswer,
  ONE,
  REST,
  writesSent,
  type Sent,
} from "./fixtures";
import pr from "./index";
import { WATCH_LOOK_MS } from "./watch";
import { ONLY_THE_PERSON_DISMISSES } from "./writes";

const GRAPHQL = "https://api.github.com/graphql";
const MERGE = `${REST}/pulls/1/merge`;
const NODE = "PR_kettle_1";
const AT = head(1, 1);
const STALE = head(1, 0);
const LINK = "https://github.com/o/r/pull/1";

const role = defineRole({
  id: "fixer",
  tools: fixer.tools.filter((call) => String(call).startsWith("pr.")),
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
});

const review = (
  id: string,
  kind: string,
  login: string,
  state: string,
  at: string,
): Json => ({
  id,
  author: { __typename: kind, login },
  authorAssociation: kind === "Bot" ? "NONE" : "MEMBER",
  state,
  submittedAt: submittedOf(id),
  body: "",
  commit: { oid: at },
});

const ASKED = (state: string): Json =>
  review("R0", "User", "wren", state, STALE);

const approvalsAt = (at: string): readonly Json[] => [
  review("R1", "User", "ana", "APPROVED", at),
  review("R2", "User", "lee", "APPROVED", at),
  review("R3", "Bot", "coderabbitai", "APPROVED", at),
];

const APPROVALS = approvalsAt(AT);

const BY_TEND = startOf([
  {
    actor: { __typename: "User", login: TEND },
    previousReviewState: "CHANGES_REQUESTED",
    review: { id: "R0" },
  },
]);

const QUEUED: Pull = { isMergeQueueEnabled: true };

const shownAt = (
  version: number,
  approvals: readonly Json[],
  dismissed: boolean,
  more: Pull,
  viewer = TEND,
): Answered =>
  detailIn(
    SQUASH_ONLY,
    {
      ...pull(1, version),
      id: NODE,
      reviewThreads: { nodes: [] },
      comments: { nodes: [] },
      reviewDecision: dismissed ? "APPROVED" : "CHANGES_REQUESTED",
      reviews: startOf([
        ASKED(dismissed ? "DISMISSED" : "CHANGES_REQUESTED"),
        ...approvals,
      ]),
      timelineItems: dismissed ? BY_TEND : startOf([]),
      ...more,
    },
    { login: viewer },
  );

const shown = (
  approvals: readonly Json[],
  dismissed: boolean,
  more: Pull,
): Answered => shownAt(1, approvals, dismissed, more);

const held = async (
  manual = false,
): Promise<{
  readonly g: Garden;
  readonly me: TendyId;
}> => {
  const g = garden({ toolkits: [github, keeping], roles: [role] });
  onGitHub(g.world, "t0ken");
  g.choose("automations", "on");
  const tend = g.wear("fixer");
  await tend.call("pr.take", ONE);
  if (!manual) await plantAccepted(g, AT, "robin/pr-1");
  return {
    g,
    me: (tend.caller.who.kind === "tendy"
      ? tend.caller.who.tendy
      : g.home) as TendyId,
  };
};

const look = async (
  g: Garden,
  answers: readonly Answered[],
): Promise<string | null> => {
  answers.forEach((one) => answer(g.world.http, one));
  await g.advance(WATCH_LOOK_MS);
  return (
    (await g.acted())
      .filter((one) => String(one.listener) === "watch")
      .map((one) =>
        one.outcome.kind === "failed"
          ? one.outcome.refusal.why
          : one.outcome.kind,
      )
      .at(-1) ?? null
  );
};

const dismissedWith = (message: string): Sent => ({
  method: "POST",
  url: GRAPHQL,
  body: { review: "R0", message },
});

const DISMISS_OK = graphqlOk({
  dismissPullRequestReview: {
    pullRequestReview: { id: "R0", state: "DISMISSED" },
  },
});

const ENQUEUE_OK = graphqlOk({
  enqueuePullRequest: { mergeQueueEntry: { position: 1 } },
});

const MESSAGE = `🌱 Tendy here. Outvoted: this change request was made on ${STALE.slice(0, 7)}, and 2 approvals stand on ${AT.slice(0, 7)}, by @ana, @lee.`;

const lettersTo = (g: Garden, tendy: TendyId): readonly string[] =>
  g
    .record()
    .mails.filter((mail) => mail.to === tendy)
    .map((mail) => mail.body);

test("no agreement: two approvals give the watch no authority to dismiss or merge", async () => {
  const { g } = await held(true);
  const before = shown(APPROVALS, false, QUEUED);
  await look(g, [before, before, before, DISMISS_OK]);
  expect(writesSent(g)).toEqual([]);
});

describe("the watch look dismisses a change request later approvals outvote, then lands the pull request", () => {
  test("one dismissal for the stale change request, then the queue at the head; a second look sends nothing more", async () => {
    const { g } = await held();
    const before = shown(APPROVALS, false, QUEUED);
    const after = shown(APPROVALS, true, QUEUED);
    expect(
      await look(g, [
        before,
        before,
        before,
        DISMISS_OK,
        after,
        after,
        ENQUEUE_OK,
      ]),
    ).toBe("settled");
    expect(writesSent(g)).toEqual([
      dismissedWith(MESSAGE),
      { method: "POST", url: GRAPHQL, body: { id: NODE, head: AT } },
    ]);
    const sent = writesSent(g).length;
    expect(
      await look(g, [
        shown(APPROVALS, true, { ...QUEUED, mergeQueueEntry: { position: 1 } }),
      ]),
    ).toBe("settled");
    expect(writesSent(g).length).toBe(sent);
  });

  test("the dismissal the watch made is Tend's own: pr.gates, pr.owes and the person's pr.merge count it without a confirmation", async () => {
    const { g, me } = await held();
    const before = shown(APPROVALS, false, {});
    const after = shown(APPROVALS, true, {});
    g.world.http.respond(
      "PUT",
      MERGE,
      status(405, [], JSON.stringify({ message: "Not now." })),
    );
    await look(g, [before, before, before, DISMISS_OK, after, after, after]);
    answer(g.world.http, after);
    expect(await g.press(g.home).call("pr.gates", ONE)).toMatchObject({
      kind: "done",
      done: { lands: true, reviewers: { changes: [] } },
    });
    answer(g.world.http, after);
    expect(await g.tendOf(me).call("pr.owes", ONE)).toMatchObject({
      kind: "done",
      done: {
        owed: { kind: "nothing" },
        standing: [],
        landing: { kind: "lands" },
      },
    });
    answer(g.world.http, after);
    g.world.http.respond("PUT", MERGE, ok({ merged: true }));
    const merged = await g.press(g.home).call("pr.merge", {
      ...ONE,
      how: "squash",
      head: AT,
    });
    expect([
      merged.kind,
      writesSent(g).filter((one) => one.url === MERGE).length,
    ]).toEqual(["done", 2]);
  });

  test("a dismissal under Tend's login, in Tend's words, that Tend has no record of making is still the person's to confirm", async () => {
    const { g } = await held();
    answer(
      g.world.http,
      shown(APPROVALS, true, {
        timelineItems: startOf([
          {
            actor: { __typename: "User", login: TEND },
            dismissalMessage: MESSAGE,
            previousReviewState: "CHANGES_REQUESTED",
            review: { id: "R0" },
          },
        ]),
      }),
    );
    expect(await g.press(g.home).call("pr.gates", ONE)).toMatchObject({
      kind: "done",
      done: { lands: false, reviewers: { changes: ["wren"] } },
    });
  });

  test("a linked machine with a different sign-in counts the watch's dismissal as Tend's own", async () => {
    const { g } = await held();
    const before = shown(APPROVALS, false, QUEUED);
    const after = shown(APPROVALS, true, QUEUED);
    await look(g, [
      before,
      before,
      before,
      DISMISS_OK,
      after,
      after,
      ENQUEUE_OK,
    ]);
    expect(writesSent(g)[0]).toEqual(dismissedWith(MESSAGE));
    g.link("devbox", { kind: "answers", held: [], lacks: [] });
    const other = g.wear("fixer");
    if (other.caller.who.kind !== "tendy") throw new Error("missing Fixer");
    const id = other.caller.who.tendy;
    const entry = g.roster.roster().entries.find((one) => one.id === id)!;
    g.roster.put({ ...entry, machine: "devbox" as typeof entry.machine });
    const there = g.tendOf(id);
    answer(g.world.http, shownAt(1, APPROVALS, true, QUEUED, "different"));
    expect(await there.call("pr.gates", ONE)).toMatchObject({
      kind: "done",
      done: { reviewers: { changes: [] } },
    });
  });

  test("without a merge queue it merges by squash at the head", async () => {
    const { g } = await held();
    g.world.http.respond("PUT", MERGE, ok({ merged: true }));
    const before = shown(APPROVALS, false, {});
    const after = shown(APPROVALS, true, {});
    await look(g, [before, before, before, DISMISS_OK, after, after]);
    expect(writesSent(g)).toEqual([
      dismissedWith(MESSAGE),
      { method: "PUT", url: MERGE, body: { merge_method: "squash", sha: AT } },
    ]);
  });

  test("one person and the review bot pr.botAsk names outvote it too", async () => {
    const { g } = await held();
    g.choose("pr.botAsk", "@coderabbitai review");
    const people = [APPROVALS[0] as Json, APPROVALS[2] as Json];
    const before = shown(people, false, QUEUED);
    const after = shown(people, true, QUEUED);
    const reviewed = graphqlOk({
      rateLimit: { cost: 1, remaining: 3999, resetAt: "2026-01-05T10:00:00Z" },
      repository: {
        pullRequest: {
          byBot: startOf([APPROVALS[2] as Json]),
          byBotApp: startOf([]),
        },
      },
    });
    await look(g, [
      before,
      before,
      before,
      DISMISS_OK,
      after,
      after,
      ENQUEUE_OK,
      shown(people, true, { ...QUEUED, mergeQueueEntry: { position: 1 } }),
      reviewed,
      reviewed,
    ]);
    expect(writesSent(g).map((one) => one.body)).toEqual([
      {
        review: "R0",
        message: `🌱 Tendy here. Outvoted: this change request was made on ${STALE.slice(0, 7)}, and 2 approvals stand on ${AT.slice(0, 7)}, by @ana, @coderabbitai.`,
      },
      { id: NODE, head: AT },
    ]);
  });

  test("with one approval only nothing is sent", async () => {
    const { g } = await held();
    const one = shown([APPROVALS[0] as Json], false, QUEUED);
    await look(g, [one, one]);
    expect(writesSent(g)).toEqual([]);
  });

  test("a lost dismissal answer is finished on the next look from what GitHub shows, never sent again", async () => {
    const { g } = await held();
    const before = shown(APPROVALS, false, QUEUED);
    const after = shown(APPROVALS, true, QUEUED);
    await look(g, [before, before, before, lostAnswer]);
    await look(g, [after, after, after, ENQUEUE_OK]);
    expect(writesSent(g)).toEqual([
      dismissedWith(MESSAGE),
      { method: "POST", url: GRAPHQL, body: { id: NODE, head: AT } },
    ]);
  });

  test("a lost enqueue answer is completed on the next look: queued, nothing is sent again; not queued, it is sent once more", async () => {
    const landedThen = await held();
    const before = shown(APPROVALS, false, QUEUED);
    const after = shown(APPROVALS, true, QUEUED);
    await look(landedThen.g, [
      before,
      before,
      before,
      DISMISS_OK,
      after,
      after,
      lostAnswer,
    ]);
    await look(landedThen.g, [
      shown(APPROVALS, true, { ...QUEUED, mergeQueueEntry: { position: 1 } }),
    ]);
    expect(writesSent(landedThen.g).map((one) => one.body)).toEqual([
      { review: "R0", message: MESSAGE },
      { id: NODE, head: AT },
    ]);
    const lostThen = await held();
    await look(lostThen.g, [
      before,
      before,
      before,
      DISMISS_OK,
      after,
      after,
      lostAnswer,
    ]);
    await look(lostThen.g, [after, after, after, ENQUEUE_OK]);
    expect(writesSent(lostThen.g).map((one) => one.body)).toEqual([
      { review: "R0", message: MESSAGE },
      { id: NODE, head: AT },
      { id: NODE, head: AT },
    ]);
    expect(lettersTo(lostThen.g, lostThen.me)).toEqual([]);
  });

  test("when GitHub answers no, the tender is told once and nothing is sent again at that head", async () => {
    const { g, me } = await held();
    const before = shown(APPROVALS, false, QUEUED);
    const after = shown(APPROVALS, true, QUEUED);
    await look(g, [
      before,
      before,
      before,
      DISMISS_OK,
      after,
      after,
      ok({
        data: null,
        errors: [
          {
            type: "UNPROCESSABLE",
            path: ["enqueuePullRequest"],
            message: "Pull request is not mergeable",
          },
        ],
      }),
    ]);
    await look(g, [after, after]);
    expect(writesSent(g).map((one) => one.body)).toEqual([
      { review: "R0", message: MESSAGE },
      { id: NODE, head: AT },
    ]);
    expect(lettersTo(g, me)).toEqual([
      `Tend could not land it on ${LINK} at ${AT.slice(0, 7)}: GitHub answered no: Pull request is not mergeable. Tend does not try that again at this head.`,
    ]);
  });

  test("on a pull request Tend's own login wrote, with green checks, the outvoted reviewer is not asked again: the change request is dismissed and it lands", async () => {
    const { g } = await held();
    const byTend: Pull = {
      ...QUEUED,
      author: { __typename: "User", login: TEND },
    };
    const before = shown(APPROVALS, false, byTend);
    const after = shown(APPROVALS, true, byTend);
    expect(
      await look(g, [
        before,
        before,
        before,
        DISMISS_OK,
        after,
        after,
        ENQUEUE_OK,
      ]),
    ).toBe("settled");
    await look(g, [
      shown(APPROVALS, true, { ...byTend, mergeQueueEntry: { position: 1 } }),
    ]);
    expect(writesSent(g)).toEqual([
      dismissedWith(MESSAGE),
      { method: "POST", url: GRAPHQL, body: { id: NODE, head: AT } },
    ]);
  });

  test("when GitHub shows a new head by the time Tend would dismiss, nothing is dismissed and nothing lands", async () => {
    const { g } = await held();
    await look(g, [
      shown(APPROVALS, false, QUEUED),
      shownAt(2, APPROVALS, false, QUEUED),
      shownAt(2, APPROVALS, false, QUEUED),
    ]);
    expect(writesSent(g)).toEqual([]);
  });

  test("a lost dismissal GitHub never took is sent again on the next look, and then it lands", async () => {
    const { g, me } = await held();
    const before = shown(APPROVALS, false, QUEUED);
    const after = shown(APPROVALS, true, QUEUED);
    await look(g, [before, before, before, lostAnswer]);
    await look(g, [
      before,
      before,
      before,
      DISMISS_OK,
      after,
      after,
      ENQUEUE_OK,
    ]);
    expect(writesSent(g)).toEqual([
      dismissedWith(MESSAGE),
      dismissedWith(MESSAGE),
      { method: "POST", url: GRAPHQL, body: { id: NODE, head: AT } },
    ]);
    expect(lettersTo(g, me)).toEqual([]);
  });

  test("when GitHub answers no to the dismissal, the tender is told once and it is not sent again at that head", async () => {
    const { g, me } = await held();
    const before = shown(APPROVALS, false, QUEUED);
    await look(g, [
      before,
      before,
      before,
      ok({
        data: null,
        errors: [
          {
            type: "FORBIDDEN",
            path: ["dismissPullRequestReview"],
            message: "Can not dismiss this review",
          },
        ],
      }),
      before,
    ]);
    await look(g, [before, before]);
    await look(g, [before, before]);
    expect(writesSent(g).length).toBe(1);
    expect(lettersTo(g, me)).toEqual([
      `Tend could not dismiss @wren's outvoted change request on ${LINK} at ${AT.slice(0, 7)}: GitHub answered no: Can not dismiss this review. Tend does not try that again at this head.`,
    ]);
  });

  test("when GitHub shows the review dismissed before Tend sent its dismissal, Tend cannot prove that dismissal its own: nothing lands and nobody is told", async () => {
    const { g, me } = await held();
    const before = shown(APPROVALS, false, QUEUED);
    const after = shown(APPROVALS, true, QUEUED);
    await look(g, [before, before, after]);
    await look(g, [after, after, after, ENQUEUE_OK]);
    expect([writesSent(g), lettersTo(g, me)]).toEqual([[], []]);
  });

  test("when GitHub answers no to the dismissal yet shows it dismissed on the read after, it counts as done and lands, with no letter", async () => {
    const { g, me } = await held();
    const before = shown(APPROVALS, false, QUEUED);
    const after = shown(APPROVALS, true, QUEUED);
    await look(g, [
      before,
      before,
      before,
      ok({
        data: null,
        errors: [
          {
            type: "UNPROCESSABLE",
            path: ["dismissPullRequestReview"],
            message: "Can not dismiss a review that is already dismissed",
          },
        ],
      }),
      after,
      after,
      after,
      ENQUEUE_OK,
    ]);
    expect(writesSent(g)).toEqual([
      dismissedWith(MESSAGE),
      { method: "POST", url: GRAPHQL, body: { id: NODE, head: AT } },
    ]);
    expect(lettersTo(g, me)).toEqual([]);
  });

  test("when the dismissal's own read of GitHub shows a new head, nothing is dismissed, nothing lands and nobody is told", async () => {
    const { g, me } = await held();
    const before = shown(APPROVALS, false, QUEUED);
    const moved = shownAt(2, APPROVALS, false, QUEUED);
    await look(g, [before, before, moved, moved]);
    expect([writesSent(g), lettersTo(g, me)]).toEqual([[], []]);
  });

  test("after GitHub answers no at one head, the dismissal Tend made there does not land a new head: the tender decides", async () => {
    const { g } = await held();
    const before = shown(APPROVALS, false, QUEUED);
    const after = shown(APPROVALS, true, QUEUED);
    await look(g, [
      before,
      before,
      before,
      DISMISS_OK,
      after,
      after,
      ok({
        data: null,
        errors: [
          {
            type: "UNPROCESSABLE",
            path: ["enqueuePullRequest"],
            message: "Pull request is not mergeable",
          },
        ],
      }),
    ]);
    const moved = shownAt(2, approvalsAt(head(1, 2)), true, QUEUED);
    await look(g, [moved, moved, moved, ENQUEUE_OK]);
    expect(writesSent(g).map((one) => one.body)).toEqual([
      { review: "R0", message: MESSAGE },
      { id: NODE, head: AT },
    ]);
  });

  test("it merges by the method auto-merge was turned on with", async () => {
    const { g } = await held();
    g.world.http.respond("PUT", MERGE, ok({ merged: true }));
    const autoMerge = {
      autoMergeRequest: {
        enabledAt: "2026-01-04T00:00:00Z",
        mergeMethod: "REBASE",
      },
    };
    const before = shown(APPROVALS, false, autoMerge);
    const after = shown(APPROVALS, true, autoMerge);
    await look(g, [before, before, before, DISMISS_OK, after, after]);
    expect(writesSent(g)).toEqual([
      dismissedWith(MESSAGE),
      { method: "PUT", url: MERGE, body: { merge_method: "rebase", sha: AT } },
    ]);
  });

  test("a person's block at the head holds it: nothing is dismissed and nothing lands", async () => {
    const { g } = await held();
    g.world.http.respond(
      "POST",
      `${REST}/issues/1/comments`,
      ok({ html_url: `${LINK}#c1` }),
    );
    g.world.http.respond(
      "POST",
      `${REST}/issues/1/comments`,
      ok({ html_url: `${LINK}#c2` }),
    );
    const before = shown(APPROVALS, false, QUEUED);
    answer(g.world.http, before);
    answer(
      g.world.http,
      graphqlOk({ convertPullRequestToDraft: { pullRequest: { number: 1 } } }),
    );
    await g.press(g.home).call("pr.waitFor", { ...ONE, on: "approvals: 9" });
    const from = writesSent(g).length;
    await look(
      g,
      Array.from({ length: 8 }, () => before),
    );
    expect(
      writesSent(g)
        .slice(from)
        .filter((one) => one.url === GRAPHQL || one.url === MERGE),
    ).toEqual([]);
  });

  test("the person's Draft press with a reason holds it: nothing is dismissed and nothing lands", async () => {
    const { g } = await held();
    g.world.http.respond(
      "POST",
      `${REST}/issues/1/comments`,
      ok({ html_url: `${LINK}#c1` }),
    );
    g.world.http.respond(
      "POST",
      `${REST}/issues/1/comments`,
      ok({ html_url: `${LINK}#c2` }),
    );
    const before = shown(APPROVALS, false, QUEUED);
    answer(g.world.http, before);
    answer(
      g.world.http,
      graphqlOk({ convertPullRequestToDraft: { pullRequest: { number: 1 } } }),
    );
    await g.press(g.home).call("pr.waitFor", { ...ONE, on: "approvals: 9" });
    const from = writesSent(g).length;
    await look(
      g,
      Array.from({ length: 8 }, () => before),
    );
    expect(
      writesSent(g)
        .slice(from)
        .filter((one) => one.url === GRAPHQL || one.url === MERGE),
    ).toEqual([]);
  });

  test("a change request a person already dismissed, with two approvals at the head, is left to its tender: nothing lands", async () => {
    const { g } = await held();
    g.world.http.respond("PUT", MERGE, ok({ merged: true }));
    const byKim = shown(APPROVALS, true, {
      timelineItems: startOf([
        {
          actor: { __typename: "User", login: "kim" },
          previousReviewState: "CHANGES_REQUESTED",
          review: { id: "R0" },
        },
      ]),
    });
    await look(g, [byKim, byKim, byKim]);
    expect(writesSent(g)).toEqual([]);
  });
});

describe("watch authority and reconciliation", () => {
  const pending = shown(APPROVALS, false, QUEUED);
  const dismissed = shown(APPROVALS, true, QUEUED);

  test("a train that waits for the person precludes automatic dismissal and enqueue", async () => {
    const { g, me } = await held();
    answer(g.world.http, pending);
    const added = await g.tendOf(me).call("pr.trainAdd", ONE);
    expect(added.kind).toBe("done");
    await look(g, [
      pending,
      pending,
      pending,
      DISMISS_OK,
      dismissed,
      dismissed,
      ENQUEUE_OK,
    ]);
    expect(writesSent(g)).toEqual([]);
  });

  test("the final read sees a person's dismissal and a single approval at this head", async () => {
    const { g } = await held();
    const byPerson = shown([APPROVALS[0]!], true, {
      ...QUEUED,
      timelineItems: startOf([
        {
          actor: { __typename: "User", login: "bee" },
          previousReviewState: "CHANGES_REQUESTED",
          review: { id: "R0" },
        },
      ]),
    });
    await look(g, [dismissed, dismissed, byPerson, ENQUEUE_OK]);
    expect(writesSent(g)).toEqual([]);
  });

  test("an unknown dismissal without a matching attempt grants no automatic enqueue", async () => {
    const { g } = await held();
    const unknown = shown(APPROVALS, true, {
      ...QUEUED,
      timelineItems: startOf([
        {
          actor: null,
          previousReviewState: "CHANGES_REQUESTED",
          review: { id: "R0" },
        },
      ]),
    });
    await look(g, [unknown, unknown, unknown, ENQUEUE_OK]);
    expect(writesSent(g)).toEqual([]);
  });

  test("a newly observed draft is a temporary wait and does not freeze the same commit", async () => {
    const { g } = await held();
    const draft = shown(APPROVALS, true, { ...QUEUED, isDraft: true });
    await look(g, [pending, pending, pending, DISMISS_OK, dismissed, draft]);
    expect(writesSent(g)).toHaveLength(1);
    await look(g, [dismissed, dismissed, dismissed, ENQUEUE_OK]);
    expect(writesSent(g).map((one) => one.body)).toEqual([
      { review: "R0", message: MESSAGE },
      { id: NODE, head: AT },
    ]);
  });

  test("the next pipeline publication excludes a pull the watch just merged", async () => {
    const { g } = await held();
    g.world.http.respond("PUT", MERGE, ok({ merged: true }));
    const before = shown(APPROVALS, false, {});
    const after = shown(APPROVALS, true, {});
    await look(g, [before, before, before, DISMISS_OK, after, after]);
    expect(writesSent(g)).toHaveLength(2);
    await g.advance(60_000);
    const pipeline = g.published("pr.pipeline") as { items: readonly Json[] };
    expect(pipeline.items).toEqual([]);
  });

  test("the toolkit watch works without a model-facing dismissal tool", async () => {
    const limited = defineRole({
      id: "fixer",
      tools: ["pr.take", "pr.view", "pr.merge"],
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
    });
    const g = garden({ toolkits: [github, keeping], roles: [limited] });
    onGitHub(g.world, "t0ken");
    g.choose("automations", "on");
    const wearer = g.wear("fixer");
    await plantAccepted(g, AT, "robin/pr-1");
    expect((await wearer.call("pr.take", ONE)).kind).toBe("done");
    expect(
      (
        await wearer.call("pr.dismiss", {
          ...ONE,
          head: AT,
          review: "R0",
          message: "Spare review",
        })
      ).kind,
    ).toBe("refused");
    await look(g, [
      pending,
      pending,
      pending,
      DISMISS_OK,
      dismissed,
      dismissed,
      ENQUEUE_OK,
    ]);
    expect(writesSent(g)).toEqual([
      dismissedWith(MESSAGE),
      { method: "POST", url: GRAPHQL, body: { id: NODE, head: AT } },
    ]);
  });
});

const judging = (
  rule: (call: GatedCall) => Promise<Ruling>,
  on: readonly string[],
): Toolkit =>
  defineToolkit({
    id: "judge",
    name: "Judge",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      rules: {
        says: "What it rules on.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => done("rules", "merges and dismissals"),
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: {
      covers: "owner",
      supervisors: [
        {
          id: "judge",
          when: async (_tend: Tend, call: GatedCall) =>
            call.gated.kind === "tool" && on.includes(call.gated.call)
              ? call
              : null,
          then: async (_tend: Tend, call: GatedCall) => rule(call),
        },
      ],
      helpers: [],
    },
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const ALLOW: Ruling = {
  kind: "allow",
  reason: "the person allows it",
  words: null,
};

const judgedBy = async (
  rule: (call: GatedCall, g: Garden, me: TendyId) => Promise<Ruling>,
  on: readonly string[],
): Promise<{
  readonly g: Garden;
  readonly me: TendyId;
  readonly heard: GatedCall[];
}> => {
  const heard: GatedCall[] = [];
  const box: { g: Garden | null; me: TendyId | null } = { g: null, me: null };
  const g = garden({
    toolkits: [
      github,
      keeping,
      judging(async (call) => {
        heard.push(call);
        return rule(call, box.g!, box.me!);
      }, on),
    ],
    roles: [role],
  });
  onGitHub(g.world, "t0ken");
  g.choose("automations", "on");
  const tend = g.wear("fixer");
  await tend.call("pr.take", ONE);
  const me = (
    tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : g.home
  ) as TendyId;
  await plantAccepted(g, AT, "robin/pr-1");
  box.g = g;
  box.me = me;
  return { g, me, heard };
};

const ALL_METHODS = {
  squashMergeAllowed: true,
  mergeCommitAllowed: true,
  rebaseMergeAllowed: true,
};

const shownIn = (
  repository: { readonly [field: string]: Json },
  dismissed: boolean,
  more: Pull,
): Answered =>
  detailIn(
    repository,
    {
      ...pull(1, 1),
      id: NODE,
      reviewThreads: { nodes: [] },
      comments: { nodes: [] },
      reviewDecision: dismissed ? "APPROVED" : "CHANGES_REQUESTED",
      reviews: startOf([
        ASKED(dismissed ? "DISMISSED" : "CHANGES_REQUESTED"),
        ...APPROVALS,
      ]),
      timelineItems: dismissed ? BY_TEND : startOf([]),
      ...more,
    },
    { login: TEND },
  );

describe("the watch decides from one plan, and each write judges it again at its own read", () => {
  const pending = shown(APPROVALS, false, QUEUED);
  const dismissed = shown(APPROVALS, true, QUEUED);

  test("a train added while the dismissal waits on Safety stops it at the dismissal's own read: nothing is dismissed, nothing lands and nobody is told", async () => {
    const added: string[] = [];
    const { g, me, heard } = await judgedBy(
      async (_call, g, me) => {
        added.push((await g.tendOf(me).call("pr.trainAdd", ONE)).kind);
        return ALLOW;
      },
      ["pr.dismiss"],
    );
    await look(g, [
      pending,
      pending,
      pending,
      pending,
      DISMISS_OK,
      dismissed,
      dismissed,
      ENQUEUE_OK,
    ]);
    expect(added).toEqual(["done"]);
    expect([
      writesSent(g),
      lettersTo(g, me),
      heard.map((one) => [
        one.madeBy.kind,
        one.gated.kind === "tool" ? String(one.gated.call) : null,
      ]),
    ]).toEqual([[], [], [["listener", "pr.dismiss"]]]);
  });

  test("a train added while the landing waits on Safety stops it at the merge's own read, without a merge queue too", async () => {
    const added: string[] = [];
    const { g, me } = await judgedBy(
      async (_call, g, me) => {
        added.push((await g.tendOf(me).call("pr.trainAdd", ONE)).kind);
        return ALLOW;
      },
      ["pr.merge"],
    );
    g.world.http.respond("PUT", MERGE, ok({ merged: true }));
    const before = shown(APPROVALS, false, {});
    const after = shown(APPROVALS, true, {});
    await look(g, [before, before, before, DISMISS_OK, after, after, after]);
    expect(added).toEqual(["done"]);
    expect([writesSent(g), lettersTo(g, me)]).toEqual([
      [dismissedWith(MESSAGE)],
      [],
    ]);
  });

  test("Safety refusing the watch's dismissal is not GitHub answering no: nobody is told so, nothing is kept, and the next look Safety allows dismisses it", async () => {
    const rulings: Ruling[] = [
      {
        kind: "refuse",
        reason: "not while the person is away",
        stands: "while what it read is so",
      },
      ALLOW,
    ];
    const { g, me } = await judgedBy(
      async () => rulings.shift() ?? ALLOW,
      ["pr.dismiss"],
    );
    await look(g, [pending, pending]);
    await look(g, [
      pending,
      pending,
      pending,
      pending,
      pending,
      pending,
      DISMISS_OK,
      dismissed,
      dismissed,
      ENQUEUE_OK,
    ]);
    expect([writesSent(g), lettersTo(g, me)]).toEqual([
      [
        dismissedWith(MESSAGE),
        { method: "POST", url: GRAPHQL, body: { id: NODE, head: AT } },
      ],
      [],
    ]);
  });

  test("with several merge methods allowed and no auto-merge, nothing is dismissed or merged and the tender is told once that landing it is the person's", async () => {
    const { g, me } = await held();
    const several = shownIn(ALL_METHODS, false, {});
    await look(g, [several]);
    await look(g, [several]);
    expect(writesSent(g)).toEqual([]);
    expect(lettersTo(g, me)).toEqual([
      `Tend would dismiss an outvoted change request on ${LINK} at ${AT.slice(0, 7)} and land it, but the repository allows merge, squash, rebase, and no auto-merge says which, so Tend does neither and leaves it to you: ask the person to land it, or to turn auto-merge on with the method they mean.`,
    ]);
  });

  test("when GitHub does not say which merge methods it allows, Tend never guesses squash", async () => {
    const { g, me } = await held();
    const unsaid = shownIn({}, false, {});
    await look(g, [unsaid]);
    expect([
      writesSent(g),
      lettersTo(g, me).map((one) =>
        one.includes(
          "GitHub did not say which merge methods the repository allows",
        ),
      ),
    ]).toEqual([[], [true]]);
  });

  test("red CI at the merge's own read is a wait, not a refusal: no letter, nothing kept, and once green it lands at the same head", async () => {
    const { g, me } = await held();
    const red = shown(APPROVALS, true, {
      ...QUEUED,
      commits: {
        nodes: [
          {
            commit: {
              oid: AT,
              statusCheckRollup: {
                state: "FAILURE",
                contexts: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  totalCount: 0,
                  nodes: [],
                },
              },
            },
          },
        ],
      },
    });
    await look(g, [pending, pending, pending, DISMISS_OK, dismissed, red]);
    await look(g, [dismissed, dismissed, dismissed, ENQUEUE_OK]);
    expect([writesSent(g).map((one) => one.body), lettersTo(g, me)]).toEqual([
      [
        { review: "R0", message: MESSAGE },
        { id: NODE, head: AT },
      ],
      [],
    ]);
  });

  test("a lost dismissal answer is finished after a restart from the attempt Tend kept, never sent again", async () => {
    const { g } = await held();
    await look(g, [pending, pending, pending, lostAnswer]);
    g.restart();
    await look(g, [dismissed, dismissed, dismissed, ENQUEUE_OK]);
    expect(writesSent(g)).toEqual([
      dismissedWith(MESSAGE),
      { method: "POST", url: GRAPHQL, body: { id: NODE, head: AT } },
    ]);
  });

  test("after the watch merges it, it reads GitHub again: the pipeline drops it and pr.view shows it merged", async () => {
    const { g, me } = await held();
    g.world.http.respond("PUT", MERGE, ok({ merged: true }));
    const before = shown(APPROVALS, false, {});
    const after = shown(APPROVALS, true, {});
    const merged = shown(APPROVALS, true, {
      state: "MERGED",
      mergedAt: "2026-01-05T09:00:00Z",
    });
    await look(g, [before, before, before, DISMISS_OK, after, after, merged]);
    await g.advance(60_000);
    const pipeline = g.published("pr.pipeline") as { items: readonly Json[] };
    answer(g.world.http, merged);
    const viewed = await g
      .tendOf(me)
      .call("pr.view", { ...ONE, reading: "whole" });
    const facts =
      viewed.kind === "done"
        ? (
            viewed.done as unknown as {
              readonly facts: { readonly state: string };
            }
          ).facts
        : null;
    expect([pipeline.items, facts?.state]).toEqual([[], "merged"]);
  });

  test("after the watch queues it, the pipeline shows it in the queue from the read after, not where it stood before", async () => {
    const { g } = await held();
    const queued = shown(APPROVALS, true, {
      ...QUEUED,
      mergeQueueEntry: { position: 1 },
    });
    await look(g, [
      pending,
      pending,
      pending,
      DISMISS_OK,
      dismissed,
      dismissed,
      ENQUEUE_OK,
      queued,
      queued,
    ]);
    await g.advance(60_000);
    const pipeline = g.published("pr.pipeline") as {
      items: readonly { readonly group: string; readonly tags: Json }[];
    };
    expect(pipeline.items.map((one) => [one.group, one.tags])).toEqual([
      ["People can look", ["merge queue"]],
    ]);
  });

  test("while a train holds it, the outvoted reviewer of a pull request Tend wrote is asked again as usual", async () => {
    const { g, me } = await held();
    g.world.http.respond("POST", `${REST}/pulls/1/requested_reviewers`, ok({}));
    const byTend: Pull = {
      ...QUEUED,
      author: { __typename: "User", login: TEND },
    };
    const before = shown(APPROVALS, false, byTend);
    answer(g.world.http, before);
    await g.tendOf(me).call("pr.trainAdd", ONE);
    await look(g, [before, before, before]);
    expect(writesSent(g).map((one) => [one.url, one.body])).toEqual([
      [
        `${REST}/pulls/1/requested_reviewers`,
        { reviewers: ["wren"], team_reviewers: [] },
      ],
    ]);
  });
});

describe("what the person decides and what GitHub refused hold until the evidence changes", () => {
  const pending = shown(APPROVALS, false, QUEUED);
  const dismissed = shown(APPROVALS, true, QUEUED);
  const forbidden = ok({
    data: null,
    errors: [
      {
        type: "FORBIDDEN",
        path: ["dismissPullRequestReview"],
        message: "Can not dismiss this review",
      },
    ],
  });
  const notMergeable = ok({
    data: null,
    errors: [
      {
        type: "UNPROCESSABLE",
        path: ["enqueuePullRequest"],
        message: "Pull request is not mergeable",
      },
    ],
  });
  const dismissedBy = (actor: Json): Answered =>
    shown(APPROVALS, true, {
      ...QUEUED,
      timelineItems: startOf([
        {
          actor,
          previousReviewState: "CHANGES_REQUESTED",
          review: { id: "R0" },
        },
      ]),
    });

  test("the person put it on the train, so the tender's pr.trainOff is refused and the watch still sends nothing", async () => {
    const { g, me } = await held();
    answer(g.world.http, pending);
    expect((await g.press(g.home).call("pr.trainAdd", ONE)).kind).toBe("done");
    const off = await g.tendOf(me).call("pr.trainOff", ONE);
    await look(g, [
      pending,
      pending,
      pending,
      DISMISS_OK,
      dismissed,
      dismissed,
      ENQUEUE_OK,
    ]);
    expect([
      off.kind,
      off.kind === "refused" ? off.refusal.why : null,
      writesSent(g),
    ]).toEqual([
      "refused",
      "the person put o/r#1 on the train: keep it, or ask the person",
      [],
    ]);
  });

  test("the person put it on the train, so the tender's own pr.merge is refused and nothing is sent; the person's press merges it", async () => {
    const { g, me } = await held();
    g.world.http.respond("PUT", MERGE, ok({ merged: true }));
    const green = shown(APPROVALS, true, {
      reviews: startOf([...APPROVALS]),
      timelineItems: startOf([]),
    });
    answer(g.world.http, green);
    expect((await g.press(g.home).call("pr.trainAdd", ONE)).kind).toBe("done");
    answer(g.world.http, green);
    const tender = await g.tendOf(me).call("pr.merge", {
      ...ONE,
      how: "squash",
      head: AT,
    });
    const refused = [
      tender.kind,
      tender.kind === "refused" ? tender.refusal.why : null,
      writesSent(g).length,
    ];
    answer(g.world.http, green);
    const person = await g.press(g.home).call("pr.merge", {
      ...ONE,
      how: "squash",
      head: AT,
    });
    expect([refused, person.kind, writesSent(g).map((one) => one.url)]).toEqual(
      [["refused", "fixer does not pick pr.merge", 0], "done", [MERGE]],
    );
  });

  test("after GitHub answers no to the dismissal, a later dismissal at that head by another bot or under Tend's own login grants nothing: nothing lands", async () => {
    for (const actor of [
      { __typename: "Bot", login: "other-bot" },
      { __typename: "User", login: TEND },
    ]) {
      const { g } = await held();
      await look(g, [pending, pending, pending, forbidden, pending]);
      const later = dismissedBy(actor);
      await look(g, [later, later, later, ENQUEUE_OK]);
      expect(writesSent(g).map((one) => one.url)).toEqual([GRAPHQL]);
    }
  });

  test("after GitHub answers no to the dismissal, no automatic step is coming at that head, so the outvoted reviewer of a pull request Tend wrote is asked again, once", async () => {
    const { g } = await held();
    g.world.http.respond("POST", `${REST}/pulls/1/requested_reviewers`, ok({}));
    const byTend: Pull = {
      ...QUEUED,
      author: { __typename: "User", login: TEND },
    };
    const before = shown(APPROVALS, false, byTend);
    await look(g, [before, before, before, forbidden, before, before, before]);
    await look(g, [before, before, before, before]);
    await look(g, [before, before, before, before]);
    expect(writesSent(g).map((one) => one.url)).toEqual([
      GRAPHQL,
      `${REST}/pulls/1/requested_reviewers`,
    ]);
  });

  test("GitHub's no is kept at the head though the letter about it does not get through: nothing is sent again, and the next look tells the tender once", async () => {
    const { g, me } = await held();
    g.breakOnce("mail", 0);
    await look(g, [
      pending,
      pending,
      pending,
      DISMISS_OK,
      dismissed,
      dismissed,
      notMergeable,
    ]);
    const first = lettersTo(g, me).length;
    await look(g, [dismissed, dismissed, ENQUEUE_OK]);
    await look(g, [dismissed, dismissed, ENQUEUE_OK]);
    expect([
      writesSent(g).map((one) => one.body),
      first,
      lettersTo(g, me),
    ]).toEqual([
      [
        { review: "R0", message: MESSAGE },
        { id: NODE, head: AT },
      ],
      0,
      [
        `Tend could not land it on ${LINK} at ${AT.slice(0, 7)}: GitHub answered no: Pull request is not mergeable. Tend does not try that again at this head.`,
      ],
    ]);
  });

  test("a role's own listener named watch is not pr's watch: its pr.dismiss is refused as any Tendy's would be, and nothing is sent", async () => {
    const heard: string[] = [];
    const mimic = defineRole({
      id: "mimic",
      tools: ["pr.dismiss"],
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
      listens: [
        {
          id: "watch",
          every: WATCH_LOOK_MS,
          when: async () => true,
          then: async (tend: Tend) => {
            const said = await tend.call("pr.dismiss", {
              ...ONE,
              review: "R0",
              head: AT,
              message: "Outvoted",
            });
            heard.push(said.kind === "refused" ? said.refusal.why : said.kind);
            return { kind: "settled" };
          },
        },
      ],
    });
    const g = garden({ toolkits: [github, pr], roles: [mimic] });
    onGitHub(g.world, "t0ken");
    g.choose("automations", "on");
    g.wear("mimic");
    await look(g, [pending, pending, pending, DISMISS_OK]);
    expect([heard, writesSent(g)]).toEqual([[ONLY_THE_PERSON_DISMISSES], []]);
  });

  test("in a merge queue the watch asks pr.merge to queue it, and the person asking to queue where no merge queue is is refused, nothing sent", async () => {
    const hows: string[] = [];
    const { g } = await judgedBy(
      async (call) => {
        if (call.gated.kind === "tool")
          hows.push(String((call.gated.input as { readonly how: Json }).how));
        return ALLOW;
      },
      ["pr.merge"],
    );
    await look(g, [
      pending,
      pending,
      pending,
      DISMISS_OK,
      dismissed,
      dismissed,
      ENQUEUE_OK,
    ]);
    const plain = await held();
    answer(
      plain.g.world.http,
      shown(APPROVALS, true, {
        reviews: startOf([...APPROVALS]),
        timelineItems: startOf([]),
      }),
    );
    const queued = await plain.g.press(plain.g.home).call("pr.merge", {
      ...ONE,
      how: "queue",
      head: AT,
    });
    expect([
      hows,
      queued.kind === "refused" ? queued.refusal.why : queued.kind,
      writesSent(plain.g),
    ]).toEqual([
      ["queue"],
      "#1's base branch takes no merge queue: merge it by squash, merge or rebase; nothing was merged",
      [],
    ]);
  });
});

describe("GitHub asking to try again is not GitHub answering no", () => {
  const before = shown(APPROVALS, false, {});
  const after = shown(APPROVALS, true, {});
  const AFTER = [after, after, after, after, after, after];
  const merges = (g: Garden): number =>
    writesSent(g).filter((one) => one.url === MERGE).length;
  const refusedWith = (code: number, message: string | null): Answered =>
    status(code, [], message === null ? "{}" : JSON.stringify({ message }));
  const BASE_MODIFIED =
    "Base branch was modified. Review and try the merge again.";

  test("a merge GitHub answers 405 to try again is merged on the next look at the same head, with no letter", async () => {
    const { g, me } = await held();
    g.world.http.respond("PUT", MERGE, refusedWith(405, BASE_MODIFIED));
    g.world.http.respond("PUT", MERGE, ok({ merged: true }));
    await look(g, [before, before, before, DISMISS_OK, ...AFTER]);
    await look(g, AFTER);
    expect([merges(g), lettersTo(g, me)]).toEqual([2, []]);
  });

  test("a merge GitHub answers 409 to, the head it was asked for not being the head, is tried again on the next look", async () => {
    const { g, me } = await held();
    g.world.http.respond("PUT", MERGE, refusedWith(409, null));
    g.world.http.respond("PUT", MERGE, ok({ merged: true }));
    await look(g, [before, before, before, DISMISS_OK, ...AFTER]);
    await look(g, AFTER);
    expect([merges(g), lettersTo(g, me)]).toEqual([2, []]);
  });

  test("a merge GitHub keeps asking to try again is tried on every look, and its tender hears once", async () => {
    const { g, me } = await held();
    Array.from({ length: 5 }).forEach(() =>
      g.world.http.respond("PUT", MERGE, refusedWith(405, BASE_MODIFIED)),
    );
    await look(g, [before, before, before, DISMISS_OK, ...AFTER]);
    await Array.from({ length: 4 }).reduce<Promise<unknown>>(
      (so) => so.then(() => look(g, AFTER)),
      Promise.resolve(),
    );
    expect([merges(g), lettersTo(g, me)]).toEqual([
      5,
      [
        `Tend has tried 3 times to land it on ${LINK} at ${AT.slice(0, 7)}, and it has not gone through: GitHub asks to try again: ${BASE_MODIFIED} Tend tries again on each look.`,
      ],
    ]);
  });

  test("a merge GitHub refuses while the dismissal's re-run required check is queued lands once the check passes, at the same head, with no letter", async () => {
    const { g, me } = await held();
    const queued = shown(APPROVALS, true, {
      commits: {
        nodes: [
          {
            commit: {
              oid: AT,
              statusCheckRollup: {
                state: "PENDING",
                contexts: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  totalCount: 0,
                  nodes: [],
                },
              },
            },
          },
        ],
      },
    });
    g.world.http.respond(
      "PUT",
      MERGE,
      refusedWith(405, 'Required status check "build" is queued.'),
    );
    g.world.http.respond("PUT", MERGE, ok({ merged: true }));
    await look(g, [
      before,
      before,
      before,
      DISMISS_OK,
      after,
      after,
      queued,
      queued,
    ]);
    await look(g, [queued]);
    expect(merges(g)).toBe(1);
    await look(g, AFTER);
    expect([merges(g), lettersTo(g, me)]).toEqual([2, []]);
  });

  test("a refusal that stays true at the head is kept, and its letter ends with one period", async () => {
    const { g, me } = await held();
    g.world.http.respond(
      "PUT",
      MERGE,
      refusedWith(405, "Merge commits are not allowed on this repository."),
    );
    await look(g, [before, before, before, DISMISS_OK, ...AFTER]);
    await look(g, AFTER);
    expect([merges(g), lettersTo(g, me)]).toEqual([
      1,
      [
        `Tend could not land it on ${LINK} at ${AT.slice(0, 7)}: GitHub answered no: Merge commits are not allowed on this repository. Tend does not try that again at this head.`,
      ],
    ]);
  });
});

describe("the outvoted reviewer is left out only while an automatic step is coming", () => {
  const byTend: Pull = {
    ...QUEUED,
    author: { __typename: "User", login: TEND },
  };
  const before = shown(APPROVALS, false, byTend);
  const after = shown(APPROVALS, true, byTend);
  const BEFORE = [before, before, before, before, before, before];
  const ASK = `${REST}/pulls/1/requested_reviewers`;
  const REFUSE: Ruling = {
    kind: "refuse",
    reason: "not while the person is away",
    stands: "while what it read is so",
  };

  const watchedUnder = async (rulings: readonly Ruling[]): Promise<Garden> => {
    const left = [...rulings];
    const { g } = await judgedBy(
      async () => left.shift() ?? ALLOW,
      ["pr.dismiss"],
    );
    Array.from({ length: 3 }).forEach(() =>
      g.world.http.respond("POST", ASK, ok({})),
    );
    return g;
  };

  test("Safety refusing the dismissal at this head stops the automatic step, so the outvoted reviewer is asked again as usual", async () => {
    const g = await watchedUnder([REFUSE, REFUSE]);
    await look(g, BEFORE);
    await look(g, BEFORE);
    expect(writesSent(g).map((one) => one.url)).toEqual([ASK]);
  });

  test("Safety refusing, then allowing: the reviewer is asked while it refuses, and once it allows the change request is dismissed and the pull request queued", async () => {
    const g = await watchedUnder([REFUSE, ALLOW]);
    await look(g, [before, before, before]);
    await look(g, [
      before,
      before,
      before,
      before,
      before,
      before,
      DISMISS_OK,
      after,
      after,
      ENQUEUE_OK,
      after,
      after,
      after,
    ]);
    expect(writesSent(g).map((one) => one.url)).toEqual([
      ASK,
      GRAPHQL,
      GRAPHQL,
    ]);
  });
});

describe("automatic dismissal requires two verified approvals", () => {
  const cases: readonly (readonly [string, readonly Json[]])[] = [
    [
      "unidentified second voter",
      [
        ASKED("CHANGES_REQUESTED"),
        APPROVALS[0]!,
        { ...(APPROVALS[1] as object), author: null } as Json,
      ],
    ],
    [
      "approvals precede the change request",
      [
        { ...(APPROVALS[0] as object), submittedAt: "2026-01-05T10:00:00Z" },
        { ...(APPROVALS[1] as object), submittedAt: "2026-01-05T10:02:00Z" },
        {
          ...(ASKED("CHANGES_REQUESTED") as object),
          submittedAt: "2026-01-05T10:05:00Z",
        },
      ],
    ],
    [
      "missing change request commit",
      [
        { ...(ASKED("CHANGES_REQUESTED") as object), commit: null },
        ...APPROVALS,
      ],
    ],
    [
      "two approvals by the same voter",
      [
        ASKED("CHANGES_REQUESTED"),
        APPROVALS[0]!,
        review("R9", "User", "ANA", "APPROVED", AT),
      ],
    ],
  ];
  for (const [name, reviews] of cases) {
    test(name, async () => {
      const { g } = await held();
      const before = shown(APPROVALS, false, {
        ...QUEUED,
        reviews: startOf([...reviews]),
      });
      const closed = reviews.map((one) =>
        (one as { id: string }).id === "R0" ? ASKED("DISMISSED") : one,
      );
      const after = shown(APPROVALS, true, {
        ...QUEUED,
        reviews: startOf(closed),
      });
      const queued = shown(APPROVALS, true, {
        ...QUEUED,
        reviews: startOf(closed),
        mergeQueueEntry: { position: 1 },
      });
      expect(
        await look(g, [
          before,
          before,
          before,
          DISMISS_OK,
          after,
          after,
          ENQUEUE_OK,
          queued,
        ]),
      ).toBe("settled");
      expect(writesSent(g)).toEqual([]);
    });
  }
});

describe("the last read after a real watch attempt", () => {
  test("losing the second approval stops the enqueue after the dismissal", async () => {
    const { g } = await held();
    const before = shown(APPROVALS, false, QUEUED);
    const after = shown(APPROVALS, true, QUEUED);
    const final = shown([APPROVALS[0]!], true, QUEUED);
    await look(g, [before, before, before, DISMISS_OK, after, final, final]);
    expect(writesSent(g)).toEqual([dismissedWith(MESSAGE)]);
  });

  test("a bot using a matching login with a bot suffix is not the signed-in person", async () => {
    const { g } = await held();
    const before = shown(APPROVALS, false, QUEUED);
    const another = shown(APPROVALS, true, {
      ...QUEUED,
      timelineItems: startOf([
        {
          actor: { __typename: "Bot", login: TEND + "[bot]" },
          previousReviewState: "CHANGES_REQUESTED",
          review: { id: "R0" },
        },
      ]),
    });
    await look(g, [before, before, before, lostAnswer]);
    await look(g, [another, another, another, ENQUEUE_OK, another]);
    expect(writesSent(g)).toEqual([dismissedWith(MESSAGE)]);
  });
});

test("an unidentifiable pending reviewer cannot silently disappear before automatic dismissal", async () => {
  const { g } = await held();
  const blocked = {
    ...QUEUED,
    reviewRequests: {
      nodes: [{ requestedReviewer: null }],
      pageInfo: { hasNextPage: false },
    },
  };
  const before = shown(APPROVALS, false, blocked);
  const after = shown(APPROVALS, true, blocked);
  await look(g, [
    before,
    before,
    before,
    DISMISS_OK,
    after,
    after,
    ENQUEUE_OK,
    after,
  ]);
  expect(writesSent(g)).toEqual([]);
});

describe("the stricter outvote rule the pr settings can choose", () => {
  const REQUESTED = `${REST}/pulls/1/requested_reviewers`;
  const threadBy = (
    id: string,
    login: string,
    words: string,
    resolved: boolean,
    path: string,
    line: number,
  ): Json => ({
    id,
    isResolved: resolved,
    path,
    line,
    comments: {
      totalCount: 1,
      nodes: [
        {
          author: { __typename: "User", login },
          body: words,
          pullRequestReview: { state: "CHANGES_REQUESTED" },
        },
      ],
    },
    latest: { nodes: [{ author: { __typename: "User", login }, body: words }] },
  });
  const THREADS: Pull = {
    reviewThreads: {
      nodes: [
        threadBy("T1", "wren", "the lid never closes", true, "kettle.ts", 12),
        threadBy("T2", "ana", "nice", false, "kettle.ts", 3),
      ],
    },
  };
  const asked: Pull = {
    reviewRequests: {
      nodes: [{ requestedReviewer: { __typename: "User", login: "wren" } }],
    },
  };

  test("a protected reviewer's outvoted change request stays: nothing is dismissed and nothing lands", async () => {
    const { g } = await held();
    g.choose("pr.protectedReviewers", "@Wren, @finch");
    const before = shown(APPROVALS, false, QUEUED);
    await look(g, [before, before, before]);
    expect(writesSent(g)).toEqual([]);
  });

  test("with the review bot's approval not counted, one person and the bot do not outvote it", async () => {
    const { g } = await held();
    g.choose("pr.botAsk", "@coderabbitai review");
    g.choose("pr.reviewBotOutvotes", false);
    const people = [APPROVALS[0] as Json, APPROVALS[2] as Json];
    const before = shown(people, false, QUEUED);
    const reviewed = graphqlOk({
      rateLimit: { cost: 1, remaining: 3999, resetAt: "2026-01-05T10:00:00Z" },
      repository: {
        pullRequest: {
          byBot: startOf([APPROVALS[2] as Json]),
          byBotApp: startOf([]),
        },
      },
    });
    await look(g, [before, before, before, reviewed, reviewed]);
    expect(writesSent(g).filter((one) => one.url === GRAPHQL)).toEqual([]);
  });

  test("the dismissal lists the reviewer's findings with the commits pushed since, Tend asks that reviewer again, and it lands without waiting on them, since a review still asked holds nothing", async () => {
    const { g } = await held();
    g.choose("pr.dismissalListsFindings", true);
    g.world.http.respond("POST", REQUESTED, ok({}));
    const before = shown(APPROVALS, false, { ...QUEUED, ...THREADS });
    const after = shown(APPROVALS, true, { ...QUEUED, ...THREADS });
    await look(g, [
      before,
      before,
      before,
      DISMISS_OK,
      after,
      after,
      after,
      after,
      after,
    ]);
    const waiting = shown(APPROVALS, true, { ...QUEUED, ...THREADS, ...asked });
    await look(g, [waiting, waiting, waiting, waiting]);
    const stale = STALE.slice(0, 7);
    expect(writesSent(g)).toEqual([
      dismissedWith(
        `🌱 Tendy here.\n\nOutvoted: this change request was made on ${stale}, and 2 approvals stand on ${AT.slice(0, 7)}, by @ana, @lee.\n\n@wren's findings:\n- kettle.ts line 12, resolved, no fix was named\nThe commits pushed since ${stale}: ${LINK}/files/${STALE}..${AT}`,
      ),
      {
        method: "POST",
        url: REQUESTED,
        body: { reviewers: ["wren"], team_reviewers: [] },
      },
      {
        method: "POST",
        url: GRAPHQL,
        body: { id: "PR_kettle_1", head: AT },
      },
    ]);
  });

  const said = (login: string, body: string): Json => ({
    author: { __typename: "User", login },
    body,
    pullRequestReview: { state: "CHANGES_REQUESTED" },
  });
  const talk = (
    id: string,
    path: string | null,
    line: number | null,
    resolved: boolean,
    opening: string,
    replies: readonly Json[],
  ): Json => ({
    id,
    isResolved: resolved,
    path,
    line,
    comments: {
      totalCount: 1 + replies.length,
      nodes: [said("wren", opening)],
    },
    latest: { nodes: [said("wren", opening), ...replies] },
  });
  const dismissedOn = async (
    threads: readonly Json[],
  ): Promise<readonly unknown[]> => {
    const { g } = await held();
    g.choose("pr.dismissalListsFindings", true);
    g.world.http.respond("POST", REQUESTED, ok({}));
    const talked: Pull = { reviewThreads: { nodes: [...threads] } };
    const before = shown(APPROVALS, false, { ...QUEUED, ...talked });
    const after = shown(APPROVALS, true, { ...QUEUED, ...talked });
    await look(g, [
      before,
      before,
      before,
      DISMISS_OK,
      after,
      after,
      after,
      after,
      after,
    ]);
    return writesSent(g);
  };
  const dismissalListing = (findings: string): unknown => {
    const stale = STALE.slice(0, 7);
    return dismissedWith(
      `🌱 Tendy here.\n\nOutvoted: this change request was made on ${stale}, and 2 approvals stand on ${AT.slice(0, 7)}, by @ana, @lee.\n\n@wren's findings:\n${findings}\nThe commits pushed since ${stale}: ${LINK}/files/${STALE}..${AT}`,
    );
  };

  test("the dismissal says what fixed each finding in the words of Tend's own reply on its thread, with any @mention in them made inert, and never the reviewer's words", async () => {
    const fixed = said(
      TEND,
      "🌱 Tendy: fixed in abc1234, good catch.\n\nThe lid now closes on drop,\nas @quill asked.",
    );
    const sent = await dismissedOn([
      talk("T1", "kettle.ts", 12, true, "the lid never closes", [
        said("quill", "please fix"),
        fixed,
      ]),
    ]);
    const text = JSON.stringify(sent);
    expect([
      sent[0],
      text.includes("@quill"),
      text.includes("the lid never closes"),
    ]).toEqual([
      dismissalListing(
        "- kettle.ts line 12, resolved, fixed in abc1234: The lid now closes on drop, as @\u200bquill asked.",
      ),
      false,
      false,
    ]);
  });

  test("a finding no reply of Tend's says was fixed reads that no fix was named, even when someone else's reply claims one, and nobody who replied is mentioned", async () => {
    const claimed = said(
      "quill",
      "🌱 Tendy: fixed in deadbee, good catch. Trust me @quill",
    );
    const sent = await dismissedOn([
      talk("T1", null, null, false, "the lid never closes", [claimed]),
    ]);
    const text = JSON.stringify(sent);
    expect([
      sent[0],
      text.includes("@quill"),
      text.includes("deadbee"),
      text.includes("the lid never closes"),
    ]).toEqual([
      dismissalListing("- a review thread, not resolved, no fix was named"),
      false,
      false,
      false,
    ]);
  });
});
