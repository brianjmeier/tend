import { describe, expect, test } from "bun:test";
import {
  actsFor,
  defineRole,
  defineToolkit,
  doneAll,
  isRecord,
  refused,
  stampOf,
  type Answer,
  type GatedCall,
  type Json,
  type Tend,
  type TendyId,
  type Toolkit,
} from "tend";
import { GARDENER, RegionId } from "../../packages/protocol/src/index";
import { garden, type Garden } from "tend/testing";

import {
  answer,
  detailOf,
  draftsOf,
  handFacts,
  head,
  kindOf,
  ok,
  pull,
  onGitHub,
  startOf,
  status,
  TEND,
  why,
  type Pull,
} from "../github/fixtures";
import {
  acceptedAt,
  allSent,
  doneOf,
  graphqlOk,
  keeping,
  lostAnswer,
  ONE,
  plantAccepted,
  writesSent,
} from "./fixtures";
import pr from "./index";
import { branchKey, saidNotYet } from "./agreement";
import { WAIT_LASTS_MS, WAIT_LASTS_WORDS } from "./owes";
import { DRAFT_BY_HAND, TENDS_DRAFT } from "./waits";
import { WATCH_LOOK_MS } from "./watch";
import { LIFTED_WITHIN_MS } from "./upstream";
import {
  headMovedWords,
  notAskedWords,
  notTendedWords,
  namesTicket,
  ONLY_LANDING,
  ownReviewWords,
  ownTicketWords,
  UNTIL_WORDS,
} from "./landing";
import github from "../github/index";

const GRAPHQL = "https://api.github.com/graphql";
const REST = "https://api.github.com/repos/o/r";
const COMMENTS = `${REST}/issues/1/comments`;
const MERGE = `${REST}/pulls/1/merge`;
const NODE = "PR_kettle_1";
const NUDGE = "@review-bot please resolve the threads you opened";

const CALLS = Object.keys(pr.tools).map((name) => `pr.${name}`);

const role = (id: string, ...carries: readonly string[]) =>
  defineRole({
    id,
    tools: CALLS,
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    carries,
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const WORDED: readonly string[] = ["pr.unblock", "pr.close", "pr.merge"];

const onWords = defineToolkit({
  id: "words-safety",
  name: "Words safety",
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
      call: async () => doneAll({ rules: "removing blocks" }),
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
        id: "person-said",
        when: async (_tend: Tend, call: GatedCall) =>
          call.gated.kind === "tool" && WORDED.includes(call.gated.call)
            ? call
            : null,
        then: async (_tend: Tend, call: GatedCall) => ({
          kind: "allow" as const,
          reason: "the person said so",
          words:
            call.caller.who.kind === "tendy"
              ? {
                  kind: "typed" as const,
                  tendy: call.caller.who.tendy,
                  quote: "unblock #1",
                }
              : null,
        }),
      },
    ],
    helpers: [],
  },
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

type Heard = { readonly answers: Answer[]; input: Json };

const lander = (heard: Heard) =>
  defineToolkit({
    id: "lander",
    name: "Lander",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      idle: {
        says: "Does nothing.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => doneAll({}),
      },
    },
    listens: [],
    base: false,
    supervises: null,
    words: {},
    publishes: {
      kept: {
        shape: "list",
        every: 60_000,
        read: async (tend: Tend) => {
          heard.answers.push(await tend.call("pr.keepBlocks", heard.input));
          return [];
        },
      },
    },
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

type Linear = { answer: Answer };

const NONE_CLOSED: Answer = doneAll({ closed: [], warnings: [] });

const closedAs = (ticket: string, kind: string): Answer =>
  doneAll({ closed: [{ ticket, closing: { kind } }], warnings: [] });

const tickets = (linear: Linear) =>
  defineToolkit({
    id: "tickets",
    name: "Tickets",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    words: {},
    tools: {
      closed: {
        says: "The tickets named that are no longer open.",
        input: { tickets: { type: "array", items: "string" } },
        onlyReads: true,
        calledBy: "anyone",
        call: async () => linear.answer,
      },
    },
    listens: [],
    publishes: {},
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const plantedWith = (
  supervising: readonly Toolkit[],
  heads: readonly ReturnType<typeof role>[],
): { readonly g: Garden; readonly heard: Heard; readonly linear: Linear } => {
  const heard: Heard = {
    answers: [],
    input: ONE,
  };
  const linear: Linear = { answer: NONE_CLOSED };
  const g = garden({
    toolkits: [github, keeping, lander(heard), tickets(linear), ...supervising],
    roles: [role("fixer"), role("reviewer"), ...heads],
  });
  onGitHub(g.world, "t0ken");
  return { g, heard, linear };
};

const planted = (): {
  readonly g: Garden;
  readonly heard: Heard;
  readonly linear: Linear;
} => plantedWith([], []);

const call = (tend: Tend, name: string, input: Json): Promise<Answer> =>
  tend.call(name, input);

const DRAFT: Pull = { isDraft: true };
const AUTO: Pull = {
  autoMergeRequest: {
    enabledAt: "2026-01-04T00:00:00Z",
    mergeMethod: "SQUASH",
  },
};
const UNAPPROVED: Pull = { reviews: startOf([]) };
const approvedAt = (at: string, ...by: readonly string[]): Pull => ({
  reviews: startOf(
    by.map((login, n) => ({
      id: `R${n}`,
      author: { __typename: "User", login },
      authorAssociation: "MEMBER",
      state: "APPROVED",
      body: "",
      commit: { oid: at },
    })),
  ),
});
const pushed: Pull = {
  headRefOid: head(1, 2),
  ...approvedAt(head(1, 2), "ana"),
};
const passing = (check: string): Pull => ({
  commits: {
    nodes: [
      {
        commit: {
          statusCheckRollup: {
            state: "SUCCESS",
            contexts: {
              pageInfo: { hasNextPage: false },
              nodes: [
                {
                  __typename: "CheckRun",
                  name: check,
                  status: "COMPLETED",
                  conclusion: "SUCCESS",
                  startedAt: "2026-01-04T00:00:00Z",
                },
              ],
            },
          },
        },
      },
    ],
  },
});

const shows = (g: Garden, ...changes: readonly Pull[]): void =>
  answer(
    g.world.http,
    detailOf(Object.assign({ ...pull(1, 1), id: NODE }, ...changes), {
      login: TEND,
    }),
  );

const mutates = (g: Garden, times: number): void =>
  Array.from({ length: times }).forEach(() =>
    answer(g.world.http, graphqlOk({ done: { pullRequest: { number: 1 } } })),
  );

const comments = (g: Garden, times: number): void =>
  Array.from({ length: times }).forEach((_, n) =>
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({
        id: n + 1,
        html_url: `https://github.com/o/r/pull/1#issuecomment-${n + 1}`,
      }),
    ),
  );

const mergedState = (g: Garden, number: number, merged: boolean): void =>
  g.world.http.respond(
    "GET",
    `${REST}/pulls/${number}`,
    ok({ number, merged }),
  );

const WRITES: readonly (readonly [string, string])[] = [
  ["dequeuePullRequest", "dequeue"],
  ["convertPullRequestToDraft", "draft"],
  ["markPullRequestReadyForReview", "ready"],
  ["disablePullRequestAutoMerge", "autoMergeOff"],
  ["enablePullRequestAutoMerge", "autoMergeOn"],
];

const queryOf = (body: Json): string =>
  String((body as { readonly query: Json }).query);

const did = (g: Garden): readonly string[] =>
  allSent(g).flatMap((sent) => {
    if (
      sent.url === GRAPHQL &&
      queryOf(sent.body).trimStart().startsWith("query")
    )
      return [];
    if (sent.url === GRAPHQL)
      return [
        WRITES.find(([mutation]) =>
          queryOf(sent.body).includes(mutation),
        )?.[1] ?? queryOf(sent.body),
      ];
    if (sent.method === "GET") return [];
    if (sent.method === "POST" && sent.url === COMMENTS) return ["comment"];
    if (sent.method === "PUT" && sent.url === MERGE) return ["merge"];
    return [`${sent.method} ${sent.url}`];
  });

const said = (g: Garden): readonly string[] =>
  allSent(g)
    .filter((sent) => sent.method === "POST" && sent.url === COMMENTS)
    .map((sent) => String((sent.body as { readonly body: Json }).body));

const nameOf = (tend: Tend): string =>
  tend
    .roster()
    .entries.find(
      (entry) =>
        tend.caller.who.kind === "tendy" && entry.id === tend.caller.who.tendy,
    )?.name ?? "";

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const keepAs = (tend: Tend): Promise<Answer> =>
  call(tend, "pr.keepBlocks", { ...ONE });

const blockAs = async (
  tend: Tend,
  on: string,
  schedule?: string,
): Promise<Answer> => {
  if (tend.caller.kind === "tendy") await call(tend, "pr.take", ONE);
  return call(tend, "pr.waitFor", {
    ...ONE,
    on,
    ...(schedule !== undefined ? { schedule } : {}),
  });
};

const unblockAs = (tend: Tend, by: string): Promise<Answer> =>
  call(tend, "pr.unblock", { ...ONE, by });

const capital = (name: string): string =>
  `${name.slice(0, 1).toUpperCase()}${name.slice(1)}`;

const blockedWords = (by: string): string =>
  `#1 waits for ${by}: it does not merge, close, leave draft or turn auto-merge on, for anyone, the person included, until each wait ends. pr.view says what ends each; pr.unblock removes one`;

describe("blocks: what a keep does", () => {
  test("a pull request nothing blocks keeps nothing: no read, no write", async () => {
    const { g } = planted();
    expect(doneOf(await keepAs(g.wear("fixer")))).toEqual({
      kept: "settled",
      blockedBy: [],
      wrote: [],
      answeredNo: [],
      lifted: [],
      waits: [],
      judgedFrom: "nothing: nothing blocks it",
    });
    expect(g.world.http.sent()).toEqual([]);
  });

  for (const [wait, unmet] of [
    [
      "a green check run",
      {
        commits: {
          nodes: [{ commit: { statusCheckRollup: { state: "PENDING" } } }],
        },
      },
    ],
    ["the person's yes on an ADR", { labels: { nodes: [{ name: "adr" }] } }],
  ] as const) {
    test(`an open agreed change waiting for ${wait} goes back to draft even with accepted proof and approval`, async () => {
      const { g } = planted();
      await plantAccepted(g, head(1, 1), "robin/pr-1");
      const fixer = g.wear("fixer");
      g.worktree(idOf(fixer), "https://github.com/o/r.git");
      shows(g, unmet, AUTO);
      doneOf(await call(fixer, "pr.take", ONE));
      shows(g, unmet, AUTO);
      mutates(g, 2);
      comments(g, 1);
      expect(doneOf(await keepAs(fixer)).wrote).toEqual([
        "auto-merge off",
        "draft",
      ]);
    });
  }

  test("a block posts one comment saying what changed and what blocks the pull request now", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    const done = doneOf(await blockAs(fixer, "approvals: 9"));
    expect(did(g)).toEqual(["comment"]);
    expect(said(g)).toEqual([
      `🌱 Tendy here. ${capital(nameOf(fixer))} changed what blocks this pull request: added 9 approvals at this head. It waits for 9 approvals at this head.`,
    ]);
    expect(done.blockedBy).toEqual(["approvals: 9"]);
  });

  test("while it is blocked a keep turns auto-merge off and puts the pull request back to draft, approved or not, and posts one comment naming the block, its setter and what ends it; a second keep posts nothing (581a0e2bda)", async () => {
    const { g } = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(fixer, "approvals: 9");
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 1);
    const done = doneOf(await keepAs(fixer));
    shows(g, DRAFT);
    await keepAs(fixer);
    expect(did(g)).toEqual(["comment", "autoMergeOff", "draft", "comment"]);
    expect(done.wrote).toEqual(["auto-merge off", "draft"]);
    expect(said(g)[1]).toContain(
      `- 9 approvals at this head, set by ${nameOf(fixer)} at 2026-`,
    );
    expect(said(g)[1]).toContain(
      "It goes back to ready once it has 9 approvals at its head from people other than its author and Tendy.",
    );
  });

  test("a queued pull request that is blocked is taken out of the merge queue before it goes to draft, so the queue cannot land it", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(fixer, "approvals: 9");
    shows(g, { isMergeQueueEnabled: true, mergeQueueEntry: { position: 1 } });
    mutates(g, 2);
    comments(g, 1);
    expect(doneOf(await keepAs(fixer)).wrote).toEqual([
      "out of the merge queue",
      "draft",
    ]);
    expect(did(g)).toEqual(["comment", "dequeue", "draft", "comment"]);
  });

  test("a pull request blocked by another goes to draft, and is marked ready once that one merged, posting one comment for each; the other pull request is read when blocked by and by each keep until it merged, never after", async () => {
    const { g } = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const person = g.press(g.home);
    shows(g, UNAPPROVED);
    mergedState(g, 4, false);
    mergedState(g, 4, false);
    mutates(g, 1);
    comments(g, 2);
    await blockAs(person, "#4");
    shows(g, UNAPPROVED, DRAFT);
    mergedState(g, 4, true);
    mutates(g, 1);
    comments(g, 1);
    const done = doneOf(await keepAs(person));
    shows(g, UNAPPROVED);
    await keepAs(person);
    expect(did(g)).toEqual(["draft", "comment", "comment", "ready", "comment"]);
    expect(done.wrote).toEqual(["ready"]);
    expect(said(g)[2]).toBe(
      "🌱 Tendy here. Nothing blocks this pull request now, so I moved it back to ready.",
    );
    expect(
      allSent(g).filter((sent) => sent.url === `${REST}/pulls/4`),
    ).toHaveLength(3);
  });

  test("once nothing blocks it a keep marks the draft it made ready and turns auto-merge on again, and auto-merge on posts nothing (eeb329f39)", async () => {
    const { g } = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const fixer = g.wear("fixer");
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    await blockAs(fixer, "approvals: 2");
    shows(g, DRAFT, approvedAt(head(1, 1), "ana", "kim"));
    mutates(g, 2);
    comments(g, 1);
    doneOf(await keepAs(fixer));
    expect(did(g)).toEqual([
      "autoMergeOff",
      "draft",
      "comment",
      "comment",
      "ready",
      "comment",
      "autoMergeOn",
    ]);
  });

  test("a draft made by hand after the one Tend made was marked ready stays a draft, and its card says who ends it", async () => {
    const { g } = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const fixer = g.wear("fixer");
    const running: Pull = {
      commits: {
        nodes: [{ commit: { statusCheckRollup: { state: "PENDING" } } }],
      },
    };
    const drafted = async (...log: Parameters<typeof draftsOf>[0]) => {
      shows(g, DRAFT, { drafts: draftsOf(log) });
      const viewed = doneOf(
        await call(fixer, "pr.view", { ...ONE, reading: "whole" }),
      );
      return (viewed.waits as { readonly who: string; readonly then: string }[])
        .filter((one) => one.who === "draft")
        .map((one) => one.then);
    };
    shows(g);
    mutates(g, 1);
    comments(g, 2);
    await blockAs(fixer, "approvals: 2");
    const tends = await drafted("ConvertToDraft");
    shows(g, DRAFT, running);
    comments(g, 1);
    await unblockAs(fixer, "approvals: 2");
    shows(g, DRAFT);
    mutates(g, 1);
    doneOf(await keepAs(fixer));
    const before = did(g);
    const log = ["ConvertToDraft", "ReadyForReview", "ConvertToDraft"] as const;
    const byHand = await drafted(...log);
    shows(g, DRAFT, { drafts: draftsOf(log) });
    doneOf(await keepAs(fixer));
    expect(before.at(-1)).toBe("ready");
    expect([did(g).slice(before.length), tends, byHand]).toEqual([
      [],
      [TENDS_DRAFT],
      [DRAFT_BY_HAND],
    ]);
  });

  const tendsDraftLeft = async () => {
    const { g } = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const fixer = g.wear("fixer");
    shows(g);
    mutates(g, 1);
    comments(g, 2);
    await blockAs(fixer, "approvals: 2");
    shows(g, DRAFT, {
      drafts: draftsOf(["ConvertToDraft"]),
      commits: {
        nodes: [{ commit: { statusCheckRollup: { state: "PENDING" } } }],
      },
    });
    comments(g, 1);
    await unblockAs(fixer, "approvals: 2");
    const before = did(g).length;
    return { g, fixer, since: () => did(g).slice(before) };
  };

  test("the person's Draft press on a draft Tend made makes it theirs, so Tend never marks it ready", async () => {
    const { g, fixer, since } = await tendsDraftLeft();
    const drafted = { drafts: draftsOf(["ConvertToDraft"]) };
    shows(g, DRAFT, drafted);
    const pressed = doneOf(await call(g.press(g.home), "pr.draft", ONE));
    shows(g, DRAFT, drafted);
    doneOf(await keepAs(fixer));
    expect([pressed.sent, since()]).toEqual([false, []]);
  });

  test("a look GitHub gives no draft log writes nothing, and Tend still ends its draft at the next one", async () => {
    const { g, fixer, since } = await tendsDraftLeft();
    shows(g, DRAFT, { drafts: null });
    doneOf(await keepAs(fixer));
    const without = since();
    shows(g, DRAFT, { drafts: draftsOf(["ConvertToDraft"]) });
    mutates(g, 1);
    doneOf(await keepAs(fixer));
    expect([without, since()]).toEqual([[], ["ready"]]);
  });

  test("while it still waits, a draft and a ready made by hand are left as they are", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    shows(g);
    mutates(g, 1);
    comments(g, 2);
    await blockAs(fixer, "approvals: 2");
    const before = did(g).length;
    const log = [
      "ConvertToDraft",
      "ReadyForReview",
      "ConvertToDraft",
      "ReadyForReview",
    ] as const;
    for (const shown of [2, 3, 4]) {
      shows(g, shown === 3 ? DRAFT : {}, {
        drafts: draftsOf(log.slice(0, shown)),
      });
      doneOf(await keepAs(fixer));
    }
    expect(did(g).slice(before)).toEqual([]);
  });

  test("a comment GitHub refuses leaves the draft standing, and the keep is refused naming what failed and what went through", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(fixer, "approvals: 9");
    shows(g);
    mutates(g, 1);
    g.world.http.respond(
      "POST",
      COMMENTS,
      status(422, [], '{"message": "Validation Failed"}'),
    );
    const kept = await keepAs(fixer);
    expect([kindOf(kept), why(kept)]).toEqual([
      "unreachable",
      "not kept whole: the comment saying why: GitHub answered HTTP 422; draft went through; a look tries again while listeners are on in the looker's garden and Safety lets the call through; otherwise call pr.keepBlocks once the trouble clears",
    ]);
    shows(g, DRAFT);
    await keepAs(fixer);
    expect(did(g)).toEqual(["comment", "draft", "comment"]);
  });

  test("a pull request block blocks the pull request carrying it and no other: the one it names keeps nothing", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    mergedState(g, 4, false);
    comments(g, 1);
    await blockAs(fixer, "#4");
    const sent = g.world.http.sent().length;
    expect(
      doneOf(
        await call(fixer, "pr.keepBlocks", {
          ...ONE,
          number: 4,
        }),
      ).wrote,
    ).toEqual([]);
    expect(g.world.http.sent()).toHaveLength(sent);
  });

  test("words that are no block are refused naming what a block is, and nothing is sent", async () => {
    const { g } = planted();
    const refusedAnswer = await blockAs(g.wear("fixer"), "soon");
    expect([kindOf(refusedAnswer), why(refusedAnswer)]).toEqual([
      "invalid",
      '"soon" is nothing that ends by itself: write one of #<pr> like #41, a ticket key <team>-<number>, check: <check>, approvals: <n>, review: <login> or until <time in UTC>, like until 2026-12-28T09:00Z. What proves the change, or needs the person, is named with pr.agree',
    ]);
    expect(g.world.http.sent()).toEqual([]);
  });
});

