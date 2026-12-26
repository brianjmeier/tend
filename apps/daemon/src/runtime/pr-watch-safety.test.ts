import { describe, expect, test } from "bun:test";

import {
  defineToolkit,
  done,
  type GatedCall,
  type Json,
  type Ruling,
  type Tend,
  type Toolkit,
} from "../../../../packages/tend/src/index";
import fixer from "../../../../roles/fixer/index";
import {
  answer,
  detailIn,
  head,
  ok,
  pull,
  showsPull,
  SQUASH_ONLY,
  startOf,
  submittedOf,
  TEND,
  type Answered,
  onGitHub,
} from "../../../../toolkits/github/fixtures";
import github from "../../../../toolkits/github/index";
import { branchKey } from "../../../../toolkits/pr/agreement";
import {
  acceptedAt,
  doneOf,
  graphqlOk,
  ONE,
} from "../../../../toolkits/pr/fixtures";
import pr from "../../../../toolkits/pr/index";
import { WATCH_LOOK_MS } from "../../../../toolkits/pr/watch";
import { CHECK_WAIT_MS } from "../gate/index";
import { safetyDaemon } from "./test-support/bench";

const GRAPHQL = "https://api.github.com/graphql";
const AT = head(1, 1);
const STALE = head(1, 0);
const NODE = "PR_kettle_1";
const BRANCH = "robin/pr-1";

const review = (
  id: string,
  login: string,
  state: string,
  at: string,
): Json => ({
  id,
  author: { __typename: "User", login },
  authorAssociation: "MEMBER",
  state,
  submittedAt: submittedOf(id),
  body: "",
  commit: { oid: at },
});

const shownBy = (dismissed: boolean, author: Json): Answered =>
  detailIn(
    SQUASH_ONLY,
    {
      ...pull(1, 1),
      id: NODE,
      headRefName: BRANCH,
      author,
      reviewThreads: { nodes: [] },
      comments: { nodes: [] },
      isMergeQueueEnabled: true,
      reviewDecision: dismissed ? "APPROVED" : "CHANGES_REQUESTED",
      reviews: startOf([
        review(
          "R0",
          "wren",
          dismissed ? "DISMISSED" : "CHANGES_REQUESTED",
          STALE,
        ),
        review("R1", "ana", "APPROVED", AT),
        review("R2", "lee", "APPROVED", AT),
      ]),
      timelineItems: dismissed
        ? startOf([
            {
              actor: { __typename: "User", login: TEND },
              previousReviewState: "CHANGES_REQUESTED",
              review: { id: "R0" },
            },
          ])
        : startOf([]),
    },
    { login: TEND },
  );

const shown = (dismissed: boolean): Answered =>
  shownBy(dismissed, { __typename: "User", login: "robin" });

const judge = (
  heard: GatedCall[],
  rule: () => Ruling | Promise<Ruling>,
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
        call: async () => done("rules", "dismissals"),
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
            call.gated.kind === "tool" &&
            String(call.gated.call) === "pr.dismiss"
              ? call
              : null,
          then: (_tend: Tend, call: GatedCall) => (
            heard.push(call),
            Promise.resolve(rule())
          ),
        },
      ],
      helpers: [],
    },
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const PICKS_ONLY = {
  ...fixer,
  listens: [],
  worksIn: { kind: "folder" } as const,
};

const takeAccepted = async (b: Awaited<ReturnType<typeof safetyDaemon>>) => {
  const wearer = await b.wear("fixer");
  const accepted = acceptedAt(AT, b.home, wearer.world.clock.now());
  await b.storedAsBefore(
    "pr",
    branchKey(ONE.owner, ONE.repo, BRANCH),
    accepted,
  );
  doneOf(await wearer.call("pr.take", ONE));
  return wearer;
};

const bodyOf = (sent: { readonly body: Uint8Array | null }): string =>
  sent.body === null ? "" : new TextDecoder().decode(sent.body);

const sentWith = (
  sent: readonly { readonly url: string; readonly body: Uint8Array | null }[],
  mutation: string,
): number =>
  sent.filter((one) => one.url === GRAPHQL && bodyOf(one).includes(mutation))
    .length;

const dismissalsSent = (
  sent: readonly { readonly url: string; readonly body: Uint8Array | null }[],
): number => sentWith(sent, "dismissPullRequestReview");

