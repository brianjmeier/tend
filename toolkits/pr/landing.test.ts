import { describe, expect, test } from "bun:test";
import {
  actsFor,
  defineRole,
  defineToolkit,
  doneAll,
  refused,
  stampOf,
  type Answer,
  type GatedCall,
  type Json,
  type Tend,
  type TendyId,
  type Toolkit,
} from "tend";
import {
  answersOf,
  GARDENER,
  RegionId,
} from "../../packages/protocol/src/index";
import { garden, type Garden } from "tend/testing";

import {
  answer,
  detailOf,
  handFacts,
  head,
  kindOf,
  ok,
  pull,
  signedIn,
  startOf,
  status,
  TEND,
  why,
  type Pull,
} from "../github/fixtures";
import {
  allSent,
  doneOf,
  graphqlOk,
  keeping,
  lostAnswer,
  ONE,
  writesSent,
} from "./fixtures";
import pr from "./index";
import { DONE, holdKey, LIFTED_ELSEWHERE } from "./holds";
import { WAIT_LASTS_MS } from "./owes";
import {
  headMovedWords,
  notAskedWords,
  notTendedWords,
  namesTicket,
  notWorkWords,
  ownReviewWords,
  ownTicketWords,
} from "./landing";
import github from "../github/index";

const GRAPHQL = "https://api.github.com/graphql";
const REST = "https://api.github.com/repos/o/r";
const COMMENTS = `${REST}/issues/1/comments`;
const MERGE = `${REST}/pulls/1/merge`;
const NODE = "PR_kettle_1";
const LINK = "https://github.com/o/r/pull/1#issuecomment-9";
const NUDGE = "@review-bot please resolve the threads you opened";

const CALLS = Object.keys(pr.tools).map((name) => `pr.${name}`);

const role = (id: string) =>
  defineRole({
    id,
    tools: CALLS,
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
    input: { ...ONE, from: { kind: "github" } },
  };
  const linear: Linear = { answer: NONE_CLOSED };
  const g = garden({
    toolkits: [github, keeping, lander(heard), tickets(linear), ...supervising],
    roles: [role("fixer"), role("reviewer"), ...heads],
  });
  signedIn(g.world.processes, "t0ken");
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

const readsOf = (g: Garden): number =>
  allSent(g).filter(
    (sent) =>
      sent.method === "GET" ||
      (sent.url === GRAPHQL &&
        queryOf(sent.body).trimStart().startsWith("query")),
  ).length;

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
  call(tend, "pr.keepBlocks", { ...ONE, from: { kind: "github" } });

const blockAs = (tend: Tend, by: string): Promise<Answer> =>
  call(tend, "pr.block", { ...ONE, by });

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

  test("a block posts one comment saying what changed and what blocks the pull request now", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    const done = doneOf(await blockAs(fixer, "preview"));
    expect(did(g)).toEqual(["comment"]);
    expect(said(g)).toEqual([
      `🌱 Tendy here. ${capital(nameOf(fixer))} changed what blocks this pull request: added a preview round at this head. It waits for a preview round at this head.`,
    ]);
    expect(done.blockedBy).toEqual(["preview"]);
  });

  test("while it is blocked a keep turns auto-merge off and puts the pull request back to draft, approved or not, and posts one comment naming the block, its setter and what ends it; a second keep posts nothing (581a0e2bda)", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(fixer, "preview");
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 1);
    const done = doneOf(await keepAs(fixer));
    shows(g, DRAFT);
    await keepAs(fixer);
    expect(did(g)).toEqual(["comment", "autoMergeOff", "draft", "comment"]);
    expect(done.wrote).toEqual(["auto-merge off", "draft"]);
    expect(said(g)[1]).toContain(
      `- a preview round at this head, set by ${nameOf(fixer)} at 2026-`,
    );
    expect(said(g)[1]).toContain(
      "It goes back to ready once a preview round passes at its head and is recorded with pr.proved.",
    );
  });

  test("a queued pull request that is blocked is taken out of the merge queue before it goes to draft, so the queue cannot land it", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(fixer, "preview");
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

  test("a comment GitHub refuses leaves the draft standing, and the keep is refused naming what failed and what went through", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(fixer, "preview");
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
      "not kept whole: the comment saying why: GitHub answered HTTP 422; draft went through; a look tries again while automations are on in the looker's garden and Safety lets the call through; otherwise call pr.keepBlocks once the trouble clears",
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
          from: { kind: "github" },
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
      '"soon" is not a block: write one of #<pr> like #41, a ticket like GAR-12, check: <check>, preview, testRecord, approvals: <n>, review: <login>, or <doer>: <what> where the doer is person or a Tendy\'s name',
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
  const unblockedAs = async (
    g: Garden,
    tend: Tend,
    by: string,
  ): Promise<Answer> => {
    shows(g, DRAFT);
    comments(g, 1);
    return unblockAs(tend, by);
  };

  test("any block but an action or a check is removed by the person or whoever set it, never another Tendy", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await blockedAs(g, fixer, "preview");
    const theirs = await unblockAs(g.wear("reviewer"), "preview");
    expect([kindOf(theirs), why(theirs)]).toEqual([
      "denied",
      `only the person, whoever set it or the Tendy that started its setter removes "preview"; ${nameOf(fixer)} set it: keep it, or ask the person`,
    ]);
    expect(doneOf(await unblockedAs(g, fixer, "preview")).blocks).toEqual([]);
    expect(said(g).at(-1)).toBe(
      `🌱 Tendy here. ${capital(nameOf(fixer))} changed what blocks this pull request: removed a preview round at this head. Nothing blocks it now.`,
    );
  });

  test("an action is marked done by its doer or the person, never by the Tendy that set it", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    const reviewer = g.wear("reviewer");
    await blockedAs(g, fixer, `${nameOf(reviewer)}: rebase it`);
    await blockedAs(g, fixer, "person: decide the naming");
    const bySetter = await unblockAs(fixer, `${nameOf(reviewer)}: rebase it`);
    const forPerson = await unblockAs(reviewer, "person: decide the naming");
    expect([why(bySetter), why(forPerson)]).toEqual([
      `only ${nameOf(reviewer)} or the person marks "${nameOf(reviewer)}: rebase it" done`,
      'only the person marks "the person: decide the naming" done',
    ]);
    expect(
      doneOf(await unblockedAs(g, reviewer, `${nameOf(reviewer)}: rebase it`))
        .blocks,
    ).toEqual([
      expect.objectContaining({ by: "the person: decide the naming" }),
    ]);
    expect(
      doneOf(await unblockedAs(g, g.press(g.home), "person: decide the naming"))
        .blocks,
    ).toEqual([]);
  });

  test("a check is removed by the person only, even when a supervisor allows a Tendy's removal", async () => {
    const { g } = plantedWith([onWords], []);
    const fixer = g.wear("fixer");
    await blockedAs(g, fixer, "check: deploy");
    const own = await unblockAs(fixer, "check: deploy");
    expect([kindOf(own), why(own)]).toEqual([
      "denied",
      '"check: deploy" lifts by itself when its check passes at the head; removing it by hand is the person\'s',
    ]);
    expect(
      doneOf(await unblockedAs(g, g.press(g.home), "check: deploy")).blocks,
    ).toEqual([]);
  });

  test("the Tendy that started a block's setter removes it, and the comment says it removed it for the setter; a sibling cannot", async () => {
    const { g } = planted();
    const starter = g.wear("fixer");
    const sibling = g.wear("fixer");
    const child = g.wear("reviewer");
    const entry = g.roster
      .roster()
      .entries.find(
        (one) =>
          child.caller.who.kind === "tendy" &&
          one.id === child.caller.who.tendy,
      )!;
    if (starter.caller.who.kind !== "tendy")
      throw new Error("the starter is a Tendy");
    g.roster.put({ ...entry, parent: starter.caller.who.tendy });
    await blockedAs(g, child, "preview");
    expect(kindOf(await unblockAs(sibling, "preview"))).toBe("denied");
    expect(doneOf(await unblockedAs(g, starter, "preview")).blocks).toEqual([]);
    expect(said(g).at(-1)).toBe(
      `🌱 Tendy here. ${capital(nameOf(starter))} changed what blocks this pull request: removed a preview round at this head for ${nameOf(child)}. Nothing blocks it now.`,
    );
  });

  test("removing what does not block it is refused naming what does", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    const none = await unblockAs(fixer, "#4");
    await blockedAs(g, fixer, "preview");
    const other = await unblockAs(fixer, "#4");
    expect([why(none), why(other)]).toEqual([
      "nothing blocks #1",
      "#1 does not wait for #4; it waits for preview",
    ]);
  });

  test("a proof is recorded only with a link into that pull request, and only for a block it has", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    const elsewhere = await call(fixer, "pr.proved", {
      ...ONE,
      block: "preview",
      link: "https://github.com/o/r/pull/2#issuecomment-9",
    });
    expect([kindOf(elsewhere), why(elsewhere)]).toEqual([
      "invalid",
      "the link must point into #1, like https://github.com/o/r/pull/1#issuecomment-123: the comment that records it",
    ]);
    expect(g.world.http.sent()).toEqual([]);
    shows(g);
    const none = await call(fixer, "pr.proved", {
      ...ONE,
      block: "preview",
      link: LINK,
    });
    expect([kindOf(none), why(none)]).toEqual([
      "invalid",
      "o/r#1 does not wait for preview: add it with pr.block first",
    ]);
  });
});