describe("who removes a block (eeb329f39)", () => {
  const blockedAs = async (
    g: Garden,
    tend: Tend,
    by: string,
  ): Promise<Answer> => {
    shows(g, DRAFT);
    comments(g, 1);
    return blockAs(tend, by);
  };
  test("removing what does not block it is refused naming what does", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    const none = await unblockAs(fixer, "#4");
    await blockedAs(g, fixer, "approvals: 9");
    const other = await unblockAs(fixer, "#4");
    expect([why(none), why(other)]).toEqual([
      "nothing blocks #1",
      "#1 does not wait for #4; it waits for approvals: 9",
    ]);
  });
});

describe("pr.waitFor: a pull request waits for work that ends by itself", () => {
  const waitAs = (tend: Tend, on: string): Promise<Answer> =>
    call(tend, "pr.waitFor", { ...ONE, on });

  test("a list replaces the caller's waits together, including an empty list", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g);
    mutates(g, 1);
    comments(g, 2);
    doneOf(await waitAs(fixer, "approvals: 9"));
    shows(g, DRAFT);
    comments(g, 1);
    const replaced = doneOf(
      await call(fixer, "pr.waitFor", {
        ...ONE,
        on: ["check: lint", "approvals: 3"],
      }),
    );
    expect(
      (replaced.blocks as readonly { by: string }[]).map((one) => one.by),
    ).toEqual(["check: lint", "approvals: 3"]);
    shows(g, DRAFT);
    comments(g, 1);
    const cleared = doneOf(await call(fixer, "pr.waitFor", { ...ONE, on: [] }));
    expect(cleared.blocks).toEqual([]);
  });

  test("an invalid list or ambiguous replacement leaves all waits alone", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    doneOf(await blockAs(fixer, "approvals: 9"));
    const sent = did(g).length;
    const invalidInputs: readonly { readonly [key: string]: Json }[] = [
      { on: ["check: lint", "#1"] },
      { on: ["check: lint", 42] },
      { on: [], insteadOf: "approvals: 9" },
    ];
    for (const input of invalidInputs) {
      expect(
        kindOf(await call(fixer, "pr.waitFor", { ...ONE, ...input })),
      ).toBe("invalid");
    }
    expect(did(g)).toHaveLength(sent);
    shows(g, DRAFT);
    expect(doneOf(await call(fixer, "pr.gates", ONE)).blocked).toMatchObject([
      { by: "approvals: 9" },
    ]);
  });

  test.each(["add", "replace"] as const)(
    "a wait %s checks the branch again in its transaction and leaves earlier waits intact",
    async (kind) => {
      const { g } = planted();
      const fixer = g.wear("fixer");
      shows(g, DRAFT);
      comments(g, 1);
      doneOf(await blockAs(fixer, "approvals: 9"));
      shows(g, DRAFT, { headRefName: "robin/shelf" });
      let changed = false;
      g.swap({
        kind: "toolkit",
        toolkit: {
          ...keeping,
          tools: {
            ...keeping.tools,
            waitFor: {
              ...keeping.tools.waitFor,
              call: (
                tend: Tend,
                input: Parameters<typeof keeping.tools.waitFor.call>[1],
              ) =>
                keeping.tools.waitFor.call(
                  {
                    ...tend,
                    store: {
                      ...tend.store,
                      transact: async (edit) => {
                        if (!changed) {
                          changed = true;
                          await tend.store.update("pr:o/r#1", (raw) =>
                            isRecord(raw) && isRecord(raw.tending)
                              ? {
                                  ...raw,
                                  tending: {
                                    ...raw.tending,
                                    branch: "robin/gar-12-shelf",
                                  },
                                }
                              : raw,
                          );
                        }
                        return tend.store.transact(edit);
                      },
                    },
                  },
                  input,
                ),
            },
          },
        },
      });
      const before = writesSent(g);
      const result = await call(fixer, "pr.waitFor", {
        ...ONE,
        on: kind === "add" ? "GAR-12" : ["check: lint", "GAR-12"],
      });
      expect([kindOf(result), why(result)]).toEqual([
        "invalid",
        ownTicketWords(ONE, "GAR-12"),
      ]);
      expect(changed).toBe(true);
      expect(writesSent(g)).toEqual(before);
      shows(g, DRAFT);
      expect(doneOf(await call(fixer, "pr.gates", ONE)).blocked).toMatchObject([
        { by: "approvals: 9" },
      ]);
    },
  );

  test("a replacement checks the recorded tender in its transaction, after its earlier permission check", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    const other = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    doneOf(await blockAs(fixer, "approvals: 9"));
    let changed = false;
    g.swap({
      kind: "toolkit",
      toolkit: {
        ...keeping,
        tools: {
          ...keeping.tools,
          waitFor: {
            ...keeping.tools.waitFor,
            call: (
              tend: Tend,
              input: Parameters<typeof keeping.tools.waitFor.call>[1],
            ) =>
              keeping.tools.waitFor.call(
                {
                  ...tend,
                  store: {
                    ...tend.store,
                    transact: async (edit) => {
                      if (!changed) {
                        changed = true;
                        await tend.store.update("pr:o/r#1", (raw) =>
                          isRecord(raw) && isRecord(raw.tending)
                            ? {
                                ...raw,
                                tending: { ...raw.tending, tendy: idOf(other) },
                              }
                            : raw,
                        );
                      }
                      return tend.store.transact(edit);
                    },
                  },
                },
                input,
              ),
          },
        },
      },
    });
    const before = writesSent(g);
    const result = await call(fixer, "pr.waitFor", {
      ...ONE,
      on: ["check: lint"],
    });
    expect([kindOf(result), why(result)]).toEqual([
      "denied",
      notTendedWords(ONE),
    ]);
    expect(changed).toBe(true);
    expect(writesSent(g)).toEqual(before);
    shows(g, DRAFT);
    expect(doneOf(await call(other, "pr.gates", ONE)).blocked).toMatchObject([
      { by: "approvals: 9" },
    ]);
  });

  test("an empty list clears only the caller's reasons, not the person's or another Tendy's", async () => {
    const { g } = planted();
    const lead = g.wear("fixer");
    const started = await lead.start({
      role: "fixer",
      parent: actsFor(lead.caller),
      name: "Fern",
      brief: "Fix the lid.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const fixer = g.tendOf(String(doneOf(started).started) as TendyId);
    doneOf(await call(fixer, "pr.take", ONE));
    for (const [who, on] of [
      [fixer, "approvals: 9"],
      [g.press(g.home), "approvals: 9"],
      [lead, "check: test"],
      [fixer, "check: lint"],
    ] as const) {
      shows(g, DRAFT);
      comments(g, 1);
      doneOf(await waitAs(who, on));
    }
    shows(g, DRAFT);
    comments(g, 1);
    const cleared = doneOf(await call(fixer, "pr.waitFor", { ...ONE, on: [] }));
    expect(cleared.blocks).toMatchObject([
      { by: "approvals: 9", setBy: "the person" },
      { by: "check: test", setBy: nameOf(lead) },
    ]);
  });

  test("pressing another Tendy's button cannot set or replace the tender's waits", async () => {
    const { g } = planted();
    await call(g.wear("fixer"), "pr.take", ONE);
    const other = g.wear("fixer");
    const region = RegionId.spelled("canvas");
    for (const on of ["check: test", ["check: test"], []]) {
      const press = {
        label: "Wait",
        tool: "pr.waitFor",
        input: { ...ONE, on },
      };
      doneOf(
        await other.draw(
          region,
          {
            kind: "stack",
            items: [{ kind: "press", ...press, open: [], glyph: null }],
          },
          "own",
        ),
      );
      const result = await g.pressOn(idOf(other), { region, at: 0, ...press });
      expect([kindOf(result), why(result)]).toEqual([
        "denied",
        notTendedWords(ONE),
      ]);
    }
    expect(writesSent(g)).toEqual([]);
  });

  test("only the Tendy that tends the pull request says what it waits for", async () => {
    const { g } = planted();
    const other = g.wear("fixer");
    const refusedWait = await waitAs(other, "GAR-12");
    expect([kindOf(refusedWait), why(refusedWait)]).toEqual([
      "denied",
      notTendedWords(ONE),
    ]);
  });

  test("an agent cannot substitute a guessed deadline for another change", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    const before = g.world.http.sent().length;
    const answer = await waitAs(fixer, untilIn(g, HOUR_MS));
    expect(kindOf(answer)).toBe("invalid");
    expect(why(answer)).toContain("ticket");
    expect(why(answer)).toContain("schedule");
    expect(g.world.http.sent()).toHaveLength(before);
    expect(g.promised(idOf(fixer))).toEqual([]);
  });

  test("a schedule cannot turn another ticket into a timer", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    const answer = await call(fixer, "pr.waitFor", {
      ...ONE,
      on: "GAR-12",
      schedule: "person",
    });
    expect(kindOf(answer)).toBe("invalid");
    expect(g.promised(idOf(fixer))).toEqual([]);
    expect(writesSent(g)).toEqual([]);
  });

  test("its turn at a time keeps it a draft until then, whoever set it: the head of its garden sets or lifts it as well as its tender", async () => {
    const { g } = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const lead = g.wear("fixer");
    const started = await lead.start({
      role: "fixer",
      parent: actsFor(lead.caller),
      name: "Fern",
      brief: "Fix the lid.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const fixer = g.tendOf(String(doneOf(started).started) as TendyId);
    await call(fixer, "pr.take", ONE);
    const now = g.clock.now();
    const at = (ms: number): string =>
      `until ${new Date(now + ms).toISOString().slice(0, 19)}Z`;
    const HOUR = 60 * 60_000;
    const past = await waitAs(fixer, at(-HOUR));
    const far = await waitAs(fixer, at(8 * 24 * HOUR));
    shows(g);
    shows(g);
    mutates(g, 1);
    comments(g, 2);
    const set = await call(lead, "pr.waitFor", {
      ...ONE,
      on: at(HOUR),
      schedule: "window",
    });
    await g.advance(HOUR);
    shows(g, DRAFT);
    mutates(g, 1);
    comments(g, 1);
    const lifted = doneOf(await keepAs(fixer));
    const notices = () =>
      g.record().mails.filter((mail) => mail.body.includes("its time came"));
    expect(
      notices()
        .map((mail) => mail.to)
        .sort(),
    ).toEqual([idOf(lead), idOf(fixer)].sort());
    shows(g);
    doneOf(await keepAs(fixer));
    expect(notices()).toHaveLength(2);
    expect([why(past), why(far), kindOf(set), lifted.wrote]).toEqual([
      UNTIL_WORDS,
      UNTIL_WORDS,
      "done",
      ["ready"],
    ]);
  });

  test("the ticket its own branch names is refused, as it closes only when this pull request merges; a title that names it does not count, and nothing is written", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, { headRefName: "robin/gar-12-export" });
    const byBranch = await waitAs(fixer, "GAR-12");
    expect([kindOf(byBranch), why(byBranch)]).toEqual([
      "invalid",
      ownTicketWords(ONE, "GAR-12"),
    ]);
    expect(writesSent(g)).toEqual([]);
  });

  test("a branch names its own ticket alone: not one whose key it only starts, nor one inside a longer word", () => {
    expect([
      namesTicket("robin/gar-12-export", "GAR-12"),
      namesTicket("gar-12", "GAR-12"),
      namesTicket("robin/gar-123-export", "GAR-12"),
      namesTicket("robin/ab-12-x", "AB-1"),
      namesTicket("robin/xgar-12", "GAR-12"),
    ]).toEqual([true, true, false, false, false]);
  });

  test("waiting for a ticket is the ticket's wait: when it closes a keep lifts it and mails the Tendy that waited", async () => {
    const { g, linear } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, AUTO);
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    const waited = await waitAs(fixer, "GAR-12");
    linear.answer = closedAs("GAR-12", "done");
    shows(g, DRAFT);
    mutates(g, 2);
    const lifted = doneOf(await keepAs(fixer));
    expect([kindOf(waited), lifted.lifted]).toEqual([
      "done",
      [`GAR-12: ${nameOf(fixer)} was told`],
    ]);
    expect(g.record().mails.map((mail) => mail.body)).toEqual([
      "#1 no longer waits for GAR-12: GAR-12 closed (done).",
    ]);
  });

  test("a wait its tender names is promised to the tender, ending when pr's wait would, and the promise ends once the wait is lifted or taken back", async () => {
    const { g, linear } = planted();
    const fixer = g.wear("fixer");
    const tender = idOf(fixer);
    await call(fixer, "pr.take", ONE);
    shows(g, AUTO);
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    linear.answer = doneAll({
      closed: [],
      titles: [{ ticket: "GAR-12", title: "Keep the lid shut" }],
    });
    const before = g.promised(tender);
    doneOf(await waitAs(fixer, "GAR-12"));
    const waiting = g
      .promised(tender)
      .map((one) => [one.words, Date.parse(one.until) - g.world.clock.now()]);
    linear.answer = closedAs("GAR-12", "done");
    shows(g, DRAFT);
    mutates(g, 2);
    await keepAs(fixer);
    const lifted = g.promised(tender);
    expect([before, waiting, lifted]).toEqual([
      [],
      [["“Keep the lid shut” to close", WAIT_LASTS_MS]],
      [],
    ] as never);
  });

  test("a merge dependency shows its short title and still unblocks by number", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    for (let n = 0; n < 2; n++)
      g.world.http.respond(
        "GET",
        `${REST}/pulls/4`,
        ok({ merged: false, title: "Save the export" }),
      );
    comments(g, 2);
    doneOf(await blockAs(fixer, "#4"));
    expect(g.promised(idOf(fixer)).map((one) => one.words)).toEqual([
      "“Save the export” to merge",
    ]);
    shows(g, DRAFT);
    const view = doneOf(
      await call(fixer, "pr.view", { ...ONE, reading: "whole" }),
    );
    expect(view.waits).toContainEqual(
      expect.objectContaining({ short: "waits for “Save the export”" }),
    );
    shows(g, DRAFT);
    g.world.http.respond(
      "GET",
      `${REST}/pulls/4`,
      ok({ merged: false, title: "Save the report" }),
    );
    doneOf(await keepAs(fixer));
    shows(g, DRAFT);
    const renamed = doneOf(
      await call(fixer, "pr.view", { ...ONE, reading: "whole" }),
    );
    expect(renamed.waits).toContainEqual(
      expect.objectContaining({ short: "waits for “Save the report”" }),
    );
    shows(g, DRAFT);
    doneOf(await unblockAs(fixer, "#4"));
    expect(g.promised(idOf(fixer))).toEqual([]);
  });

  test("a head that leaves the pull request its tender waits on ends the tender's promise too", async () => {
    const { g } = plantedWith([], [role(GARDENER)]);
    const lead = g.tendOf(g.home);
    const started = await lead.start({
      role: "fixer",
      parent: actsFor(lead.caller),
      name: null,
      brief: "Tend it.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const tender = (
      started.kind === "done" ? started.done.started : ""
    ) as TendyId;
    const fixer = g.tendOf(tender);
    await call(fixer, "pr.take", ONE);
    shows(g, AUTO);
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    await waitAs(fixer, "GAR-12");
    const waiting = g.promised(tender).map((one) => one.key);
    await lead.call("pr.leave", { ...ONE, why: "the person said to leave it" });
    expect([waiting, g.promised(tender)]).toEqual([["pr:o/r#1"], []] as never);
  });

  test("its words say a review, approvals or a check excuses the tender's rest for a while but not what it owes, and that saying it again renews it", () => {
    expect(pr.tools.waitFor.says).toContain(
      `A review, approvals or a check excuses your rest for ${WAIT_LASTS_WORDS} but not what it owes you, and saying it again renews it too.`,
    );
  });

  const untilIn = (g: Garden, ms: number): string =>
    `until ${new Date(g.world.clock.now() + ms).toISOString().slice(0, 19)}Z`;

  const HOUR_MS = 60 * 60_000;

  test("a time its tender waits until is promised to it past that time, until pr has surely looked again, and beside a ticket until the later of the two ends", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    const tender = idOf(fixer);
    await call(fixer, "pr.take", ONE);
    const waits = async (on: string): Promise<Json> => {
      doneOf(
        await call(fixer, "pr.waitFor", {
          ...ONE,
          on,
          ...(on.startsWith("until ") ? { schedule: "person" } : {}),
        }),
      );
      return g
        .promised(tender)
        .map((one) => [
          one.words,
          Date.parse(one.until) - g.world.clock.now(),
        ]) as unknown as Json;
    };
    shows(g);
    mutates(g, 1);
    comments(g, 3);
    const alone = await waits(untilIn(g, HOUR_MS));
    shows(g, DRAFT);
    shows(g, DRAFT);
    expect([alone, await waits("GAR-12")]).toEqual([
      [["2026-01-05 10:00 UTC before o/r#1", HOUR_MS + LIFTED_WITHIN_MS]],
      [["2026-01-05 10:00 UTC and GAR-12 to close", WAIT_LASTS_MS]],
    ]);
  });

  test("a tender waiting until a time owes nothing and holds a promise before then, and owes again with none after", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    const owing: Pull = { mergeable: "CONFLICTING" };
    await call(fixer, "pr.take", ONE);
    shows(g, owing);
    mutates(g, 1);
    comments(g, 2);
    doneOf(
      await call(fixer, "pr.waitFor", {
        ...ONE,
        on: untilIn(g, HOUR_MS),
        schedule: "window",
      }),
    );
    const stands = async (): Promise<Json> => {
      shows(g, owing, DRAFT);
      const { owed } = doneOf(await call(fixer, "pr.owes", ONE));
      return [
        (owed as { readonly kind: string }).kind,
        g.promised(idOf(fixer)).length,
      ];
    };
    const before = await stands();
    for (let read = 0; read < 100; read += 1) shows(g, owing, DRAFT);
    await g.advance(HOUR_MS);
    await g.acted();
    expect(
      g
        .record()
        .mails.filter((mail) => mail.body.includes("its time came"))
        .map((mail) => mail.to),
    ).toEqual([idOf(fixer)]);
    expect([before, await stands()]).toEqual([
      ["nothing", 1],
      ["owed", 0],
    ]);
  });

  test("a tender whose pull request merges while it waits is promised nothing more once its watch sees it", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    const tender = idOf(fixer);
    await call(fixer, "pr.take", ONE);
    shows(g, AUTO);
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    await waitAs(fixer, "GAR-12");
    const waiting = g.promised(tender).length;
    for (let read = 0; read < 100; read += 1) shows(g, { state: "MERGED" });
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    expect([waiting, g.promised(tender)]).toEqual([1, []] as never);
  });

  test("a tender that leaves the pull request it waits on is promised nothing more about it", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    const tender = idOf(fixer);
    await call(fixer, "pr.take", ONE);
    shows(g, AUTO);
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    await waitAs(fixer, "GAR-12");
    const waiting = g.promised(tender).length;
    await fixer.call("pr.leave", {
      ...ONE,
      why: "the person said to leave it",
    });
    expect([waiting, g.promised(tender)]).toEqual([1, []] as never);
  });
});