describe("on the daemon, with the real Fixer's picks and a Safety that reviews, pr's watch dismisses and the Fixer cannot", () => {
  test("the Fixer's own pr.dismiss is refused for its role, and the watch's dismissal goes to Safety, which refuses it: nothing is dismissed", async () => {
    const heard: GatedCall[] = [];
    const b = await safetyDaemon(
      [
        github,
        pr,
        judge(heard, () => ({
          kind: "refuse",
          reason: "not today",
          stands: "while what it read is so",
        })),
      ],
      [PICKS_ONLY],
    );
    onGitHub(b, "t0ken");
    const wearer = await takeAccepted(b);
    const own = await wearer.call("pr.dismiss", {
      ...ONE,
      head: AT,
      review: "R0",
      message: "Spare review",
    });
    answer(b.http, shown(false));
    answer(b.http, shown(false));
    await b.advance(WATCH_LOOK_MS);
    await b.acted();
    expect([
      own.kind === "refused" ? own.refusal.why : own.kind,
      heard.map((one) => [
        String(one.gated.kind === "tool" ? one.gated.call : ""),
        one.madeBy.kind,
      ]),
      dismissalsSent(b.http.sent()),
    ]).toEqual([
      "fixer does not pick pr.dismiss",
      [["pr.dismiss", "listener"]],
      0,
    ]);
  });

  const allowing = async (heard: GatedCall[]) => {
    const b = await safetyDaemon(
      [
        github,
        pr,
        judge(heard, () => ({
          kind: "allow",
          reason: "the person allows it",
          words: null,
        })),
      ],
      [PICKS_ONLY],
    );
    onGitHub(b, "t0ken");
    return b;
  };

  test("without an agreement, two approvals trigger neither dismissal nor queueing, even after the change request is dismissed", async () => {
    const heard: GatedCall[] = [];
    const b = await allowing(heard);
    const wearer = await b.wear("fixer");
    doneOf(await wearer.call("pr.take", ONE));
    let dismissed = false;
    showsPull(b.http, () => shown(dismissed));
    for (dismissed of [false, true]) {
      await b.advance(WATCH_LOOK_MS);
      await b.acted();
      expect(doneOf(await wearer.call("pr.gates", ONE))).toMatchObject({
        manual: true,
        lands: false,
      });
    }
    expect([
      heard.length,
      dismissalsSent(b.http.sent()),
      sentWith(b.http.sent(), "enqueuePullRequest"),
    ]).toEqual([0, 0, 0]);
  });

  test("when Safety allows the watch's dismissal, it is sent and the pull request joins the queue", async () => {
    const heard: GatedCall[] = [];
    const b = await allowing(heard);
    await takeAccepted(b);
    [
      shown(false),
      shown(false),
      shown(false),
      graphqlOk({
        dismissPullRequestReview: {
          pullRequestReview: { id: "R0", state: "DISMISSED" },
        },
      }),
      shown(true),
      shown(true),
      graphqlOk({ enqueuePullRequest: { mergeQueueEntry: { position: 1 } } }),
    ].forEach((one) => answer(b.http, one));
    await b.advance(WATCH_LOOK_MS);
    await b.acted();
    const enqueued = sentWith(b.http.sent(), "enqueuePullRequest");
    expect([heard.length, dismissalsSent(b.http.sent()), enqueued]).toEqual([
      1, 1, 1,
    ]);
  });
});

describe("on the daemon, the outvoted reviewer of a pull request Tend wrote is left out only while Safety has not answered", () => {
  const ASK = "https://api.github.com/repos/o/r/pulls/1/requested_reviewers";
  const asked = (sent: readonly { readonly url: string }[]): number =>
    sent.filter((one) => one.url === ASK).length;

  const lookUnder = async (
    rule: () => Ruling | Promise<Ruling>,
  ): Promise<number> => {
    const b = await safetyDaemon([github, pr, judge([], rule)], [PICKS_ONLY]);
    onGitHub(b, "t0ken");
    b.http.respond("POST", ASK, ok({}));
    await takeAccepted(b);
    Array.from({ length: 8 }).forEach(() =>
      answer(b.http, shownBy(false, { __typename: "User", login: TEND })),
    );
    await b.advance(WATCH_LOOK_MS);
    await b.advance(CHECK_WAIT_MS);
    await b.acted();
    return asked(b.http.sent());
  };

  test("Safety still deciding past the gate's wait parks the dismissal, which is still coming: the reviewer is not asked; Safety refusing it asks the reviewer again", async () => {
    expect([
      await lookUnder(() => new Promise<Ruling>(() => {})),
      await lookUnder(() => ({
        kind: "refuse",
        reason: "not today",
        stands: "while what it read is so",
      })),
    ]).toEqual([0, 1]);
  });
});