describe("pr.waitFor: a pull request waits for work that ends by itself", () => {
  const waitAs = (tend: Tend, on: string): Promise<Answer> =>
    call(tend, "pr.waitFor", { ...ONE, on });

  test("it waits only for a ticket or a pull request; a hold on the person or a check is refused toward an ask, and nothing is sent", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    const person = await waitAs(fixer, "person: try the new page");
    const check = await waitAs(fixer, "check: e2e");
    expect([
      [kindOf(person), why(person)],
      [kindOf(check), why(check)],
    ]).toEqual([
      ["invalid", notWorkWords("person: try the new page")],
      ["invalid", notWorkWords("check: e2e")],
    ]);
    expect(g.world.http.sent()).toEqual([]);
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
    const before = g.promised(tender);
    await waitAs(fixer, "GAR-12");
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
      [["GAR-12 to land before o/r#1", WAIT_LASTS_MS]],
      [],
    ] as never);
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
    const merged = await call(fixer, "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
      adr: false,
      expectedTender: null,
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

  test("while it waits only for a person's review, a draft may be marked ready and still does not turn auto-merge on; pr.draft refuses that wait, since a draft keeps the review away", async () => {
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
    const readied = doneOf(await call(fixer, "pr.ready", ONE));
    shows(g, asked("kim"));
    const on = await call(person, "pr.autoMerge", { ...ONE, on: true });
    const drafted = await call(person, "pr.draft", {
      ...ONE,
      blockedBy: "review: kim",
    });
    expect([
      readied,
      why(on),
      kindOf(drafted),
      did(g).filter((one) => one !== "comment"),
    ]).toEqual([
      { ready: 1, sent: true },
      "#1 waits for review: kim: it does not merge, close or turn auto-merge on, for anyone, the person included, until each wait ends. pr.view says what ends each; pr.unblock removes one",
      "invalid",
      ["ready"],
    ]);
  });

  test("while it waits for a person's review, pr.draft refuses a wait on another pull request too, since beside that review it keeps no draft and the next keep would ready it again (PULL-5)", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, asked("kim"), DRAFT);
    shows(g, asked("kim"), DRAFT);
    comments(g, 1);
    doneOf(await waitAs(fixer, "review: kim"));
    shows(g, asked("kim"), DRAFT);
    mutates(g, 1);
    doneOf(await call(fixer, "pr.ready", ONE));
    const drafted = await call(g.press(g.home), "pr.draft", {
      ...ONE,
      blockedBy: "#4",
    });
    expect([
      kindOf(drafted),
      why(drafted).startsWith("reviewers pass over a draft"),
      did(g).filter((one) => one !== "comment"),
    ]).toEqual(["invalid", true, ["ready"]]);
  });

  test("an answer lists only what still blocks it, so a wait met already never says it keeps a draft beside the review it waits for", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(fixer, "preview");
    shows(g, DRAFT);
    shows(g, DRAFT);
    doneOf(
      await call(fixer, "pr.proved", { ...ONE, block: "preview", link: LINK }),
    );
    shows(g, asked("kim"), DRAFT);
    shows(g, asked("kim"), DRAFT);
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
    const readied = await call(fixer, "pr.ready", ONE);
    expect([kindOf(readied), did(g)]).toEqual(["denied", ["comment"]]);
    expect(why(readied)).toContain("auto-merge is still on");
  });

  test("a review that asks for changes ends the wait and leaves auto-merge off until the change request is answered; a comment ends nothing", async () => {
    const turnedOn = async (state: string): Promise<readonly string[]> => {
      const { g } = planted();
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
    shows(g, changes, DRAFT, AUTO);
    const refused = await call(fixer, "pr.ready", ONE);
    shows(g, changes, DRAFT, AUTO);
    mutates(g, 1);
    const pressed = await call(g.press(g.home), "pr.ready", ONE);
    expect([kindOf(refused), doneOf(pressed)]).toEqual([
      "denied",
      { ready: 1, sent: true },
    ]);
    expect(why(refused)).toContain("over the change request that stands");
  });

  test("a draft that is still in the merge queue is not marked ready while it waits for a review or a change request stands, and the refusal names the queue", async () => {
    const queued: Pull = { mergeQueueEntry: { position: 1 } };
    const refusedWith = async (waits: boolean, more: Pull): Promise<string> => {
      const { g } = planted();
      const fixer = g.wear("fixer");
      await call(fixer, "pr.take", ONE);
      if (waits) {
        shows(g, asked("kim"), DRAFT);
        shows(g, asked("kim"), DRAFT);
        comments(g, 1);
        doneOf(await waitAs(fixer, "review: kim"));
      }
      shows(g, more, DRAFT, queued);
      mutates(g, 1);
      const answered = await call(fixer, "pr.ready", ONE);
      expect(did(g).filter((one) => one === "ready")).toEqual([]);
      return why(answered);
    };
    expect([
      await refusedWith(true, asked("kim")),
      await refusedWith(
        false,
        byKim("CHANGES_REQUESTED", "2026-01-05T09:10:00Z"),
      ),
    ]).toEqual([
      "#1 stays a draft: it is still in the merge queue, so GitHub could merge it before the review it waits for: it is marked ready once that is over or the review is in",
      "#1 stays a draft: it is still in the merge queue, so GitHub could merge it over the change request that stands: answer that first, or the person marks it ready",
    ]);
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
    const fixer = g.wear("fixer");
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
  test("a blocked pull request that left draft with auto-merge on is put back and refused a merge or a ready press, the person's too; once its check passes it lifts, its setter is told, and the draft Tend made is readied with auto-merge back on", async () => {
    const { g } = planted();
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
    const merged = await call(fixer, "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
      adr: false,
      expectedTender: null,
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
    await blockAs(tend, "preview");
    shows(g, DRAFT);
    shows(g, DRAFT);
    expect(
      doneOf(
        await call(tend, "pr.proved", { ...ONE, block: "preview", link: LINK }),
      ).blockedBy,
    ).toEqual([]);
  };

  test("a merge press judges at-head blocks at the head GitHub shows at the press: a preview proved at the old head blocks again after a push no keep has judged, the person's press too", async () => {
    const { g } = planted();
    await metAtFirstHead(g, g.wear("fixer"));
    const person = g.press(g.home);
    shows(g, pushed);
    const merged = await call(person, "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 2),
      adr: false,
      expectedTender: null,
    });
    shows(g, pushed, DRAFT);
    const readied = await call(person, "pr.ready", ONE);
    expect([kindOf(merged), why(merged)]).toEqual([
      "denied",
      blockedWords("preview"),
    ]);
    expect(kindOf(readied)).toBe("denied");
    expect(did(g)).toEqual(["comment"]);
  });

  test("at the head the keep judged, nothing blocking it, its tender's merge goes through at that head", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    await metAtFirstHead(g, fixer);
    shows(g);
    g.world.http.respond("PUT", MERGE, ok({ merged: true, sha: head(1, 1) }));
    expect(
      doneOf(
        await call(fixer, "pr.merge", {
          ...ONE,
          how: "squash",
          head: head(1, 1),
          adr: false,
          expectedTender: null,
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
      adr: false,
      expectedTender: null,
    });
    expect([
      kindOf(merged),
      why(merged).includes(
        "GitHub cut its list of reviews, dismissals or review requests short",
      ),
      allSent(g).some((sent) => sent.method === "PUT"),
    ]).toEqual(["denied", true, false]);
  });

  const tendedAndMet = async (): Promise<{
    readonly g: Garden;
    readonly fixer: Tend;
  }> => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    await metAtFirstHead(g, fixer);
    return { g, fixer };
  };

  const QUEUED: Pull = { isMergeQueueEnabled: true };

  test("a merge names the head it merges: once GitHub shows another, it is refused naming both heads, and neither a merge nor the queue is sent", async () => {
    const { g, fixer } = await tendedAndMet();
    shows(g, { headRefOid: head(1, 2) });
    const direct = await call(fixer, "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
      adr: false,
      expectedTender: null,
    });
    shows(g, QUEUED, { headRefOid: head(1, 2) });
    const queued = await call(fixer, "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
      adr: false,
      expectedTender: null,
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
          adr: false,
          expectedTender: null,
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
    const { g, fixer } = await tendedAndMet();
    shows(g, QUEUED, { mergeQueueEntry: { position: 2 } });
    const before = allSent(g).length;
    expect(
      doneOf(
        await call(fixer, "pr.merge", {
          ...ONE,
          how: "squash",
          head: head(1, 1),
          adr: false,
          expectedTender: null,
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
    const { g, fixer } = await tendedAndMet();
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
        await call(fixer, "pr.merge", {
          ...ONE,
          how: "squash",
          head: head(1, 1),
          adr: false,
          expectedTender: null,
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
          adr: false,
          expectedTender: null,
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
    expect(
      doneOf(await call(person, "pr.draft", { ...ONE, blockedBy: " " })),
    ).toEqual({ draft: 1, sent: true, dequeued: true });
    expect(doneOf(await keepAs(person)).judgedFrom).toBe(
      "nothing: nothing blocks it",
    );
    expect(did(g)).toEqual(["dequeue", "draft"]);
  });

  test("the Draft press with a reason drafts first, then blocks it by an action for the presser: no one merges or readies it, the person included, until the person marks it done, and then Tend readies the draft it made", async () => {
    const { g } = planted();
    const person = g.press(g.home);
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, AUTO);
    mutates(g, 1);
    shows(g, AUTO, DRAFT);
    mutates(g, 1);
    comments(g, 1);
    expect(
      doneOf(
        await call(person, "pr.draft", {
          ...ONE,
          blockedBy: "waiting on legal",
        }),
      ),
    ).toMatchObject({
      draft: 1,
      sent: true,
      dequeued: false,
      wrote: ["auto-merge off"],
      blockedBy: ["the person: waiting on legal"],
    });
    shows(g);
    const byTender = await call(fixer, "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
      adr: false,
      expectedTender: null,
    });
    shows(g);
    const byPerson = await call(person, "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
      adr: false,
      expectedTender: null,
    });
    shows(g, DRAFT);
    const readied = await call(fixer, "pr.ready", ONE);
    expect([why(byTender), why(byPerson), why(readied)]).toEqual([
      blockedWords("the person: waiting on legal"),
      blockedWords("the person: waiting on legal"),
      blockedWords("the person: waiting on legal"),
    ]);
    shows(g, DRAFT);
    mutates(g, 2);
    comments(g, 1);
    expect(
      doneOf(await unblockAs(person, "person: waiting on legal")),
    ).toMatchObject({ blocks: [], wrote: ["ready", "auto-merge on"] });
    expect(did(g)).toEqual([
      "draft",
      "autoMergeOff",
      "comment",
      "ready",
      "autoMergeOn",
      "comment",
    ]);
  });

  test("the Draft press with a pull request in blockedBy blocks it by that pull request", async () => {
    const { g } = planted();
    shows(g, DRAFT);
    shows(g, DRAFT);
    mergedState(g, 4, false);
    mergedState(g, 4, false);
    comments(g, 1);
    expect(
      doneOf(
        await call(g.press(g.home), "pr.draft", { ...ONE, blockedBy: "#4" }),
      ).blockedBy,
    ).toEqual(["#4"]);
  });

  test("the Draft press whose reason is refused still drafts and dequeues, and answers drafted with the refusal: a doer nobody is never falls back to the presser, and nothing is blocked", async () => {
    const { g, linear } = planted();
    const person = g.press(g.home);
    shows(g, QUEUED, { mergeQueueEntry: { position: 1 } });
    mutates(g, 2);
    const nobody = doneOf(
      await call(person, "pr.draft", { ...ONE, blockedBy: "Sage: water it" }),
    );
    linear.answer = refused("unreachable", "Linear did not answer");
    shows(g, DRAFT);
    const unread = doneOf(
      await call(person, "pr.draft", { ...ONE, blockedBy: "GAR-12" }),
    );
    expect([
      nobody,
      unread,
      did(g),
      (await g.keys("pr")).filter((key) => key.startsWith("pr:")),
    ]).toEqual([
      {
        draft: 1,
        sent: true,
        dequeued: true,
        notBlocked:
          '"Sage" names no doer: a doer is person or the name of a Tendy on the roster',
      },
      {
        draft: 1,
        sent: false,
        dequeued: false,
        notBlocked:
          "Tend cannot tell whether GAR-12 is open, so nothing waits for it: tickets.closed was refused: Linear did not answer",
      },
      ["dequeue", "draft"],
      [],
    ]);
  });

  test("the Draft press whose reason is met already still drafts it, says so, and no keep readies it", async () => {
    const { g } = planted();
    const person = g.press(g.home);
    shows(g);
    mutates(g, 1);
    shows(g, DRAFT);
    mergedState(g, 4, true);
    mergedState(g, 4, true);
    comments(g, 1);
    const pressed = doneOf(
      await call(person, "pr.draft", { ...ONE, blockedBy: "#4" }),
    );
    shows(g, DRAFT);
    await keepAs(person);
    expect([pressed.alreadyMet, pressed.blockedBy, did(g)]).toEqual([
      "#4 is met already, so it stays a draft only until someone marks it ready",
      [],
      ["draft", "comment"],
    ]);
  });

  test("the Auto merge press is the person's: anyone else is refused, and it does not turn on for a draft or one that is blocked", async () => {
    const { g } = planted();
    const person = g.press(g.home);
    const theirs = await call(g.wear("fixer"), "pr.autoMerge", {
      ...ONE,
      on: false,
    });
    expect([kindOf(theirs), why(theirs)]).toEqual([
      "denied",
      "only the person turns #1's auto-merge on or off",
    ]);
    shows(g, DRAFT);
    expect(why(await call(person, "pr.autoMerge", { ...ONE, on: true }))).toBe(
      "#1 is a draft: mark it ready first",
    );
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(person, "preview");
    shows(g);
    expect(why(await call(person, "pr.autoMerge", { ...ONE, on: true }))).toBe(
      blockedWords("preview"),
    );
    expect(did(g)).toEqual(["comment"]);
  });

  test("the person's Auto merge off is not turned on again by a keep: Tend only restores what it turned off", async () => {
    const { g } = planted();
    const person = g.press(g.home);
    const fixer = g.wear("fixer");
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    await blockAs(fixer, "approvals: 2");
    shows(g, DRAFT);
    expect(
      doneOf(await call(person, "pr.autoMerge", { ...ONE, on: false })),
    ).toEqual({ autoMerge: false, sent: false });
    shows(g, DRAFT, approvedAt(head(1, 1), "ana", "kim"));
    mutates(g, 1);
    comments(g, 1);
    expect(doneOf(await keepAs(fixer)).wrote).toEqual(["ready"]);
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
    await blockAs(person, "testRecord");
    shows(g, DRAFT);
    expect(
      doneOf(await call(person, "pr.view", { ...ONE, reading: "whole" }))
        .blocked,
    ).toEqual([
      {
        by: "testRecord",
        setBy: "the person",
        reasons: ["the person set it"],
        at: "2026-01-05T09:00:00.000Z",
        ends: "a test record is posted at its head and recorded with pr.proved",
        byThePerson: false,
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

describe("facts Tend's own code passes", () => {
  const factsJson = (changes: Parameters<typeof handFacts>[0]): string =>
    JSON.stringify(
      handFacts({
        id: NODE,
        number: 1,
        url: "https://github.com/o/r/pull/1",
        ...changes,
      }),
    );

  test("a keep given the pull request's facts and its repository's open pull requests reads no pull request again, a block naming an open one included", async () => {
    const { g, heard } = planted();
    shows(g, DRAFT);
    mergedState(g, 2, false);
    comments(g, 1);
    await blockAs(g.press(g.home), "#2");
    const before = readsOf(g);
    heard.input = {
      ...ONE,
      from: { kind: "given", facts: factsJson({ autoMerge: true }), open: [2] },
    };
    mutates(g, 2);
    comments(g, 1);
    await g.advance(60_000);
    const done = doneOf(
      heard.answers[0] ??
        ({
          kind: "refused",
          refusal: { kind: { kind: "gone" }, why: "no keep ran" },
        } as never),
    );
    expect([done.judgedFrom, done.wrote, readsOf(g) - before]).toEqual([
      "the facts given",
      ["auto-merge off", "draft"],
      0,
    ]);
  });

  test("a Tendy's keep is judged from GitHub's own read, never from the facts it passes", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(fixer, "preview");
    shows(g);
    mutates(g, 1);
    comments(g, 1);
    const done = doneOf(
      await call(fixer, "pr.keepBlocks", {
        ...ONE,
        from: { kind: "given", facts: factsJson({ draft: true }), open: [] },
      }),
    );
    expect([done.judgedFrom, done.wrote]).toEqual([
      "GitHub, read now",
      ["draft"],
    ]);
  });

  test("facts that are not this pull request's facts are refused", async () => {
    const { g, heard } = planted();
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(g.press(g.home), "preview");
    heard.input = {
      ...ONE,
      from: { kind: "given", facts: JSON.stringify({ number: 1 }), open: [] },
    };
    await g.advance(60_000);
    expect(kindOf(heard.answers[0] as Answer)).toBe("invalid");
  });
});

describe("who merges a pull request (AFTER-126)", () => {
  test("a Tendy that does not tend it is refused its merge in words naming its tender and how to ask, and GitHub is not called", async () => {
    const { g } = planted();
    const holder = g.wear("fixer");
    const other = g.wear("fixer");
    await call(holder, "pr.take", ONE);
    const merged = await call(other, "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
      adr: false,
      expectedTender: null,
    });
    expect([kindOf(merged), why(merged), g.world.http.sent()]).toEqual([
      "denied",
      `${nameOf(holder)} tends o/r#1, and only its tender or the person's own press merges it: write to ${nameOf(holder)} with messages.mail`,
      [],
    ] as never);
  });

  test("with Safety on, a supervisor allowing a Tendy's merge does not make it the tender: it is refused naming pr.take, and GitHub is not called", async () => {
    const { g } = plantedWith([onWords], []);
    const merged = await call(g.wear("fixer"), "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
      adr: false,
      expectedTender: null,
    });
    expect([kindOf(merged), why(merged), g.world.http.sent()]).toEqual([
      "denied",
      "nobody tends o/r#1, and only its tender or the person's own press merges it: take it first with pr.take",
      [],
    ] as never);
  });
});

describe("a listener of the Tendy that started a pull request's tender merges it", () => {
  const merger = (heard: Answer[]) =>
    defineToolkit({
      id: "merger",
      name: "Merger",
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
          id: "merge",
          every: 60_000,
          when: async () => (heard.length === 0 ? "once" : null),
          then: async (tend: Tend) => {
            heard.push(
              await tend.call("pr.merge", {
                ...ONE,
                how: "squash",
                head: head(1, 1),
                adr: false,
                expectedTender: null,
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

  test("the listener merges at the head, while the same Tendy calling on its own is refused, as is a Tendy that neither tends it nor started its tender", async () => {
    const heard: Answer[] = [];
    const lead = defineRole({
      id: "lead",
      tools: CALLS,
      listens: [],
      skills: [],
      settings: [],
      secrets: [],
      board: "board.garden",
      helpers: [],
      carries: ["merger"],
      worksIn: { kind: "folder" },
      programTools: "all",
      palette: "role-1",
      offeredFirst: false,
    });
    const g = garden({
      toolkits: [github, keeping, merger(heard)],
      roles: [role("fixer"), lead],
    });
    signedIn(g.world.processes, "t0ken");
    const starter = g.wear("lead");
    const started = await starter.start({
      role: "fixer",
      parent: actsFor(starter.caller),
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
    const fixer = g.tendOf(
      (started.kind === "done" ? started.done.started : "") as TendyId,
    );
    await call(fixer, "pr.take", ONE);
    const own = await call(starter, "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
      adr: false,
      expectedTender: null,
    });
    const other = await call(g.wear("fixer"), "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
      adr: false,
      expectedTender: null,
    });
    shows(g);
    g.world.http.respond("PUT", MERGE, ok({ merged: true, sha: head(1, 1) }));
    await g.advance(60_000);
    await g.acted();
    expect([
      kindOf(own),
      kindOf(other),
      heard.map((one) => one.kind),
      allSent(g)
        .filter((sent) => sent.method === "PUT")
        .map((sent) => sent.body),
    ]).toEqual([
      "denied",
      "denied",
      ["done"],
      [{ merge_method: "squash", sha: head(1, 1) }],
    ] as never);
  });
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

  test("its tender closes it; then its record is forgotten and nobody tends it, its claim gone too", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    await call(fixer, "pr.claim", { ...ONE, minutes: 30 });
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
      adr: false,
      expectedTender: null,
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
  ): readonly (readonly [string, string])[] =>
    ["merges", "closes"].map((act) => [
      "denied",
      holder === null
        ? `nobody tends o/r#1, and only its tender or the person's own press ${act} it: take it first with pr.take`
        : `${holder} tends o/r#1, and only its tender or the person's own press ${act} it: write to ${holder} with messages.mail`,
    ]);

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

describe("only a tending pr recorded decides a merge or a close, never a pull-request link in a Tendy's result (AFTER-126)", () => {
  const LINKED = "https://github.com/o/r/pull/1";
  const NOBODY = (act: string): readonly [string, string] => [
    "denied",
    `nobody tends o/r#1, and only its tender or the person's own press ${act} it: take it first with pr.take`,
  ];
  const acts = async (
    tend: Tend,
  ): Promise<readonly (readonly [string, string])[]> => {
    const merged = await call(tend, "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
      adr: false,
      expectedTender: null,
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
      [NOBODY("merges"), NOBODY("closes")],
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
      [NOBODY("merges"), NOBODY("closes")],
      sent,
    ] as never);
  });
});

describe("pr.unblock takes any block as pr.view shows it (fix round)", () => {
  const idOf = (tend: Tend): TendyId => {
    if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
    return tend.caller.who.tendy;
  };
  const viewed = async (g: Garden, tend: Tend): Promise<readonly string[]> => {
    shows(g, DRAFT);
    return (
      doneOf(await call(tend, "pr.view", { ...ONE, reading: "whole" }))
        .blocked as readonly { readonly by: string }[]
    ).map((one) => one.by);
  };
  const unblocked = async (
    g: Garden,
    tend: Tend,
    by: string,
  ): Promise<Answer> => {
    shows(g, DRAFT);
    comments(g, 1);
    return unblockAs(tend, by);
  };

  test("an action for a Tendy that has ended is removed by the person with the words pr.view gives, or by the Tendy that started it, never by its setter", async () => {
    const { g } = planted();
    const setter = g.wear("fixer");
    const starter = g.wear("fixer");
    const doer = g.wear("reviewer");
    const entry = g.roster
      .roster()
      .entries.find((one) => one.id === idOf(doer))!;
    g.roster.put({ ...entry, parent: idOf(starter) });
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(setter, `${nameOf(doer)}: rebase it`);
    await g.leave(idOf(doer), { kind: "tendy", tendy: g.home });
    const [shown] = await viewed(g, setter);
    const bySetter = await unblockAs(setter, shown!);
    expect([shown, why(bySetter)]).toEqual([
      `a Tendy that has ended (${idOf(doer)}): rebase it`,
      `"a Tendy that has ended (${idOf(doer)}): rebase it" is for a Tendy that has ended, so only the person or ${nameOf(starter)}, which started it, marks it done`,
    ]);
    expect(doneOf(await unblocked(g, starter, shown!)).blocks).toEqual([]);
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(setter, `${nameOf(starter)}: rebase it`);
    const startersOwn = await viewed(g, setter);
    expect(
      doneOf(await unblocked(g, g.press(g.home), startersOwn[0]!)).blocks,
    ).toEqual([]);
  });

  test("the Draft press hold an older build kept reads as the person's action, and the person removes it with the words pr.view gives", async () => {
    const { g } = planted();
    const person = g.press(g.home);
    const old = {
      claim: null,
      progress: [],
      rules: null,
      gates: [],
      held: 9,
      nudged: null,
      nudgeRefused: null,
      verdicts: [],
      waits: [],
      holding: null,
    };
    doneOf(
      await call(person, "pr.plant", {
        key: "pr:o/r#1",
        value: JSON.stringify(old),
      }),
    );
    const [shown] = await viewed(g, person);
    expect(shown).toBe("the person: release the Draft press hold");
    expect(doneOf(await unblocked(g, person, shown!)).blocks).toEqual([]);
  });

  test("a hold a Tendy sets on the person is a card in their garden, whose Done lifts it; the pull request's panel keeps its press for a hold with no card", async () => {
    const { g } = planted();
    g.choose("repository", "git@github.com:o/r.git");
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    shows(g, DRAFT);
    doneOf(await blockAs(fixer, "person: try the new page"));
    const card = g.record().asks.at(-1)!;
    expect(answersOf(card.wants)?.holdsUp).toBe(
      "“PR 1” (o/r#1), which waits for you: try the new page",
    );
    shows(g, DRAFT);
    const panel = await g.wordDetail(g.home, "#1");
    shows(g, DRAFT);
    comments(g, 1);
    const answered = await g.answer(card.id, DONE);
    const again = await unblockAs(g.press(g.home), "person: try the new page");
    expect([
      card.key,
      panel?.actions.some((one) => one.call.tool === "pr.unblock"),
      answered.kind,
      kindOf(again),
    ]).toEqual([
      holdKey(ONE, {
        kind: "action",
        doer: "person",
        what: "try the new page",
        startedBy: null,
      }),
      true,
      "done",
      "invalid",
    ]);
  });

  test("a Tendy's hold on the person that gives work by its number alone is refused, as it is the question on their card", async () => {
    const { g } = planted();
    const refused = await blockAs(g.wear("fixer"), "person: merge #41 first");
    expect([kindOf(refused), g.record().asks]).toEqual(["invalid", []]);
  });

  test("a hold set twice raises one card, and its setter lifting it once the person says so closes it, so the person is never asked about a hold that is gone", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    shows(g, DRAFT);
    comments(g, 1);
    doneOf(await blockAs(fixer, "person: try the new page"));
    shows(g, DRAFT);
    comments(g, 1);
    doneOf(await blockAs(fixer, "person: try the new page"));
    const cards = g.record().asks.map((one) => one.id);
    shows(g, DRAFT);
    comments(g, 1);
    doneOf(await unblockAs(fixer, "person: try the new page"));
    expect(cards.length).toBe(1);
    expect(g.record().closes.map((one) => [one.ask, one.why])).toEqual([
      [cards[0]!, LIFTED_ELSEWHERE],
    ]);
  });

  test("a hold the person set too stays theirs when the Tendy that also set it lifts its own, and keeps its card", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    for (const by of [fixer, g.press(g.home)]) {
      shows(g, DRAFT);
      comments(g, 1);
      doneOf(await blockAs(by, "person: try the new page"));
    }
    const lifting = doneOf(
      await unblocked(g, fixer, "person: try the new page"),
    );
    const again = await unblockAs(fixer, "person: try the new page");
    expect([
      lifting.stillWaits,
      why(again),
      g.record().closes,
      doneOf(await unblocked(g, g.press(g.home), "person: try the new page"))
        .blocks,
    ]).toEqual([
      "o/r#1 still waits for the person: try the new page: the person set it",
      'only the person marks "the person: try the new page" done',
      [],
      [],
    ]);
  });

  test("a hold on the person set before holds had a card is still theirs to press on the pull request's panel, and its setter's to lift", async () => {
    const before = async () => {
      const { g } = planted();
      g.choose("repository", "git@github.com:o/r.git");
      const fixer = g.wear("fixer");
      const what = {
        kind: "action",
        doer: "person",
        what: "try the new page",
        startedBy: null,
      };
      doneOf(
        await call(g.press(g.home), "pr.plant", {
          key: "pr:o/r#1",
          value: JSON.stringify({
            claim: null,
            progress: [],
            nudged: null,
            verdicts: [],
            waits: [],
            holding: null,
            blocked: {
              blocks: [{ block: what, by: `tendy:${idOf(fixer)}`, at: 1 }],
              proofs: [],
              unmet: [what],
              judgedAt: null,
              drafted: false,
              requeue: false,
              merged: [],
              noted: null,
            },
          }),
        }),
      );
      return { g, fixer };
    };
    const persons = await before();
    shows(persons.g, DRAFT);
    const panel = await persons.g.wordDetail(persons.g.home, "#1");
    const press = panel?.actions.find((one) => one.call.tool === "pr.unblock");
    const setters = await before();
    expect([
      press?.label,
      doneOf(
        await unblocked(
          persons.g,
          persons.g.press(persons.g.home),
          String((press?.call.input as { readonly by: string }).by),
        ),
      ).blocks,
      doneOf(
        await unblocked(setters.g, setters.fixer, "person: try the new page"),
      ).blocks,
    ]).toEqual(["Mark done · the person: try the new page", [], []]);
  });

  test("a press a Tendy drew acts as that Tendy: its pr.unblock of the person's action is refused, while the person's own call removes it", async () => {
    const { g } = planted();
    const person = g.press(g.home);
    shows(g, DRAFT);
    comments(g, 1);
    await blockAs(person, "person: decide the naming");
    const drawer = g.wear("fixer");
    const press = {
      label: "Done",
      tool: "pr.unblock",
      input: { ...ONE, by: "the person: decide the naming" },
    };
    await drawer.draw(
      RegionId.spelled("canvas"),
      {
        kind: "stack",
        items: [{ kind: "press", ...press, open: [], glyph: null }],
      },
      "own",
    );
    const drawn = await g.pressOn(idOf(drawer), {
      region: RegionId.spelled("canvas"),
      at: 0,
      ...press,
    });
    expect([kindOf(drawn), why(drawn)]).toEqual([
      "denied",
      'only the person marks "the person: decide the naming" done',
    ]);
    expect(
      doneOf(await unblocked(g, person, "the person: decide the naming"))
        .blocks,
    ).toEqual([]);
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
    comments(g, 1);
    doneOf(await blockAs(onTarget, "GAR-40"));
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

  const heldByTwo = async (
    closing: Answer,
  ): Promise<{
    readonly g: Garden;
    readonly one: Tend;
    readonly two: Tend;
    readonly lifted: Json;
  }> => {
    const { g, linear } = planted();
    const one = g.wear("fixer");
    const two = g.wear("fixer");
    const person = g.press(g.home);
    for (const holder of [one, person, two]) {
      shows(g, DRAFT);
      comments(g, 1);
      doneOf(await blockAs(holder, "GAR-12"));
    }
    linear.answer = closing;
    shows(g, DRAFT);
    mutates(g, 2);
    comments(g, 1);
    return { g, one, two, lifted: doneOf(await keepAs(one)).lifted ?? null };
  };

  const mailsOf = (g: Garden): Json =>
    g.record().mails.map((mail) => [mail.to, mail.body]) as unknown as Json;

  const tendyOf = (tend: Tend): string =>
    tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : "";

  test("a ticket that closes tells every Tendy that holds its wait, the person's hold beside them changing nothing", async () => {
    const { g, one, two, lifted } = await heldByTwo(closedAs("GAR-12", "done"));
    expect([lifted, mailsOf(g)]).toEqual([
      [`GAR-12: ${nameOf(one)} and ${nameOf(two)} were told`],
      [
        [tendyOf(one), "#1 no longer waits for GAR-12: GAR-12 closed (done)."],
        [tendyOf(two), "#1 no longer waits for GAR-12: GAR-12 closed (done)."],
      ],
    ]);
  });

  test("a ticket closed as a duplicate tells every Tendy that holds its wait where it went", async () => {
    const { g, one, two, lifted } = await heldByTwo(
      duplicateOf("GAR-12", "GAR-40"),
    );
    expect([lifted, mailsOf(g)]).toEqual([
      [`GAR-12: now GAR-40; ${nameOf(one)} and ${nameOf(two)} were told`],
      [
        [
          tendyOf(one),
          "#1 now waits for GAR-40, not GAR-12: GAR-12 closed as a duplicate of GAR-40.",
        ],
        [
          tendyOf(two),
          "#1 now waits for GAR-40, not GAR-12: GAR-12 closed as a duplicate of GAR-40.",
        ],
      ],
    ]);
  });
});

describe("pr.block names a pull request GitHub shows (fix round)", () => {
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
    await Promise.all([keepAs(person), blockAs(person, "preview")]);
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
  signedIn(g.world.processes, "t0ken");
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
                  adr: false,
                  expectedTender: null,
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

  test("on a pull request nobody tends, kept in that Tendy's own garden, it merges and closes", async () => {
    const merging = plantedPicking();
    const mergingHead = merging.wear("lead");
    await merging.leave(await tookUnder(merging, mergingHead), {
      kind: "person",
    });
    shows(merging);
    merging.world.http.respond(
      "PUT",
      MERGE,
      ok({ merged: true, sha: head(1, 1) }),
    );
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
    ]).toEqual([["done"], ["PUT"], ["done"], ["PATCH"]] as never);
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
    const refusedAs = (
      holder: string | null,
      act: string,
    ): readonly string[] => [
      "denied",
      holder === null
        ? `nobody tends o/r#1, and only its tender or the person's own press ${act} it: take it first with pr.take`
        : `${holder} tends o/r#1, and only its tender or the person's own press ${act} it: write to ${holder} with messages.mail`,
    ];
    expect([
      await picked(tended, tendedHead, "pr.merge"),
      await picked(tended, tendedHead, "pr.close"),
      writes(tended),
      await picked(elsewhere, mine, "pr.merge"),
      await picked(elsewhere, mine, "pr.close"),
      writes(elsewhere),
    ]).toEqual([
      refusedAs(name, "merges"),
      refusedAs(name, "closes"),
      [],
      refusedAs(null, "merges"),
      refusedAs(null, "closes"),
      [],
    ] as never);
  });
});

describe("the person's Merge it pick on build-and-land's ask lets Tend merge an ADR through pr.merge, waiving nothing else", () => {
  const MERGE_ADR = "Merge it";
  const ADR: Pull = { labels: { nodes: [{ name: "adr" }] } };
  const NOT_ADR =
    "it has the adr label: an ADR lands only with the person's consent";
  const offering = (id: string, bindTender = true) =>
    defineToolkit({
      id,
      name: "Offering",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      words: {},
      tools: {
        raise: {
          says: "Raises an ask whose one option merges the pull request.",
          input: { adr: "boolean" },
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend: Tend, input: { readonly adr: boolean }) =>
            tend.trouble({
              key: `adr-${String(input.adr)}`,
              holdsUp: null,
              context: "Merge it?",
              questions: [
                {
                  question: "Merge it?",
                  options: [
                    {
                      label: MERGE_ADR,
                      consequence: "Tend merges it.",
                      lean: true,
                      whole: null,
                      call: { tool: `${id}.act`, input: { adr: input.adr } },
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
          says: "Calls pr.merge as its ask offered.",
          input: { adr: "boolean" },
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend: Tend, input: { readonly adr: boolean }) => {
            const tender =
              input.adr && bindTender
                ? (doneOf(await tend.call("pr.tender", ONE)).tender ?? null)
                : null;
            const consent = input.adr
              ? { adr: true, ...(bindTender ? { expectedTender: tender } : {}) }
              : { adr: false, expectedTender: null };
            return tend.call("pr.merge", {
              ...ONE,
              how: "squash",
              head: head(1, 1),
              ...consent,
            });
          },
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
  const plantedBy = (id: string): Garden => plantedOffering(offering(id));
  const picked = async (
    g: Garden,
    by: Tend,
    id: string,
    adr: boolean,
  ): Promise<readonly string[]> => {
    const raised = await call(by, `${id}.raise`, { adr });
    if (raised.kind === "refused") return ["raise refused", why(raised)];
    const answered = await g.answer(g.record().asks.at(-1)!.id, MERGE_ADR);
    return answered.kind === "refused"
      ? [kindOf(answered), why(answered)]
      : [answered.kind];
  };
  const merges = (g: Garden): readonly Json[] =>
    allSent(g)
      .filter((sent) => sent.method === "PUT")
      .map((sent) => sent.body);
  const nameIn = (g: Garden, tendy: TendyId): string =>
    g.roster.roster().entries.find((one) => one.id === tendy)!.name;
  const tenderWords = (name: string): string =>
    `${name} tends o/r#1, and only its tender or the person's own press merges it: write to ${name} with messages.mail`;
  const adrShown = (g: Garden, ...changes: readonly Pull[]): void => {
    shows(g, ADR, ...changes);
    g.world.http.respond("PUT", MERGE, ok({ merged: true, sha: head(1, 1) }));
  };

  test("picked on build-and-land's own option with adr, it merges the ADR its garden's live tender tends, at that head", async () => {
    const g = plantedBy("build-and-land");
    const lead = g.wear("lead");
    await tookUnder(g, lead);
    adrShown(g);
    expect([await picked(g, lead, "build-and-land", true), merges(g)]).toEqual([
      ["done"],
      [{ merge_method: "squash", sha: head(1, 1) }],
    ] as never);
  });

  test("picked after its tender ended, on a pull request still kept in that garden, it merges the ADR", async () => {
    const g = plantedBy("build-and-land");
    const lead = g.wear("lead");
    await g.leave(await tookUnder(g, lead), { kind: "person" });
    adrShown(g);
    expect([await picked(g, lead, "build-and-land", true), merges(g)]).toEqual([
      ["done"],
      [{ merge_method: "squash", sha: head(1, 1) }],
    ] as never);
  });

  test("the build-and-land offer must explicitly expect no tender when the Fixer ended: one that leaves expectedTender out is refused and merges nothing", async () => {
    const g = plantedOffering(offering("build-and-land", false));
    const lead = g.wear("lead");
    await g.leave(await tookUnder(g, lead), { kind: "person" });
    adrShown(g);
    expect([
      (await picked(g, lead, "build-and-land", true))[0],
      merges(g),
    ]).toEqual(["invalid", []] as never);
  });

  test("build-and-land's ordinary option, without adr, neither merges for its garden's tender nor lands an ADR", async () => {
    const tended = plantedBy("build-and-land");
    const lead = tended.wear("lead");
    const fixer = await tookUnder(tended, lead);
    adrShown(tended);
    const kept = plantedBy("build-and-land");
    const keeper = kept.wear("lead");
    await kept.leave(await tookUnder(kept, keeper), { kind: "person" });
    adrShown(kept);
    const ordinary = await picked(tended, lead, "build-and-land", false);
    const unconsented = await picked(kept, keeper, "build-and-land", false);
    expect([
      ordinary,
      merges(tended),
      unconsented[0],
      unconsented[1]?.includes(NOT_ADR),
      merges(kept),
    ]).toEqual([
      ["denied", tenderWords(nameIn(tended, fixer))],
      [],
      "denied",
      true,
      [],
    ] as never);
  });

  test("adr from another toolkit's option, or from a Tendy itself, grants no merge and lifts no ADR gate", async () => {
    const foreign = plantedBy("picker");
    const lead = foreign.wear("lead");
    const fixer = await tookUnder(foreign, lead);
    adrShown(foreign);
    const offered = await picked(foreign, lead, "picker", true);
    const byTender = await call(foreign.tendOf(fixer), "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
      adr: true,
      expectedTender: null,
    });
    expect([
      offered,
      kindOf(byTender),
      why(byTender).includes(NOT_ADR),
      merges(foreign),
    ]).toEqual([
      ["denied", tenderWords(nameIn(foreign, fixer))],
      "denied",
      true,
      [],
    ] as never);
  });

  test("picked in one garden, it neither merges nor lands an ADR tended or kept in another", async () => {
    const tended = plantedBy("build-and-land");
    const fixer = await tookUnder(tended, tended.wear("lead"));
    const mine = tended.wear("lead");
    adrShown(tended);
    const kept = plantedBy("build-and-land");
    await kept.leave(await tookUnder(kept, kept.wear("lead")), {
      kind: "person",
    });
    const theirs = kept.wear("lead");
    adrShown(kept);
    expect([
      await picked(tended, mine, "build-and-land", true),
      merges(tended),
      await picked(kept, theirs, "build-and-land", true),
      merges(kept),
    ]).toEqual([
      ["denied", tenderWords(nameIn(tended, fixer))],
      [],
      [
        "denied",
        "nobody tends o/r#1, and only its tender or the person's own press merges it: take it first with pr.take",
      ],
      [],
    ] as never);
  });

  test("the person's pick lifts only the ADR gate: a change request GitHub shows, another head, red CI or a block still hold it, and a review asked of a person holds nothing", async () => {
    const held = async (
      shown: readonly Pull[],
      before: (g: Garden, fixer: TendyId) => Promise<unknown> = async () =>
        null,
    ): Promise<readonly Json[]> => {
      const g = plantedBy("build-and-land");
      const lead = g.wear("lead");
      const fixer = await tookUnder(g, lead);
      adrShown(g, ...shown);
      await before(g, fixer);
      adrShown(g, ...shown);
      const answer = await picked(g, lead, "build-and-land", true);
      return [
        answer[0] ?? null,
        merges(g).length,
        (answer[1] ?? "").includes(NOT_ADR),
      ];
    };
    const moved: Pull = {
      headRefOid: head(1, 2),
      reviews: startOf([
        {
          id: "R1",
          author: { __typename: "User", login: "ana" },
          authorAssociation: "MEMBER",
          state: "APPROVED",
          body: "",
          commit: { oid: head(1, 2) },
        },
      ]),
    };
    expect([
      await held([{ reviewDecision: "CHANGES_REQUESTED" }]),
      await held([
        {
          reviewRequests: { nodes: [{ requestedReviewer: { login: "kim" } }] },
        },
      ]),
      await held([moved]),
      await held([
        {
          commits: {
            nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }],
          },
        },
      ]),
      await held([], (g, fixer) => blockAs(g.tendOf(fixer), "preview")),
    ]).toEqual([
      ["denied", 0, false],
      ["done", 1, false],
      ["invalid", 0, false],
      ["denied", 0, false],
      ["denied", 0, false],
    ] as never);
  });

  test("a Tendy marks a draft ADR ready once CI is green, and its merge is still refused without the person", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, DRAFT, ADR);
    mutates(g, 1);
    const readied = await call(fixer, "pr.ready", ONE);
    shows(g, ADR);
    const merging = await call(fixer, "pr.merge", {
      ...ONE,
      how: "squash",
      head: head(1, 1),
      adr: false,
      expectedTender: null,
    });
    expect([doneOf(readied), kindOf(merging), did(g)]).toEqual([
      { ready: 1, sent: true },
      "denied",
      ["ready"],
    ]);
    expect(why(merging)).toContain(NOT_ADR);
  });

  test("a Tendy does not mark a draft ADR ready while its auto-merge is on, since GitHub could merge it without the person; the person does", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    shows(g, DRAFT, ADR, AUTO);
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
    expect(why(refused)).toContain("auto-merge is still on");
  });

  test("a keep readies the ADR it made a draft and leaves its auto-merge off, so a head the person never saw does not merge", async () => {
    const { g } = planted();
    const fixer = g.wear("fixer");
    shows(g, AUTO, ADR);
    mutates(g, 2);
    comments(g, 2);
    await blockAs(fixer, "approvals: 2");
    shows(g, DRAFT, ADR, approvedAt(head(1, 1), "ana", "kim"));
    mutates(g, 2);
    comments(g, 1);
    expect(doneOf(await keepAs(fixer)).wrote).toEqual(["ready"]);
  });

  test("the person's own press still lands an ADR, with or without adr", async () => {
    const g = plantedBy("build-and-land");
    await tookUnder(g, g.wear("lead"));
    adrShown(g);
    expect(
      doneOf(
        await call(g.press(g.home), "pr.merge", {
          ...ONE,
          how: "squash",
          head: head(1, 1),
          adr: true,
          expectedTender: null,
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
            ...pr,
            tools: {
              ...pr.tools,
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
          const g = garden({
            toolkits: [github, guarded],
            roles: [role("fixer")],
          });
          signedIn(g.world.processes, "t0ken");
          const owner = g.wear("fixer");
          doneOf(await call(owner, "pr.take", ONE));
          shows(g, { isMergeQueueEnabled: queue });
          const merging = call(owner, "pr.merge", {
            ...ONE,
            how: queue ? "queue" : "squash",
            head: head(1, 1),
            adr: false,
            expectedTender: null,
          });
          await Promise.race([
            arrived.promise,
            merging.then(() => {
              throw new Error("the merge never reached GitHub");
            }),
          ]);
          if (change === "hold") {
            shows(g, DRAFT);
            comments(g, 1);
            doneOf(await blockAs(g.press(g.home), "person: final sign-off"));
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
          const result = await merging;
          expect([result.kind, writesSent(g).slice(start)]).toEqual([
            "refused",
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
  signedIn(g.world.processes, "t0ken");
  const owner = g.wear("fixer");
  doneOf(await call(owner, "pr.take", ONE));
  shows(g, DRAFT);
  const readying = call(owner, "pr.ready", ONE);
  await Promise.race([
    arrived.promise,
    readying.then(() => {
      throw new Error("ready never reached GitHub");
    }),
  ]);
  shows(g, DRAFT);
  comments(g, 1);
  doneOf(await blockAs(g.press(g.home), "person: final sign-off"));
  mutates(g, 1);
  const start = writesSent(g).length;
  resume.resolve();
  const result = await readying;
  expect([result.kind, writesSent(g).slice(start)]).toEqual(["refused", []]);
});