describe("a hold replaced, or lifted by mistake", () => {
  const HOUR = 60 * 60_000;
  const untilIn = (g: Garden, ms: number): string =>
    `until ${new Date(g.clock.now() + ms).toISOString().slice(0, 19)}Z`;

  const heldUntil = async (ms: number, more: Pull = {}) => {
    const { g } = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const fixer = g.wear("fixer");
    const until = untilIn(g, ms);
    shows(g, more);
    mutates(g, more === AUTO ? 2 : 1);
    comments(g, 2);
    doneOf(await blockAs(fixer, until, "window"));
    const before = did(g).length;
    const told = said(g).length;
    return {
      g,
      fixer,
      until,
      since: () => did(g).slice(before),
      words: () => said(g).slice(told),
      drafted: (...more: readonly Pull[]) =>
        shows(g, DRAFT, { drafts: draftsOf(["ConvertToDraft"]) }, ...more),
    };
  };

  const replacedBy = (tend: Tend, on: string, insteadOf: string) =>
    call(tend, "pr.waitFor", {
      ...ONE,
      on,
      insteadOf,
      ...(on.startsWith("until ") ? { schedule: "window" } : {}),
    });

  test("replacing every wait and clearing the list never frees the draft in that call", async () => {
    const held = await heldUntil(HOUR, AUTO);
    const { g, fixer } = held;
    for (const on of [[untilIn(g, 2 * HOUR), "check: test"], []]) {
      held.drafted(approvedAt(head(1, 1), "ana", "kim"));
      comments(g, 1);
      doneOf(
        await call(fixer, "pr.waitFor", {
          ...ONE,
          on,
          ...(on.some((one) => one.startsWith("until "))
            ? { schedule: "window" }
            : {}),
        }),
      );
    }
    expect(held.since()).toEqual(["comment", "comment"]);
    held.drafted();
    expect(doneOf(await call(fixer, "pr.gates", ONE)).blocked).toEqual([]);
  });

  test("clearing the last wait does not change Not yet into permission", async () => {
    const held = await heldUntil(HOUR);
    const { g, fixer } = held;
    g.choose("pr.nothingWithoutYou", "always");
    const at = g.clock.now();
    const decision = saidNotYet(
      acceptedAt(head(1, 1), g.home, at),
      head(1, 1),
      at,
    );
    doneOf(
      await g.press(g.home).call("pr.plant", {
        key: branchKey("o", "r", "robin/pr-1"),
        value: JSON.stringify(decision),
      }),
    );
    held.drafted();
    comments(g, 1);
    doneOf(await call(fixer, "pr.waitFor", { ...ONE, on: [] }));
    held.drafted(approvedAt(head(1, 1), "ana", "kim"));
    const kept = doneOf(await keepAs(fixer));
    held.drafted();
    expect(doneOf(await call(fixer, "pr.gates", ONE)).holds).toContainEqual(
      expect.objectContaining({
        who: "turn",
        line: expect.stringContaining("tomorrow"),
      }),
    );
    expect([kept.wrote, held.since()]).toEqual([[], ["comment"]] as const);
  });

  test("a wait takes the place of another in one step: it stays a draft, one comment says both, and the old time ends nothing", async () => {
    const held = await heldUntil(HOUR);
    const { g, fixer, until } = held;
    const later = untilIn(g, 16 * HOUR);
    held.drafted();
    comments(g, 1);
    const set = doneOf(await replacedBy(fixer, later, until));
    await g.advance(HOUR);
    held.drafted();
    doneOf(await keepAs(fixer));
    expect([
      (set.blocks as readonly { readonly by: string }[]).map((one) => one.by),
      held.since(),
    ]).toEqual([[later], ["comment"]]);
    expect(held.words()[0]).toContain(
      `removed ${until} and added ${later}. It waits for ${later}.`,
    );
  });

  test("a wait of another kind takes its place too, and without a word of what it replaces both stand", async () => {
    const held = await heldUntil(HOUR);
    const { g, fixer, until } = held;
    held.drafted();
    comments(g, 1);
    const both = doneOf(await blockAs(fixer, "approvals: 9"));
    held.drafted();
    comments(g, 1);
    const one = doneOf(await replacedBy(fixer, "check: lint", until));
    const waits = (answered: { readonly [field: string]: Json }) =>
      (answered.blocks as readonly { readonly by: string }[]).map(
        ({ by }) => by,
      );
    expect([waits(both), waits(one)]).toEqual([
      [until, "approvals: 9"],
      ["approvals: 9", "check: lint"],
    ]);
  });

  test("a wait told to take its own place stays", async () => {
    const held = await heldUntil(HOUR);
    held.drafted();
    const set = doneOf(await replacedBy(held.fixer, held.until, held.until));
    expect([
      (set.blocks as readonly { readonly by: string }[]).map((one) => one.by),
      held.since(),
    ]).toEqual([[held.until], []]);
  });

  test("a wait that is not there, or that the person set, is not replaced: nothing changes and nothing is sent", async () => {
    const held = await heldUntil(HOUR);
    const { g, fixer, until } = held;
    const later = untilIn(g, 16 * HOUR);
    held.drafted();
    comments(g, 1);
    doneOf(await blockAs(g.press(g.home), "approvals: 9"));
    const sent = did(g).length;
    const absent = await replacedBy(fixer, later, "#4");
    const theirs = await replacedBy(fixer, later, "approvals: 9");
    held.drafted();
    const { blocked } = doneOf(await call(fixer, "pr.gates", ONE));
    expect([kindOf(absent), why(absent)]).toEqual([
      "invalid",
      `#1 does not wait for #4; it waits for ${until}, approvals: 9`,
    ]);
    expect(kindOf(theirs)).toBe("denied");
    expect(
      (blocked as readonly { readonly by: string }[]).map((one) => one.by),
    ).toEqual([until, "approvals: 9"]);
    expect(did(g)).toHaveLength(sent);
  });

  test("a lifted hold frees nothing in the same call: a wait set next still finds a draft, and with none the next look marks it ready and turns auto-merge on", async () => {
    const held = await heldUntil(HOUR, AUTO);
    const { g, fixer, until } = held;
    const lift = async (by: string) => {
      held.drafted(approvedAt(head(1, 1), "ana", "kim"));
      comments(g, 1);
      return doneOf(await unblockAs(fixer, by));
    };
    const lifted = await lift(until);
    const later = untilIn(g, 16 * HOUR);
    held.drafted();
    comments(g, 1);
    doneOf(await blockAs(fixer, later, "window"));
    await lift(later);
    const slipped = held.since();
    held.drafted();
    mutates(g, 2);
    doneOf(await keepAs(fixer));
    expect(lifted.waits).toEqual([
      "ready, auto-merge on: left to Tend's next look, so a wait set before then still holds it; pr.keepBlocks does it now",
    ]);
    expect([slipped, held.since().slice(slipped.length)]).toEqual([
      ["comment", "comment", "comment"],
      ["ready", "autoMergeOn"],
    ]);
  });
});

describe("a hold lifted where nobody looks at the pull request again", () => {
  test("it is marked ready in the same call, as no look would", async () => {
    const { g } = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const person = g.press(g.home);
    shows(g);
    mutates(g, 1);
    comments(g, 2);
    doneOf(await blockAs(person, "approvals: 9"));
    shows(g, DRAFT, { drafts: draftsOf(["ConvertToDraft"]) });
    mutates(g, 1);
    comments(g, 1);
    expect(doneOf(await unblockAs(person, "approvals: 9")).wrote).toEqual([
      "ready",
    ]);
  });
});

describe("whose a draft is when Tend marks it ready and drafts it again within seconds", () => {
  type Log = Parameters<typeof draftsOf>[0];

  const heldAgain = async (opened: Pull, first: Log, shown: Log) => {
    const { g } = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const fixer = g.wear("fixer");
    shows(g, opened);
    if (opened.isDraft !== true) mutates(g, 1);
    comments(g, 2);
    doneOf(await blockAs(fixer, "approvals: 9"));
    shows(g, DRAFT, { drafts: draftsOf(first) });
    comments(g, 1);
    doneOf(await unblockAs(fixer, "approvals: 9"));
    shows(g, DRAFT, { drafts: draftsOf(first) });
    mutates(g, 1);
    doneOf(await keepAs(fixer));
    shows(g, { drafts: draftsOf(shown) });
    mutates(g, 1);
    comments(g, 2);
    doneOf(await blockAs(fixer, "approvals: 8"));
    expect(did(g).filter((one) => one !== "comment")).toEqual(
      opened.isDraft === true
        ? ["ready", "draft"]
        : ["draft", "ready", "draft"],
    );
    return async (log: Log) => {
      shows(g, DRAFT, { drafts: draftsOf(log) });
      const { manual, draftBy } = doneOf(await call(fixer, "pr.gates", ONE));
      return [manual, draftBy];
    };
  };

  const CASES: readonly (readonly [string, Pull, Log, Log])[] = [
    [
      "one Tend had drafted",
      {},
      ["ConvertToDraft"],
      ["ConvertToDraft", "ReadyForReview", "ConvertToDraft"],
    ],
    ["one opened as a draft", DRAFT, [], ["ReadyForReview", "ConvertToDraft"]],
  ];

  test.each(CASES)(
    "%s stays Tend's though GitHub's log did not tell of the ready yet, and a draft the person makes after is theirs at once",
    async (_name, opened, first, whole) => {
      const judged = await heldAgain(opened, first, first);
      expect([
        await judged(whole),
        await judged([...whole, "ReadyForReview", "ConvertToDraft"]),
      ]).toEqual([
        [false, "tend"],
        [true, "hand"],
      ]);
    },
  );

  test("a look that read GitHub before all of it names nobody", async () => {
    const judged = await heldAgain(
      {},
      ["ConvertToDraft"],
      ["ConvertToDraft", "ReadyForReview"],
    );
    expect(await judged(["ConvertToDraft"])).toEqual([false, "unread"]);
  });
});

describe("a pull request waits for one person's review", () => {
  const asked = (...logins: readonly string[]): Pull => ({
    reviewRequests: {
      nodes: logins.map((login) => ({ requestedReviewer: { login } })),
    },
  });
  const byKim = (state: string, submittedAt: string): Pull => ({
    reviews: startOf([
      {
        id: "R0",
        author: { __typename: "User", login: "ana" },
        authorAssociation: "MEMBER",
        state: "APPROVED",
        submittedAt: "2026-01-05T08:00:00Z",
        body: "",
        commit: { oid: head(1, 1) },
      },
      {
        id: "R1",
        author: { __typename: "User", login: "kim" },
        authorAssociation: "MEMBER",
        state,
        submittedAt,
        body: "Looks right.",
        commit: { oid: head(1, 1) },
      },
    ]),
  });
  const waitAs = (tend: Tend, on: string): Promise<Answer> =>
    call(tend, "pr.waitFor", { ...ONE, on });

  test("told to wait for a requested reviewer, a Fixer records it: approved by others it does not merge, and once that person reviews, the wait lifts by itself and the Fixer is told", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    const approved = approvedAt(head(1, 1), "ana");
    shows(g, asked("kim"), approved);
    shows(g, asked("kim"), approved, DRAFT);
    comments(g, 1);
    const waited = doneOf(await waitAs(fixer, "review: kim"));
    shows(g, asked("kim"), approved);
    const merged = await call(g.press(g.home), "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
    });
    shows(g, asked("kim"), approved, DRAFT);
    const kept = doneOf(await keepAs(fixer));
    shows(g, byKim("APPROVED", "2026-01-05T09:10:00Z"), DRAFT);
    const lifted = doneOf(await keepAs(fixer));
    expect([
      waited.blockedBy,
      why(merged).includes("review: kim"),
      kept.blockedBy,
      lifted.blockedBy,
      lifted.lifted,
      g.record().mails.map((mail) => mail.body),
      did(g).includes("merge"),
    ]).toEqual([
      ["review: kim"],
      true,
      ["review: kim"],
      [],
      [`review: kim: ${nameOf(fixer)} was told`],
      ["#1 no longer waits for review: kim: kim reviewed it."],
      false,
    ]);
  });

  test("a tender waiting for a person's review is promised it, apart from what the pull request owes, until that person reviews", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    const tender = idOf(fixer);
    await call(fixer, "pr.take", ONE);
    const approved = approvedAt(head(1, 1), "ana");
    shows(g, asked("kim"), approved);
    shows(g, asked("kim"), approved, DRAFT);
    comments(g, 1);
    await waitAs(fixer, "review: kim");
    const waiting = g
      .promised(tender)
      .map((one) => [
        one.key,
        one.words,
        Date.parse(one.until) - g.world.clock.now(),
      ]);
    shows(g, byKim("APPROVED", "2026-01-05T09:10:00Z"), DRAFT);
    await keepAs(fixer);
    expect([waiting, g.promised(tender)]).toEqual([
      [["pr:o/r#1 awaits", "kim's review of o/r#1", WAIT_LASTS_MS]],
      [],
    ] as never);
  });

  test("a tender waiting for a check and for approvals is promised them beside a review, under the same key, as none of them holds back what the pull request owes", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    const tender = idOf(fixer);
    await call(fixer, "pr.take", ONE);
    const approved = approvedAt(head(1, 1), "ana");
    shows(g, asked("kim"), approved);
    shows(g, asked("kim"), approved, DRAFT);
    comments(g, 1);
    await waitAs(fixer, "check: e2e");
    shows(g, asked("kim"), approved);
    shows(g, asked("kim"), approved, DRAFT);
    comments(g, 1);
    await waitAs(fixer, "approvals: 2");
    expect(g.promised(tender).map((one) => [one.key, one.words])).toEqual([
      ["pr:o/r#1 awaits", "its e2e check and 2 approvals of o/r#1"],
    ]);
  });

  test("a tender that leaves a pull request while it waits for a person's review is promised that review no more", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    const tender = idOf(fixer);
    await call(fixer, "pr.take", ONE);
    const approved = approvedAt(head(1, 1), "ana");
    shows(g, asked("kim"), approved);
    shows(g, asked("kim"), approved, DRAFT);
    comments(g, 1);
    await waitAs(fixer, "review: kim");
    const waiting = g.promised(tender).map((one) => one.key);
    await fixer.call("pr.leave", {
      ...ONE,
      why: "the person said to leave it",
    });
    expect([waiting, g.promised(tender)]).toEqual([
      ["pr:o/r#1 awaits"],
      [],
    ] as never);
  });

  test("while it waits only for a person's review, a draft may be marked ready", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    const person = g.press(g.home);
    await call(fixer, "pr.take", ONE);
    shows(g, asked("kim"), DRAFT);
    shows(g, asked("kim"), DRAFT);
    comments(g, 1);
    doneOf(await waitAs(fixer, "review: kim"));
    shows(g, asked("kim"), DRAFT);
    mutates(g, 1);
    const readied = doneOf(await call(person, "pr.ready", ONE));
    expect([readied, did(g).filter((one) => one !== "comment")]).toEqual([
      { ready: 1, sent: true },
      ["ready"],
    ]);
  });

  test("a blocked pull request that left draft with auto-merge on is put back and refused the person's Merge and Ready presses; once its check passes it lifts, its setter is told, and the draft Tend made is readied with auto-merge back on", async () => {
    const { g } = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    expect(doneOf(await blockAs(fixer, "check: deploy"))).toMatchObject({
      wrote: ["auto-merge off", "draft"],
      blockedBy: ["check: deploy"],
    });
    shows(g);
    const merged = await call(g.press(g.home), "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
    });
    shows(g, DRAFT);
    const readied = await call(g.press(g.home), "pr.ready", ONE);
    expect([why(merged), why(readied)]).toEqual([
      blockedWords("check: deploy"),
      blockedWords("check: deploy"),
    ]);
    shows(g, DRAFT, passing("deploy"));
    mutates(g, 2);
    expect(doneOf(await keepAs(fixer))).toMatchObject({
      kept: "settled",
      wrote: ["ready", "auto-merge on"],
      lifted: [`check: deploy: ${nameOf(fixer)} was told`],
      waits: [],
    });
    expect(g.record().mails.map((mail) => mail.body)).toEqual([
      "#1 no longer waits for check: deploy: its deploy check passed.",
    ]);
    expect(did(g)).toEqual([
      "autoMergeOff",
      "draft",
      "comment",
      "comment",
      "ready",
      "autoMergeOn",
    ]);
  });

  test("an answer lists only what still blocks it, so a wait met already never says it keeps a draft beside the review it waits for", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(fixer, "approvals: 2");
    shows(g, DRAFT, approvedAt(head(1, 1), "ana", "lee"));
    expect(doneOf(await keepAs(fixer)).blockedBy).toEqual([]);
    shows(g, asked("kim"), DRAFT, approvedAt(head(1, 1), "ana", "lee"));
    shows(g, asked("kim"), DRAFT, approvedAt(head(1, 1), "ana", "lee"));
    comments(g, 1);
    const waited = doneOf(await waitAs(fixer, "review: kim"));
    expect(
      (
        waited.blocks as readonly {
          readonly by: string;
          readonly keepsDraft: boolean;
        }[]
      ).map((one) => [one.by, one.keepsDraft]),
    ).toEqual([["review: kim", false]]);
  });

  test("while it waits for a person's review, a draft whose auto-merge is still on is not marked ready, since GitHub could merge it before that review", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, asked("kim"), DRAFT);
    shows(g, asked("kim"), DRAFT);
    comments(g, 1);
    doneOf(await waitAs(fixer, "review: kim"));
    shows(g, asked("kim"), DRAFT, AUTO);
    const readied = await call(g.press(g.home), "pr.ready", ONE);
    expect([kindOf(readied), did(g)]).toEqual(["denied", ["comment"]]);
    expect(why(readied)).toContain("auto-merge is still on");
  });

  test("a review that asks for changes ends the wait and leaves auto-merge off until the change request is answered; a comment ends nothing", async () => {
    const turnedOn = async (state: string): Promise<readonly string[]> => {
      const { g } = planted();
      await plantAccepted(g, head(1, 1), "robin/pr-1");
      const fixer = g.wear("fixer");
      await call(fixer, "pr.take", ONE);
      shows(g, asked("kim"), AUTO);
      shows(g, asked("kim"), AUTO);
      mutates(g, 1);
      comments(g, 1);
      doneOf(await waitAs(fixer, "review: kim"));
      shows(g, byKim(state, "2026-01-05T09:10:00Z"));
      mutates(g, 1);
      comments(g, 1);
      const kept = doneOf(await keepAs(fixer));
      return [String(kept.blockedBy), ...(kept.wrote as readonly string[])];
    };
    expect([
      await turnedOn("CHANGES_REQUESTED"),
      await turnedOn("COMMENTED"),
    ]).toEqual([[""], ["review: kim"]]);
  });

  test("when GitHub will not turn auto-merge off, the same call makes it a draft, so nothing merges it before the review", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, asked("kim"), AUTO);
    shows(g, asked("kim"), AUTO);
    answer(
      g.world.http,
      ok({
        data: null,
        errors: [
          {
            type: "UNPROCESSABLE",
            path: ["disablePullRequestAutoMerge"],
            message: "Auto merge cannot be disabled",
          },
        ],
      }),
    );
    comments(g, 2);
    shows(g, asked("kim"), AUTO);
    mutates(g, 1);
    const waited = doneOf(await waitAs(fixer, "review: kim"));
    expect([waited.wrote, waited.blockedBy]).toEqual([
      ["draft"],
      ["review: kim"],
    ]);
  });

  test("an approval that was dismissed before Tend saw it is no review: the wait goes on", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, asked("kim"));
    shows(g, asked("kim"));
    comments(g, 1);
    doneOf(await waitAs(fixer, "review: kim"));
    shows(g, byKim("DISMISSED", "2026-01-05T09:10:00Z"));
    expect(doneOf(await keepAs(fixer)).blockedBy).toEqual(["review: kim"]);
  });

  test("a draft whose auto-merge is still on is not marked ready over a change request that stands, except by the person", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    const changes = byKim("CHANGES_REQUESTED", "2026-01-05T09:10:00Z");
    const refused = await call(fixer, "pr.ready", ONE);
    shows(g, changes, DRAFT, AUTO);
    mutates(g, 1);
    const pressed = await call(g.press(g.home), "pr.ready", ONE);
    expect([kindOf(refused), doneOf(pressed)]).toEqual([
      "denied",
      { ready: 1, sent: true },
    ]);
  });

  for (const active of [AUTO, { mergeQueueEntry: { position: 1 } }]) {
    test(`a standing change request keeps Build and land from readying a draft with ${active === AUTO ? "auto-merge on" : "a queue position"}`, async () => {
      const heard: Answer[] = [];
      const g = garden({
        toolkits: [github, keeping, landingListener(heard, "ready")],
        roles: [role("fixer"), role("lead", "build-and-land")],
      });
      onGitHub(g.world, "t0ken");
      await tookUnder(g, g.wear("lead"));
      await plantAccepted(g, head(1, 1), "robin/pr-1");
      shows(
        g,
        DRAFT,
        active,
        byKim("CHANGES_REQUESTED", "2026-01-05T09:10:00Z"),
      );
      await landOnce(g);
      expect(heard.map(why)).toEqual([
        expect.stringContaining("over the change request that stands"),
      ]);
      expect(did(g)).toEqual([]);
    });
  }

  const CHECKS_RED: Pull = {
    commits: {
      nodes: [
        {
          commit: {
            statusCheckRollup: {
              state: "FAILURE",
              contexts: {
                pageInfo: { hasNextPage: false },
                nodes: [
                  ["unit", "SUCCESS", true],
                  ["approvals", "FAILURE", false],
                ].map(([context, state, isRequired]) => ({
                  __typename: "StatusContext",
                  context: context!,
                  state: state!,
                  isRequired: isRequired!,
                })),
              },
            },
          },
        },
      ],
    },
  };

  test("a red check that waits for approvals keeps Build and land from readying a draft that would merge by itself, until it would not", async () => {
    const readied = async (active: Pull) => {
      const heard: Answer[] = [];
      const g = garden({
        toolkits: [github, keeping, landingListener(heard, "ready")],
        roles: [role("fixer"), role("lead", "build-and-land")],
      });
      onGitHub(g.world, "t0ken");
      g.choose("pr.approvalChecks", "approvals");
      await tookUnder(g, g.wear("lead"));
      await plantAccepted(g, head(1, 1), "robin/pr-1");
      shows(g, DRAFT, CHECKS_RED, UNAPPROVED, active);
      mutates(g, 1);
      await landOnce(g);
      return [heard.map((one) => [kindOf(one), why(one)]), did(g)];
    };
    const refusal = (itself: string) => [
      [
        [
          "denied",
          `#1 stays a draft: ${itself}, so GitHub could merge it over what it still waits for: approvals waits for approvals`,
        ],
      ],
      [],
    ];
    expect([
      await readied(AUTO),
      await readied({ mergeQueueEntry: { position: 1 } }),
      await readied({}),
    ]).toEqual([
      refusal("its auto-merge is still on"),
      refusal("it is still in the merge queue"),
      [[["done", "not refused: done"]], ["ready"]],
    ]);
  });

  test("the person marks such a draft ready with its auto-merge on", async () => {
    const { g } = planted();
    g.choose("pr.approvalChecks", "approvals");
    shows(g, DRAFT, CHECKS_RED, UNAPPROVED, AUTO);
    mutates(g, 1);
    expect(doneOf(await call(g.press(g.home), "pr.ready", ONE))).toEqual({
      ready: 1,
      sent: true,
    });
  });

  test("a person's Ready press is refused while a queued draft waits for a review, and the refusal names the queue", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, asked("kim"), DRAFT);
    shows(g, asked("kim"), DRAFT);
    comments(g, 1);
    doneOf(await waitAs(fixer, "review: kim"));
    shows(g, asked("kim"), DRAFT, { mergeQueueEntry: { position: 1 } });
    const answered = await call(g.press(g.home), "pr.ready", ONE);
    expect(did(g)).not.toContain("ready");
    expect(why(answered)).toBe(
      "#1 stays a draft: it is still in the merge queue, so GitHub could merge it before the review it waits for: it is marked ready once that is over or the review is in",
    );
  });

  test("told again to wait once that person is asked again, it waits for their next review, not the one they left before", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, asked("kim"));
    shows(g, asked("kim"), DRAFT);
    comments(g, 2);
    doneOf(await waitAs(fixer, "review: kim"));
    const left = new Date(g.clock.now() + 60_000).toISOString();
    await g.advance(4 * 60_000);
    const again = { ...byKim("CHANGES_REQUESTED", left), ...asked("kim") };
    shows(g, again, DRAFT);
    shows(g, again, DRAFT);
    const waited = doneOf(await waitAs(fixer, "review: kim"));
    expect([waited.blockedBy, waited.lifted]).toEqual([["review: kim"], []]);
  });

  test("a wait no review would end is refused: a person not asked now, and the login Tend itself reviews with", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, asked("ana"));
    const unasked = await waitAs(fixer, "review: kim");
    shows(g, asked(TEND));
    const own = await waitAs(fixer, `review: ${TEND}`);
    expect([
      [kindOf(unasked), why(unasked)],
      [kindOf(own), why(own)],
      writesSent(g),
    ]).toEqual([
      ["invalid", notAskedWords(ONE, "kim")],
      ["invalid", ownReviewWords(TEND)],
      [],
    ]);
  });
});

describe("a ticket blocks a pull request until it closes", () => {
  test("a ticket already closed, or one Linear does not know, is refused, and so is one Tend cannot ask about; nothing is sent", async () => {
    const { g, linear } = planted();
    const fixer = g.wear("fixer");
    linear.answer = closedAs("GAR-12", "done");
    const closed = await blockAs(fixer, "GAR-12");
    linear.answer = closedAs("GAR-12", "gone");
    const gone = await blockAs(fixer, "gar-12");
    linear.answer = refused("unreachable", "Linear did not answer");
    const unasked = await blockAs(fixer, "GAR-12");
    expect([
      [kindOf(closed), why(closed)],
      [kindOf(gone), why(gone)],
      [kindOf(unasked), why(unasked)],
    ]).toEqual([
      ["invalid", "GAR-12 is closed already (done), so nothing waits for it"],
      [
        "invalid",
        "GAR-12 is not a ticket Linear knows, so nothing waits for it",
      ],
      [
        "unreachable",
        "Tend cannot tell whether GAR-12 is open, so nothing waits for it: tickets.closed was refused: Linear did not answer",
      ],
    ]);
    expect(g.world.http.sent()).toEqual([]);
  });

  test("once the ticket closes a keep lifts it, tells its setter, readies the draft it made and turns auto-merge on again; while Linear cannot be asked nothing lifts", async () => {
    const { g, linear } = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const fixer = g.wear("fixer");
    shows(g, AUTO);
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    await blockAs(fixer, "GAR-12");
    linear.answer = refused("unreachable", "Linear did not answer");
    shows(g, DRAFT);
    const unread = await keepAs(fixer);
    linear.answer = closedAs("GAR-12", "done");
    shows(g, DRAFT);
    mutates(g, 2);
    const lifted = doneOf(await keepAs(fixer));
    expect([kindOf(unread), why(unread)]).toEqual([
      "unreachable",
      expect.stringContaining(
        "not kept whole: the tickets it waits for: not read, so none lifts: tickets.closed was refused: Linear did not answer",
      ),
    ]);
    expect([lifted.lifted, lifted.wrote, lifted.blockedBy]).toEqual([
      [`GAR-12: ${nameOf(fixer)} was told`],
      ["ready", "auto-merge on"],
      [],
    ]);
    expect(g.record().mails.map((mail) => mail.body)).toEqual([
      "#1 no longer waits for GAR-12: GAR-12 closed (done).",
    ]);
    expect(did(g)).toEqual([
      "autoMergeOff",
      "draft",
      "comment",
      "comment",
      "ready",
      "autoMergeOn",
    ]);
  });
});

describe("a check blocks a pull request until it passes (39699bf6d, 2d029d9d8)", () => {
  test("a check whose setter ended still lifts, and the keep says nobody was told", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(fixer, "check: deploy");
    await g.leave(
      fixer.caller.who.kind === "tendy" ? fixer.caller.who.tendy : g.home,
      { kind: "tendy", tendy: g.home },
    );
    shows(g, DRAFT, passing("deploy"));
    expect(doneOf(await keepAs(g.press(g.home))).lifted).toEqual([
      "check: deploy: its setter has ended, so nobody was told",
    ]);
  });
});

describe("the presses that land (53bec6d78, eeb329f39)", () => {
  const metAtFirstHead = async (g: Garden, tend: Tend): Promise<void> => {
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(tend, "approvals: 2");
    shows(g, DRAFT, approvedAt(head(1, 1), "ana", "kim"));
    expect(doneOf(await keepAs(tend)).blockedBy).toEqual([]);
  };

  test("a merge press judges at-head blocks at the head GitHub shows at the press: approvals of the old head block again after a push no keep has judged, the person's press too", async () => {
    const { g } = planted();
    await metAtFirstHead(g, g.wear("fixer"));
    const person = g.press(g.home);
    shows(g, pushed);
    const merged = await call(person, "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 2),
    });
    shows(g, pushed, DRAFT);
    const readied = await call(person, "pr.ready", ONE);
    expect([kindOf(merged), why(merged)]).toEqual([
      "denied",
      blockedWords("approvals: 2"),
    ]);
    expect(kindOf(readied)).toBe("denied");
    expect(did(g)).toEqual(["comment"]);
  });

  test("at the head the keep judged, nothing blocking it, the person can merge at that head", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    await metAtFirstHead(g, fixer);
    shows(g);
    g.world.http.respond("PUT", MERGE, ok({ merged: true, sha: head(1, 1) }));
    expect(
      doneOf(
        await call(g.press(g.home), "pr.merge", {
          ...ONE,
          how: "squash",
          head: head(1, 1),
        }),
      ),
    ).toEqual({ merged: 1, head: head(1, 1), how: "squash" });
    expect(allSent(g).at(-1)).toEqual({
      method: "PUT",
      url: MERGE,
      body: { merge_method: "squash", sha: head(1, 1) },
    });
  });

  test("a merge GitHub shows only part of the review requests for is refused, its words naming the review requests among what was cut short", async () => {
    const { g } = planted();
    shows(g, {
      reviewRequests: { pageInfo: { hasNextPage: true }, nodes: [] },
    });
    const merged = await call(g.press(g.home), "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
    });
    expect([
      kindOf(merged),
      why(merged).includes(
        "GitHub cut its list of reviews, dismissals or review requests short",
      ),
      allSent(g).some((sent) => sent.method === "PUT"),
    ]).toEqual(["denied", true, false]);
  });

  const tendedAndMet = async (): Promise<Garden> => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    await metAtFirstHead(g, fixer);
    return g;
  };

  const QUEUED: Pull = { isMergeQueueEnabled: true };

  test("a merge names the head it merges: once GitHub shows another, it is refused naming both heads, and neither a merge nor the queue is sent", async () => {
    const g = await tendedAndMet();
    shows(g, { headRefOid: head(1, 2) });
    const direct = await call(g.press(g.home), "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
    });
    shows(g, QUEUED, { headRefOid: head(1, 2) });
    const queued = await call(g.press(g.home), "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
    });
    expect([
      kindOf(direct),
      why(direct),
      kindOf(queued),
      allSent(g).some(
        (sent) =>
          sent.method === "PUT" ||
          queryOf(sent.body).includes("enqueuePullRequest"),
      ),
    ]).toEqual([
      "invalid",
      headMovedWords(ONE.number, head(1, 1), head(1, 2), "merge"),
      "invalid",
      false,
    ] as never);
  });

  test("where the base takes a merge queue, the press joins the queue at that head and never tries the direct merge; what blocked it stays until it lands", async () => {
    const { g } = planted();
    const person = g.press(g.home);
    await metAtFirstHead(g, person);
    shows(g, QUEUED);
    answer(
      g.world.http,
      graphqlOk({ enqueuePullRequest: { mergeQueueEntry: { position: 3 } } }),
    );
    expect(
      doneOf(
        await call(person, "pr.merge", {
          ...ONE,
          how: "squash",
          head: head(1, 1),
        }),
      ),
    ).toEqual({ queued: 1, head: head(1, 1), position: 3 });
    expect(allSent(g).at(-1)?.body).toMatchObject({
      query: expect.stringContaining("enqueuePullRequest"),
      variables: { id: NODE, head: head(1, 1) },
    });
    expect(did(g)).not.toContain("merge");
    expect(await g.keys("pr")).toContain("pr:o/r#1");
  });

  test("a pull request already in the merge queue is not sent again: the press answers its place", async () => {
    const g = await tendedAndMet();
    shows(g, QUEUED, { mergeQueueEntry: { position: 2 } });
    const before = allSent(g).length;
    expect(
      doneOf(
        await call(g.press(g.home), "pr.merge", {
          ...ONE,
          how: "squash",
          head: head(1, 1),
        }),
      ),
    ).toEqual({ queued: 1, head: head(1, 1), position: 2 });
    expect(
      allSent(g)
        .slice(before)
        .some(
          (sent) =>
            sent.method === "PUT" ||
            queryOf(sent.body).includes("enqueuePullRequest"),
        ),
    ).toBe(false);
  });

  test("when the merge queue refuses it, the press is refused with the queue's own words", async () => {
    const g = await tendedAndMet();
    shows(g, QUEUED);
    answer(
      g.world.http,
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
    );
    expect(
      why(
        await call(g.press(g.home), "pr.merge", {
          ...ONE,
          how: "squash",
          head: head(1, 1),
        }),
      ),
    ).toContain("Pull request is not mergeable");
  });

  test("a merged pull request is blocked by nothing afterwards: what blocked it is forgotten", async () => {
    const { g } = planted();
    const person = g.press(g.home);
    await metAtFirstHead(g, person);
    shows(g);
    g.world.http.respond("PUT", MERGE, ok({ merged: true, sha: head(1, 1) }));
    expect(
      doneOf(
        await call(person, "pr.merge", {
          ...ONE,
          how: "squash",
          head: head(1, 1),
        }),
      ),
    ).toEqual({ merged: 1, head: head(1, 1), how: "squash" });
    shows(g);
    expect(doneOf(await call(person, "pr.gates", ONE)).blocked).toEqual([]);
    expect(await g.keys("pr")).not.toContain("pr:o/r#1");
  });

  test("the Draft press with blockedBy blank takes a queued pull request out of the merge queue and makes it a draft, and blocks nothing", async () => {
    const { g } = planted();
    const person = g.press(g.home);
    shows(g, QUEUED, { mergeQueueEntry: { position: 1 } });
    mutates(g, 2);
    expect(doneOf(await call(person, "pr.draft", ONE))).toEqual({
      draft: 1,
      sent: true,
      dequeued: true,
    });
    expect(doneOf(await keepAs(person)).judgedFrom).toBe(
      "nothing: nothing blocks it",
    );
    expect(did(g)).toEqual(["dequeue", "draft"]);
  });

  test("the person takes over with Draft even if it is already one: the keep neither readies nor restores", async () => {
    const { g } = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const person = g.press(g.home);
    const fixer = g.wear("fixer");
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    await blockAs(fixer, "approvals: 2");
    shows(g, DRAFT);
    expect(doneOf(await call(person, "pr.draft", ONE))).toEqual({
      draft: 1,
      sent: false,
      dequeued: false,
    });
    shows(g, DRAFT, approvedAt(head(1, 1), "ana", "kim"));
    mutates(g, 1);
    comments(g, 1);
    expect(doneOf(await keepAs(fixer)).wrote).toEqual([]);
  });

  test("its tender is refused a close while anything blocks it, in the words a merge is refused, and nothing is sent", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(fixer, "check: deploy");
    const before = writesSent(g).length;
    const closed = await call(fixer, "pr.close", { ...ONE, comment: null });
    expect([kindOf(closed), why(closed), writesSent(g).length]).toEqual([
      "denied",
      blockedWords("check: deploy"),
      before,
    ]);
  });

  test("pr.view and pr.gates list what blocks it, each with who set it, when and what ends it", async () => {
    const { g } = planted();
    const person = g.press(g.home);
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(person, "approvals: 9");
    shows(g, DRAFT);
    expect(
      doneOf(await call(person, "pr.view", { ...ONE, reading: "whole" }))
        .blocked,
    ).toEqual([
      {
        by: "approvals: 9",
        setBy: "the person",
        reasons: ["the person set it"],
        at: "2026-01-05T09:00:00.000Z",
        ends: "it has 9 approvals at its head from people other than its author and Tendy",
        keepsDraft: true,
      },
    ]);
  });
});

describe("a pull request that is no longer open", () => {
  test("a closed or a merged pull request is not marked ready: refused gone, saying which, and nothing is sent", async () => {
    const readiedAs = async (state: string): Promise<readonly Json[]> => {
      const { g } = planted();
      shows(g, DRAFT, { state });
      const answered = await call(g.press(g.home), "pr.ready", ONE);
      return [kindOf(answered), why(answered), did(g)];
    };
    expect([await readiedAs("CLOSED"), await readiedAs("MERGED")]).toEqual([
      ["gone", "#1 is closed, so it is not marked ready", []],
      ["gone", "#1 is merged, so it is not marked ready", []],
    ]);
  });
});

describe("pr.keepBlocks", () => {
  test("a keep that still sends facts, as an older caller does, is judged from GitHub's own read, Tend's own code included", async () => {
    const { g, heard } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(fixer, "approvals: 9");
    const from = {
      kind: "given",
      facts: JSON.stringify(handFacts({ draft: true, number: 1 })),
      open: [],
    };
    shows(g);
    mutates(g, 1);
    comments(g, 1);
    expect(
      doneOf(await call(fixer, "pr.keepBlocks", { ...ONE, from })),
    ).toMatchObject({ judgedFrom: "GitHub, read now", wrote: ["draft"] });
    shows(g, DRAFT);
    heard.input = { ...ONE, from };
    await g.advance(60_000);
    expect(doneOf(heard.answers[0]!).judgedFrom).toBe("GitHub, read now");
  });
});

describe("who merges a pull request (AFTER-126)", () => {
  for (const press of [
    { label: "Ready", tool: "pr.ready", input: ONE },
    {
      label: "Merge",
      tool: "pr.merge",
      input: { ...ONE, how: "squash", head: head(1, 1) },
    },
  ]) {
    test(`even with accepted proof a tender cannot ${press.label} directly or through a button it drew`, async () => {
      const { g } = planted();
      await plantAccepted(g, head(1, 1), "robin/pr-1");
      const fixer = g.wear("fixer");
      doneOf(await call(fixer, "pr.take", ONE));
      const region = RegionId.spelled("canvas");
      doneOf(
        await fixer.draw(
          region,
          {
            kind: "stack",
            items: [{ kind: "press", ...press, open: [], glyph: null }],
          },
          "own",
        ),
      );
      const direct = await call(fixer, press.tool, press.input);
      const pressed = await g.pressOn(idOf(fixer), { region, at: 0, ...press });
      expect([kindOf(direct), kindOf(pressed), g.world.http.sent()]).toEqual([
        "denied",
        "denied",
        [],
      ]);
    });
  }

  test("another Tendy cannot merge it, and GitHub is not called", async () => {
    const { g } = planted();
    const holder = g.wear("fixer");
    const other = g.wear("fixer");
    await call(holder, "pr.take", ONE);
    const merged = await call(other, "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
    });
    expect([kindOf(merged), why(merged), g.world.http.sent()]).toEqual([
      "denied",
      ONLY_LANDING,
      [],
    ] as never);
  });

  test("a supervisor allowing a Tendy's merge does not give it the person's authority, and GitHub is not called", async () => {
    const { g } = plantedWith([onWords], []);
    const merged = await call(g.wear("fixer"), "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
    });
    expect([kindOf(merged), why(merged), g.world.http.sent()]).toEqual([
      "denied",
      ONLY_LANDING,
      [],
    ] as never);
  });
});

const landingListener = (
  heard: Answer[],
  action: "squash" | "queue" | "ready",
) =>
  defineToolkit({
    id: "build-and-land",
    name: "Build and land",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      idle: {
        says: "Does nothing.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => doneAll({}),
      },
    },
    listens: [
      {
        id: "land",
        every: 60_000,
        when: async () => (heard.length === 0 ? "once" : null),
        then: async (tend: Tend) => {
          heard.push(
            action === "ready"
              ? await tend.call("pr.ready", ONE)
              : await tend.call("pr.merge", {
                  ...ONE,
                  how: action,
                  head: head(1, 1),
                }),
          );
          return { kind: "settled" as const };
        },
      },
    ],
    words: {},
    publishes: {},
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const landOnce = async (g: Garden): Promise<void> => {
  await g.advance(60_000);
  await g.acted();
};

describe("Build and land's listener and its garden's head", () => {
  for (const agreed of [false, true]) {
    test(
      agreed
        ? "only the listener merges the approved head with accepted proof"
        : "without an agreement neither the listener nor a Tendy merges the approved head",
      async () => {
        const heard: Answer[] = [];
        const g = garden({
          toolkits: [github, keeping, landingListener(heard, "squash")],
          roles: [role("fixer"), role("lead", "build-and-land")],
        });
        onGitHub(g.world, "t0ken");
        const starter = g.wear("lead");
        await tookUnder(g, starter);
        if (agreed) await plantAccepted(g, head(1, 1), "robin/pr-1");
        const own = await call(starter, "pr.merge", {
          ...ONE,
          how: "squash",
          head: head(1, 1),
        });
        const other = await call(g.wear("fixer"), "pr.merge", {
          ...ONE,
          how: "squash",
          head: head(1, 1),
        });
        shows(g);
        g.world.http.respond(
          "PUT",
          MERGE,
          ok({ merged: true, sha: head(1, 1) }),
        );
        await landOnce(g);
        expect([kindOf(own), kindOf(other)]).toEqual(["denied", "denied"]);
        expect(heard.map(kindOf)).toEqual([agreed ? "done" : "denied"]);
        expect(
          allSent(g)
            .filter((sent) => sent.method === "PUT")
            .map((sent) => sent.body),
        ).toEqual(agreed ? [{ merge_method: "squash", sha: head(1, 1) }] : []);
      },
    );
  }
});

describe("who closes a pull request (AFTER-126)", () => {
  const CLOSE = `${REST}/pulls/1`;
  const closed = (g: Garden): void =>
    g.world.http.respond(
      "PATCH",
      CLOSE,
      ok({ html_url: "https://github.com/o/r/pull/1" }),
    );
  const closeAs = (tend: Tend): Promise<Answer> =>
    call(tend, "pr.close", { ...ONE, comment: null });
  const kept = async (g: Garden): Promise<readonly string[]> =>
    (await g.keys("pr")).filter((key) => key.startsWith("pr:"));

  test("its tender closes it; then its record is forgotten and nobody tends it", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    closed(g);
    expect(doneOf(await closeAs(fixer))).toEqual({
      closed: true,
      url: "https://github.com/o/r/pull/1",
      comment: null,
    });
    expect([
      allSent(g).map((sent) => [sent.method, sent.url]),
      doneOf(await call(fixer, "pr.tended", {})).tended,
      await kept(g),
    ]).toEqual([[["PATCH", CLOSE]], [], []] as never);
  });

  test("a Tendy that does not tend it is refused in words naming its tender and how to ask, or saying nobody tends it, and GitHub is not called", async () => {
    const { g } = planted();
    const holder = g.wear("fixer");
    const other = g.wear("fixer");
    const unheld = await closeAs(other);
    await call(holder, "pr.take", ONE);
    const held = await closeAs(other);
    expect([
      [kindOf(unheld), why(unheld)],
      [kindOf(held), why(held)],
      g.world.http.sent(),
    ]).toEqual([
      [
        "denied",
        "nobody tends o/r#1, and only its tender or the person's own press closes it: take it first with pr.take",
      ],
      [
        "denied",
        `${nameOf(holder)} tends o/r#1, and only its tender or the person's own press closes it: write to ${nameOf(holder)} with messages.mail`,
      ],
      [],
    ] as never);
  });

  test("the person's press closes it; with Safety on, a supervisor allowing a Tendy's close does not, and the refusal names pr.take", async () => {
    const { g } = planted();
    closed(g);
    const pressed = await closeAs(g.press(g.home));
    const words = plantedWith([onWords], []).g;
    const worded = await closeAs(words.wear("fixer"));
    expect([
      pressed.kind,
      [kindOf(worded), why(worded)],
      writesSent(g).length,
      words.world.http.sent(),
    ]).toEqual([
      "done",
      [
        "denied",
        "nobody tends o/r#1, and only its tender or the person's own press closes it: take it first with pr.take",
      ],
      1,
      [],
    ] as never);
  });
});

describe("pr.resolveBot (bf0247ffd)", () => {
  const AT_HEAD = { ...ONE, head: head(1, 1) };

  const withNudge = (): Garden => {
    const { g } = planted();
    g.choose("pr.botNudge", NUDGE);
    return g;
  };

  test("posts only the comment the person's setting names, once per head", async () => {
    const g = withNudge();
    const fixer = g.wear("fixer");
    shows(g);
    comments(g, 1);
    expect(doneOf(await call(fixer, "pr.resolveBot", AT_HEAD)).done).toBe(
      `Asked the review bot to resolve its threads on #1 at ${head(1, 1).slice(0, 7)}`,
    );
    shows(g);
    expect(
      doneOf(await call(fixer, "pr.resolveBot", AT_HEAD)).posted,
    ).toBeNull();
    expect(said(g)).toEqual([NUDGE]);
  });

  test("a post GitHub did not answer that landed is not repeated", async () => {
    const g = withNudge();
    const fixer = g.wear("fixer");
    shows(g);
    g.world.http.respond("POST", COMMENTS, lostAnswer);
    shows(g, {
      comments: {
        nodes: [
          {
            id: "C9",
            author: { __typename: "User", login: TEND },
            body: NUDGE,
          },
        ],
      },
    });
    expect(
      doneOf(await call(fixer, "pr.resolveBot", AT_HEAD)).posted,
    ).toBeNull();
    shows(g);
    await call(fixer, "pr.resolveBot", AT_HEAD);
    expect(said(g)).toEqual([NUDGE]);
  });

  test("with no nudge set it posts nothing and says where to set it", async () => {
    const { g } = planted();
    const answered = await call(g.wear("fixer"), "pr.resolveBot", AT_HEAD);
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      "pr.botNudge is empty: no comment asks the review bot to resolve its threads; the person sets it in settings",
    ]);
    expect(g.world.http.sent()).toEqual([]);
  });
});

describe("a Tendy that no longer tends a pull request, or never tended it, neither merges nor closes it (AFTER-126)", () => {
  const acts = async (
    tend: Tend,
  ): Promise<readonly (readonly [string, string])[]> => {
    const merged = await call(tend, "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
    });
    const closed = await call(tend, "pr.close", { ...ONE, comment: null });
    return [
      [kindOf(merged), why(merged)],
      [kindOf(closed), why(closed)],
    ];
  };
  const tendyOf = (tend: Tend): TendyId =>
    tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : ("" as TendyId);
  const refusedFor = (
    holder: string | null,
  ): readonly (readonly [string, string])[] => [
    ["denied", ONLY_LANDING],
    [
      "denied",
      holder === null
        ? `nobody tends o/r#1, and only its tender or the person's own press closes it: take it first with pr.take`
        : `${holder} tends o/r#1, and only its tender or the person's own press closes it: write to ${holder} with messages.mail`,
    ],
  ];

  test("a tender that left it with pr.leave is refused, and GitHub is not called", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    await call(fixer, "pr.leave", {
      ...ONE,
      why: "the person will finish it by hand",
    });
    expect([await acts(fixer), g.world.http.sent()]).toEqual([
      refusedFor(null),
      [],
    ] as never);
  });

  test("a tender whose pull request another took over is refused, naming the one that tends it now, and GitHub is not called", async () => {
    const { g } = planted();
    const lead = g.wear("fixer");
    const started = await lead.start({
      role: "fixer",
      parent: actsFor(lead.caller),
      name: null,
      brief: "Fix the kettle.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const first = g.tendOf(
      (started.kind === "done" ? started.done.started : "") as TendyId,
    );
    await call(first, "pr.take", ONE);
    await call(lead, "pr.leave", {
      ...ONE,
      why: "the person said to leave it",
    });
    const second = g.wear("fixer");
    await call(second, "pr.take", ONE);
    expect([await acts(first), g.world.http.sent()]).toEqual([
      refusedFor(nameOf(second)),
      [],
    ] as never);
  });

  test("a tender that was ended is refused before pr is reached, as no Tendy on the roster, and GitHub is not called", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    await g.leave(tendyOf(fixer), { kind: "tendy", tendy: g.home });
    const gone = ["unknown", `no Tendy ${tendyOf(fixer)} is on the roster`];
    expect([await acts(fixer), g.world.http.sent()]).toEqual([
      [gone, gone],
      [],
    ] as never);
  });

  test("a Tendy in another garden that does not tend it is refused, naming its tender, and GitHub is not called", async () => {
    const { g } = planted();
    const holder = g.wear("fixer");
    await call(holder, "pr.take", ONE);
    const lead = g.wear("fixer");
    const started = await lead.start({
      role: "fixer",
      parent: actsFor(lead.caller),
      name: null,
      brief: "Fix the lid.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const elsewhere = g.tendOf(
      (started.kind === "done" ? started.done.started : "") as TendyId,
    );
    expect([await acts(elsewhere), g.world.http.sent()]).toEqual([
      refusedFor(nameOf(holder)),
      [],
    ] as never);
  });
});

describe("a pull-request link in a Tendy's result grants no authority to merge or close (AFTER-126)", () => {
  const LINKED = "https://github.com/o/r/pull/1";
  const NOBODY: readonly [string, string] = [
    "denied",
    `nobody tends o/r#1, and only its tender or the person's own press closes it: take it first with pr.take`,
  ];
  const acts = async (
    tend: Tend,
  ): Promise<readonly (readonly [string, string])[]> => {
    const merged = await call(tend, "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
    });
    const closed = await call(tend, "pr.close", { ...ONE, comment: null });
    return [
      [kindOf(merged), why(merged)],
      [kindOf(closed), why(closed)],
    ];
  };

  test("a Tendy alive before pr first kept who tends what, whose result names a link it never took, is refused its merge and its close, and GitHub is not called", async () => {
    const { g } = planted();
    const old = g.wear("fixer");
    await old.leaveResult("fixed", `${LINKED} at abc1234.`);
    expect([await acts(old), g.world.http.sent()]).toEqual([
      [["denied", ONLY_LANDING], NOBODY],
      [],
    ] as never);
  });

  test("after its tender closes it, the tender's result naming its link does not make it the tender again", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    g.world.http.respond("PATCH", `${REST}/pulls/1`, ok({ html_url: LINKED }));
    await call(fixer, "pr.close", { ...ONE, comment: null });
    await fixer.leaveResult("closed", `${LINKED} is closed.`);
    const sent = g.world.http.sent().length;
    expect([await acts(fixer), g.world.http.sent().length]).toEqual([
      [["denied", ONLY_LANDING], NOBODY],
      sent,
    ] as never);
  });
});

describe("a ticket Linear answers as gone or a duplicate (fix round)", () => {
  const duplicateOf = (ticket: string, of: string | null): Answer =>
    doneAll({
      closed: [
        {
          ticket,
          closing:
            of === null ? { kind: "duplicate" } : { kind: "duplicate", of },
        },
      ],
      warnings: [],
    });

  test("a ticket answered gone never lifts at a keep: it stays a block, and the keep names it as a trouble", async () => {
    const { g, linear } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(fixer, "GAR-12");
    linear.answer = closedAs("GAR-12", "gone");
    shows(g, DRAFT);
    const kept = await keepAs(fixer);
    shows(g, DRAFT);
    expect([
      kindOf(kept),
      why(kept).includes("the ticket GAR-12: Linear answers it as gone"),
      (
        doneOf(await call(fixer, "pr.view", { ...ONE, reading: "whole" }))
          .blocked as readonly { readonly by: string }[]
      ).map((one) => one.by),
      g.record().mails,
    ]).toEqual(["unreachable", true, ["GAR-12"], []]);
  });

  test("a ticket closed as a duplicate moves its block to the ticket it went into and tells the setter; a duplicate of no ticket stays blocked as unread", async () => {
    const { g, linear } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(fixer, "GAR-12");
    linear.answer = duplicateOf("GAR-12", "GAR-40");
    shows(g, DRAFT);
    const moved = doneOf(await keepAs(fixer));
    linear.answer = duplicateOf("GAR-40", null);
    shows(g, DRAFT);
    const unread = await keepAs(fixer);
    expect([
      moved.lifted,
      moved.blockedBy,
      g.record().mails.map((mail) => mail.body),
      kindOf(unread),
      why(unread).includes("the ticket GAR-40: Linear answers it as duplicate"),
    ]).toEqual([
      [`GAR-12: now GAR-40; ${nameOf(fixer)} was told`],
      ["GAR-40"],
      [
        "#1 now waits for GAR-40, not GAR-12: GAR-12 closed as a duplicate of GAR-40.",
      ],
      "unreachable",
      true,
    ]);
  });

  const reasonsOn = async (g: Garden, tend: Tend): Promise<Json> => {
    shows(g, DRAFT);
    return (
      doneOf(await call(tend, "pr.view", { ...ONE, reading: "whole" }))
        .blocked as readonly { readonly by: string; readonly reasons: Json }[]
    ).map((one) => [one.by, one.reasons]) as unknown as Json;
  };
  const movedOnto = async (
    first: "person" | "fixer",
  ): Promise<{
    readonly g: Garden;
    readonly fixer: Tend;
    readonly person: Tend;
  }> => {
    const { g, linear } = planted();
    const fixer = g.wear("fixer");
    const person = g.press(g.home);
    const [onTarget, onDuplicate] =
      first === "fixer" ? [fixer, person] : [person, fixer];
    shows(g, DRAFT);
    shows(g, DRAFT);
    comments(g, 1);
    doneOf(await blockAs(onTarget, "GAR-40"));
    shows(g, DRAFT);
    shows(g, DRAFT);
    comments(g, 1);
    doneOf(await blockAs(onDuplicate, "GAR-12"));
    linear.answer = duplicateOf("GAR-12", "GAR-40");
    shows(g, DRAFT);
    comments(g, 1);
    doneOf(await keepAs(fixer));
    linear.answer = NONE_CLOSED;
    return { g, fixer, person };
  };

  test("a duplicate moved onto a ticket the pull request already waits for keeps every reason, so a Tendy's unblock leaves the person's hold standing", async () => {
    const { g, fixer, person } = await movedOnto("fixer");
    const before = await reasonsOn(g, person);
    shows(g, DRAFT);
    comments(g, 1);
    await unblockAs(fixer, "GAR-40");
    expect([before, await reasonsOn(g, person)]).toEqual([
      [["GAR-40", [`${nameOf(fixer)} set it`, "the person set it"]]],
      [["GAR-40", ["the person set it"]]],
    ]);
  });

  test("the person's wait moved under a Tendy's duplicate keeps the Tendy's reason too, whichever came first", async () => {
    const { g, fixer, person } = await movedOnto("person");
    expect(await reasonsOn(g, person)).toEqual([
      ["GAR-40", ["the person set it", `${nameOf(fixer)} set it`]],
    ]);
  });

  const heldBeside = async (
    closing: Answer,
  ): Promise<{
    readonly g: Garden;
    readonly one: Tend;
    readonly lifted: Json;
  }> => {
    const { g, linear } = planted();
    const one = g.wear("fixer");
    const person = g.press(g.home);
    for (const holder of [one, person]) {
      shows(g, DRAFT);
      shows(g, DRAFT);
      comments(g, 1);
      doneOf(await blockAs(holder, "GAR-12"));
    }
    linear.answer = closing;
    shows(g, DRAFT);
    mutates(g, 2);
    comments(g, 1);
    return { g, one, lifted: doneOf(await keepAs(one)).lifted ?? null };
  };

  const mailsOf = (g: Garden): Json =>
    g.record().mails.map((mail) => [mail.to, mail.body]) as unknown as Json;

  const tendyOf = (tend: Tend): string =>
    tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : "";

  test("a ticket that closes tells the Tendy that holds its wait, the person's hold beside them changing nothing", async () => {
    const { g, one, lifted } = await heldBeside(closedAs("GAR-12", "done"));
    expect([lifted, mailsOf(g)]).toEqual([
      [`GAR-12: ${nameOf(one)} was told`],
      [[tendyOf(one), "#1 no longer waits for GAR-12: GAR-12 closed (done)."]],
    ]);
  });

  test("a ticket closed as a duplicate tells the Tendy that holds its wait where it went", async () => {
    const { g, one, lifted } = await heldBeside(
      duplicateOf("GAR-12", "GAR-40"),
    );
    expect([lifted, mailsOf(g)]).toEqual([
      [`GAR-12: now GAR-40; ${nameOf(one)} was told`],
      [
        [
          tendyOf(one),
          "#1 now waits for GAR-40, not GAR-12: GAR-12 closed as a duplicate of GAR-40.",
        ],
      ],
    ]);
  });
});

describe("pr.waitFor names a pull request GitHub shows (fix round)", () => {
  test("a pull request that is not one in the repository is refused, and one that went missing later is a wait naming it, not a failed keep", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    g.world.http.respond(
      "GET",
      `${REST}/pulls/9`,
      status(404, [], '{"message": "Not Found"}'),
    );
    const missing = await blockAs(fixer, "#9");
    shows(g, DRAFT);
    mergedState(g, 8, false);
    mergedState(g, 8, false);
    comments(g, 1);
    await blockAs(fixer, "#8");
    shows(g, DRAFT);
    g.world.http.respond(
      "GET",
      `${REST}/pulls/8`,
      status(404, [], '{"message": "Not Found"}'),
    );
    const kept = doneOf(await keepAs(fixer));
    expect([kindOf(missing), why(missing), kept.kept, kept.waits]).toEqual([
      "invalid",
      "#9 is not a pull request in o/r, so nothing waits for it",
      "waits",
      [
        "waits for #8",
        "#8 is not a pull request GitHub shows in o/r, so the block on it never ends by itself: remove it with pr.unblock #8",
      ],
    ]);
  });
});

describe("two keeps racing (fix round)", () => {
  test("a keep that planned a release from a record a block changed meanwhile sends no release and keeps once more: the pull request stays held", async () => {
    const { g } = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const person = g.press(g.home);
    shows(g, AUTO);
    mergedState(g, 4, false);
    mergedState(g, 4, false);
    mutates(g, 2);
    comments(g, 2);
    await blockAs(person, "#4");
    const from = allSent(g).length;
    mergedState(g, 4, true);
    shows(g, DRAFT);
    shows(g, DRAFT);
    mutates(g, 2);
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 4);
    await Promise.all([keepAs(person), blockAs(person, "approvals: 9")]);
    const writes = allSent(g)
      .slice(from)
      .flatMap((sent) =>
        sent.url === GRAPHQL &&
        !queryOf(sent.body).trimStart().startsWith("query")
          ? [
              WRITES.find(([mutation]) =>
                queryOf(sent.body).includes(mutation),
              )?.[1] ?? "?",
            ]
          : [],
      );
    expect(writes).toEqual([]);
  });
});

const plantedOffering = (offers: Toolkit): Garden => {
  const lead = defineRole({
    id: "lead",
    tools: [...CALLS, `${offers.id}.raise`],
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
  const g = garden({
    toolkits: [github, keeping, offers],
    roles: [role("fixer"), lead],
  });
  onGitHub(g.world, "t0ken");
  return g;
};

const tookUnder = async (g: Garden, by: Tend): Promise<TendyId> => {
  const started = await by.start({
    role: "fixer",
    parent: actsFor(by.caller),
    name: null,
    brief: "Fix the kettle.",
    machine: null,
    route: null,
    works: { kind: "garden" },
    once: null,
    reads: { kind: "tip" },
    tells: "nobody",
    reach: "all",
  });
  const fixer = (
    started.kind === "done" ? started.done.started : ""
  ) as TendyId;
  await call(g.tendOf(fixer), "pr.take", ONE);
  return fixer;
};

describe("an option another toolkit offered on its ask acts in pr as the Tendy it was offered by, never as the person", () => {
  const picker = defineToolkit({
    id: "picker",
    name: "Picker",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    words: {},
    tools: {
      raise: {
        says: "Raises an ask whose one option acts on a pull request.",
        input: { call: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend: Tend, input: { readonly call: string }) =>
          tend.trouble({
            key: `pick-${input.call}`,
            holdsUp: null,
            context: "Pick it.",
            questions: [
              {
                question: "Do it?",
                options: [
                  {
                    label: "Do it",
                    consequence: "It is done.",
                    lean: true,
                    whole: null,
                    call: { tool: "picker.act", input: { call: input.call } },
                  },
                ],
                several: false,
              },
            ],
            wait: { kind: "nothing" },
            answerBy: stampOf(tend.world.clock.now() + 60_000),
          }),
      },
      act: {
        says: "Calls the pr tool its ask offered.",
        input: { call: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend: Tend, input: { readonly call: string }) =>
          tend.call(
            input.call,
            input.call === "pr.merge"
              ? {
                  ...ONE,
                  how: "squash",
                  head: head(1, 1),
                }
              : { ...ONE, comment: null },
          ),
      },
    },
    listens: [],
    publishes: {},
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });
  const plantedPicking = (): Garden => plantedOffering(picker);
  const picked = async (
    g: Garden,
    by: Tend,
    tool: string,
  ): Promise<readonly string[]> => {
    await call(by, "picker.raise", { call: tool });
    const answered = await g.answer(g.record().asks.at(-1)!.id, "Do it");
    return answered.kind === "refused"
      ? [kindOf(answered), why(answered)]
      : [answered.kind];
  };
  const writes = (g: Garden): readonly string[] =>
    allSent(g)
      .filter(
        (sent) =>
          sent.method !== "GET" &&
          !(
            sent.url === GRAPHQL &&
            queryOf(sent.body).trimStart().startsWith("query")
          ),
      )
      .map((sent) => sent.method);

  test("on a pull request nobody tends, kept in that Tendy's own garden, it may still close but not merge", async () => {
    const merging = plantedPicking();
    const mergingHead = merging.wear("lead");
    await merging.leave(await tookUnder(merging, mergingHead), {
      kind: "person",
    });
    await plantAccepted(merging, head(1, 1), "robin/pr-1");
    const closing = plantedPicking();
    const closingHead = closing.wear("lead");
    await closing.leave(await tookUnder(closing, closingHead), {
      kind: "person",
    });
    closing.world.http.respond(
      "PATCH",
      `${REST}/pulls/1`,
      ok({ html_url: "https://github.com/o/r/pull/1" }),
    );
    expect([
      await picked(merging, mergingHead, "pr.merge"),
      writes(merging),
      await picked(closing, closingHead, "pr.close"),
      writes(closing),
    ]).toEqual([["denied", ONLY_LANDING], [], ["done"], ["PATCH"]]);
  });

  test("on a pull request a Tendy tends, even one it started, or one nobody tends kept in another garden, it is refused and GitHub is not written to", async () => {
    const tended = plantedPicking();
    const tendedHead = tended.wear("lead");
    const fixer = await tookUnder(tended, tendedHead);
    const name = tended.roster
      .roster()
      .entries.find((one) => one.id === fixer)!.name;
    const elsewhere = plantedPicking();
    const other = elsewhere.wear("lead");
    await elsewhere.leave(await tookUnder(elsewhere, other), {
      kind: "person",
    });
    const mine = elsewhere.wear("lead");
    const refusedClose = (holder: string | null): readonly string[] => [
      "denied",
      holder === null
        ? `nobody tends o/r#1, and only its tender or the person's own press closes it: take it first with pr.take`
        : `${holder} tends o/r#1, and only its tender or the person's own press closes it: write to ${holder} with messages.mail`,
    ];
    expect([
      await picked(tended, tendedHead, "pr.merge"),
      await picked(tended, tendedHead, "pr.close"),
      writes(tended),
      await picked(elsewhere, mine, "pr.merge"),
      await picked(elsewhere, mine, "pr.close"),
      writes(elsewhere),
    ]).toEqual([
      ["denied", ONLY_LANDING],
      refusedClose(name),
      [],
      ["denied", ONLY_LANDING],
      refusedClose(null),
      [],
    ] as never);
  });
});

describe("an ADR lands on the person's yes, like any change that needs them", () => {
  const ADR: Pull = { labels: { nodes: [{ name: "adr" }] } };

  test("only the person may mark a draft ADR ready with auto-merge on", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    const refused = await call(fixer, "pr.ready", ONE);
    const before = did(g);
    shows(g, DRAFT, ADR, AUTO);
    mutates(g, 1);
    const pressed = await call(g.press(g.home), "pr.ready", ONE);
    expect([kindOf(refused), before, doneOf(pressed)]).toEqual([
      "denied",
      [],
      { ready: 1, sent: true },
    ]);
  });

  test("lifting an approval wait on an agreed ADR neither readies it nor restores auto-merge before the person says yes", async () => {
    const { g } = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const fixer = g.wear("fixer");
    shows(g, AUTO, ADR);
    mutates(g, 2);
    comments(g, 2);
    await blockAs(fixer, "approvals: 2");
    shows(g, DRAFT, ADR, approvedAt(head(1, 1), "ana", "kim"));
    mutates(g, 2);
    comments(g, 1);
    expect(doneOf(await keepAs(fixer)).wrote).toEqual([]);
  });

  test("the person's own press still lands an ADR", async () => {
    const { g } = planted();
    shows(g, ADR);
    g.world.http.respond("PUT", MERGE, ok({ merged: true, sha: head(1, 1) }));
    expect(
      doneOf(
        await call(g.press(g.home), "pr.merge", {
          ...ONE,
          how: "squash",
          head: head(1, 1),
        }),
      ),
    ).toEqual({ merged: 1, head: head(1, 1), how: "squash" });
  });
});

describe("authority when a merge read is in flight", () => {
  for (const change of ["hold", "release"] as const) {
    for (const queue of [false, true]) {
      test(
        "a " +
          change +
          " committed during the read stops " +
          (queue ? "enqueue" : "merge"),
        async () => {
          const arrived = Promise.withResolvers<void>();
          const resume = Promise.withResolvers<void>();
          const guarded = {
            ...keeping,
            tools: {
              ...keeping.tools,
              merge: {
                ...pr.tools.merge!,
                call: async (
                  tend: Tend,
                  input: Parameters<typeof pr.tools.merge.call>[1],
                ) => {
                  const http: typeof tend.world.http = {
                    ...tend.world.http,
                    send: async (request, signal) => {
                      const response = await tend.world.http.send(
                        request,
                        signal,
                      );
                      if (request.url === GRAPHQL) {
                        arrived.resolve();
                        await resume.promise;
                      }
                      return response;
                    },
                  };
                  return pr.tools.merge.call(
                    { ...tend, world: { ...tend.world, http } },
                    input,
                  );
                },
              },
            },
          } as typeof pr;
          const heard: Answer[] = [];
          const g = garden({
            toolkits: [
              github,
              guarded,
              landingListener(heard, queue ? "queue" : "squash"),
            ],
            roles: [role("fixer", "build-and-land")],
          });
          onGitHub(g.world, "t0ken");
          await plantAccepted(g, head(1, 1), "robin/pr-1");
          const owner = g.wear("fixer");
          doneOf(await call(owner, "pr.take", ONE));
          shows(g, { isMergeQueueEnabled: queue });
          const merging = landOnce(g);
          await Promise.race([
            arrived.promise,
            merging.then(() => {
              throw new Error("the merge never reached GitHub");
            }),
          ]);
          if (change === "hold") {
            shows(g, DRAFT);
            comments(g, 1);
            doneOf(await blockAs(g.press(g.home), "approvals: 9"));
          } else {
            doneOf(
              await call(owner, "pr.leave", {
                ...ONE,
                why: "the person will finish it by hand",
              }),
            );
          }
          if (queue)
            answer(
              g.world.http,
              graphqlOk({
                enqueuePullRequest: { mergeQueueEntry: { position: 1 } },
              }),
            );
          else g.world.http.respond("PUT", MERGE, ok({ merged: true }));
          const start = writesSent(g).length;
          resume.resolve();
          await merging;
          expect([heard.map(kindOf), writesSent(g).slice(start)]).toEqual([
            ["denied"],
            [],
          ]);
        },
      );
    }
  }
});

test("a hold committed during the ready read stops the ready: the pull request stays a draft", async () => {
  const arrived = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const guarded = {
    ...pr,
    tools: {
      ...pr.tools,
      ready: {
        ...pr.tools.ready!,
        call: async (
          tend: Tend,
          input: Parameters<typeof pr.tools.ready.call>[1],
        ) => {
          const http: typeof tend.world.http = {
            ...tend.world.http,
            send: async (request, signal) => {
              const response = await tend.world.http.send(request, signal);
              if (request.url === GRAPHQL) {
                arrived.resolve();
                await resume.promise;
              }
              return response;
            },
          };
          return pr.tools.ready.call(
            { ...tend, world: { ...tend.world, http } },
            input,
          );
        },
      },
    },
  } as typeof pr;
  const g = garden({ toolkits: [github, guarded], roles: [role("fixer")] });
  onGitHub(g.world, "t0ken");
  const owner = g.wear("fixer");
  doneOf(await call(owner, "pr.take", ONE));
  shows(g, DRAFT);
  const readying = call(g.press(g.home), "pr.ready", ONE);
  await Promise.race([
    arrived.promise,
    readying.then(() => {
      throw new Error("ready never reached GitHub");
    }),
  ]);
  shows(g, DRAFT);
  comments(g, 1);
  doneOf(await blockAs(g.press(g.home), "approvals: 9"));
  mutates(g, 1);
  const start = writesSent(g).length;
  resume.resolve();
  const result = await readying;
  expect([result.kind, writesSent(g).slice(start)]).toEqual(["refused", []]);
});
