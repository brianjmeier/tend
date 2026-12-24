import { describe, expect, test } from "bun:test";

import {
  actsFor,
  questionsOf,
  defineRole,
  defineToolkit,
  done,
  getTendy,
  isRecord,
  stampOf,
  type Answer,
  type ResultId,
  type Json,
  type RosterEntry,
  type Tend,
  type TendyId,
} from "tend";
import { garden } from "tend/testing";

import build from "../build/index";
import github from "../github/index";
import {
  answer,
  detailOf,
  drive,
  ends,
  GRAPHQL,
  head as pullHead,
  ok,
  pull,
  signedIn,
  startOf,
  status,
  TEND,
  type Answered,
} from "../github/fixtures";
import pr from "../pr/index";
import { PULL_HEAD_QUERY } from "../github/facts";
import { branchKey } from "../pr/agreement";
import { allSent, graphqlOk, keeping, proves } from "../pr/fixtures";
import { answersOf } from "../../packages/protocol/src/index";
import { FORKED_PULL } from "../pr/reviewing";
import { graphOf } from "../../packages/kit/src/parts/graph/graph";
import review from "../review/index";
import buildAndLand, {
  adrAskKey,
  BACK_TO_DRAFT,
  builderEndedKey,
  builderEndedTrouble,
  CLOSED_LINE,
  DEQUEUED,
  ENDED_LINE,
  FLOW_EVERY_MS,
  FLOW_NAME,
  FLOW_SAYS,
  githubNoReason,
  landedLetter,
  leftOutName,
  LOOK_MS,
  MOVED_SINCE_ASKED,
  notBelowWords,
  notMergedLetter,
  noWaitWords,
  NOTHING_STARTED,
  notTenderWords,
  otherBriefWords,
  PICKED_BY_THE_PERSON,
  PLAN_TO_BUILDERS,
  REVIEWER_ENDED_LINE,
  reviewerGoneKey,
  reviewerGoneLetter,
  roundsKey,
  startingWords,
  STILL_DRAFT,
  FORKED_OUTSIDE_LINE,
  TENDED_OUTSIDE_LINE,
  unknownWaitWords,
  waitClosedTrouble,
  waitedOnWords,
} from "./index";

const IDLE_AGAIN = "it went idle again with no result after its reminder";

const stallAt = (at: string): NonNullable<RosterEntry["stall"]> => ({
  owes: [],
  cause: null,
  failure: IDLE_AGAIN,
  at,
  of: null,
});

const REMOTE = "https://github.com/o/r.git";

const PULLS = "https://api.github.com/repos/o/r/pulls";

const LINK = "https://github.com/o/r/pull/1";

const PULL_ONE = {
  owner: "o",
  repo: "r",
  number: 1,
  url: LINK,
  title: "PR 1",
};

const ticket = (key: string) => ({ key, brief: null });

const BASE = pullHead(0, 1);

const receipts: Json[] = [];

const SEAM = defineToolkit({
  id: "seam",
  name: "Seam",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    ask: {
      says: "Calls a tool.",
      input: { call: "string", input: { type: "schema", schema: {} } },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.call(input.call, input.input as Json),
    },
    take: {
      says: "Takes a pull request.",
      input: { owner: "string", repo: "string", number: "number" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.call("pr.take", input as unknown as Json),
    },
    receive: {
      says: "Receives a result.",
      input: {
        key: "string",
        round: "number",
        result: { type: "schema", schema: {} },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (_tend, input) => {
        receipts.push(input as unknown as Json);
        return done("received", input.round);
      },
    },
  },
  listens: [],
  base: false,
  supervises: null,
  words: {},
  publishes: {},
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const role = (
  id: string,
  tools: readonly string[],
  worksIn: "folder" | "reading",
  board: string,
  carries: readonly string[],
) =>
  defineRole({
    id,
    tools,
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board,
    helpers: [],
    carries,
    worksIn: { kind: worksIn },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const LEAD = role("lead", ["seam.ask"], "folder", "build-and-land.head", [
  "build-and-land",
]);

const ROLES = [
  LEAD,
  role(
    "builder",
    ["build.handIn", "build.stop", "seam.ask"],
    "folder",
    "board.garden",
    [],
  ),
  role(
    "reviewer",
    ["review.post", "pr.view", "pr.logs"],
    "reading",
    "board.garden",
    [],
  ),
  role("fixer", ["seam.take", "seam.ask"], "folder", "board.garden", []),
];

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const doneOf = (answered: Answer): { readonly [field: string]: Json } => {
  if (answered.kind !== "done")
    throw new Error(`not done: ${JSON.stringify(answered)}`);
  return answered.done as { readonly [field: string]: Json };
};

const refusedAs = (answered: Answer): readonly string[] =>
  answered.kind === "refused"
    ? [answered.refusal.kind.kind, answered.refusal.why]
    : [answered.kind];

const FINDING = { path: "src/shelf.ts", line: 4, body: "It drops the lid." };

type Shown = {
  readonly state?: string;
  readonly isDraft?: boolean;
  readonly ci?: "SUCCESS" | "PENDING";
  readonly approved?: boolean;
  readonly more?: { readonly [field: string]: Json };
};

const loopGarden = () => {
  receipts.length = 0;
  const g = garden({
    toolkits: [buildAndLand, github, keeping, build, review, SEAM],
    roles: ROLES,
  });
  signedIn(g.world.processes, "t0ken");
  g.choose("repository", REMOTE);
  const lead = g.wear("lead");
  const head = idOf(lead);
  const entry = (id: TendyId) => getTendy(g.roster.roster(), id);
  const start = async (key: string, brief: string): Promise<TendyId> => {
    const builder = String(
      doneOf(
        await lead.call("build-and-land.start", { key, brief, waitsOn: [] }),
      ).started,
    ) as TendyId;
    if (
      !g
        .record()
        .starts.some(
          (one) => one.tendy === builder && g.standsAt(builder) !== null,
        )
    )
      g.worktree(builder, REMOTE);
    return builder;
  };
  const numbers = new Map<TendyId, number>();
  const heads = new Map<TendyId, string>();
  // Through the seam: a role that picked pr's own tools would carry pr's listeners, too.
  const provesAt = (builder: TendyId, at: string): Promise<void> => {
    const working = g.tendOf(builder);
    return proves(
      { call: (call, input) => working.call("seam.ask", { call, input }) },
      at,
    );
  };
  // Takes a pull request and names a check as its proof, which every head owes nothing for but CI.
  const takes = async (
    tendy: TendyId,
    ref: {
      readonly owner: string;
      readonly repo: string;
      readonly number: number;
    },
  ): Promise<Answer> => {
    const taken = await g.tendOf(tendy).call("seam.take", ref);
    doneOf(
      await lead.call("seam.ask", {
        call: "pr.plant",
        input: {
          key: branchKey(ref.owner, ref.repo, `robin/pr-${ref.number}`),
          value: JSON.stringify({
            terms: {
              proof: [{ kind: "check", check: "unit" }],
              needsYou: [],
              safe: [],
              by: `tendy:${tendy}`,
              at: 0,
            },
            shown: [],
            review: null,
            yes: [],
            notYet: null,
          }),
        },
      }),
    );
    return taken;
  };
  const handIn = async (builder: TendyId, summary: string): Promise<Answer> => {
    const at = g.commitIn(builder);
    heads.set(builder, at);
    await provesAt(builder, at);
    const known = numbers.get(builder);
    const number = known ?? numbers.size + 1;
    numbers.set(builder, number);
    const open =
      known === undefined
        ? []
        : [
            {
              number,
              url: `https://github.com/o/r/pull/${number}`,
              isCrossRepository: false,
            },
          ];
    answer(
      g.world.http,
      ok({
        data: {
          repository: {
            defaultBranchRef: { name: "main" },
            branch: { target: { oid: at } },
            pullRequests: { nodes: open },
          },
        },
      }),
    );
    if (known === undefined) {
      answer(
        g.world.http,
        ok({
          data: {
            repository: {
              head: { name: builder },
              base: { name: "main" },
              pullRequests: { nodes: [] },
            },
          },
        }),
      );
      g.world.http.respond(
        "POST",
        PULLS,
        ok({
          number,
          html_url: `https://github.com/o/r/pull/${number}`,
          head: { sha: at },
        }),
      );
    }
    return g.tendOf(builder).call("build.handIn", {
      branch: builder,
      head: at,
      why: "Silent.",
      summary,
    });
  };
  const approvedAt = (at: string): { readonly [field: string]: Json } => ({
    reviews: startOf([
      {
        id: "R9",
        author: { __typename: "User", login: "ana" },
        authorAssociation: "MEMBER",
        state: "APPROVED",
        body: "",
        commit: { oid: at },
      },
    ]),
  });
  const shownAt = (
    number: number,
    at: string,
    branch: string,
    shown: Shown,
  ): Answered =>
    detailOf(
      {
        ...pull(number, 1),
        id: `PR${number}`,
        headRefOid: at,
        headRefName: branch,
        baseRefOid: BASE,
        state: shown.state ?? "OPEN",
        isDraft: shown.isDraft ?? true,
        commits: {
          nodes: [
            { commit: { statusCheckRollup: { state: shown.ci ?? "PENDING" } } },
          ],
        },
        ...(shown.approved === true ? approvedAt(at) : {}),
        ...(shown.more ?? {}),
      },
      { login: TEND },
    );
  const shows = (builder: TendyId, shown: Shown = {}): void =>
    answer(
      g.world.http,
      shownAt(numbers.get(builder)!, heads.get(builder)!, builder, shown),
    );
  const found = (builder: TendyId): void => {
    const number = numbers.get(builder)!;
    answer(
      g.world.http,
      graphqlOk({
        rateLimit: {
          cost: 1,
          remaining: 4000,
          resetAt: "2026-01-05T10:00:00Z",
        },
        search: {
          issueCount: 1,
          nodes: [
            {
              number,
              title: "Build it",
              url: `https://github.com/o/r/pull/${number}`,
              author: { login: TEND },
              isDraft: true,
              headRefName: builder,
              baseRefName: "main",
              headRefOid: heads.get(builder)!,
              updatedAt: "2026-01-04T00:00:00Z",
              labels: { nodes: [] },
            },
          ],
        },
      }),
    );
  };
  const look = async (): Promise<void> => {
    await g.advance(LOOK_MS);
    await g.acted();
  };
  const reviewers = () =>
    g
      .record()
      .starts.filter((one) => String(one.role) === "reviewer")
      .map((one) => one.tendy);
  const post = async (
    reviewer: TendyId,
    builder: TendyId,
    verdict: "approve" | "changes",
  ): Promise<Answer> => {
    const posting = () =>
      g.tendOf(reviewer).call("review.post", {
        head: heads.get(builder)!,
        verdict,
        summary: "Ran the shelf tests.",
        findings: verdict === "approve" ? [] : [FINDING],
      });
    const first = await posting();
    return first.kind === "done" ? first : posting();
  };
  const asked = (key: string) =>
    g.record().asks.filter((one) => one.from === head && one.key === key);
  const toHead = () =>
    g
      .record()
      .mails.filter((one) => one.to === head)
      .map((one) => one.body);
  const byHead = () =>
    g
      .record()
      .mails.filter((one) => one.by.kind === "tendy" && one.by.tendy === head);
  const readies = () =>
    g.world.http
      .sent()
      .filter(
        (one) =>
          one.url === GRAPHQL &&
          new TextDecoder()
            .decode(one.body)
            .includes("markPullRequestReadyForReview"),
      ).length;
  const flow = async (): Promise<Json> =>
    doneOf(await lead.call("build-and-land.flow", {})).flow ?? null;
  const standOf = (read: Json, title: string): readonly Json[] | null => {
    const node = (
      read as { readonly nodes: readonly (readonly Json[])[] }
    ).nodes.find((one) => one.length === 6 && one[1] === title);
    return node === undefined
      ? null
      : [(node[3] as readonly Json[])[0]!, node[2]!, node[5]!];
  };
  const stepOf = (read: Json, title: string): Json =>
    standOf(read, title)?.[0] ?? null;
  const reviewedRound = async (builder: TendyId): Promise<Json> => {
    const read = doneOf(
      await lead.call("seam.ask", {
        call: "build.handedIn",
        input: { of: builder },
      }),
    ).result;
    return (read as { readonly round: Json } | null)?.round ?? null;
  };
  const reviewing = async (key: string): Promise<Json> =>
    (
      doneOf(
        await lead.call("seam.ask", {
          call: "review.reviewed",
          input: { key },
        }),
      ).reviewed as { readonly reviewer: Json } | null
    )?.reviewer ?? null;
  return {
    g,
    lead,
    head,
    entry,
    start,
    handIn,
    shows,
    found,
    look,
    reviewers,
    post,
    asked,
    toHead,
    byHead,
    readies,
    flow,
    standOf,
    stepOf,
    reviewedRound,
    reviewing,
    provesAt,
    takes,
    heads,
    numbers,
  };
};

const firstRound = async (
  loop: ReturnType<typeof loopGarden>,
  builder: TendyId,
  shown: Shown = {},
): Promise<TendyId> => {
  await loop.handIn(builder, "Build the shelf");
  loop.found(builder);
  loop.shows(builder, shown);
  await loop.look();
  return loop.reviewers().at(-1)!;
};

test("a review quotes the ticket, even when it names calls only the Builder can make", async () => {
  const loop = loopGarden();
  const builder = await loop.start(
    "shelf",
    "Build the shelf.\nCall `build.handIn` or build.stop.",
  );
  const reviewer = await firstRound(loop, builder);
  expect(loop.reviewers()).toHaveLength(1);
  expect(
    loop.g.record().starts.find((one) => one.tendy === reviewer)?.brief,
  ).toContain("> Build the shelf.\n> Call `build.handIn` or build.stop.");
  loop.shows(builder);
  await loop.look();
  expect(loop.reviewers()).toEqual([reviewer]);
  expect(
    refusedAs(
      await loop.g.tendOf(reviewer).call("build.stop", { why: "No." }),
    )[0],
  ).toBe("denied");
});

test("a review look reads the head and checks without the pull request conversation or earlier reviews", async () => {
  const loop = loopGarden();
  const builder = await loop.start("shelf", "Build the shelf.");
  await firstRound(loop, builder);
  const queries = loop.g.world.http
    .sent()
    .filter((one) => one.url === GRAPHQL)
    .map(
      (one) => JSON.parse(new TextDecoder().decode(one.body)).query as string,
    );
  const snapshot = queries.find((query) => query.includes("statusCheckRollup"));
  expect(snapshot).toContain("headRefOid");
  expect(snapshot).not.toContain("reviewThreads");
  expect(snapshot).not.toContain("reviews(");
  expect(snapshot).not.toContain("comments(");
});

test.each(["search", "head"])(
  "a slow %s stays pending without a failed look and retries behind another ticket",
  async (step) => {
    const loop = loopGarden();
    const first = await loop.start("shelf", "Build the shelf.");
    const next = await loop.start("desk", "Build the desk.");
    await loop.handIn(first, "Shelf");
    await loop.handIn(next, "Desk");
    const { g } = loop;
    const before = (await g.acted()).length;
    if (step === "head") loop.found(first);
    g.world.http.respondNever("POST", GRAPHQL);
    await g.advance(LOOK_MS);
    const { waited } = await drive(g, g.acted(), 500, 35_000);
    expect(
      (await g.acted())
        .slice(before)
        .filter((one) => one.outcome.kind !== "settled"),
    ).toEqual([]);
    expect(loop.reviewers()).toHaveLength(0);
    expect(JSON.stringify(loop.standOf(await loop.flow(), "shelf"))).toContain(
      "GitHub",
    );
    loop.found(next);
    loop.shows(next);
    if (step === "head") loop.found(first);
    g.world.http.respondNever("POST", GRAPHQL);
    await g.advance(LOOK_MS - waited);
    const second = await drive(g, g.acted(), 500, 35_000);
    expect(loop.reviewers()).toHaveLength(1);
    loop.found(first);
    loop.shows(first);
    loop.shows(next);
    await g.advance(LOOK_MS - second.waited);
    await g.acted();
    expect(loop.reviewers()).toHaveLength(2);
    expect(
      JSON.stringify(loop.standOf(await loop.flow(), "shelf")),
    ).not.toContain("GitHub");
    expect(
      (await g.acted())
        .slice(before)
        .filter((one) => one.outcome.kind !== "settled"),
    ).toEqual([]);
    expect(loop.toHead()).toEqual([]);
  },
);

test("a slow review look continues with the next pull instead of spending a minute on the first ones", async () => {
  const loop = loopGarden();
  const first = await loop.start("shelf", "Build a shelf.");
  const next = await loop.start("desk", "Build a desk.");
  await loop.handIn(first, "Build the shelf");
  await loop.handIn(next, "Build the desk");
  for (const builder of [first, next]) {
    loop.found(builder);
    loop.shows(builder);
  }
  await loop.look();
  expect(loop.reviewers()).toHaveLength(2);
  const { g } = loop;
  const numbers = () =>
    g.world.http
      .sent()
      .filter((one) => one.url === GRAPHQL)
      .map((one) => JSON.parse(new TextDecoder().decode(one.body)))
      .filter((body) => body.query === PULL_HEAD_QUERY)
      .map((body) => body.variables.number as number);
  const before = numbers().length;
  g.world.http.respondNever("POST", GRAPHQL);
  await g.advance(LOOK_MS);
  const { waited } = await drive(g, g.acted(), 500, 35_000);
  expect(numbers().slice(before)).toEqual([1]);
  loop.shows(next);
  loop.shows(first);
  await g.advance(LOOK_MS - waited);
  await g.acted();
  expect(numbers().slice(before)).toEqual([1, 2, 1]);
});

const changesAsked = async (
  loop: ReturnType<typeof loopGarden>,
  builder: TendyId,
  reviewer: TendyId,
): Promise<void> => {
  await loop.post(reviewer, builder, "changes");
  loop.shows(builder);
  await loop.look();
};

const nextRound = async (
  loop: ReturnType<typeof loopGarden>,
  builder: TendyId,
  summary: string,
): Promise<void> => {
  await loop.handIn(builder, summary);
  loop.shows(builder);
  await loop.look();
};

const approvedThenPushed = async (
  loop: ReturnType<typeof loopGarden>,
  builder: TendyId,
  reviewer: TendyId,
) => {
  await loop.post(reviewer, builder, "approve");
  loop.shows(builder);
  await loop.look();
  const pushed = loop.g.commitIn(builder);
  loop.heads.set(builder, pushed);
  await loop.provesAt(builder, pushed);
  loop.shows(builder, { ci: "SUCCESS" });
  loop.shows(builder, { ci: "SUCCESS" });
  await loop.look();
  return pushed;
};

const postedOn = async (
  loop: ReturnType<typeof loopGarden>,
  reviewer: TendyId,
  builder: TendyId,
  verdict: "approve" | "changes",
): Promise<readonly Json[]> => {
  const posted = await loop.g.tendOf(reviewer).call("review.post", {
    head: loop.heads.get(builder)!,
    verdict,
    summary: "Ran the shelf tests.",
    findings: verdict === "approve" ? [] : [FINDING],
  });
  return [
    posted.kind,
    loop.g.world.http
      .sent()
      .filter(
        (one) => one.method === "POST" && one.url === `${PULLS}/1/reviews`,
      ).length,
  ];
};

describe("build-and-land.start gives each ticket's work to a Builder through build.assign", () => {
  test("a Builder's hand-in and its stop tell the head nothing, and its free result is refused", async () => {
    const loop = loopGarden();
    const { g, start, shows, look, toHead } = loop;
    const built = await start("shelf", "Build the shelf.");
    await firstRound(loop, built);
    const handedIn = toHead();
    const left = await g
      .tendOf(built)
      .leaveResult("done", "The shelf is built.");
    const stopped = await g
      .tendOf(built)
      .call("build.stop", { why: "The shelf needs a wall to hang on." });
    shows(built);
    await look();
    expect([handedIn, left.kind, stopped.kind, toHead()]).toEqual([
      [],
      "refused",
      "done",
      [],
    ] as never);
  });

  test("it starts one Builder under the head, named from the key, telling nobody, from the brief alone; the same key and brief start none and send no letter", async () => {
    const { g, lead, head, entry, start } = loopGarden();
    const built = await start("shelf", "Build the shelf.");
    const again = await lead.call("build-and-land.start", {
      key: "shelf",
      brief: "Build the shelf.",
      waitsOn: [],
    });
    expect([
      entry(built)?.parent,
      entry(built)?.role,
      entry(built)?.name,
      g.record().starts.map((one) => [one.brief, one.tells]),
      doneOf(again).started,
      g.record().mails,
    ]).toEqual([
      head,
      "builder",
      "shelf",
      [["Build the shelf.", "nobody"]],
      built,
      [],
    ] as never);
  });

  test("the head carries the loop and holds the skill from a plan to Builders; a Builder it starts carries nothing of the loop", async () => {
    const { g, head, entry, start } = loopGarden();
    const built = await start("shelf", "Build the shelf.");
    const tools = (who: TendyId) =>
      g.holds(entry(who)!).tools.map((one) => String(one.call));
    const skills = (who: TendyId) =>
      g.holds(entry(who)!).skills.map((one) => String(one.name));
    expect([
      tools(head).includes("build-and-land.start"),
      skills(head).includes(PLAN_TO_BUILDERS),
      tools(built).filter((one) => one.startsWith("build-and-land.")),
      skills(built).includes(PLAN_TO_BUILDERS),
    ]).toEqual([true, true, [], false] as never);
  });
});

describe("the head that starts a change waits on it, through Build and land's promise, until it lands or stops", () => {
  test("starting a change promises the head it at once, in words that say where it stands; the promise follows it through review and ends once it lands", async () => {
    const loop = loopGarden();
    const built = await loop.start("shelf", "Build the shelf.");
    const started = loop.g.promised(loop.head).map((one) => one.words);
    await firstRound(loop, built);
    const reviewing = loop.g.promised(loop.head).map((one) => one.words);
    loop.shows(built, { state: "MERGED" });
    await loop.look();
    expect([started, reviewing, loop.g.promised(loop.head)]).toEqual([
      ["shelf to land"],
      ["shelf to land (in review, round 1)"],
      [],
    ] as never);
  });

  test("a change whose pull request closes, or one that waits on another ticket, is waited on until it stops or once it is dropped", async () => {
    const closing = loopGarden();
    const closed = await closing.start("shelf", "Build the shelf.");
    await firstRound(closing, closed);
    closing.shows(closed, { state: "CLOSED" });
    await closing.look();
    const waiting = loopGarden();
    await waiting.start("shelf", "Build the shelf.");
    await waiting.lead.call("build-and-land.start", {
      key: "lid",
      brief: "Build the lid.",
      waitsOn: ["shelf"],
    });
    await waiting.look();
    const both = waiting.g.promised(waiting.head).map((one) => one.words);
    await waiting.lead.call("build-and-land.drop", { key: "lid" });
    await waiting.look();
    expect([
      closing.g.promised(closing.head),
      both,
      waiting.g.promised(waiting.head).map((one) => one.words),
    ]).toEqual([
      [],
      [
        "shelf to land (assigned); lid to land (waiting, waiting for shelf to land)",
      ],
      ["shelf to land (assigned)"],
    ] as never);
  });
});

describe("a hand-in goes to one Reviewer at its head, assigned by the head's look", () => {
  test("the hand-in opens one draft pull request the Builder tends, inside its call; the next look assigns one Reviewer under the head at the hand-in's head, keyed by the pull request's link; the same hand-in again opens and starts nothing, and nobody is mailed", async () => {
    const loop = loopGarden();
    const { g, head, entry, start, shows, look, reviewers, heads, reviewing } =
      loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    const again = await g.tendOf(built).call("build.handIn", {
      branch: built,
      head: heads.get(built)!,
      why: "Silent.",
      summary: "Build the shelf",
    });
    shows(built);
    await look();
    const tended = doneOf(
      await g.tendOf(built).call("seam.ask", { call: "pr.tended", input: {} }),
    ).tended;
    const opened = g.world.http
      .sent()
      .filter((one) => one.method === "POST" && one.url === PULLS).length;
    expect([
      doneOf(again),
      opened,
      tended,
      reviewers(),
      entry(reviewer)?.parent,
      g.standsAt(reviewer),
      await reviewing(LINK),
      g.record().mails,
    ]).toEqual([
      { number: 1, url: LINK, opened: true, owes: [] },
      1,
      [{ owner: "o", repo: "r", number: 1, link: LINK }],
      [reviewer],
      head,
      heads.get(built),
      reviewer,
      [],
    ] as never);
  });

  const opened = (loop: ReturnType<typeof loopGarden>): number =>
    loop.g.world.http
      .sent()
      .filter((one) => one.method === "POST" && one.url === PULLS).length;

  const sameHandIn = async (
    loop: ReturnType<typeof loopGarden>,
    built: TendyId,
  ): Promise<Answer> => {
    const at = loop.heads.get(built)!;
    answer(
      loop.g.world.http,
      ok({
        data: {
          repository: {
            defaultBranchRef: { name: "main" },
            branch: { target: { oid: at } },
            pullRequests: {
              nodes: [{ number: 1, url: LINK, isCrossRepository: false }],
            },
          },
        },
      }),
    );
    return loop.g.tendOf(built).call("build.handIn", {
      branch: built,
      head: at,
      why: "Silent.",
      summary: "Build the shelf",
    });
  };

  test("a hand-in whose receipt build cannot keep stays with its Builder: the look starts no Reviewer and the board still shows the Builder owing it; the same hand-in after a restart reaches one pull request and one Reviewer", async () => {
    const loop = loopGarden();
    const { g, entry, start, look, flow, stepOf, reviewers } = loop;
    const built = await start("shelf", "Build the shelf.");
    const before = stepOf(await flow(), "shelf");
    g.breakOnce({ keep: "build" }, 1);
    const lost = await loop.handIn(built, "Build the shelf");
    await look();
    const meanwhile = [
      refusedAs(lost)[0],
      reviewers().length,
      stepOf(await flow(), "shelf"),
      entry(built)?.owing,
    ];
    g.restart();
    const again = await sameHandIn(loop, built);
    loop.found(built);
    loop.shows(built);
    await look();
    expect([
      meanwhile,
      doneOf(again),
      opened(loop),
      reviewers().length,
      stepOf(await flow(), "shelf"),
      entry(built)?.owing,
    ]).toEqual([
      ["unreachable", 0, before, "open"],
      { number: 1, url: LINK, opened: false, owes: [] },
      1,
      1,
      "in review",
      "nothing",
    ] as never);
  });

  test("a hand-in whose receipt is kept but whose Builder is not released goes to one Reviewer; the same hand-in after a restart releases the Builder and starts no second Reviewer", async () => {
    const loop = loopGarden();
    const { g, entry, start, look, flow, stepOf, reviewers } = loop;
    const built = await start("shelf", "Build the shelf.");
    g.breakOnce("leaveResult", 0);
    const unreleased = await loop.handIn(built, "Build the shelf");
    loop.found(built);
    loop.shows(built);
    await look();
    const meanwhile = [
      refusedAs(unreleased)[0],
      reviewers().length,
      stepOf(await flow(), "shelf"),
      entry(built)?.owing,
      entry(built)?.result ?? null,
    ];
    g.restart();
    const again = await loop.g.tendOf(built).call("build.handIn", {
      branch: built,
      head: loop.heads.get(built)!,
      why: "Silent.",
      summary: "Build the shelf",
    });
    loop.shows(built);
    await look();
    expect([
      meanwhile,
      doneOf(again),
      opened(loop),
      reviewers().length,
      stepOf(await flow(), "shelf"),
      entry(built)?.owing,
    ]).toEqual([
      ["unreachable", 1, "in review", "open", null],
      { number: 1, url: LINK, opened: true, owes: [] },
      1,
      1,
      "in review",
      "nothing",
    ] as never);
  });

  test("a Builder assigned through build alone whose result goes to a receiver of its own is not drawn stalled outside Build and land while its release fails, and the same hand-in after a restart leaves it without calling that receiver again or reading GitHub", async () => {
    const loop = loopGarden();
    const { g, lead, entry, look, flow, standOf } = loop;
    const builder = String(
      doneOf(
        await lead.call("seam.ask", {
          call: "build.assign",
          input: {
            key: "shelf",
            role: "builder",
            work: { kind: "brief", brief: "Build the shelf." },
            then: { kind: "tool", tool: "seam.receive" },
          },
        }),
      ).started,
    ) as TendyId;
    g.worktree(builder, REMOTE);
    const at = g.commitIn(builder);
    g.breakOnce("leaveResult", 0);
    const unreleased = await g.tendOf(builder).call("build.handIn", {
      branch: builder,
      head: at,
      why: "Silent.",
      summary: "Build the shelf",
    });
    await look();
    const meanwhile = [
      refusedAs(unreleased)[0],
      standOf(await flow(), "shelf"),
      entry(builder)?.owing,
    ];
    g.restart();
    const sent = g.world.http.sent().length;
    const handed = await g.tendOf(builder).call("build.handIn", {
      branch: builder,
      head: at,
      why: "Silent.",
      summary: "Build the shelf",
    });
    await look();
    expect([
      meanwhile,
      doneOf(handed),
      receipts.length,
      standOf(await flow(), "shelf"),
      entry(builder)?.owing,
      g.world.http.sent().length,
      loop.reviewers().length,
    ]).toEqual([
      ["unreachable", null, "open"],
      { received: 1 },
      1,
      null,
      "nothing",
      sent,
      0,
    ] as never);
  });

  test("a later round whose receipt build cannot keep goes to the same Reviewer at its new head once handed in again after a restart, and no second Reviewer starts", async () => {
    const loop = loopGarden();
    const {
      g,
      entry,
      start,
      look,
      shows,
      flow,
      stepOf,
      reviewers,
      heads,
      reviewedRound,
    } = loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    await changesAsked(loop, built, reviewer);
    g.breakOnce({ keep: "build" }, 1);
    const lost = await loop.handIn(built, "Keep the lid on");
    shows(built);
    await look();
    const meanwhile = [
      refusedAs(lost)[0],
      await reviewedRound(built),
      String(g.standsAt(reviewer)) === heads.get(built),
      entry(built)?.owing,
    ];
    g.restart();
    const again = await sameHandIn(loop, built);
    shows(built);
    await look();
    expect([
      meanwhile,
      again.kind,
      await reviewedRound(built),
      String(g.standsAt(reviewer)),
      reviewers(),
      opened(loop),
      stepOf(await flow(), "shelf"),
      entry(built)?.owing,
    ]).toEqual([
      ["unreachable", 1, false, "open"],
      "done",
      2,
      heads.get(built),
      [reviewer],
      1,
      "in review",
      "nothing",
    ] as never);
  });

  test("a hand-in whose receipt build cannot keep, followed by a new head, goes to one Reviewer at the new head and never at the old one", async () => {
    const loop = loopGarden();
    const { g, start, look, shows, reviewers, heads, reviewedRound } = loop;
    const built = await start("shelf", "Build the shelf.");
    g.breakOnce({ keep: "build" }, 1);
    const lost = await loop.handIn(built, "Build the shelf");
    const old = heads.get(built)!;
    const moved = await loop.handIn(built, "Build the shelf");
    loop.found(built);
    shows(built);
    await look();
    expect([
      refusedAs(lost)[0],
      moved.kind,
      heads.get(built) !== old,
      reviewers().map((one) => String(g.standsAt(one))),
      await reviewedRound(built),
    ]).toEqual(["unreachable", "done", true, [heads.get(built)], 1] as never);
  });

  test("a Builder that ends with its receipt lost is not started again or revived by a look after a restart: its ticket reads stopped and no Reviewer starts", async () => {
    const loop = loopGarden();
    const { g, entry, start, look, flow, standOf, reviewers } = loop;
    const built = await start("shelf", "Build the shelf.");
    g.breakOnce({ keep: "build" }, 1);
    const lost = await loop.handIn(built, "Build the shelf");
    await g.leave(built, { kind: "person" });
    g.restart();
    await look();
    await look();
    expect([
      refusedAs(lost)[0],
      entry(built),
      g.record().starts.filter((one) => String(one.role) === "builder").length,
      reviewers(),
      standOf(await flow(), "shelf"),
    ]).toEqual([
      "unreachable",
      null,
      1,
      [],
      ["stopped", ENDED_LINE, ""],
    ] as never);
  });

  const handedInAgain = async () => {
    const loop = loopGarden();
    const built = await loop.start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    for (const change of [
      "Keep the lid on",
      "Keep the lid shut",
      "Keep the lid tight",
    ]) {
      await changesAsked(loop, built, reviewer);
      expect(mailedTo(loop, built).at(-1)).toContain(
        "src/shelf.ts:4: It drops the lid.",
      );
      await nextRound(loop, built, change);
      expect(String(loop.g.standsAt(reviewer))).toBe(loop.heads.get(built)!);
    }
    return { loop, built, reviewer };
  };

  test("on the fourth hand-in the same Reviewer steps back with the brief and previous findings, and can approve without a person", async () => {
    const { loop, built, reviewer } = await handedInAgain();
    const {
      g,
      reviewers,
      toHead,
      entry,
      post,
      shows,
      look,
      standOf,
      flow,
      readies,
    } = loop;
    expect(reviewers()).toEqual([reviewer]);
    const brief = mailedTo(loop, reviewer).at(-1)!;
    expect(brief).toContain("Step back");
    expect(brief).toContain("Build the shelf.");
    expect(brief).toContain("src/shelf.ts:4: It drops the lid.");
    expect(standOf(await flow(), "shelf")?.slice(0, 2)).toEqual([
      "in review",
      "round 4 · step back",
    ]);
    expect(g.record().asks).toHaveLength(0);
    expect(toHead()).toEqual([]);
    expect(String(entry(built)?.role)).toBe("builder");
    expect((await post(reviewer, built, "approve")).kind).toBe("done");
    shows(built);
    await look();
    expect(String(entry(built)?.role)).toBe("fixer");
    expect(readies()).toBe(0);
    expect(g.record().asks).toHaveLength(0);
  });

  test("a remaining blocker goes once to the garden head, without another automatic patch or a question for the person", async () => {
    const { loop, built, reviewer } = await handedInAgain();
    const { g, reviewers, toHead, shows, look, flow, stepOf, readies, heads } =
      loop;
    const before = mailedTo(loop, built);
    await changesAsked(loop, built, reviewer);
    shows(built);
    await look();
    expect(toHead()).toHaveLength(1);
    expect(toHead()[0]).toContain(LINK);
    expect(toHead()[0]).toContain("It drops the lid.");
    expect(mailedTo(loop, built)).toEqual(before);
    expect(stepOf(await flow(), "shelf")).toBe("changes asked");
    expect(readies()).toBe(0);
    expect(g.record().asks).toHaveLength(0);

    await loop.lead.mail(
      built,
      "Check the hinge and prove that the lid stays on.",
    );
    await nextRound(loop, built, "The hinge now holds under load");
    expect(String(g.standsAt(reviewer))).toBe(heads.get(built)!);
    expect(reviewers()).toEqual([reviewer]);
    expect(stepOf(await flow(), "shelf")).toBe("in review");
    expect(toHead()).toHaveLength(1);
  });

  test("while one change is with the garden lead, another open change promises the head nothing either, so the head is reminded of the one it must act on", async () => {
    const { loop, built, reviewer } = await handedInAgain();
    const { g, shows, look, head } = loop;
    await changesAsked(loop, built, reviewer);
    shows(built);
    await look();
    await loop.start("lid", "Build the lid.");
    await look();
    expect(g.promised(head)).toEqual([]);
  });

  test("a change with the garden lead is the head's own to act on, so the head is not promised it until it goes back to review", async () => {
    const { loop, built, reviewer } = await handedInAgain();
    const { g, shows, look, head } = loop;
    await changesAsked(loop, built, reviewer);
    shows(built);
    await look();
    const withLead = g.promised(head);
    await loop.lead.mail(
      built,
      "Check the hinge and prove that the lid stays on.",
    );
    await nextRound(loop, built, "The hinge now holds under load");
    expect([withLead, g.promised(head).length]).toEqual([[], 1] as never);
  });

  for (const interruption of [
    "saving the handoff",
    "sending the findings",
    "saving a refused delivery",
  ] as const) {
    test(`after a failure ${interruption}, the garden head still receives the blocker exactly once`, async () => {
      const { loop, built, reviewer } = await handedInAgain();
      const { g, shows, look, toHead, standOf, flow } = loop;
      expect((await loop.post(reviewer, built, "changes")).kind).toBe("done");
      g.breakOnce(
        interruption === "saving the handoff"
          ? { keep: "build-and-land" }
          : "mail",
        0,
      );
      if (interruption === "saving a refused delivery")
        g.breakOnce({ keep: "build-and-land" }, 1);
      shows(built);
      await look();
      expect(standOf(await flow(), "shelf")?.[1]).not.toContain(
        "with garden lead",
      );
      for (let i = 0; i < 2; i++) {
        shows(built);
        await look();
      }
      expect(toHead()).toHaveLength(1);
      expect(toHead()[0]).toContain("It drops the lid.");
      expect(standOf(await flow(), "shelf")?.[1]).toContain("with garden lead");
      expect(g.record().asks).toHaveLength(0);
    });
  }

  test("a late approval cannot resume a stopped Builder or ready the change", async () => {
    const { loop, built, reviewer } = await handedInAgain();
    const { g, post, entry, shows, look, stepOf, flow, readies } = loop;
    doneOf(
      await g
        .tendOf(built)
        .call("build.stop", { why: "The shelf is no longer needed." }),
    );
    expect((await post(reviewer, built, "approve")).kind).toBe("done");
    shows(built, { ci: "SUCCESS" });
    await look();
    expect(String(entry(built)?.role)).toBe("builder");
    expect(stepOf(await flow(), "shelf")).toBe("stopped");
    expect(readies()).toBe(0);
    expect(merges(loop)).toEqual([]);
  });

  for (const verdict of ["changes", "approve"] as const) {
    test(`a stop while GitHub is answering cancels the pending ${verdict} verdict`, async () => {
      const { loop, built, reviewer } = await handedInAgain();
      const { g, entry, post, shows, look, toHead } = loop;
      doneOf(await post(reviewer, built, verdict));
      shows(built);
      const sent = g.world.http.sent().length;
      const checking = look();
      for (let i = 0; i < 1000 && g.world.http.sent().length === sent; i++)
        await Promise.resolve();
      expect(g.world.http.sent().length).toBeGreaterThan(sent);
      doneOf(
        await g
          .tendOf(built)
          .call("build.stop", { why: "The shelf is no longer needed." }),
      );
      await checking;
      expect(String(entry(built)?.role)).toBe("builder");
      expect(toHead()).toEqual([]);
    });
  }

  const previousRoundLimit = async () => {
    const loop = loopGarden();
    const { g, start, handIn, lead, head, heads } = loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    for (const change of ["Repair the lid", "Adjust the hinge"]) {
      await changesAsked(loop, built, reviewer);
      await nextRound(loop, built, change);
    }
    await changesAsked(loop, built, reviewer);
    await handIn(built, "Secure the hinge");
    const key = roundsKey(built);
    const previous = defineToolkit({
      id: "build-and-land",
      name: "Build and land",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      listens: [],
      base: false,
      supervises: null,
      words: {},
      publishes: {},
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
      tools: {
        limit: {
          says: "Replay a fourth hand-in from a garden kept by Tend 0.1.80.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend) => {
            await tend.store.update(`${head}/${built}`, (value) => {
              if (!isRecord(value)) throw new Error("Missing previous review");
              const { reviewKey, ...kept } = value;
              return {
                ...kept,
                asked: true,
                asking: key,
                round: 4,
                verdict: null,
                handedIn: { branch: built, head: heads.get(built)! },
              };
            });
            return tend.trouble({
              key,
              context: "Three rounds are done.",
              holdsUp: "The shelf",
              questions: [
                {
                  question: "What should the Builder do?",
                  several: false,
                  options: [
                    {
                      label: "Wait for me",
                      consequence: "The shelf waits for you.",
                      lean: true,
                      whole: null,
                      call: null,
                    },
                  ],
                },
              ],
              wait: { kind: "blocks" },
              answerBy: stampOf(g.clock.now() + 86_400_000),
            });
          },
        },
      },
    });
    g.swap({ kind: "toolkit", toolkit: previous });
    expect(
      (await lead.call("seam.ask", { call: "build-and-land.limit", input: {} }))
        .kind,
    ).toBe("queued");
    g.swap({ kind: "toolkit", toolkit: buildAndLand });
    return { loop, built, reviewer, ask: loop.asked(key)[0]! };
  };

  test("an unanswered Wait for me left by the earlier version clears and the held change goes to its Reviewer once", async () => {
    const { loop, built, reviewer, ask } = await previousRoundLimit();
    const { g, shows, look, flow, stepOf, heads } = loop;
    shows(built);
    await look();
    shows(built);
    await look();
    expect((await g.answer(ask.id, "Wait for me")).kind).toBe("refused");
    expect(stepOf(await flow(), "shelf")).toBe("in review");
    expect(String(g.standsAt(reviewer))).toBe(heads.get(built)!);
    expect(
      mailedTo(loop, reviewer).filter((body) => body.includes("Step back")),
    ).toHaveLength(1);
  });

  test("a failed save before resuming leaves the original question answerable and respects a choice to wait", async () => {
    const { loop, built, reviewer, ask } = await previousRoundLimit();
    const before = mailedTo(loop, reviewer);
    loop.g.breakOnce({ keep: "build-and-land" }, 0);
    await loop.look();
    expect((await loop.g.answer(ask.id, "Wait for me")).kind).toBe("done");
    loop.shows(built);
    await loop.look();
    expect(mailedTo(loop, reviewer)).toEqual(before);
    expect(loop.stepOf(await loop.flow(), "shelf")).toBe("waits on you");
  });

  for (const after of [0, 1])
    test(`an interruption after ${after} saves when retiring the old question cannot strand a change`, async () => {
      const { loop, built, reviewer } = await previousRoundLimit();
      loop.g.breakOnce({ keep: "build-and-land" }, after);
      for (let i = 0; i < 2; i++) {
        loop.shows(built);
        await loop.look();
      }
      expect(loop.stepOf(await loop.flow(), "shelf")).toBe("in review");
      expect(String(loop.g.standsAt(reviewer))).toBe(loop.heads.get(built)!);
      expect(
        mailedTo(loop, reviewer).filter((body) => body.includes("Step back")),
      ).toHaveLength(1);
    });

  test("a person choosing to wait as the old prompt is retired wins even if the next save fails", async () => {
    const { loop, built, reviewer, ask } = await previousRoundLimit();
    const { g } = loop;
    const before = mailedTo(loop, reviewer);
    const answers: Answer[] = [];
    const answerDuringClose = (tend: Tend): Tend => ({
      ...tend,
      close: async (...args) => {
        answers.push(await g.answer(ask.id, "Wait for me"));
        g.breakOnce({ keep: "build-and-land" }, 0);
        return tend.close(...args);
      },
    });
    const listens = buildAndLand.listens.map((listener) => ({
      ...listener,
      then: (tend: Tend, seen: Parameters<typeof listener.then>[1]) =>
        listener.then(answerDuringClose(tend), seen),
    }));
    g.swap({ kind: "toolkit", toolkit: { ...buildAndLand, listens } });
    await loop.look();
    g.swap({ kind: "toolkit", toolkit: buildAndLand });
    loop.shows(built);
    await loop.look();
    expect(answers.map((answer) => answer.kind)).toEqual(["done"]);
    expect(mailedTo(loop, reviewer)).toEqual(before);
    expect(loop.stepOf(await loop.flow(), "shelf")).toBe("waits on you");
  });

  test("the earlier version's Wait for me is respected if the person already chose it", async () => {
    const { loop, built, reviewer, ask } = await previousRoundLimit();
    expect((await loop.g.answer(ask.id, "Wait for me")).kind).toBe("done");
    const messages = mailedTo(loop, reviewer);
    loop.shows(built);
    await loop.look();
    expect(mailedTo(loop, reviewer)).toEqual(messages);
    expect(loop.stepOf(await loop.flow(), "shelf")).toBe("waits on you");
  });

  test("an approval in the loop passes optional findings to the new Fixer once, without a GitHub review", async () => {
    const loop = loopGarden();
    const built = await loop.start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    expect(
      (
        await loop.g.tendOf(reviewer).call("review.post", {
          head: loop.heads.get(built)!,
          verdict: "approve",
          summary: "Optional advice.",
          findings: [FINDING],
        })
      ).kind,
    ).toBe("done");
    for (const _ of [1, 2]) {
      loop.shows(built);
      await loop.look();
    }
    expect(String(loop.entry(built)?.role)).toBe("fixer");
    expect(
      loop.g.world.http.sent().filter((one) => one.url.endsWith("/reviews")),
    ).toEqual([]);
    const sent = loop.g.record().fyis.filter((one) => one.to === built);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toContain("src/shelf.ts:4: It drops the lid.");
  });

  test("approve makes the Builder a Fixer by the head's one role change, and its pull request leaves draft once, when CI turns green", async () => {
    const loop = loopGarden();
    const { g, head, entry, start, look, shows, post, readies, toHead } = loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    await post(reviewer, built, "approve");
    shows(built);
    await look();
    const running = readies();
    Array.from({ length: 3 }).forEach(() => shows(built, { ci: "SUCCESS" }));
    answer(
      g.world.http,
      graphqlOk({ done: { pullRequest: { isDraft: false } } }),
    );
    await look();
    shows(built, { ci: "SUCCESS", isDraft: false });
    await look();
    expect([
      entry(built)?.role,
      g.record().roleChanges,
      running,
      readies(),
      toHead(),
    ]).toEqual([
      "fixer",
      [{ tendy: built, role: "fixer", by: { kind: "tendy", tendy: head } }],
      0,
      1,
      [],
    ] as never);
  });

  test("a head pushed after approval goes to the same Reviewer and stays a draft though CI is green; approved there, the review stays in Tend, nothing is posted on the pull request, and it leaves draft once", async () => {
    const loop = loopGarden();
    const { g, entry, start, look, shows, readies, reviewers } = loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    const pushed = await approvedThenPushed(loop, built, reviewer);
    const unreviewed = [g.standsAt(reviewer), readies()];
    const posted = await postedOn(loop, reviewer, built, "approve");
    Array.from({ length: 3 }).forEach(() => shows(built, { ci: "SUCCESS" }));
    answer(
      g.world.http,
      graphqlOk({ done: { pullRequest: { isDraft: false } } }),
    );
    await look();
    expect(String(entry(built)?.role)).toBe("fixer");
    expect(reviewers()).toEqual([reviewer]);
    expect(unreviewed).toEqual([pushed, 0]);
    expect(posted).toEqual(["done", 0]);
    expect(readies()).toBe(1);
  });

  test("a head pushed after approval that its Reviewer asks changes of hands the findings to the Fixer, not the pull request: it gets no letter to hand in with build.handIn, its build round stays, and it stays a draft", async () => {
    const loop = loopGarden();
    const { g, entry, start, look, shows, readies, reviewedRound } = loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    await approvedThenPushed(loop, built, reviewer);
    const posted = await postedOn(loop, reviewer, built, "changes");
    shows(built, { ci: "SUCCESS" });
    await look();
    const handInLetters = g
      .record()
      .mails.filter(
        (one) => one.to === built && one.body.includes("build.handIn"),
      );
    const findings = mailedTo(loop, built).filter(
      (one) =>
        one.includes("src/shelf.ts:4: It drops the lid.") &&
        one.includes("not on the pull request"),
    );
    expect([
      entry(built)?.role,
      posted,
      handInLetters,
      findings.length,
      await reviewedRound(built),
      readies(),
    ]).toEqual(["fixer", ["done", 0], [], 1, 1, 0]);
    g.roster.put({
      ...entry(built)!,
      owing: "nothing",
      state: { kind: "idle" },
    });
    expect(loop.stepOf(await loop.flow(), "shelf")).toBe("stalled");
  });

  test("approved at the third round, a head pushed after counts no round: its Reviewer reads it, no ask is raised, and approved again it leaves draft once", async () => {
    const loop = loopGarden();
    const { g, start, look, shows, readies, reviewers, asked, toHead } = loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    await changesAsked(loop, built, reviewer);
    await nextRound(loop, built, "Keep the lid on");
    await changesAsked(loop, built, reviewer);
    await nextRound(loop, built, "Keep the lid shut");
    const pushed = await approvedThenPushed(loop, built, reviewer);
    const atPush = g.standsAt(reviewer);
    const posted = await postedOn(loop, reviewer, built, "approve");
    Array.from({ length: 3 }).forEach(() => shows(built, { ci: "SUCCESS" }));
    answer(
      g.world.http,
      graphqlOk({ done: { pullRequest: { isDraft: false } } }),
    );
    await look();
    expect(atPush).toBe(pushed);
    expect(posted).toEqual(["done", 0]);
    expect(asked("rounds-used-up")).toHaveLength(0);
    expect(toHead()).toEqual([]);
    expect(reviewers()).toEqual([reviewer]);
    expect(readies()).toBe(1);
  });

  const asks = (loop: ReturnType<typeof loopGarden>, tendy: TendyId) =>
    mailedTo(loop, tendy).filter((one) => one.includes("pr.proved"));

  test("a head that owes its proof waits for it: its Builder is told once, no Reviewer starts, and one starts once the proof is in", async () => {
    const loop = loopGarden();
    const { g, start, handIn, found, shows, look, reviewers, heads } = loop;
    const built = await start("shelf", "Build the shelf.");
    await handIn(built, "Build the shelf");
    const working = g.tendOf(built);
    const names = (what: string): Promise<Answer> =>
      working.call("seam.ask", {
        call: "pr.agree",
        input: { proof: [{ kind: "shown", what }], needsYou: [], safe: [] },
      });
    doneOf(await names("a demo of the lid"));
    found(built);
    shows(built);
    await look();
    shows(built);
    await look();
    const waiting = [reviewers().length, asks(loop, built).length];
    doneOf(
      await working.call("seam.ask", {
        call: "pr.proved",
        input: {
          what: "a demo of the lid",
          head: heads.get(built)!,
          evidence: "the lid holds at 40 cm",
        },
      }),
    );
    shows(built);
    await look();
    const brief = g
      .record()
      .starts.find((one) => String(one.role) === "reviewer")?.brief;
    expect([
      waiting,
      reviewers().length,
      brief?.includes("> - a demo of the lid: the lid holds at 40 cm"),
    ]).toEqual([[0, 1], 1, true]);
  });

  test("terms changed after the approval go back to the same Reviewer at the same head as a new round, and nothing lands meanwhile", async () => {
    const loop = loopGarden();
    const { g, start, post, shows, look, reviewers, readies, heads } = loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    await post(reviewer, built, "approve");
    shows(built);
    await look();
    doneOf(
      await g.tendOf(built).call("seam.ask", {
        call: "pr.agree",
        input: {
          proof: [{ kind: "check", check: "lint" }],
          needsYou: [],
          safe: [],
        },
      }),
    );
    shows(built, { ci: "SUCCESS" });
    await look();
    const letter = mailedTo(loop, reviewer).at(-1);
    expect([
      reviewers(),
      letter?.startsWith("Round 2: review"),
      letter?.includes(heads.get(built)!),
      letter?.includes("the check lint"),
      readies(),
    ]).toEqual([[reviewer], true, true, true, 0]);
  });

  test("a look that cannot send the findings, nor then write its record, sends them at the next look: the Builder is never left without them", async () => {
    const loop = loopGarden();
    const { g, start, shows, look, post, flow, stepOf } = loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    await post(reviewer, built, "changes");
    g.breakOnce("mail", 0);
    g.breakOnce({ keep: "build-and-land" }, 1);
    shows(built);
    await look();
    shows(built);
    await look();
    const findings = g
      .record()
      .mails.filter(
        (one) =>
          one.to === built &&
          one.body.includes("src/shelf.ts:4: It drops the lid."),
      );
    expect([findings.length, stepOf(await flow(), "shelf")]).toEqual([
      1,
      "changes asked",
    ] as never);
  });

  test("a garden whose repository is a checkout here, its origin on GitHub, has a hand-in assigned its Reviewer as one chosen by its address", async () => {
    const loop = loopGarden();
    const { g, start, found, shows, look, reviewers, heads, numbers } = loop;
    const HERE = "/work/shelf";
    g.choose("repository", HERE);
    const originNamed = (): void =>
      g.world.processes.scriptArgs(
        "git",
        ["-C", HERE, "remote", "get-url", "origin"],
        ends(0, "https://github.com/o/r\n"),
      );
    originNamed();
    const built = await start("shelf", "Build the shelf.");
    g.worktree(built, HERE);
    const at = g.commitIn(built);
    heads.set(built, at);
    numbers.set(built, 1);
    Array.from({ length: 2 }).forEach(() => originNamed());
    await loop.provesAt(built, at);
    doneOf(
      await g.tendOf(built).call("build.handIn", {
        branch: built,
        head: at,
        why: "Silent.",
        summary: "Build the shelf",
      }),
    );
    found(built);
    shows(built);
    await look();
    const reviewer = reviewers()[0]!;
    expect([reviewers().length, g.standsAt(reviewer)]).toEqual([
      1,
      at,
    ] as never);
  });

  test("a Reviewer's free result that says approved, with no typed review, moves nothing", async () => {
    const loop = loopGarden();
    const { g, entry, start, look, shows } = loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    g.roster.put({
      ...entry(reviewer)!,
      result: {
        id: "r-free" as ResultId,
        outcome: "approved",
        words: "Looks good.",
        at: stampOf(g.clock.now()),
      },
      owing: "nothing",
    });
    shows(built);
    await look();
    expect([
      entry(built)?.role,
      g.record().roleChanges,
      g.record().mails,
      loop.stepOf(await loop.flow(), "shelf"),
    ]).toEqual(["builder", [], [], "in review"] as never);
  });

  test("a Builder whose turn ends with no hand-in hears nothing from the loop, and nor does the head", async () => {
    const { g, start, look, byHead, toHead } = loopGarden();
    const built = await start("shelf", "Build the shelf.");
    g.endTurn(built);
    await look();
    await look();
    expect([byHead(), toHead(), g.world.http.sent()]).toEqual([[], [], []]);
  });

  test("a Reviewer gone before its review raises one ask on the head and tells the head once", async () => {
    const loop = loopGarden();
    const { g, entry, start, look, shows, asked, toHead } = loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    await g.leave(reviewer, { kind: "person" });
    shows(built);
    await look();
    shows(built);
    await look();
    expect([
      asked(reviewerGoneKey(built)).length,
      toHead(),
      loop.stepOf(await loop.flow(), "shelf"),
    ]).toEqual([
      1,
      [reviewerGoneLetter(entry(built)!.name)],
      "waits on you",
    ] as never);
  });

  test("the ask a Reviewer gone raises offers one option, which gives the work to a new Reviewer under the head at the head and round it waits at; again it starts none, at a head the work moved from it is refused, and the head's agent cannot route it", async () => {
    const loop = loopGarden();
    const {
      g,
      head,
      entry,
      start,
      look,
      shows,
      asked,
      reviewers,
      heads,
      reviewing,
      lead,
    } = loop;
    const built = await start("shelf", "Build the shelf.");
    const gone = await firstRound(loop, built);
    await g.leave(gone, { kind: "person" });
    shows(built);
    await look();
    const raised = asked(reviewerGoneKey(built));
    const routed = await lead.call("build-and-land.reviewAgain", {
      tendy: built,
      head: heads.get(built)!,
      round: 1,
    });
    const picked = await g.answer(raised[0]!.id, "Hand it in again");
    shows(built);
    await look();
    const fresh = reviewers().filter((one) => one !== gone);
    const again = await g.press(head).call("build-and-land.reviewAgain", {
      tendy: built,
      head: heads.get(built)!,
      round: 1,
    });
    const moved = await g.press(head).call("build-and-land.reviewAgain", {
      tendy: built,
      head: BASE,
      round: 1,
    });
    shows(built);
    await look();
    expect([
      raised.map((one) =>
        questionsOf(one)[0]!.options.map((option) => option.label),
      ),
      refusedAs(routed),
      picked.kind,
      fresh.map((one) => [entry(one)?.parent, g.standsAt(one)]),
      await reviewing(LINK),
      again.kind,
      refusedAs(moved),
      reviewers().length,
      asked(reviewerGoneKey(built)).length,
      loop.stepOf(await loop.flow(), "shelf"),
    ]).toEqual([
      [["Hand it in again"]],
      ["denied", PICKED_BY_THE_PERSON],
      "done",
      [[head, heads.get(built)]],
      fresh[0],
      "done",
      ["invalid", MOVED_SINCE_ASKED],
      2,
      1,
      "in review",
    ] as never);
  });

  test("Hand it in again, picked and then called again before the head's look, gives the work to one new Reviewer", async () => {
    const loop = loopGarden();
    const { g, head, start, look, shows, asked, reviewers, heads } = loop;
    const built = await start("shelf", "Build the shelf.");
    const gone = await firstRound(loop, built);
    await g.leave(gone, { kind: "person" });
    shows(built);
    await look();
    const picked = await g.answer(
      asked(reviewerGoneKey(built))[0]!.id,
      "Hand it in again",
    );
    const again = await g.press(head).call("build-and-land.reviewAgain", {
      tendy: built,
      head: heads.get(built)!,
      round: 1,
    });
    shows(built);
    await look();
    shows(built);
    await look();
    expect([
      picked.kind,
      again.kind,
      reviewers().filter((one) => one !== gone).length,
    ]).toEqual(["done", "done", 1] as never);
  });

  test("the ask a Reviewer gone raised is closed once nothing waits on it, so nobody is left holding an ask whose one option refuses: a new head handed in goes to a new Reviewer, and a Builder that ends unreviewed waits on none", async () => {
    const goneAsk = async (
      loop: ReturnType<typeof loopGarden>,
    ): Promise<{ readonly built: TendyId; readonly ask: string }> => {
      const built = await loop.start("shelf", "Build the shelf.");
      await loop.g.leave(await firstRound(loop, built), { kind: "person" });
      loop.shows(built);
      await loop.look();
      return { built, ask: loop.asked(reviewerGoneKey(built))[0]!.id };
    };
    const openKeys = (
      loop: ReturnType<typeof loopGarden>,
    ): readonly string[] => {
      const open = loop.lead.openAsks();
      return open.kind === "asks" ? open.asks.map((one) => one.key) : [];
    };
    const pickedLate = async (
      loop: ReturnType<typeof loopGarden>,
      ask: string,
    ): Promise<string> => {
      const picked = await loop.g.answer(ask as never, "Hand it in again");
      return picked.kind === "refused" ? picked.refusal.kind.kind : picked.kind;
    };
    const handed = loopGarden();
    const first = await goneAsk(handed);
    await nextRound(handed, first.built, "Keep the lid on");
    handed.shows(first.built);
    await handed.look();
    const ended = loopGarden();
    const second = await goneAsk(ended);
    await ended.g.leave(second.built, { kind: "person" });
    ended.shows(second.built);
    await ended.look();
    ended.shows(second.built);
    await ended.look();
    expect([
      openKeys(handed),
      await pickedLate(handed, first.ask),
      handed.reviewers().length,
      openKeys(ended),
      await pickedLate(ended, second.ask),
    ]).toEqual([[], "unknown", 2, [], "unknown"] as never);
  });

  test("a Builder that answers findings by handing in the same head again opens its next round: the same Reviewer reads that round at that head, told what the ticket asked and the findings, and approved there the Builder becomes a Fixer", async () => {
    const loop = loopGarden();
    const { g, entry, start, shows, look, post, heads } = loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    await changesAsked(loop, built, reviewer);
    const at = heads.get(built)!;
    answer(
      g.world.http,
      ok({
        data: {
          repository: {
            defaultBranchRef: { name: "main" },
            branch: { target: { oid: at } },
            pullRequests: {
              nodes: [{ number: 1, url: LINK, isCrossRepository: false }],
            },
          },
        },
      }),
    );
    doneOf(
      await g.tendOf(built).call("build.handIn", {
        branch: built,
        head: at,
        why: "Silent.",
        summary: "The lid holds as it is",
      }),
    );
    shows(built);
    await look();
    const letter = g
      .record()
      .mails.filter(
        (one) => one.to === reviewer && one.body.startsWith("Round 2"),
      )
      .map((one) => [
        one.body.includes("> Build the shelf."),
        one.body.includes("src/shelf.ts:4: It drops the lid."),
      ]);
    await post(reviewer, built, "approve");
    shows(built);
    await look();
    expect([letter, g.standsAt(reviewer), entry(built)?.role]).toEqual([
      [[true, true]],
      at,
      "fixer",
    ] as never);
  });

  test("findings posted on a head its Builder replaced meanwhile still reach the Builder, marked as about that head and under the round the Reviewer used; the newer head goes to the same Reviewer as round 2, whose findings reach the Builder as round 2", async () => {
    const loop = loopGarden();
    const { g, start, shows, look, heads, reviewers } = loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    const first = heads.get(built)!;
    doneOf(await loop.handIn(built, "Keep the lid on"));
    const second = heads.get(built)!;
    doneOf(
      await g.tendOf(reviewer).call("review.post", {
        head: first,
        verdict: "changes",
        summary: "Ran the shelf tests.",
        findings: [FINDING],
      }),
    );
    shows(built);
    await look();
    const replaced = mailedTo(loop, built);
    doneOf(await loop.post(reviewer, built, "changes"));
    shows(built);
    await look();
    const letters = mailedTo(loop, built).filter((one) =>
      one.includes("src/shelf.ts:4: It drops the lid."),
    );
    expect([
      replaced.filter((one) => one.includes(FINDING.body)).length,
      letters.map((one) => one.split("\n")[0]),
      g.standsAt(reviewer),
      reviewers(),
    ]).toEqual([
      1,
      [
        `Round 1 review of ${first}, a head you have handed in again since: findings. Check each against your newest head, fix what still holds, then hand in again with build.handIn, or stop with build.stop.`,
        `Round 2 review of ${second}: findings on your change. Check each against the code, fix what holds, then hand in again with build.handIn, or stop with build.stop.`,
      ],
      second,
      [reviewer],
    ] as never);
  });

  test("an ask raised whose record could not be kept is not raised twice: the next look keeps it and tells the head once", async () => {
    const loop = loopGarden();
    const { g, start, look, shows, asked, toHead, entry } = loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    await g.leave(reviewer, { kind: "person" });
    g.breakOnce({ keep: "build-and-land" }, 0);
    shows(built);
    await look();
    const first = [asked(reviewerGoneKey(built)).length, toHead()];
    shows(built);
    await look();
    expect([first, asked(reviewerGoneKey(built)).length, toHead()]).toEqual([
      [1, []],
      1,
      [reviewerGoneLetter(entry(built)!.name)],
    ] as never);
  });

  test("a refused landed letter is delivered on the next look, once", async () => {
    const loop = loopGarden();
    const built = await loop.start("shelf", "Build the shelf.");
    await firstRound(loop, built);
    loop.g.breakOnce("mail", 0);
    for (const _ of [1, 2]) {
      loop.shows(built, { state: "MERGED" });
      await loop.look();
    }
    expect(loop.stepOf(await loop.flow(), "shelf")).toBe("landed");
    expect(loop.toHead()).toEqual([landedLetter(LINK)]);
  });

  test("a failed save of the merge does not send a second landed letter on retry", async () => {
    const loop = loopGarden();
    const built = await loop.start("shelf", "Build the shelf.");
    await firstRound(loop, built);
    loop.g.breakOnce({ keep: "build-and-land" }, 0);
    for (const _ of [1, 2]) {
      loop.shows(built, { state: "MERGED" });
      await loop.look();
    }
    expect(loop.stepOf(await loop.flow(), "shelf")).toBe("landed");
    expect(loop.toHead()).toEqual([landedLetter(LINK)]);
  });

  test("a merged pull request is written merged and tells the head it landed once; a closed one is written closed and tells nothing", async () => {
    const merging = loopGarden();
    const merged = await merging.start("shelf", "Build the shelf.");
    await firstRound(merging, merged);
    merging.shows(merged, { state: "MERGED" });
    await merging.look();
    await merging.look();
    const closing = loopGarden();
    const closed = await closing.start("shelf", "Build the shelf.");
    await firstRound(closing, closed);
    closing.shows(closed, { state: "CLOSED" });
    await closing.look();
    await closing.look();
    expect([
      merging.toHead(),
      merging.stepOf(await merging.flow(), "shelf"),
      closing.toHead(),
      closing.stepOf(await closing.flow(), "shelf"),
    ]).toEqual([[landedLetter(LINK)], "landed", [], "stopped"] as never);
  });

  test("over one whole run, from start through a round of changes to approval, ready and merged, the head's mail holds one letter: landed", async () => {
    const loop = loopGarden();
    const { g, start, look, shows, post, toHead, readies } = loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    await changesAsked(loop, built, reviewer);
    await nextRound(loop, built, "Keep the lid on");
    await post(reviewer, built, "approve");
    Array.from({ length: 3 }).forEach(() => shows(built, { ci: "SUCCESS" }));
    answer(
      g.world.http,
      graphqlOk({ done: { pullRequest: { isDraft: false } } }),
    );
    await look();
    shows(built, { state: "MERGED", isDraft: false, ci: "SUCCESS" });
    await look();
    expect([toHead(), readies()]).toEqual([[landedLetter(LINK)], 1]);
  });
});

const MERGE = `${PULLS}/1/merge`;

const LANDABLE: Shown = { ci: "SUCCESS", isDraft: false, approved: true };

const fixerOf = async (
  loop: ReturnType<typeof loopGarden>,
): Promise<TendyId> => {
  const built = await loop.start("shelf", "Build the shelf.");
  const reviewer = await firstRound(loop, built);
  await loop.post(reviewer, built, "approve");
  loop.shows(built);
  await loop.look();
  return built;
};

const merges = (loop: ReturnType<typeof loopGarden>): readonly Json[] =>
  allSent(loop.g)
    .filter((one) => one.method === "PUT" && one.url === MERGE)
    .map((one) => one.body);

const landsAsked = (loop: ReturnType<typeof loopGarden>): readonly string[] =>
  loop.g
    .record()
    .asks.filter(
      (one) =>
        one.from === loop.head &&
        one.key !== null &&
        one.key.startsWith("lands-by-you-"),
    )
    .map((one) => one.context);

const mailedTo = (
  loop: ReturnType<typeof loopGarden>,
  tendy: TendyId,
): readonly string[] =>
  loop.g
    .record()
    .mails.filter((one) => one.to === tendy)
    .map((one) => one.body);

const pressed = (
  loop: ReturnType<typeof loopGarden>,
  call: string,
  input: Json,
): Promise<Answer> => loop.g.press(loop.g.home).call(call, input);

const commented = (loop: ReturnType<typeof loopGarden>, times: number): void =>
  Array.from({ length: times }).forEach((_, n) =>
    loop.g.world.http.respond(
      "POST",
      "https://api.github.com/repos/o/r/issues/1/comments",
      ok({ id: n + 1, html_url: `${LINK}#issuecomment-${n + 1}` }),
    ),
  );

const mutated = (loop: ReturnType<typeof loopGarden>): void =>
  answer(
    loop.g.world.http,
    graphqlOk({ done: { pullRequest: { isDraft: false } } }),
  );

const HELD: Shown = { ...LANDABLE, isDraft: true };

const heldByPerson = async (
  loop: ReturnType<typeof loopGarden>,
  built: TendyId,
): Promise<void> => {
  loop.shows(built, LANDABLE);
  mutated(loop);
  commented(loop, 2);
  doneOf(
    await pressed(loop, "pr.block", {
      owner: "o",
      repo: "r",
      number: 1,
      by: "person: write the release note",
    }),
  );
};

const drawable = (read: Json): readonly string[] => {
  const graph = graphOf(
    (read as { readonly nodes: Json }).nodes,
    (read as { readonly edges: Json }).edges,
  );
  return graph.kind === "wrong" ? graph.reasons : [];
};

const heldOnGitHub = (at: string): { readonly [field: string]: Json } => ({
  reviewDecision: "CHANGES_REQUESTED",
  reviews: startOf([
    {
      id: "R9",
      author: { __typename: "User", login: "ana" },
      authorAssociation: "MEMBER",
      state: "APPROVED",
      body: "",
      commit: { oid: at },
    },
    {
      id: "R7",
      author: { __typename: "User", login: "kim" },
      authorAssociation: "MEMBER",
      state: "CHANGES_REQUESTED",
      body: "Rename the lid.",
      commit: { oid: BASE },
    },
  ]),
});

test("a new round names a protected human request and open threads without treating their text as instructions", async () => {
  const loop = loopGarden();
  loop.g.choose("pr.protectedReviewers", "Kim");
  const builder = await loop.start("shelf", "Build the shelf.");
  await loop.handIn(builder, "Done with build.handIn.");
  loop.found(builder);
  const head = loop.heads.get(builder)!;
  const held = { ...heldOnGitHub(head), reviewDecision: "CHANGES_REQUESTED" };
  loop.shows(builder, { more: held });
  loop.shows(builder, { more: held });
  await loop.look();
  const brief = loop.g
    .record()
    .starts.find((one) => one.role === "reviewer")?.brief;
  expect(brief).toContain("@kim");
  expect(brief).toContain("protected");
  expect(brief).toContain("@ana");
  expect(brief).toContain("unresolved");
  expect(brief).not.toContain("Rename the lid.");
  expect(brief).not.toContain("why a loop?");
  expect(loop.reviewers()).toHaveLength(1);
});

test("a push during the read of human change requests cannot assign the wrong commit", async () => {
  const loop = loopGarden();
  const builder = await loop.start("shelf", "Build the shelf.");
  await loop.handIn(builder, "Ready.");
  loop.found(builder);
  loop.shows(builder, { more: heldOnGitHub(loop.heads.get(builder)!) });
  loop.shows(builder, { more: { headRefOid: loop.g.commitIn(builder) } });
  await loop.look();
  expect(loop.reviewers()).toHaveLength(0);
  expect(loop.toHead()).toEqual([]);
});

describe("the flow lands what it approved, from the head's look", () => {
  test("an approved stacked draft, green, is never marked ready nor merged, and its looks call nothing that refuses: the head and the holder hear nothing", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const stacked: Shown = {
      ...LANDABLE,
      isDraft: true,
      more: { baseRefName: "robin/base" },
    };
    const before = (await loop.g.acted()).length;
    for (const _ of [1, 2]) {
      Array.from({ length: 2 }).forEach(() => loop.shows(built, stacked));
      Array.from({ length: 2 }).forEach(() =>
        loop.g.world.http.respond(
          "GET",
          `https://api.github.com/repos/o/r/commits/${loop.heads.get(built)!}/check-runs?per_page=100&page=1`,
          ok({ total_count: 0, check_runs: [] }),
        ),
      );
      await loop.look();
    }
    const failed = (await loop.g.acted())
      .slice(before)
      .filter((one) => one.outcome.kind !== "settled");
    expect([
      loop.readies(),
      merges(loop),
      loop.toHead(),
      mailedTo(loop, built),
      landsAsked(loop),
      failed,
    ]).toEqual([0, [], [], [], [], []] as never);
  });

  test("approved, ready and held by nothing, the head's look merges it once, by squash at its head; the look after sends nothing, and it reads landed", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    loop.shows(built, LANDABLE);
    loop.shows(built, LANDABLE);
    loop.shows(built, LANDABLE);
    loop.g.world.http.respond(
      "PUT",
      MERGE,
      ok({ merged: true, sha: loop.heads.get(built)! }),
    );
    await loop.look();
    const sent = loop.g.world.http.sent().length;
    await loop.look();
    expect([
      merges(loop),
      loop.g.world.http.sent().length - sent,
      loop.toHead(),
      loop.stepOf(await loop.flow(), "shelf"),
    ]).toEqual([
      [{ merge_method: "squash", sha: loop.heads.get(built)! }],
      0,
      [landedLetter(LINK)],
      "landed",
    ] as never);
  });

  test("not yet: CI still running, a conflict, no approval at its head, or a check it is blocked by that has not passed send no merge and raise no ask; once the check passes, the next look merges", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    loop.shows(built, { ...LANDABLE, ci: "PENDING" });
    await loop.look();
    loop.shows(built, { ...LANDABLE, more: { mergeable: "CONFLICTING" } });
    loop.shows(built, { ...LANDABLE, more: { mergeable: "CONFLICTING" } });
    await loop.look();
    loop.shows(built, { ...LANDABLE, approved: false });
    loop.shows(built, { ...LANDABLE, approved: false });
    await loop.look();
    loop.shows(built, LANDABLE);
    mutated(loop);
    commented(loop, 2);
    doneOf(
      await pressed(loop, "pr.block", {
        owner: "o",
        repo: "r",
        number: 1,
        by: "check: e2e",
      }),
    );
    const blocked: Shown = { ...LANDABLE, isDraft: true };
    loop.shows(built, blocked);
    loop.shows(built, blocked);
    await loop.look();
    const waited = [merges(loop), landsAsked(loop)];
    const passed = {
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
                      name: "e2e",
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
    };
    loop.shows(built, { ...blocked, more: passed });
    mutated(loop);
    commented(loop, 2);
    doneOf(
      await pressed(loop, "pr.keepBlocks", {
        owner: "o",
        repo: "r",
        number: 1,
        from: { kind: "github" },
      }),
    );
    loop.shows(built, LANDABLE);
    loop.shows(built, LANDABLE);
    loop.shows(built, LANDABLE);
    loop.g.world.http.respond(
      "PUT",
      MERGE,
      ok({ merged: true, sha: loop.heads.get(built)! }),
    );
    await loop.look();
    expect([waited, merges(loop).length]).toEqual([[[], []], 1] as never);
  });

  test("Build and land's approval is not GitHub's: an ADR that a change request holds raises no ask and no merge, the flow names it and not a review still asked, which holds nothing, and once it clears one ask names the ADR", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    loop.g.roster.put({
      ...loop.entry(built)!,
      owing: "nothing",
      state: { kind: "working", verb: "fixing", silentFor: null },
    });
    const adr = { labels: { nodes: [{ name: "adr" }] } };
    const held: Shown = {
      ...LANDABLE,
      more: {
        ...adr,
        ...heldOnGitHub(loop.heads.get(built)!),
        reviewRequests: { nodes: [{ requestedReviewer: { login: "lee" } }] },
      },
    };
    for (const _ of [1, 2]) {
      Array.from({ length: 2 }).forEach(() => loop.shows(built, held));
      await loop.look();
    }
    const stands = loop.standOf(await loop.flow(), "shelf");
    const whileHeld = [
      landsAsked(loop),
      merges(loop),
      stands?.[0],
      stands?.[1],
      drawable(await loop.flow()),
    ];
    Array.from({ length: 2 }).forEach(() =>
      loop.shows(built, { ...LANDABLE, more: adr }),
    );
    await loop.look();
    const asked = loop
      .asked(adrAskKey("o", "r", 1, loop.heads.get(built)!))
      .map((one) => one.context);
    expect([
      whileHeld,
      asked.length,
      asked[0]?.includes("kim"),
      merges(loop),
      loop.stepOf(await loop.flow(), "shelf"),
    ]).toEqual([
      [[], [], "in review", "Changes @kim · ADR", []],
      1,
      false,
      [],
      "waits on you",
    ] as never);
  });

  test("an ask raised about landing that a change request on GitHub overtakes is closed, and one whose pull request closes is closed too", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await heldByPerson(loop, built);
    const openLands = (): readonly string[] => {
      const open = loop.lead.openAsks();
      return open.kind === "asks"
        ? open.asks.flatMap((one) =>
            one.key.startsWith("lands-by-you-") ? [one.key] : [],
          )
        : [];
    };
    Array.from({ length: 2 }).forEach(() => loop.shows(built, HELD));
    await loop.look();
    const first = openLands().length;
    Array.from({ length: 2 }).forEach(() =>
      loop.shows(built, {
        ...HELD,
        more: heldOnGitHub(loop.heads.get(built)!),
      }),
    );
    await loop.look();
    const overtaken = openLands().length;
    Array.from({ length: 2 }).forEach(() => loop.shows(built, HELD));
    await loop.look();
    const again = openLands().length;
    loop.shows(built, { ...HELD, state: "CLOSED" });
    await loop.look();
    expect([
      first,
      overtaken,
      again,
      openLands().length,
      loop.stepOf(await loop.flow(), "shelf"),
    ]).toEqual([1, 0, 1, 0, "stopped"] as never);
  });

  test("only the person: a block for the person and their Draft press are named in one ask, and no merge; once the person removes both, the next look merges", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const held: Shown = { ...LANDABLE, isDraft: true };
    loop.shows(built, LANDABLE);
    mutated(loop);
    commented(loop, 2);
    doneOf(
      await pressed(loop, "pr.block", {
        owner: "o",
        repo: "r",
        number: 1,
        by: "person: write the release note",
      }),
    );
    loop.shows(built, held);
    loop.shows(built, held);
    commented(loop, 2);
    doneOf(
      await pressed(loop, "pr.draft", {
        owner: "o",
        repo: "r",
        number: 1,
        blockedBy: "hold it for the launch",
      }),
    );
    Array.from({ length: 2 }).forEach(() => loop.shows(built, held));
    await loop.look();
    const asked = landsAsked(loop);
    const held2 = merges(loop);
    loop.shows(built, held);
    commented(loop, 2);
    doneOf(
      await pressed(loop, "pr.unblock", {
        owner: "o",
        repo: "r",
        number: 1,
        by: "person: write the release note",
      }),
    );
    loop.shows(built, held);
    mutated(loop);
    commented(loop, 2);
    doneOf(
      await pressed(loop, "pr.unblock", {
        owner: "o",
        repo: "r",
        number: 1,
        by: "person: hold it for the launch",
      }),
    );
    Array.from({ length: 3 }).forEach(() => loop.shows(built, LANDABLE));
    loop.g.world.http.respond(
      "PUT",
      MERGE,
      ok({ merged: true, sha: loop.heads.get(built)! }),
    );
    await loop.look();
    expect([
      asked.length,
      asked[0]?.includes("waits for the person: write the release note"),
      asked[0]?.includes("waits for the person: hold it for the launch"),
      held2,
      merges(loop).length,
    ]).toEqual([1, true, true, [], 1] as never);
  });

  test("a base that merges through a queue: the look joins it and it reads in the merge queue, then landed once GitHub merges it; a queue that refuses it tells its holder once in GitHub's words and raises one ask", async () => {
    const queuing = loopGarden();
    const queued = await fixerOf(queuing);
    const inQueue: Shown = { ...LANDABLE, more: { isMergeQueueEnabled: true } };
    queuing.shows(queued, inQueue);
    queuing.shows(queued, inQueue);
    queuing.shows(queued, inQueue);
    answer(
      queuing.g.world.http,
      graphqlOk({ enqueuePullRequest: { mergeQueueEntry: { position: 1 } } }),
    );
    await queuing.look();
    const atQueue = queuing.stepOf(await queuing.flow(), "shelf");
    queuing.shows(queued, { ...inQueue, state: "MERGED" });
    await queuing.look();
    const refusing = loopGarden();
    const refused = await fixerOf(refusing);
    const no = (): void =>
      answer(
        refusing.g.world.http,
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
    Array.from({ length: 3 }).forEach(() => refusing.shows(refused, inQueue));
    no();
    await refusing.look();
    Array.from({ length: 3 }).forEach(() => refusing.shows(refused, inQueue));
    no();
    await refusing.look();
    const told = mailedTo(refusing, refused).filter((one) =>
      one.startsWith("GitHub did not merge"),
    );
    const enqueues = refusing.g.world.http
      .sent()
      .filter(
        (one) =>
          one.url === GRAPHQL &&
          new TextDecoder().decode(one.body).includes("enqueuePullRequest"),
      ).length;
    expect([
      atQueue,
      queuing.stepOf(await queuing.flow(), "shelf"),
      told.length,
      told[0]?.includes("Pull request is not mergeable"),
      landsAsked(refusing).length,
      enqueues,
    ]).toEqual(["in merge queue", "landed", 1, true, 1, 1] as never);
  });

  test("GitHub refusing a plain merge tells its holder once a head, in GitHub's words, and raises one ask; the look after at that head sends no merge again, and once the person answers the next look tries it again", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const refusedOnce = (): void => {
      Array.from({ length: 3 }).forEach(() => loop.shows(built, LANDABLE));
      loop.g.world.http.respond(
        "PUT",
        MERGE,
        status(
          405,
          [],
          JSON.stringify({ message: "Pull request is not mergeable" }),
        ),
      );
    };
    refusedOnce();
    await loop.look();
    loop.shows(built, LANDABLE);
    await loop.look();
    const held = [
      merges(loop).length,
      mailedTo(loop, built).filter((one) =>
        one.startsWith("GitHub did not merge"),
      ),
      landsAsked(loop).map((one) =>
        one.includes(githubNoReason("Pull request is not mergeable")),
      ),
    ];
    doneOf(
      await loop.g.answer(
        loop.g
          .record()
          .asks.find((one) => one.key?.startsWith("lands-by-you-") === true)!
          .id,
        "I do it",
      ),
    );
    Array.from({ length: 3 }).forEach(() => loop.shows(built, LANDABLE));
    loop.g.world.http.respond(
      "PUT",
      MERGE,
      ok({ merged: true, sha: loop.heads.get(built)! }),
    );
    await loop.look();
    expect([held, merges(loop).length]).toEqual([
      [
        1,
        [
          notMergedLetter(
            LINK,
            loop.heads.get(built)!,
            "Pull request is not mergeable",
          ),
        ],
        [true],
      ],
      2,
    ] as never);
  });

  test("not yet: an approvals: 2 block with one approval at its head sends no merge, raises no ask and tells nobody; with two, the next look merges", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    loop.shows(built, LANDABLE);
    mutated(loop);
    commented(loop, 2);
    doneOf(
      await pressed(loop, "pr.block", {
        owner: "o",
        repo: "r",
        number: 1,
        by: "approvals: 2",
      }),
    );
    const blocked: Shown = { ...LANDABLE, isDraft: true };
    Array.from({ length: 2 }).forEach(() => loop.shows(built, blocked));
    await loop.look();
    const waited = [
      merges(loop),
      landsAsked(loop),
      mailedTo(loop, built).filter((one) =>
        one.startsWith("GitHub did not merge"),
      ),
    ];
    const two = {
      reviews: startOf(
        ["ana", "kim"].map((login, n) => ({
          id: `R${n}`,
          author: { __typename: "User", login },
          authorAssociation: "MEMBER",
          state: "APPROVED",
          body: "",
          commit: { oid: loop.heads.get(built)! },
        })),
      ),
    };
    loop.shows(built, { ...blocked, more: two });
    mutated(loop);
    commented(loop, 2);
    doneOf(
      await pressed(loop, "pr.keepBlocks", {
        owner: "o",
        repo: "r",
        number: 1,
        from: { kind: "github" },
      }),
    );
    Array.from({ length: 3 }).forEach(() =>
      loop.shows(built, { ...LANDABLE, more: two }),
    );
    loop.g.world.http.respond(
      "PUT",
      MERGE,
      ok({ merged: true, sha: loop.heads.get(built)! }),
    );
    await loop.look();
    expect([waited, merges(loop).length]).toEqual([[[], [], []], 1] as never);
  });

  test("a draft that waits only for a person's review is readied for it once, merges nothing, and a draft pressed again meanwhile asks the person nothing", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const asked: Shown = {
      ...LANDABLE,
      isDraft: true,
      more: {
        reviewRequests: { nodes: [{ requestedReviewer: { login: "kim" } }] },
      },
    };
    Array.from({ length: 2 }).forEach(() => loop.shows(built, asked));
    commented(loop, 1);
    doneOf(
      await pressed(loop, "pr.block", {
        owner: "o",
        repo: "r",
        number: 1,
        by: "review: kim",
      }),
    );
    Array.from({ length: 3 }).forEach(() => loop.shows(built, asked));
    mutated(loop);
    await loop.look();
    const readied = loop.readies();
    Array.from({ length: 2 }).forEach(() => loop.shows(built, asked));
    await loop.look();
    expect([readied, loop.readies(), merges(loop), landsAsked(loop)]).toEqual([
      1,
      1,
      [],
      [],
    ] as never);
  });

  test("while pr.ready keeps a draft whose auto-merge is still on, the look goes on: the garden's head is told of the change request that stands", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    loop.g.roster.put({
      ...loop.entry(built)!,
      owing: "nothing",
      state: { kind: "idle" },
    });
    const held: Shown = {
      ...LANDABLE,
      isDraft: true,
      more: {
        ...heldOnGitHub(loop.heads.get(built)!),
        reviewRequests: { nodes: [{ requestedReviewer: { login: "lee" } }] },
      },
    };
    Array.from({ length: 2 }).forEach(() => loop.shows(built, held));
    commented(loop, 1);
    doneOf(
      await pressed(loop, "pr.block", {
        owner: "o",
        repo: "r",
        number: 1,
        by: "review: lee",
      }),
    );
    const before = loop.toHead().length;
    Array.from({ length: 3 }).forEach(() =>
      loop.shows(built, {
        ...held,
        more: {
          ...held.more,
          autoMergeRequest: {
            enabledAt: "2026-01-04T00:00:00Z",
            mergeMethod: "SQUASH",
          },
        },
      }),
    );
    await loop.look();
    const told = loop.toHead().slice(before);
    expect([loop.readies(), told.length]).toEqual([0, 1]);
    expect(told[0]).toContain("@kim");
  });

  test("not yet: approved by one person and waiting for another's review, it sends no merge; once that review is in, the next look merges", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const by = (id: string, login: string, state: string): Json => ({
      id,
      author: { __typename: "User", login },
      authorAssociation: "MEMBER",
      state,
      submittedAt: new Date(loop.g.clock.now()).toISOString(),
      body: "",
      commit: { oid: loop.heads.get(built)! },
    });
    const asked = {
      reviews: startOf([by("R0", "ana", "APPROVED")]),
      reviewRequests: { nodes: [{ requestedReviewer: { login: "kim" } }] },
    };
    Array.from({ length: 2 }).forEach(() =>
      loop.shows(built, { ...LANDABLE, more: asked }),
    );
    commented(loop, 2);
    doneOf(
      await pressed(loop, "pr.block", {
        owner: "o",
        repo: "r",
        number: 1,
        by: "review: kim",
      }),
    );
    Array.from({ length: 2 }).forEach(() =>
      loop.shows(built, { ...LANDABLE, more: asked }),
    );
    await loop.look();
    const waited = merges(loop).length;
    const reviewed = {
      reviews: startOf([
        by("R0", "ana", "APPROVED"),
        by("R1", "kim", "APPROVED"),
      ]),
    };
    loop.shows(built, { ...LANDABLE, more: reviewed });
    commented(loop, 2);
    doneOf(
      await pressed(loop, "pr.keepBlocks", {
        owner: "o",
        repo: "r",
        number: 1,
        from: { kind: "github" },
      }),
    );
    Array.from({ length: 3 }).forEach(() =>
      loop.shows(built, { ...LANDABLE, more: reviewed }),
    );
    loop.g.world.http.respond(
      "PUT",
      MERGE,
      ok({ merged: true, sha: loop.heads.get(built)! }),
    );
    await loop.look();
    expect([waited, merges(loop).length]).toEqual([0, 1]);
  });

  test("only the person: their Draft press with nothing named, after the look readied it, is not undone: no ready again and no merge, and one ask at that head", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const drafted: Shown = { ...LANDABLE, isDraft: true };
    Array.from({ length: 3 }).forEach(() => loop.shows(built, drafted));
    mutated(loop);
    await loop.look();
    loop.shows(built, LANDABLE);
    mutated(loop);
    doneOf(
      await pressed(loop, "pr.draft", {
        owner: "o",
        repo: "r",
        number: 1,
        blockedBy: "",
      }),
    );
    Array.from({ length: 2 }).forEach(() => loop.shows(built, drafted));
    await loop.look();
    Array.from({ length: 2 }).forEach(() => loop.shows(built, drafted));
    await loop.look();
    const asked = landsAsked(loop);
    expect([
      loop.readies(),
      merges(loop),
      asked.length,
      asked[0]?.includes(BACK_TO_DRAFT),
    ]).toEqual([1, [], 1, true] as never);
  });

  test("a merge pr.merge itself refuses, its own read disagreeing with the look's, is a wait: no merge or queue is sent, nobody is told and no ask is raised", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const inQueue: Shown = { ...LANDABLE, more: { isMergeQueueEnabled: true } };
    loop.shows(built, inQueue);
    loop.shows(built, inQueue);
    loop.shows(built, { ...inQueue, approved: false });
    await loop.look();
    const enqueued = loop.g.world.http
      .sent()
      .filter(
        (one) =>
          one.url === GRAPHQL &&
          new TextDecoder().decode(one.body).includes("enqueuePullRequest"),
      ).length;
    expect([
      merges(loop),
      enqueued,
      mailedTo(loop, built).filter((one) =>
        one.startsWith("GitHub did not merge"),
      ),
      landsAsked(loop),
    ]).toEqual([[], 0, [], []] as never);
  });

  test("a pull request GitHub takes out of the merge queue at the head it joined at is not queued again: its holder is told once, one ask stands and it waits on the person; once they answer, the next look joins the queue again", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const inQueue: Shown = { ...LANDABLE, more: { isMergeQueueEnabled: true } };
    const enqueues = (): number =>
      loop.g.world.http
        .sent()
        .filter(
          (one) =>
            one.url === GRAPHQL &&
            new TextDecoder().decode(one.body).includes("enqueuePullRequest"),
        ).length;
    const joined = async (): Promise<void> => {
      Array.from({ length: 3 }).forEach(() => loop.shows(built, inQueue));
      answer(
        loop.g.world.http,
        graphqlOk({ enqueuePullRequest: { mergeQueueEntry: { position: 1 } } }),
      );
      await loop.look();
    };
    await joined();
    loop.shows(built, {
      ...inQueue,
      more: { isMergeQueueEnabled: true, mergeQueueEntry: { position: 1 } },
    });
    await loop.look();
    const standing = [enqueues(), loop.stepOf(await loop.flow(), "shelf")];
    loop.shows(built, inQueue);
    await loop.look();
    loop.shows(built, inQueue);
    await loop.look();
    const left = [
      enqueues(),
      loop.stepOf(await loop.flow(), "shelf"),
      mailedTo(loop, built).filter((one) => one.includes(DEQUEUED)).length,
      landsAsked(loop).length,
    ];
    doneOf(
      await loop.g.answer(
        loop.g
          .record()
          .asks.find((one) => one.key?.startsWith("lands-by-you-") === true)!
          .id,
        "I do it",
      ),
    );
    await joined();
    expect([
      standing,
      left,
      enqueues(),
      loop.stepOf(await loop.flow(), "shelf"),
    ]).toEqual([
      [1, "in merge queue"],
      [1, "waits on you", 1, 1],
      2,
      "in merge queue",
    ] as never);
  });

  test("a pull request on the garden's train waits for the person: no merge is sent and no ask is raised", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    loop.shows(built, LANDABLE);
    loop.shows(built, LANDABLE);
    doneOf(
      await loop.lead.call("seam.ask", {
        call: "pr.trainAdd",
        input: { owner: "o", repo: "r", number: 1 },
      }),
    );
    Array.from({ length: 3 }).forEach(() => loop.shows(built, LANDABLE));
    loop.g.world.http.respond(
      "PUT",
      MERGE,
      ok({ merged: true, sha: loop.heads.get(built)! }),
    );
    await loop.look();
    expect([merges(loop), landsAsked(loop)]).toEqual([[], []] as never);
  });

  const endedFixer = async (): Promise<{
    readonly loop: ReturnType<typeof loopGarden>;
    readonly built: TendyId;
  }> => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await loop.g.leave(built, { kind: "person" });
    loop.g.world.http.respond(
      "PUT",
      MERGE,
      ok({ merged: true, sha: loop.heads.get(built)! }),
    );
    return { loop, built };
  };

  const lookedAs = async (
    loop: ReturnType<typeof loopGarden>,
    built: TendyId,
    shown: Shown,
    times: number,
  ): Promise<Json> => {
    Array.from({ length: times }).forEach(() => loop.shows(built, shown));
    await loop.look();
    return loop.stepOf(await loop.flow(), "shelf");
  };

  const openOf = (loop: ReturnType<typeof loopGarden>): readonly string[] => {
    const open = loop.lead.openAsks();
    return open.kind === "asks" ? open.asks.map((one) => one.key) : [];
  };

  const endedAsked = (
    loop: ReturnType<typeof loopGarden>,
    built: TendyId,
  ): readonly string[] =>
    loop
      .asked(builderEndedKey(1, loop.heads.get(built)!))
      .map((one) => one.context);

  test("approved, green and held by nothing after its Fixer ended, the look does not merge it: one ask offers to merge it or leave it; once raised, a look asks GitHub only for the pull request; Leave it merges nothing, and merged by the person it reads landed", async () => {
    const { loop, built } = await endedFixer();
    const first = await lookedAs(loop, built, LANDABLE, 2);
    const before = loop.g.world.http.sent().length;
    const second = await lookedAs(loop, built, LANDABLE, 1);
    const sent = loop.g.world.http.sent().length - before;
    const raised = loop.asked(builderEndedKey(1, loop.heads.get(built)!));
    doneOf(await loop.g.answer(raised[0]!.id, "Leave it"));
    const answered = await lookedAs(loop, built, LANDABLE, 1);
    const after = await lookedAs(loop, built, LANDABLE, 1);
    const merged = await lookedAs(
      loop,
      built,
      { ...LANDABLE, state: "MERGED" },
      1,
    );
    const words = builderEndedTrouble(
      PULL_ONE,
      loop.heads.get(built)!,
      loop.heads.get(built)!,
      [],
      0,
    );
    expect([
      raised.map((one) => one.context === words.context),
      raised.map((one) =>
        questionsOf(one)[0]!.options.map((option) => option.label),
      ),
      [first, second, answered, after, merged],
      sent,
      loop.asked(builderEndedKey(1, loop.heads.get(built)!)).length,
      merges(loop),
      landsAsked(loop),
      loop.readies(),
    ]).toEqual([
      [true],
      [["Merge it", "Leave it"]],
      ["waits on you", "waits on you", "approved", "approved", "landed"],
      1,
      1,
      [],
      [],
      0,
    ] as never);
  });

  test("Merge it, picked on the ask a Fixer ended raised, merges it once by squash at the head it was asked at, as the person's word through the head; again it sends no second merge, at a head it moved from it is refused, and the head's agent cannot merge it", async () => {
    const { loop, built } = await endedFixer();
    await lookedAs(loop, built, LANDABLE, 2);
    const at = loop.heads.get(built)!;
    const raised = loop.asked(builderEndedKey(1, at));
    const routed = await loop.lead.call("build-and-land.merge", {
      number: 1,
      head: at,
    });
    const moved = await loop.g
      .press(loop.head)
      .call("build-and-land.merge", { number: 1, head: BASE });
    Array.from({ length: 2 }).forEach(() => loop.shows(built, LANDABLE));
    const picked = await loop.g.answer(raised[0]!.id, "Merge it");
    loop.shows(built, { ...LANDABLE, state: "MERGED" });
    const again = await loop.g
      .press(loop.head)
      .call("build-and-land.merge", { number: 1, head: at });
    const step = await lookedAs(
      loop,
      built,
      { ...LANDABLE, state: "MERGED" },
      1,
    );
    expect([
      refusedAs(routed),
      refusedAs(moved),
      picked.kind,
      again.kind,
      merges(loop),
      step,
      loop.asked(builderEndedKey(1, at)).length,
    ]).toEqual([
      ["denied", PICKED_BY_THE_PERSON],
      ["invalid", MOVED_SINCE_ASKED],
      "done",
      "done",
      [{ merge_method: "squash", sha: at }],
      "landed",
      1,
    ] as never);
  });

  test("Merge it, picked while a push lands between Build and land's read and the merge, merges nothing: the merge names the head the person was asked about, and GitHub shows another", async () => {
    const { loop, built } = await endedFixer();
    await lookedAs(loop, built, LANDABLE, 2);
    const at = loop.heads.get(built)!;
    const ask = loop.asked(builderEndedKey(1, at))[0]!.id;
    loop.shows(built, LANDABLE);
    loop.heads.set(built, loop.g.commitIn(built));
    loop.shows(built, LANDABLE);
    const picked = await loop.g.answer(ask, "Merge it");
    expect([
      picked.kind === "refused" ? picked.refusal.kind.kind : picked.kind,
      merges(loop),
    ]).toEqual(["invalid", []] as never);
  });

  test("Merge it, picked after CI turned red or an adr label landed, merges nothing: pr.merge's refusal is the answer, and the ask stands with Leave it still to pick", async () => {
    const pickedOn = async (shown: Shown): Promise<readonly Json[]> => {
      const { loop, built } = await endedFixer();
      await lookedAs(loop, built, LANDABLE, 2);
      const ask = loop.asked(builderEndedKey(1, loop.heads.get(built)!))[0]!.id;
      Array.from({ length: 2 }).forEach(() => loop.shows(built, shown));
      const picked = await loop.g.answer(ask, "Merge it");
      const stands = openOf(loop);
      const left = await loop.g.answer(ask, "Leave it");
      return [
        picked.kind === "refused" ? picked.refusal.kind.kind : picked.kind,
        stands,
        left.kind,
        merges(loop),
      ];
    };
    const red = await pickedOn({
      ...LANDABLE,
      more: {
        commits: {
          nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }],
        },
      },
    });
    const adr = await pickedOn({
      ...LANDABLE,
      more: { labels: { nodes: [{ name: "adr" }] } },
    });
    expect(
      [red, adr].map((one) => [
        one[0],
        (one[1] as readonly string[]).length,
        one[2],
        one[3],
      ]),
    ).toEqual([
      ["denied", 1, "done", []],
      ["denied", 1, "done", []],
    ] as never);
  });

  test("Merge it on a base that merges through a queue joins it once, though picked and called again while it waits there; taken out of the queue, one new ask names that, offers only Leave it, and nothing merges", async () => {
    const { loop, built } = await endedFixer();
    const inQueue: Shown = { ...LANDABLE, more: { isMergeQueueEnabled: true } };
    const enqueues = (): number =>
      loop.g.world.http
        .sent()
        .filter(
          (one) =>
            one.url === GRAPHQL &&
            new TextDecoder().decode(one.body).includes("enqueuePullRequest"),
        ).length;
    await lookedAs(loop, built, inQueue, 2);
    const at = loop.heads.get(built)!;
    Array.from({ length: 2 }).forEach(() => loop.shows(built, inQueue));
    answer(
      loop.g.world.http,
      graphqlOk({ enqueuePullRequest: { mergeQueueEntry: { position: 1 } } }),
    );
    const picked = await loop.g.answer(
      loop.asked(builderEndedKey(1, at))[0]!.id,
      "Merge it",
    );
    const waits: Shown = {
      ...inQueue,
      more: { isMergeQueueEnabled: true, mergeQueueEntry: { position: 1 } },
    };
    Array.from({ length: 2 }).forEach(() => loop.shows(built, waits));
    const again = await loop.g
      .press(loop.head)
      .call("build-and-land.merge", { number: 1, head: at });
    const queued = await lookedAs(loop, built, waits, 1);
    const left = await lookedAs(loop, built, inQueue, 1);
    await lookedAs(loop, built, inQueue, 2);
    const asks = loop.asked(builderEndedKey(1, at));
    expect([
      picked.kind,
      again.kind,
      enqueues(),
      queued,
      left,
      asks.length,
      asks.at(-1)?.context.includes(githubNoReason(DEQUEUED)),
      questionsOf(asks.at(-1)!)[0]!.options.map((one) => one.label),
      merges(loop),
    ]).toEqual([
      "done",
      "done",
      1,
      "in merge queue",
      "approved",
      2,
      true,
      ["Leave it"],
      [],
    ] as never);
  });

  test("an ask a Fixer ended raised that names what only the person clears, or stands at a head pushed after approval, offers only Leave it", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const adr: Shown = {
      ...LANDABLE,
      isDraft: true,
      more: { labels: { nodes: [{ name: "adr" }] } },
    };
    await lookedAs(loop, built, adr, 2);
    await loop.g.leave(built, { kind: "person" });
    await lookedAs(loop, built, adr, 2);
    const at = loop.heads.get(built)!;
    const pushed = loop.g.commitIn(built);
    loop.heads.set(built, pushed);
    await lookedAs(loop, built, LANDABLE, 2);
    const optionsOf = (head: string) =>
      loop
        .asked(builderEndedKey(1, head))
        .map((one) =>
          questionsOf(one)[0]!.options.map((option) => option.label),
        );
    expect([optionsOf(at), optionsOf(pushed), merges(loop)]).toEqual([
      [["Leave it"]],
      [["Leave it"]],
      [],
    ] as never);
  });

  test("approved by Tend's Reviewer but by no person, its Fixer ended, one ask names the missing approval, since nobody else will get it, and nothing merges", async () => {
    const { loop, built } = await endedFixer();
    const unapproved: Shown = { ...LANDABLE, approved: false };
    await lookedAs(loop, built, unapproved, 2);
    const step = await lookedAs(loop, built, unapproved, 1);
    expect([
      endedAsked(loop, built).map((one) =>
        one.includes(
          "- its approval is of an older head: a person must approve the head",
        ),
      ),
      step,
      merges(loop),
    ]).toEqual([[true], "waits on you", []] as never);
  });

  test("conflicting with its base, its Fixer ended, one ask names the conflict; while GitHub has not worked out whether it merges, or CI is still running, none is raised, and one is once CI is green", async () => {
    const conflicting = await endedFixer();
    await lookedAs(
      conflicting.loop,
      conflicting.built,
      { ...LANDABLE, more: { mergeable: "CONFLICTING" } },
      2,
    );
    const pending = await endedFixer();
    await lookedAs(
      pending.loop,
      pending.built,
      { ...LANDABLE, ci: "PENDING" },
      1,
    );
    await lookedAs(
      pending.loop,
      pending.built,
      { ...LANDABLE, more: { mergeable: "UNKNOWN" } },
      1,
    );
    const unraised = endedAsked(pending.loop, pending.built).length;
    await lookedAs(pending.loop, pending.built, LANDABLE, 2);
    expect([
      endedAsked(conflicting.loop, conflicting.built).map((one) =>
        one.includes("- it conflicts with main"),
      ),
      unraised,
      endedAsked(pending.loop, pending.built).length,
      merges(conflicting.loop),
      merges(pending.loop),
    ]).toEqual([[true], 0, 1, [], []] as never);
  });

  test("GitHub refused to merge it at this head, then its Fixer ended: the one ask still names GitHub's no, and the ask it replaces is closed", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    Array.from({ length: 3 }).forEach(() => loop.shows(built, LANDABLE));
    loop.g.world.http.respond(
      "PUT",
      MERGE,
      status(
        405,
        [],
        JSON.stringify({ message: "Pull request is not mergeable" }),
      ),
    );
    await loop.look();
    await loop.g.leave(built, { kind: "person" });
    await lookedAs(loop, built, LANDABLE, 2);
    expect([
      endedAsked(loop, built).map((one) =>
        one.includes(githubNoReason("Pull request is not mergeable")),
      ),
      openOf(loop),
      merges(loop).length,
    ]).toEqual([
      [true],
      [builderEndedKey(1, loop.heads.get(built)!)],
      1,
    ] as never);
  });

  test("a Tendy that takes it after its Fixer ended tends it now: the ask that said nobody carries it is closed, and none is raised again", async () => {
    const { loop, built } = await endedFixer();
    await lookedAs(loop, built, LANDABLE, 2);
    const raised = openOf(loop);
    const started = await loop.lead.start({
      role: "fixer",
      parent: actsFor(loop.lead.caller),
      name: "Kettle",
      brief: "Fix the shelf.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    doneOf(
      await loop.g
        .tendOf(String(doneOf(started).started) as TendyId)
        .call("seam.take", { owner: "o", repo: "r", number: 1 }),
    );
    await lookedAs(loop, built, LANDABLE, 1);
    await lookedAs(loop, built, LANDABLE, 1);
    expect([
      raised,
      openOf(loop),
      endedAsked(loop, built).length,
      merges(loop),
    ]).toEqual([
      [builderEndedKey(1, loop.heads.get(built)!)],
      [],
      1,
      [],
    ] as never);
  });

  test("a draft whose Fixer ended is not marked ready: its one ask says it is still a draft, and nothing merges", async () => {
    const { loop, built } = await endedFixer();
    const drafted: Shown = { ...LANDABLE, isDraft: true };
    await lookedAs(loop, built, drafted, 2);
    await lookedAs(loop, built, drafted, 1);
    const raised = loop.asked(builderEndedKey(1, loop.heads.get(built)!));
    expect([
      loop.readies(),
      raised.length,
      raised[0]?.context.includes(STILL_DRAFT),
      merges(loop),
      landsAsked(loop),
    ]).toEqual([0, 1, true, [], []] as never);
  });

  test("what only the person can clear, once its Fixer ended, is named in its one ask: the land ask raised before it ended is closed, and one ask stands", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await heldByPerson(loop, built);
    await lookedAs(loop, built, HELD, 2);
    await loop.g.leave(built, { kind: "person" });
    const step = await lookedAs(loop, built, HELD, 2);
    const raised = loop.asked(builderEndedKey(1, loop.heads.get(built)!));
    expect([
      landsAsked(loop).length,
      openOf(loop),
      raised[0]?.context.includes(
        "waits for the person: write the release note",
      ),
      merges(loop),
      step,
    ]).toEqual([
      1,
      [builderEndedKey(1, loop.heads.get(built)!)],
      true,
      [],
      "waits on you",
    ] as never);
  });

  test("a head pushed after its Fixer ended was never reviewed: the ask at the approved head is closed, one ask at the new head says nobody reviews or merges it, nothing merges, and once answered the board reads it stopped", async () => {
    const { loop, built } = await endedFixer();
    const before = await lookedAs(loop, built, LANDABLE, 2);
    const asked = openOf(loop);
    const reviewed = loop.heads.get(built)!;
    const pushed = loop.g.commitIn(built);
    loop.heads.set(built, pushed);
    const moved = await lookedAs(loop, built, LANDABLE, 1);
    const again = await lookedAs(loop, built, LANDABLE, 1);
    const raised = loop.asked(builderEndedKey(1, pushed));
    doneOf(await loop.g.answer(raised[0]!.id, "Leave it"));
    const left = await lookedAs(loop, built, LANDABLE, 1);
    expect([
      before,
      asked,
      raised.map((one) => one.context),
      [moved, again, left],
      openOf(loop),
      merges(loop),
      loop.readies(),
    ]).toEqual([
      "waits on you",
      [builderEndedKey(1, reviewed)],
      [builderEndedTrouble(PULL_ONE, pushed, reviewed, [], 0).context],
      ["waits on you", "waits on you", "stopped"],
      [],
      [],
      0,
    ] as never);
  });

  test("a taken pull request whose Fixer ended raises no ask that its Builder ended", async () => {
    const loop = loopGarden();
    const { g, lead, look } = loop;
    const started = await lead.start({
      role: "fixer",
      parent: actsFor(lead.caller),
      name: "Kettle",
      brief: "Fix the kettle.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const fixer = String(doneOf(started).started) as TendyId;
    doneOf(await loop.takes(fixer, { owner: "o", repo: "r", number: 1 }));
    const offered = g.offer(REMOTE);
    const shown = detailOf(
      {
        ...pull(1, 1),
        id: "PR1",
        headRefOid: offered.commit,
        baseRefOid: BASE,
        isDraft: false,
        commits: {
          nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }],
        },
      },
      { login: TEND },
    );
    Array.from({ length: 2 }).forEach(() => answer(g.world.http, shown));
    doneOf(
      await lead.call("build-and-land.take", {
        tendy: fixer,
        owner: "o",
        repo: "r",
        number: 1,
      }),
    );
    const reviewer = loop.reviewers()[0]!;
    answer(g.world.http, shown);
    g.world.http.respond(
      "POST",
      `${PULLS}/1/reviews`,
      ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }),
    );
    doneOf(
      await g.tendOf(reviewer).call("review.post", {
        head: offered.commit,
        verdict: "approve",
        summary: "Ran the kettle tests.",
        findings: [],
      }),
    );
    await g.leave(fixer, { kind: "person" });
    Array.from({ length: 3 }).forEach(() => answer(g.world.http, shown));
    await look();
    await look();
    expect([
      loop.asked(builderEndedKey(1, offered.commit)).length,
      merges(loop),
    ]).toEqual([0, []] as never);
  });

  test("a loop kept before its later fields were, its Fixer ended, still settles and raises its one ask", async () => {
    const { loop, built } = await endedFixer();
    const older = defineToolkit({
      id: "build-and-land",
      name: "Build and land",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        older: {
          says: "Keeps each loop as an older Tend kept it.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend) => {
            const later = [
              "askedAt",
              "toldAt",
              "readiedAt",
              "handedBackAt",
              "adr",
            ];
            for (const key of await tend.store.keys())
              await tend.store.update(key, (now) =>
                now !== null && typeof now === "object" && !Array.isArray(now)
                  ? Object.fromEntries(
                      Object.entries(now).filter(
                        ([field]) => !later.includes(field),
                      ),
                    )
                  : now,
              );
            return done("kept", true);
          },
        },
      },
      listens: [],
      base: false,
      supervises: null,
      words: {},
      publishes: {},
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    loop.g.swap({ kind: "toolkit", toolkit: older });
    doneOf(
      await loop.lead.call("seam.ask", {
        call: "build-and-land.older",
        input: {},
      }),
    );
    loop.g.swap({ kind: "toolkit", toolkit: buildAndLand });
    const step = await lookedAs(loop, built, LANDABLE, 2);
    expect([
      loop.asked(builderEndedKey(1, loop.heads.get(built)!)).length,
      step,
    ]).toEqual([1, "waits on you"] as never);
  });

  const adrOf = (shown: Shown): Shown => ({
    ...shown,
    more: { ...(shown.more ?? {}), labels: { nodes: [{ name: "adr" }] } },
  });

  const ADR_READY = adrOf(LANDABLE);

  const PICK = 3;

  const adrAsked = (loop: ReturnType<typeof loopGarden>, at: string) =>
    loop.asked(adrAskKey("o", "r", 1, at));

  const optionsOf = (asks: ReturnType<typeof adrAsked>): readonly Json[] =>
    asks.map((one) =>
      questionsOf(one)[0]!.options.map((option) => [option.label, option.lean]),
    );

  const pushedBeforeGates = (
    loop: ReturnType<typeof loopGarden>,
    built: TendyId,
  ) => {
    loop.shows(built, ADR_READY);
    loop.heads.set(built, loop.g.commitIn(built));
    loop.shows(built, ADR_READY);
  };

  test.each(["working", "ended"])(
    "a push before the gates are read with the Fixer %s raises no ask for the old head",
    async (state) => {
      const loop = loopGarden();
      const built = await fixerOf(loop);
      if (state === "ended") await loop.g.leave(built, { kind: "person" });
      pushedBeforeGates(loop, built);
      await loop.look();
      expect([openOf(loop), loop.readies(), merges(loop)]).toEqual([
        [],
        0,
        [],
      ] as never);
    },
  );

  test("a push before the gates are read invalidates the person's consent to merge the old head", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await lookedAs(loop, built, ADR_READY, 2);
    const ask = adrAsked(loop, loop.heads.get(built)!)[0]!;
    pushedBeforeGates(loop, built);
    const picked = await loop.g.answer(ask.id, "Merge it");
    expect([refusedAs(picked), merges(loop)]).toEqual([
      ["invalid", MOVED_SINCE_ASKED],
      [],
    ] as never);
  });

  test("an ADR the loop approved, ready and held by nothing else, raises one ask to merge it or leave it, leaning neither way, and merges nothing by itself; the same head asks no second time", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await lookedAs(loop, built, ADR_READY, 2);
    const step = await lookedAs(loop, built, ADR_READY, 2);
    const at = loop.heads.get(built)!;
    expect([
      optionsOf(adrAsked(loop, at)),
      landsAsked(loop),
      merges(loop),
      step,
    ]).toEqual([
      [
        [
          ["Merge it", false],
          ["Leave it", false],
        ],
      ],
      [],
      [],
      "waits on you",
    ] as never);
  });

  test("Merge it, picked on the ADR's ask, merges it once by squash at the head asked about; the head's agent, and the person's call not picked on that ask, merge nothing", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await lookedAs(loop, built, ADR_READY, 2);
    const at = loop.heads.get(built)!;
    const input = { owner: "o", repo: "r", number: 1, head: at };
    const routed = await loop.lead.call("build-and-land.mergeAdr", input);
    const unasked = await loop.g
      .press(loop.head)
      .call("build-and-land.mergeAdr", input);
    Array.from({ length: PICK }).forEach(() => loop.shows(built, ADR_READY));
    loop.g.world.http.respond("PUT", MERGE, ok({ merged: true, sha: at }));
    const picked = await loop.g.answer(adrAsked(loop, at)[0]!.id, "Merge it");
    const step = await lookedAs(
      loop,
      built,
      { ...ADR_READY, state: "MERGED" },
      1,
    );
    expect([
      refusedAs(routed),
      refusedAs(unasked),
      picked.kind,
      merges(loop),
      step,
    ]).toEqual([
      ["denied", PICKED_BY_THE_PERSON],
      ["denied", PICKED_BY_THE_PERSON],
      "done",
      [{ merge_method: "squash", sha: at }],
      "landed",
    ] as never);
  });

  for (const [during, queued] of [
    ["gates", false],
    ["final read", false],
    ["final read", true],
  ] as const) {
    test(`a different Fixer taking the ADR during the ${during} stops the person's ${queued ? "enqueue" : "merge"}`, async () => {
      const loop = loopGarden();
      const built = await fixerOf(loop);
      const at = loop.heads.get(built)!;
      const shown = adrOf({
        ...LANDABLE,
        more: { isMergeQueueEnabled: queued },
      });
      await lookedAs(loop, built, shown, 2);
      const { g, lead } = loop;
      const started = await lead.start({
        role: "fixer",
        parent: loop.head,
        name: "Kettle",
        brief: "Fix the shelf.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      });
      const next = String(doneOf(started).started) as TendyId;
      const ref = { owner: "o", repo: "r", number: 1 };
      const { send } = g.world.http;
      let reads = 0;
      g.world.http.send = async (request, signal) => {
        if (
          request.url === GRAPHQL &&
          ++reads === (during === "gates" ? 2 : 3)
        ) {
          await g.leave(built, { kind: "person" });
          doneOf(await loop.takes(next, ref));
        }
        return send(request, signal);
      };
      Array.from({ length: PICK }).forEach(() => loop.shows(built, shown));
      if (queued)
        answer(
          g.world.http,
          graphqlOk({
            enqueuePullRequest: { mergeQueueEntry: { position: 1 } },
          }),
        );
      else g.world.http.respond("PUT", MERGE, ok({ merged: true, sha: at }));
      const picked = await g.answer(adrAsked(loop, at)[0]!.id, "Merge it");
      const tender = doneOf(
        await lead.call("seam.ask", { call: "pr.tender", input: ref }),
      ).tender;
      const enqueued = g.world.http
        .sent()
        .some(
          (one) =>
            one.url === GRAPHQL &&
            new TextDecoder().decode(one.body).includes("enqueuePullRequest"),
        );
      expect([tender, refusedAs(picked)[0], merges(loop), enqueued]).toEqual([
        next,
        "denied",
        [],
        false,
      ] as never);
    });
  }

  test("a draft ADR is readied once by Tend with no ask; ready at the same head, one ask to merge it is raised and nothing merges without the person", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const draft = adrOf({ ...LANDABLE, isDraft: true });
    Array.from({ length: 3 }).forEach(() => loop.shows(built, draft));
    mutated(loop);
    await loop.look();
    const whileDraft = [loop.readies(), openOf(loop)];
    await lookedAs(loop, built, ADR_READY, 2);
    await lookedAs(loop, built, ADR_READY, 2);
    const at = loop.heads.get(built)!;
    expect([
      whileDraft,
      loop.readies(),
      openOf(loop),
      adrAsked(loop, at).length,
      merges(loop),
    ]).toEqual([[1, []], 1, [adrAskKey("o", "r", 1, at)], 1, []] as never);
  });

  test("a draft ADR still in the merge queue is not readied, and its one ask names the queue; a plain one that waits for a review is not readied either, and asks nothing", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const queued = { mergeQueueEntry: { position: 1 } };
    const adr = adrOf({ ...LANDABLE, isDraft: true, more: queued });
    await lookedAs(loop, built, adr, 3);
    await lookedAs(loop, built, adr, 3);
    const waiting = loopGarden();
    const waits = await fixerOf(waiting);
    const asked: Shown = {
      ...LANDABLE,
      isDraft: true,
      more: {
        reviewRequests: { nodes: [{ requestedReviewer: { login: "kim" } }] },
      },
    };
    Array.from({ length: 2 }).forEach(() => waiting.shows(waits, asked));
    commented(waiting, 1);
    doneOf(
      await pressed(waiting, "pr.block", {
        owner: "o",
        repo: "r",
        number: 1,
        by: "review: kim",
      }),
    );
    await lookedAs(
      waiting,
      waits,
      { ...asked, more: { ...asked.more, ...queued } },
      3,
    );
    const told = landsAsked(loop);
    expect([
      loop.readies(),
      told.length,
      told[0]?.includes("it is still in the merge queue"),
      waiting.readies(),
      landsAsked(waiting),
    ]).toEqual([0, 1, true, 0, []] as never);
  });

  test("a draft that pr.ready refuses because CI started again since the look read it is a wait: nobody is asked", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const draft: Shown = { ...LANDABLE, isDraft: true };
    Array.from({ length: 2 }).forEach(() => loop.shows(built, draft));
    loop.shows(built, { ...draft, ci: "PENDING" });
    await loop.look();
    expect([loop.readies(), landsAsked(loop)]).toEqual([0, []] as never);
  });

  test("a draft ADR whose auto-merge is on is not readied: one ask tells the person why, since GitHub could merge it without them", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const merging = adrOf({
      ...LANDABLE,
      isDraft: true,
      more: {
        autoMergeRequest: {
          enabledAt: "2026-01-04T00:00:00Z",
          mergeMethod: "SQUASH",
        },
      },
    });
    await lookedAs(loop, built, merging, 3);
    await lookedAs(loop, built, merging, 3);
    const asked = landsAsked(loop);
    expect([
      loop.readies(),
      merges(loop),
      asked.length,
      asked[0]?.includes("auto-merge is still on"),
    ]).toEqual([0, [], 1, true] as never);
  });

  test("Leave it on the ADR's ask merges nothing and asks nothing more at that head; a new head approved again raises one ask at it", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await lookedAs(loop, built, ADR_READY, 2);
    const at = loop.heads.get(built)!;
    doneOf(await loop.g.answer(adrAsked(loop, at)[0]!.id, "Leave it"));
    await lookedAs(loop, built, ADR_READY, 2);
    await lookedAs(loop, built, ADR_READY, 2);
    const declined = [adrAsked(loop, at).length, openOf(loop), merges(loop)];
    const reviewer = loop.reviewers()[0]!;
    loop.heads.set(built, loop.g.commitIn(built));
    await loop.provesAt(built, loop.heads.get(built)!);
    Array.from({ length: 2 }).forEach(() => loop.shows(built, ADR_READY));
    await loop.look();
    await postedOn(loop, reviewer, built, "approve");
    await lookedAs(loop, built, ADR_READY, 2);
    const next = loop.heads.get(built)!;
    expect([
      declined,
      adrAsked(loop, next).length,
      openOf(loop),
      merges(loop),
    ]).toEqual([[1, [], []], 1, [adrAskKey("o", "r", 1, next)], []] as never);
  });

  test("removing the ADR label cannot turn Leave it into an automatic merge or enqueue at the same head", async () => {
    for (const queue of [false, true]) {
      const loop = loopGarden();
      const built = await fixerOf(loop);
      await lookedAs(loop, built, ADR_READY, 2);
      const at = loop.heads.get(built)!;
      doneOf(await loop.g.answer(adrAsked(loop, at)[0]!.id, "Leave it"));
      const unlabeled = { ...LANDABLE, more: { isMergeQueueEnabled: queue } };
      Array.from({ length: 3 }).forEach(() => loop.shows(built, unlabeled));
      loop.g.world.http.respond("PUT", MERGE, ok({ merged: true, sha: at }));
      await loop.look();
      expect([
        merges(loop),
        openOf(loop),
        allSent(loop.g).some(
          (one) =>
            one.url === GRAPHQL &&
            JSON.stringify(one.body).includes("enqueuePullRequest"),
        ),
      ]).toEqual([[], [], false] as never);
    }
  });

  test("a decline during the label read survives withdrawal of the ADR offer", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const at = loop.heads.get(built)!;
    await lookedAs(loop, built, ADR_READY, 2);
    const { send } = loop.g.world.http;
    let reads = 0;
    loop.g.world.http.send = async (request, signal) => {
      if (request.url === GRAPHQL && ++reads === 2)
        doneOf(await loop.g.answer(adrAsked(loop, at)[0]!.id, "Leave it"));
      return send(request, signal);
    };
    await lookedAs(loop, built, LANDABLE, 2);
    loop.g.world.http.respond("PUT", MERGE, ok({ merged: true, sha: at }));
    await lookedAs(loop, built, LANDABLE, 3);
    expect([merges(loop), openOf(loop)]).toEqual([[], []] as never);
  });

  test("a Fixer relinquishing a PR withdraws its ADR offer even if the Fixer still lives", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await lookedAs(loop, built, ADR_READY, 2);
    const ref = { owner: "o", repo: "r", number: 1 };
    doneOf(
      await loop.lead.call("seam.ask", {
        call: "pr.leave",
        input: { ...ref, why: "A different Fixer is taking this." },
      }),
    );
    const started = await loop.lead.start({
      role: "fixer",
      parent: loop.head,
      name: "Kettle",
      brief: "Fix the shelf.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    doneOf(
      await loop.g
        .tendOf(String(doneOf(started).started) as TendyId)
        .call("seam.take", ref),
    );
    await lookedAs(loop, built, ADR_READY, 2);
    await lookedAs(loop, built, ADR_READY, 2);
    expect([openOf(loop), merges(loop)]).toEqual([[], []] as never);
  });

  test("consenting to queue an ADR after the Fixer ends is not a decline when GitHub drops it", async () => {
    const { loop, built } = await endedFixer();
    const at = loop.heads.get(built)!;
    const inQueue = adrOf({ ...LANDABLE, more: { isMergeQueueEnabled: true } });
    await lookedAs(loop, built, inQueue, 2);
    Array.from({ length: PICK }).forEach(() => loop.shows(built, inQueue));
    answer(
      loop.g.world.http,
      graphqlOk({ enqueuePullRequest: { mergeQueueEntry: { position: 1 } } }),
    );
    doneOf(await loop.g.answer(adrAsked(loop, at)[0]!.id, "Merge it"));
    await lookedAs(
      loop,
      built,
      adrOf({
        ...LANDABLE,
        more: { isMergeQueueEnabled: true, mergeQueueEntry: { position: 1 } },
      }),
      1,
    );
    await lookedAs(loop, built, inQueue, 1);
    await lookedAs(loop, built, inQueue, 2);
    expect(openOf(loop)).toEqual([builderEndedKey(1, at)]);
    expect(endedAsked(loop, built).at(-1)).toContain(githubNoReason(DEQUEUED));
    expect(merges(loop)).toEqual([]);
  });

  test("a new tender withdraws a live ADR offer and a later vacancy can raise it again", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const at = loop.heads.get(built)!;
    await lookedAs(loop, built, ADR_READY, 2);
    expect(openOf(loop)).toEqual([adrAskKey("o", "r", 1, at)]);
    await loop.g.leave(built, { kind: "person" });
    const started = await loop.lead.start({
      role: "fixer",
      parent: actsFor(loop.lead.caller),
      name: "Kettle",
      brief: "Fix the shelf.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const next = String(doneOf(started).started) as TendyId;
    doneOf(await loop.takes(next, { owner: "o", repo: "r", number: 1 }));
    await lookedAs(loop, built, ADR_READY, 1);
    expect(openOf(loop)).toEqual([]);
    await loop.g.leave(next, { kind: "person" });
    await lookedAs(loop, built, ADR_READY, 2);
    expect([openOf(loop), adrAsked(loop, at).length, merges(loop)]).toEqual([
      [adrAskKey("o", "r", 1, at)],
      2,
      [],
    ] as never);
  });

  test("the ADR's ask names it by its title, in its question and what it holds up", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const titled = {
      ...ADR_READY,
      more: { ...ADR_READY.more, title: "Keep lids in one place" },
    };
    await lookedAs(loop, built, titled, 2);
    const ask = adrAsked(loop, loop.heads.get(built)!)[0]!;
    expect([
      questionsOf(ask)[0]!.question,
      answersOf(ask.wants)?.holdsUp,
    ]).toEqual([
      "Should Tend merge the ADR “Keep lids in one place” (o/r#1)?",
      "“Keep lids in one place” (o/r#1), an ADR that merges only on your word",
    ]);
  });

  test("Merge it on an ADR's ask at a head it moved from merges nothing, and the look that sees the new head closes that ask", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await lookedAs(loop, built, ADR_READY, 2);
    const ask = adrAsked(loop, loop.heads.get(built)!)[0]!.id;
    loop.heads.set(built, loop.g.commitIn(built));
    loop.shows(built, ADR_READY);
    const picked = await loop.g.answer(ask, "Merge it");
    Array.from({ length: 2 }).forEach(() => loop.shows(built, ADR_READY));
    await loop.look();
    expect([refusedAs(picked), merges(loop), openOf(loop)]).toEqual([
      ["invalid", MOVED_SINCE_ASKED],
      [],
      [],
    ] as never);
  });

  test("a change request on GitHub that overtakes the ADR's ask closes it, and once it clears at the same head one ask is raised again", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const at = loop.heads.get(built)!;
    await lookedAs(loop, built, ADR_READY, 2);
    const first = openOf(loop);
    await lookedAs(
      loop,
      built,
      adrOf({ ...LANDABLE, more: heldOnGitHub(at) }),
      2,
    );
    const held = openOf(loop);
    await lookedAs(loop, built, ADR_READY, 2);
    expect([
      first,
      held,
      openOf(loop),
      adrAsked(loop, at).length,
      merges(loop),
    ]).toEqual([
      [adrAskKey("o", "r", 1, at)],
      [],
      [adrAskKey("o", "r", 1, at)],
      2,
      [],
    ] as never);
  });

  test("an ADR's ask is not raised while anything else holds it: a conflict, a missing approval, a block or the garden's train", async () => {
    const asksOn = async (
      shown: Shown,
      before?: (
        loop: ReturnType<typeof loopGarden>,
        built: TendyId,
      ) => Promise<void>,
    ): Promise<readonly Json[]> => {
      const loop = loopGarden();
      const built = await fixerOf(loop);
      if (before !== undefined) await before(loop, built);
      await lookedAs(loop, built, shown, 2);
      return [
        adrAsked(loop, loop.heads.get(built)!).length,
        merges(loop).length,
      ];
    };
    const conflict = await asksOn(
      adrOf({ ...LANDABLE, more: { mergeable: "CONFLICTING" } }),
    );
    const unapproved = await asksOn(adrOf({ ...LANDABLE, approved: false }));
    const trained = await asksOn(ADR_READY, async (loop, built) => {
      Array.from({ length: 2 }).forEach(() => loop.shows(built, ADR_READY));
      doneOf(
        await loop.lead.call("seam.ask", {
          call: "pr.trainAdd",
          input: { owner: "o", repo: "r", number: 1 },
        }),
      );
    });
    expect([conflict, unapproved, trained]).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
    ] as never);
  });

  test("Merge it on an ADR whose base merges through a queue joins the queue once at that head, and it reads in the merge queue", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const inQueue = adrOf({ ...LANDABLE, more: { isMergeQueueEnabled: true } });
    const enqueues = (): number =>
      loop.g.world.http
        .sent()
        .filter(
          (one) =>
            one.url === GRAPHQL &&
            new TextDecoder().decode(one.body).includes("enqueuePullRequest"),
        ).length;
    await lookedAs(loop, built, inQueue, 2);
    const at = loop.heads.get(built)!;
    Array.from({ length: PICK }).forEach(() => loop.shows(built, inQueue));
    answer(
      loop.g.world.http,
      graphqlOk({ enqueuePullRequest: { mergeQueueEntry: { position: 1 } } }),
    );
    const picked = await loop.g.answer(adrAsked(loop, at)[0]!.id, "Merge it");
    const queued = await lookedAs(
      loop,
      built,
      adrOf({
        ...LANDABLE,
        more: { isMergeQueueEnabled: true, mergeQueueEntry: { position: 1 } },
      }),
      1,
    );
    expect([picked.kind, enqueues(), queued, merges(loop)]).toEqual([
      "done",
      1,
      "in merge queue",
      [],
    ] as never);
  });

  test("an ADR whose Fixer ended, held by nothing else, raises the ADR's ask in place of the one its Builder ended raises, and Merge it merges it once at that head", async () => {
    const { loop, built } = await endedFixer();
    await lookedAs(loop, built, ADR_READY, 2);
    const at = loop.heads.get(built)!;
    const raised = [
      adrAsked(loop, at).length,
      loop.asked(builderEndedKey(1, at)).length,
    ];
    Array.from({ length: PICK }).forEach(() => loop.shows(built, ADR_READY));
    const picked = await loop.g.answer(adrAsked(loop, at)[0]!.id, "Merge it");
    expect([raised, picked.kind, merges(loop)]).toEqual([
      [1, 0],
      "done",
      [{ merge_method: "squash", sha: at }],
    ] as never);
  });

  test("a draft ADR whose Fixer ended is asked about as a draft; readied by the person at the same head, that ask closes and the ADR's ask is raised once", async () => {
    const { loop, built } = await endedFixer();
    const draft = adrOf({ ...LANDABLE, isDraft: true });
    await lookedAs(loop, built, draft, 2);
    await lookedAs(loop, built, draft, 1);
    const at = loop.heads.get(built)!;
    const drafted = [
      loop
        .asked(builderEndedKey(1, at))
        .map((one) =>
          questionsOf(one)[0]!.options.map((option) => option.label),
        ),
      adrAsked(loop, at).length,
    ];
    await lookedAs(loop, built, ADR_READY, 2);
    await lookedAs(loop, built, ADR_READY, 1);
    expect([
      drafted,
      openOf(loop),
      adrAsked(loop, at).length,
      loop.readies(),
      merges(loop),
    ]).toEqual([
      [[["Leave it"]], 0],
      [adrAskKey("o", "r", 1, at)],
      1,
      0,
      [],
    ] as never);
  });

  test("an ADR left by the person at a head, whose Fixer ends after, is not asked about again at that head", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await lookedAs(loop, built, ADR_READY, 2);
    const at = loop.heads.get(built)!;
    doneOf(await loop.g.answer(adrAsked(loop, at)[0]!.id, "Leave it"));
    await loop.g.leave(built, { kind: "person" });
    await lookedAs(loop, built, ADR_READY, 2);
    await lookedAs(loop, built, ADR_READY, 2);
    expect([
      adrAsked(loop, at).length,
      loop.asked(builderEndedKey(1, at)).length,
      openOf(loop),
      merges(loop),
    ]).toEqual([1, 0, [], []] as never);
  });

  const labelsOf = (asks: ReturnType<typeof adrAsked>): readonly Json[] =>
    asks.map((one) =>
      questionsOf(one)[0]!.options.map((option) => option.label),
    );

  test("an ADR whose Fixer ended, asked about, then held by a change request at the same head: that ask closes, the one that stands offers no merge, and once it clears one ADR ask is raised again", async () => {
    const { loop, built } = await endedFixer();
    const at = loop.heads.get(built)!;
    const changed = adrOf({ ...LANDABLE, more: heldOnGitHub(at) });
    await lookedAs(loop, built, ADR_READY, 2);
    const first = openOf(loop);
    await lookedAs(loop, built, changed, 2);
    await lookedAs(loop, built, changed, 2);
    const held = [openOf(loop), labelsOf(loop.asked(builderEndedKey(1, at)))];
    await lookedAs(loop, built, ADR_READY, 2);
    await lookedAs(loop, built, ADR_READY, 2);
    expect([
      first,
      held,
      openOf(loop),
      adrAsked(loop, at).length,
      merges(loop),
    ]).toEqual([
      [adrAskKey("o", "r", 1, at)],
      [[builderEndedKey(1, at)], [["Leave it"]]],
      [adrAskKey("o", "r", 1, at)],
      2,
      [],
    ] as never);
  });

  test("an ADR whose Fixer ended while a missing approval held it: once approved at the same head one ADR ask replaces the ended one, and Merge it merges it once", async () => {
    const { loop, built } = await endedFixer();
    const at = loop.heads.get(built)!;
    await lookedAs(loop, built, adrOf({ ...LANDABLE, approved: false }), 2);
    await lookedAs(loop, built, adrOf({ ...LANDABLE, approved: false }), 2);
    const held = [openOf(loop), labelsOf(loop.asked(builderEndedKey(1, at)))];
    await lookedAs(loop, built, ADR_READY, 2);
    await lookedAs(loop, built, ADR_READY, 2);
    const offered = [openOf(loop), adrAsked(loop, at).length];
    Array.from({ length: PICK }).forEach(() => loop.shows(built, ADR_READY));
    const picked = await loop.g.answer(adrAsked(loop, at)[0]!.id, "Merge it");
    expect([held, offered, picked.kind, merges(loop)]).toEqual([
      [[builderEndedKey(1, at)], [["Leave it"]]],
      [[adrAskKey("o", "r", 1, at)], 1],
      "done",
      [{ merge_method: "squash", sha: at }],
    ] as never);
  });

  test("an ADR whose Fixer ended, left by the person while held, is not asked about again when it clears at that head", async () => {
    const { loop, built } = await endedFixer();
    const at = loop.heads.get(built)!;
    await lookedAs(loop, built, adrOf({ ...LANDABLE, approved: false }), 2);
    doneOf(
      await loop.g.answer(
        loop.asked(builderEndedKey(1, at))[0]!.id,
        "Leave it",
      ),
    );
    await lookedAs(loop, built, ADR_READY, 1);
    await lookedAs(loop, built, ADR_READY, 1);
    expect([
      adrAsked(loop, at).length,
      loop.asked(builderEndedKey(1, at)).length,
      openOf(loop),
      merges(loop),
    ]).toEqual([0, 1, [], []] as never);
  });

  test("an ADR's ask that a new CI run, a conflict or an unsettled merge state overtakes at the same head closes on the next look, and is raised once again when clear", async () => {
    const overtaken = async (
      shown: Shown,
      times: number,
    ): Promise<readonly Json[]> => {
      const loop = loopGarden();
      const built = await fixerOf(loop);
      const at = loop.heads.get(built)!;
      await lookedAs(loop, built, ADR_READY, 2);
      await lookedAs(loop, built, shown, times);
      const barred = openOf(loop);
      await lookedAs(loop, built, ADR_READY, 2);
      await lookedAs(loop, built, ADR_READY, 2);
      return [
        barred,
        openOf(loop),
        adrAsked(loop, at).length,
        merges(loop).length,
      ];
    };
    const again = (at: readonly Json[]) => [[], at[1], 2, 0];
    const pending = await overtaken(adrOf({ ...LANDABLE, ci: "PENDING" }), 1);
    const conflict = await overtaken(
      adrOf({ ...LANDABLE, more: { mergeable: "CONFLICTING" } }),
      2,
    );
    const unsettled = await overtaken(
      adrOf({ ...LANDABLE, more: { mergeable: "UNKNOWN" } }),
      2,
    );
    expect([pending, conflict, unsettled]).toEqual([
      again(pending),
      again(conflict),
      again(unsettled),
    ] as never);
    expect(pending[1]).toHaveLength(1);
  });

  test("an ADR's ask closes once the garden's train holds it or GitHub shows it queued, and one GitHub shows queued is never asked about", async () => {
    const trainedLoop = loopGarden();
    const trained = await fixerOf(trainedLoop);
    await lookedAs(trainedLoop, trained, ADR_READY, 2);
    Array.from({ length: 2 }).forEach(() =>
      trainedLoop.shows(trained, ADR_READY),
    );
    doneOf(
      await trainedLoop.lead.call("seam.ask", {
        call: "pr.trainAdd",
        input: { owner: "o", repo: "r", number: 1 },
      }),
    );
    await lookedAs(trainedLoop, trained, ADR_READY, 2);
    const queued = adrOf({
      ...LANDABLE,
      more: { mergeQueueEntry: { position: 1 } },
    });
    const queuedLoop = loopGarden();
    const inQueue = await fixerOf(queuedLoop);
    await lookedAs(queuedLoop, inQueue, ADR_READY, 2);
    await lookedAs(queuedLoop, inQueue, queued, 2);
    const freshLoop = loopGarden();
    const fresh = await fixerOf(freshLoop);
    await lookedAs(freshLoop, fresh, queued, 2);
    await lookedAs(freshLoop, fresh, queued, 2);
    expect([
      openOf(trainedLoop),
      openOf(queuedLoop),
      adrAsked(freshLoop, freshLoop.heads.get(fresh)!).length,
      merges(trainedLoop),
      merges(queuedLoop),
      merges(freshLoop),
    ]).toEqual([[], [], 0, [], [], []] as never);
  });

  test("its Fixer ended, an ADR whose ask closed when GitHub queued it is asked about again once it leaves the queue unmerged at the same head", async () => {
    const { loop, built } = await endedFixer();
    await lookedAs(loop, built, ADR_READY, 2);
    const asked = openOf(loop).length;
    await lookedAs(
      loop,
      built,
      adrOf({ ...LANDABLE, more: { mergeQueueEntry: { position: 1 } } }),
      2,
    );
    const queued = openOf(loop).length;
    await lookedAs(loop, built, ADR_READY, 2);
    expect([asked, queued, openOf(loop).length, merges(loop)]).toEqual([
      1,
      0,
      1,
      [],
    ] as never);
  });

  test("while CI is pending or failing at an approved head, the flow says so rather than a plain approval; after its ADR ask is withdrawn too", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await lookedAs(loop, built, ADR_READY, 2);
    const before = JSON.stringify(loop.standOf(await loop.flow(), "shelf"));
    await lookedAs(loop, built, adrOf({ ...LANDABLE, ci: "PENDING" }), 1);
    const pending = JSON.stringify(loop.standOf(await loop.flow(), "shelf"));
    await lookedAs(
      loop,
      built,
      {
        ...LANDABLE,
        more: {
          commits: {
            nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }],
          },
        },
      },
      1,
    );
    const failing = JSON.stringify(loop.standOf(await loop.flow(), "shelf"));
    expect([
      before.includes("CI"),
      pending.includes("waiting for CI"),
      failing.includes("CI failing"),
      openOf(loop),
    ]).toEqual([false, true, true, []] as never);
  });

  test("Leave it on an ADR's ask holds at that head through a new CI run that then turns green", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const at = loop.heads.get(built)!;
    await lookedAs(loop, built, ADR_READY, 2);
    doneOf(await loop.g.answer(adrAsked(loop, at)[0]!.id, "Leave it"));
    await lookedAs(loop, built, adrOf({ ...LANDABLE, ci: "PENDING" }), 1);
    await lookedAs(loop, built, ADR_READY, 2);
    await lookedAs(loop, built, ADR_READY, 2);
    expect([adrAsked(loop, at).length, openOf(loop), merges(loop)]).toEqual([
      1,
      [],
      [],
    ] as never);
  });
});

describe("the plan says what waits on what", () => {
  test("a ticket that waits starts no Builder; when the last it waits on lands, its Builder starts once through build.assign; an unknown key, a loop of waits and a start with no waitsOn are refused", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, shows } = loop;
    const first = await start("shelf", "Build the shelf.");
    const waits = doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    const unknown = await lead.call("build-and-land.start", {
      key: "lids",
      brief: "Lid the jars.",
      waitsOn: ["nope"],
    });
    const looping = await lead.call("build-and-land.start", {
      key: "shelf",
      brief: "Build the shelf.",
      waitsOn: ["jars"],
    });
    const bare = await lead.call("build-and-land.start", {
      key: "lids",
      brief: "Lid the jars.",
    });
    const builders = () =>
      g
        .record()
        .starts.filter((one) => String(one.role) === "builder")
        .map((one) => one.brief);
    const before = builders();
    await firstRound(loop, first);
    shows(first, { state: "MERGED" });
    await look();
    await look();
    expect([
      waits,
      refusedAs(unknown),
      refusedAs(looping),
      refusedAs(bare)[0],
      before,
      builders(),
    ]).toEqual([
      { waits: { key: "jars", on: ["shelf"] } },
      ["invalid", unknownWaitWords("nope")],
      [
        "invalid",
        "shelf cannot wait for jars: jars already waits for shelf, so that would close a loop",
      ],
      "invalid",
      ["Build the shelf."],
      ["Build the shelf.", "Put the jars on the shelf."],
    ] as never);
  });

  test("a ticket that waits takes a new brief under its key until its Builder starts, which starts from the brief kept last; a ticket started keeps its brief", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, shows } = loop;
    const first = await start("shelf", "Build the shelf.");
    const jars = (brief: string) =>
      lead.call("build-and-land.start", {
        key: "jars",
        brief,
        waitsOn: ["shelf"],
      });
    const kept = doneOf(await jars("Put the jars on the shelf."));
    const replaced = doneOf(
      await jars("Put the jars on the shelf, labels out."),
    );
    const again = doneOf(await jars("Put the jars on the shelf, labels out."));
    const started = await lead.call("build-and-land.start", {
      key: "shelf",
      brief: "Build the shelf in oak.",
      waitsOn: [],
    });
    await firstRound(loop, first);
    shows(first, { state: "MERGED" });
    await look();
    await look();
    expect([
      kept,
      replaced,
      again,
      refusedAs(started),
      g
        .record()
        .starts.filter((one) => String(one.role) === "builder")
        .map((one) => one.brief),
    ]).toEqual([
      { waits: { key: "jars", on: ["shelf"] } },
      { replaced: { key: "jars", on: ["shelf"] } },
      { waits: { key: "jars", on: ["shelf"] } },
      [
        "invalid",
        "shelf is already built from another brief: findings go to its Builder, and new work takes a key of its own",
      ],
      ["Build the shelf.", "Put the jars on the shelf, labels out."],
    ] as never);
  });

  test("waits are kept before any Builder starts for them, and a longer loop or a ticket waiting on itself is refused with the path it would close", async () => {
    const loop = loopGarden();
    const { g, lead, start } = loop;
    await start("shelf", "Build the shelf.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    doneOf(
      await lead.call("build-and-land.start", {
        key: "lids",
        brief: "Lid the jars.",
        waitsOn: ["jars"],
      }),
    );
    const round = await lead.call("build-and-land.start", {
      key: "shelf",
      brief: "Build the shelf.",
      waitsOn: ["lids"],
    });
    const itself = await lead.call("build-and-land.start", {
      key: "cups",
      brief: "Stack the cups.",
      waitsOn: ["cups"],
    });
    const builders = g
      .record()
      .starts.filter((one) => String(one.role) === "builder")
      .map((one) => one.brief);
    expect([refusedAs(round), refusedAs(itself), builders]).toEqual([
      [
        "invalid",
        "shelf cannot wait for lids: lids waits for jars, which waits for shelf, so that would close a loop",
      ],
      ["invalid", "cups cannot wait for itself"],
      ["Build the shelf."],
    ] as never);
  });

  test("a ticket waited on that merges through the queue after its Fixer ended still starts the ticket waiting, once", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    doneOf(
      await loop.lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    const inQueue: Shown = { ...LANDABLE, more: { isMergeQueueEnabled: true } };
    Array.from({ length: 3 }).forEach(() => loop.shows(built, inQueue));
    answer(
      loop.g.world.http,
      graphqlOk({ enqueuePullRequest: { mergeQueueEntry: { position: 1 } } }),
    );
    await loop.look();
    await loop.g.leave(built, { kind: "person" });
    loop.shows(built, { ...inQueue, state: "MERGED" });
    await loop.look();
    await loop.look();
    expect(
      loop.g
        .record()
        .starts.filter((one) => String(one.role) === "builder")
        .map((one) => one.brief),
    ).toEqual(["Build the shelf.", "Put the jars on the shelf."]);
  });

  test("a ticket waited on whose first Builder ended before a pull request, restarted, lands after its second Builder ended, still starts the ticket waiting, and the board draws it once", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, shows, post, flow } = loop;
    const first = await start("shelf", "Build the shelf.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    await g.leave(first, { kind: "person" });
    for (const n of Array.from({ length: 7 }, (_, at) => at + 1))
      await start(`k${n}`, `Build k${n}.`);
    const second = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, second);
    await post(reviewer, second, "approve");
    shows(second);
    await look();
    const inQueue: Shown = { ...LANDABLE, more: { isMergeQueueEnabled: true } };
    Array.from({ length: 3 }).forEach(() => shows(second, inQueue));
    answer(
      g.world.http,
      graphqlOk({ enqueuePullRequest: { mergeQueueEntry: { position: 1 } } }),
    );
    await look();
    await g.leave(second, { kind: "person" });
    shows(second, { ...inQueue, state: "MERGED" });
    await look();
    await look();
    const shelves = (
      (await flow()) as { readonly nodes: readonly (readonly Json[])[] }
    ).nodes
      .filter((one) => one.length === 6 && one[1] === "shelf")
      .map((one) => (one[3] as readonly Json[])[0]);
    expect([
      second !== first,
      g
        .record()
        .starts.filter((one) => String(one.role) === "builder")
        .map((one) => one.brief)
        .filter((brief) => brief.includes("jars")),
      loop.asked("waits-on-closed-jars"),
      shelves,
    ]).toEqual([true, ["Put the jars on the shelf."], [], ["landed"]] as never);
  });

  test("a ticket waiting on two whose first ends before a pull request is asked about; started again, the ask closes and the ticket reads waiting again, and it starts once both land", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, shows, found, asked, flow, stepOf } = loop;
    const shelf = await start("shelf", "Build the shelf.");
    const desk = await start("desk", "Build the desk.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf", "desk"],
      }),
    );
    await g.leave(shelf, { kind: "person" });
    await look();
    const standing = (): number => {
      const open = lead.openAsks();
      return open.kind === "asks"
        ? open.asks.filter((one) => one.key === "waits-on-closed-jars").length
        : -1;
    };
    const dropped = [standing(), stepOf(await flow(), "jars")];
    const again = await start("shelf", "Build the shelf.");
    await look();
    const recovered = [
      standing(),
      asked("waits-on-closed-jars").length,
      stepOf(await flow(), "jars"),
    ];
    const landing = [desk, again].sort();
    for (const built of landing) {
      doneOf(await loop.handIn(built, `Build ${built}`));
      await g.leave(built, { kind: "person" });
    }
    landing.forEach(found);
    await look();
    landing.forEach((built) => shows(built, { state: "MERGED" }));
    await look();
    await look();
    expect([
      dropped,
      recovered,
      g
        .record()
        .starts.filter((one) => String(one.role) === "builder")
        .map((one) => one.brief)
        .filter((brief) => brief.includes("jars")),
      standing(),
      asked("waits-on-closed-jars").length,
    ]).toEqual([
      [1, "waits on you"],
      [0, 1, "waiting"],
      ["Put the jars on the shelf."],
      0,
      1,
    ] as never);
  });

  test("a waiting ticket's line, its step and its ask read one observation of what it waits on: landed ones drop out, one that cannot land is named first in the same words, and once the person takes it the step reads stalled like its line", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, shows, flow, standOf } = loop;
    const shelf = await start("shelf", "Build the shelf.");
    const desk = await start("desk", "Build the desk.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf", "desk"],
      }),
    );
    const both = standOf(await flow(), "jars");
    await firstRound(loop, shelf);
    shows(shelf, { state: "MERGED" });
    await look();
    await look();
    const one = standOf(await flow(), "jars");
    await g.leave(desk, { kind: "person" });
    await look();
    const stalled = standOf(await flow(), "jars");
    const ask = loop.asked("waits-on-closed-jars")[0];
    expect((await g.answer(ask!.id, "I do it")).kind).toBe("done");
    await look();
    const answered = standOf(await flow(), "jars");
    expect([
      both,
      one,
      stalled,
      answered,
      ask?.context.includes("desk"),
      g.record().starts.filter((s) => s.brief.includes("jars")).length,
    ]).toEqual([
      ["waiting", "Waiting for desk to land · 1 more", ""],
      ["waiting", "Waiting for desk to land", ""],
      ["waits on you", "Stalled · desk's Builder ended, no pull request", ""],
      ["stalled", "Stalled · desk's Builder ended, no pull request", ""],
      true,
      0,
    ] as never);
  });

  test("M1: a waiting ticket kept by the earlier version reads its step and line from one observation, starts nothing by being read, starts once what it waits on lands, and one that does not read is left as it is", async () => {
    const loop = loopGarden();
    const { g, lead, head, start, look, shows, flow, standOf } = loop;
    const shelf = await start("shelf", "Build the shelf.");
    const earlier = defineToolkit({
      id: "build-and-land",
      name: "Build and land",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      listens: [],
      base: false,
      supervises: null,
      words: {},
      publishes: {},
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
      tools: {
        keep: {
          says: "Keeps two waiting tickets as the earlier version did, one of them no longer readable.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend: Tend) => {
            await tend.store.put(`wait/${head}/jars`, {
              key: "jars",
              brief: "Put the jars on the shelf.",
              waitsOn: ["shelf"],
              ask: "none",
              starting: false,
            });
            await tend.store.put(`wait/${head}/lids`, {
              key: "lids",
              brief: 3,
              waitsOn: "shelf",
            });
            return done("kept", 2);
          },
        },
      },
    });
    g.swap({ kind: "toolkit", toolkit: earlier });
    await lead.call("seam.ask", { call: "build-and-land.keep", input: {} });
    g.swap({ kind: "toolkit", toolkit: buildAndLand });
    await look();
    await look();
    const kept = [
      standOf(await flow(), "jars"),
      g.record().starts.filter((one) => one.brief.includes("jars")).length,
    ];
    await firstRound(loop, shelf);
    shows(shelf, { state: "MERGED" });
    await look();
    await look();
    expect([
      kept,
      g.record().starts.filter((one) => one.brief.includes("jars")).length,
      (await g.keys("build-and-land")).includes(`wait/${head}/lids`),
    ]).toEqual([
      [["waiting", "Waiting for shelf to land", ""], 0],
      1,
      true,
    ] as never);
  });

  for (const after of [0, 1, 2])
    test(`M1: a store that closes after ${after} writes of the look that frees a waiting ticket starts its Builder once, on a later look`, async () => {
      const loop = loopGarden();
      const { g, lead, start, look, shows } = loop;
      const shelf = await start("shelf", "Build the shelf.");
      doneOf(
        await lead.call("build-and-land.start", {
          key: "jars",
          brief: "Put the jars on the shelf.",
          waitsOn: ["shelf"],
        }),
      );
      await firstRound(loop, shelf);
      g.breakOnce({ keep: "build-and-land" }, after);
      for (let i = 0; i < 4; i++) {
        shows(shelf, { state: "MERGED" });
        await look();
      }
      expect(
        g.record().starts.filter((one) => one.brief.includes("jars")).length,
      ).toBe(1);
    });

  test("a ticket waiting before any Builder exists stays on the board across restarts while what it waits on ends and starts again: the ask closes, it starts nothing meanwhile, and starts once when that lands", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, shows, found, asked, flow, stepOf } = loop;
    const shelf = await start("shelf", "Build the shelf.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    g.restart();
    await look();
    const before = stepOf(await flow(), "jars");
    await g.leave(shelf, { kind: "person" });
    await look();
    g.restart();
    const dropped = [
      asked("waits-on-closed-jars").length,
      stepOf(await flow(), "jars"),
    ];
    const again = await start("shelf", "Build the shelf.");
    await look();
    g.restart();
    const open = lead.openAsks();
    const recovered = [
      open.kind === "asks"
        ? open.asks.filter((one) => one.key === "waits-on-closed-jars").length
        : -1,
      stepOf(await flow(), "jars"),
      g.record().starts.filter((one) => String(one.role) === "builder").length,
    ];
    doneOf(await loop.handIn(again, "Build the shelf"));
    await g.leave(again, { kind: "person" });
    found(again);
    await look();
    g.restart();
    shows(again, { state: "MERGED" });
    await look();
    await look();
    expect([
      before,
      dropped,
      recovered,
      g
        .record()
        .starts.filter((one) => String(one.role) === "builder")
        .map((one) => one.brief),
      stepOf(await flow(), "jars"),
    ]).toEqual([
      "waiting",
      [1, "waits on you"],
      [0, "waiting", 2],
      ["Build the shelf.", "Build the shelf.", "Put the jars on the shelf."],
      "assigned",
    ] as never);
  });

  test("a ticket waited on whose Builder stops before a pull request raises one ask saying so, and the ticket waiting starts nothing", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, asked } = loop;
    const first = await start("shelf", "Build the shelf.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    doneOf(
      await g
        .tendOf(first)
        .call("build.stop", { why: "The shelf needs a wall to hang on." }),
    );
    await look();
    await look();
    expect([
      asked("waits-on-closed-jars").map((one) => one.context),
      g.record().starts.filter((one) => String(one.role) === "builder").length,
    ]).toEqual([
      [
        waitClosedTrouble(ticket("jars"), ticket("shelf"), "stopped", 0)
          .context,
      ],
      1,
    ]);
  });

  test("a ticket waited on whose Builder ends after its hand-in opened a pull request, before any look, starts the ticket waiting once that pull request merges", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, shows, found, asked } = loop;
    const first = await start("shelf", "Build the shelf.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    doneOf(await loop.handIn(first, "Build the shelf"));
    await g.leave(first, { kind: "person" });
    found(first);
    shows(first, { state: "MERGED" });
    await look();
    await look();
    expect([
      g
        .record()
        .starts.filter((one) => String(one.role) === "builder")
        .map((one) => one.brief),
      asked("waits-on-closed-jars"),
    ]).toEqual([
      ["Build the shelf.", "Put the jars on the shelf."],
      [],
    ] as never);
  });

  test("a ticket that waits on a ticket held by the person's ask is asked about too; started by hand, the ticket held leaves its wait and the board draws it once", async () => {
    const loop = loopGarden();
    const { lead, start, look, shows, asked, flow } = loop;
    const first = await start("shelf", "Build the shelf.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    doneOf(
      await lead.call("build-and-land.start", {
        key: "lids",
        brief: "Lid the jars.",
        waitsOn: ["jars"],
      }),
    );
    await firstRound(loop, first);
    shows(first, { state: "CLOSED" });
    await look();
    await look();
    const lids = asked("waits-on-closed-lids").map((one) => one.context);
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: [],
      }),
    );
    const jars = (
      (await flow()) as { readonly nodes: readonly (readonly Json[])[] }
    ).nodes
      .filter((one) => one.length === 6 && one[1] === "jars")
      .map((one) => (one[3] as readonly Json[])[0]);
    expect([lids, jars]).toEqual([
      [waitClosedTrouble(ticket("lids"), ticket("jars"), "held", 0).context],
      ["assigned"],
    ] as never);
  });

  test("a ticket waited on that closes without landing raises one ask, and the ticket waiting starts nothing", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, shows, asked } = loop;
    const first = await start("shelf", "Build the shelf.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    await firstRound(loop, first);
    shows(first, { state: "CLOSED" });
    await look();
    await look();
    expect([
      asked("waits-on-closed-jars").length,
      g.record().starts.filter((one) => String(one.role) === "builder").length,
    ]).toEqual([1, 1]);
  });

  test("a ticket waited on whose Builder ends before it opens a pull request raises one ask saying so, and the ticket waiting starts nothing", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, asked } = loop;
    const first = await start("shelf", "Build the shelf.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    await g.leave(first, { kind: "person" });
    await look();
    await look();
    expect([
      asked("waits-on-closed-jars").map((one) => one.context),
      g.record().starts.filter((one) => String(one.role) === "builder").length,
    ]).toEqual([
      [waitClosedTrouble(ticket("jars"), ticket("shelf"), "ended", 0).context],
      1,
    ]);
  });

  test("a ticket that waits, dropped by the head, leaves the board and never starts, even once what it waited on lands", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, shows, flow, stepOf } = loop;
    const first = await start("shelf", "Build the shelf.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    const dropped = await lead.call("build-and-land.drop", { key: "jars" });
    await firstRound(loop, first);
    shows(first, { state: "MERGED" });
    await look();
    await look();
    expect([
      dropped,
      stepOf(await flow(), "jars"),
      g
        .record()
        .starts.filter((one) => String(one.role) === "builder")
        .map((one) => one.brief),
    ]).toEqual([done("dropped", "jars"), null, ["Build the shelf."]] as never);
  });

  test("dropping a ticket held by the person's ask closes that ask, and so does starting one; one another ticket waits on, or a key that waits on nothing, is refused", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, shows, asked, flow, stepOf } = loop;
    const first = await start("shelf", "Build the shelf.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    doneOf(
      await lead.call("build-and-land.start", {
        key: "lids",
        brief: "Lid the jars.",
        waitsOn: ["jars"],
      }),
    );
    doneOf(
      await lead.call("build-and-land.start", {
        key: "pegs",
        brief: "Hang the pegs.",
        waitsOn: ["shelf"],
      }),
    );
    await firstRound(loop, first);
    shows(first, { state: "CLOSED" });
    await look();
    await look();
    const [jarsAsk, lidsAsk, pegsAsk] = [
      asked("waits-on-closed-jars")[0]!.id,
      asked("waits-on-closed-lids")[0]!.id,
      asked("waits-on-closed-pegs")[0]!.id,
    ];
    const waitedOn = await lead.call("build-and-land.drop", { key: "jars" });
    const nothing = await lead.call("build-and-land.drop", { key: "shelf" });
    const drops = [
      await lead.call("build-and-land.drop", { key: "lids" }),
      await lead.call("build-and-land.drop", { key: "jars" }),
    ];
    doneOf(
      await lead.call("build-and-land.start", {
        key: "pegs",
        brief: "Hang the pegs.",
        waitsOn: [],
      }),
    );
    const answers = [
      (await g.answer(jarsAsk, "I do it")).kind,
      (await g.answer(lidsAsk, "I do it")).kind,
      (await g.answer(pegsAsk, "I do it")).kind,
    ];
    await look();
    const read = await flow();
    expect([
      refusedAs(waitedOn),
      refusedAs(nothing),
      drops,
      answers,
      stepOf(read, "jars"),
      stepOf(read, "lids"),
      stepOf(read, "pegs"),
    ]).toEqual([
      ["invalid", waitedOnWords("jars", "lids")],
      ["invalid", noWaitWords("shelf")],
      [done("dropped", "lids"), done("dropped", "jars")],
      ["refused", "refused", "refused"],
      null,
      null,
      "assigned",
    ] as never);
  });

  test("a ticket replaced during a slow look keeps its new brief and waits on its new dependency", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, found, shows, flow, stepOf } = loop;
    const shelf = await start("shelf", "Build the shelf.");
    await start("desk", "Build the desk.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Old brief.",
        waitsOn: ["shelf"],
      }),
    );
    doneOf(await loop.handIn(shelf, "Build the shelf"));
    found(shelf);
    shows(shelf, { state: "MERGED" });
    let replaced = false;
    const send = g.world.http.send;
    Object.assign(g.world.http, {
      send: async (
        request: Parameters<typeof send>[0],
        signal: Parameters<typeof send>[1],
      ) => {
        const query =
          request.url === GRAPHQL
            ? JSON.parse(new TextDecoder().decode(request.body)).query
            : null;
        if (!replaced && query === PULL_HEAD_QUERY) {
          replaced = true;
          doneOf(await lead.call("build-and-land.drop", { key: "jars" }));
          doneOf(
            await lead.call("build-and-land.start", {
              key: "jars",
              brief: "New brief.",
              waitsOn: ["desk"],
            }),
          );
        }
        return send(request, signal);
      },
    });
    await look();
    expect(replaced).toBe(true);
    expect(
      g
        .record()
        .starts.filter((one) => String(one.role) === "builder")
        .map((one) => one.brief),
    ).toEqual(["Build the shelf.", "Build the desk."]);
    expect(stepOf(await flow(), "jars")).not.toBeNull();
  });

  test("a ticket whose brief is replaced while a look reads what it waits on, which landed, starts once and from the new brief; the look starts nothing from the old one", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, found, shows, flow, stepOf } = loop;
    const shelf = await start("shelf", "Build the shelf.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Old brief.",
        waitsOn: ["shelf"],
      }),
    );
    doneOf(await loop.handIn(shelf, "Build the shelf"));
    await g.leave(shelf, { kind: "person" });
    found(shelf);
    shows(shelf, { state: "MERGED" });
    const replaced: Answer[] = [];
    const send = g.world.http.send;
    Object.assign(g.world.http, {
      send: async (
        request: Parameters<typeof send>[0],
        signal: Parameters<typeof send>[1],
      ) => {
        const query =
          request.url === GRAPHQL
            ? (
                JSON.parse(new TextDecoder().decode(request.body)) as {
                  readonly query: string;
                }
              ).query
            : null;
        if (replaced.length === 0 && query === PULL_HEAD_QUERY)
          replaced.push(
            await lead.call("build-and-land.drop", { key: "jars" }),
            await lead.call("build-and-land.start", {
              key: "jars",
              brief: "New brief.",
              waitsOn: ["shelf"],
            }),
          );
        return send(request, signal);
      },
    });
    await look();
    await look();
    expect([
      replaced.map((one) => one.kind),
      g
        .record()
        .starts.filter((one) => String(one.role) === "builder")
        .map((one) => one.brief),
      stepOf(await flow(), "jars"),
    ]).toEqual([
      ["done", "done"],
      ["Build the shelf.", "New brief."],
      "assigned",
    ] as never);
  });

  test.each(["MERGED", "CLOSED"] as const)(
    "a ticket dropped while a look reads what it waits on, which shows %s, is not started, and the ask that look raised about it closes",
    async (state) => {
      const loop = loopGarden();
      const { g, lead, start, look, found, shows, asked, flow, stepOf } = loop;
      const first = await start("shelf", "Build the shelf.");
      doneOf(
        await lead.call("build-and-land.start", {
          key: "jars",
          brief: "Put the jars on the shelf.",
          waitsOn: ["shelf"],
        }),
      );
      doneOf(await loop.handIn(first, "Build the shelf"));
      await g.leave(first, { kind: "person" });
      found(first);
      shows(first, { state });
      const drops: Answer[] = [];
      const send = g.world.http.send;
      Object.assign(g.world.http, {
        send: async (
          request: Parameters<typeof send>[0],
          signal: Parameters<typeof send>[1],
        ) => {
          const query =
            request.url === GRAPHQL
              ? (
                  JSON.parse(new TextDecoder().decode(request.body)) as {
                    readonly query: string;
                  }
                ).query
              : null;
          if (drops.length === 0 && query === PULL_HEAD_QUERY)
            drops.push(await lead.call("build-and-land.drop", { key: "jars" }));
          return send(request, signal);
        },
      });
      await look();
      await look();
      const answers = await Promise.all(
        asked("waits-on-closed-jars").map(
          async (one) => (await g.answer(one.id, "I do it")).kind,
        ),
      );
      expect([
        drops,
        g
          .record()
          .starts.filter((one) => String(one.role) === "builder")
          .map((one) => one.brief),
        answers,
        stepOf(await flow(), "jars"),
      ]).toEqual([
        [done("dropped", "jars")],
        ["Build the shelf."],
        state === "CLOSED" ? ["refused"] : [],
        null,
      ] as never);
    },
  );

  test("a ticket whose Builder does not start once what it waits on lands still waits, even when keeping that fails once: it can be dropped, or it starts at a later look", async () => {
    const shelfLanded = async (breaks: number | null) => {
      const loop = loopGarden();
      const first = await loop.start("shelf", "Build the shelf.");
      doneOf(
        await loop.lead.call("build-and-land.start", {
          key: "jars",
          brief: "Put the jars on the shelf.",
          waitsOn: ["shelf"],
        }),
      );
      const other = String(
        doneOf(
          await loop.lead.call("seam.ask", {
            call: "build.assign",
            input: {
              key: "jars",
              role: "builder",
              work: { kind: "brief", brief: "Paint the jars." },
              then: { kind: "draft" },
            },
          }),
        ).started,
      ) as TendyId;
      await firstRound(loop, first);
      loop.shows(first, { state: "MERGED" });
      if (breaks !== null) loop.g.breakOnce({ keep: "build-and-land" }, breaks);
      await loop.look();
      return { loop, other };
    };
    const builders = (loop: ReturnType<typeof loopGarden>) =>
      loop.g
        .record()
        .starts.filter((one) => String(one.role) === "builder")
        .map((one) => one.brief);
    const dropping = await shelfLanded(null);
    const dropped = await dropping.loop.lead.call("build-and-land.drop", {
      key: "jars",
    });
    const starting = await shelfLanded(2);
    const waited = starting.loop.stepOf(await starting.loop.flow(), "jars");
    await starting.loop.g.leave(starting.other, { kind: "person" });
    await starting.loop.look();
    expect([
      dropped,
      builders(dropping.loop),
      waited,
      builders(starting.loop),
    ]).toEqual([
      done("dropped", "jars"),
      ["Build the shelf.", "Paint the jars."],
      "waiting",
      ["Build the shelf.", "Paint the jars.", "Put the jars on the shelf."],
    ] as never);
  });

  test("a ticket dropped while its Builder starts is not dropped, and its Builder starts once", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, shows, flow, stepOf } = loop;
    const drops: Answer[] = [];
    g.swap({
      kind: "toolkit",
      toolkit: {
        ...build,
        tools: {
          ...build.tools,
          assign: {
            ...build.tools.assign,
            call: async (tend, input) => {
              if (drops.length === 0 && input.key === "jars")
                drops.push(
                  await lead.call("build-and-land.drop", { key: "jars" }),
                );
              return build.tools.assign.call(
                tend,
                input as Parameters<typeof build.tools.assign.call>[1],
              );
            },
          },
        },
      },
    });
    const first = await start("shelf", "Build the shelf.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    await firstRound(loop, first);
    shows(first, { state: "MERGED" });
    await look();
    await look();
    expect([
      drops.map(refusedAs),
      g
        .record()
        .starts.filter((one) => String(one.role) === "builder")
        .map((one) => one.brief),
      stepOf(await flow(), "jars"),
    ]).toEqual([
      [["invalid", startingWords("jars")]],
      ["Build the shelf.", "Put the jars on the shelf."],
      "assigned",
    ] as never);
  });

  const assignSwapped = (
    loop: ReturnType<typeof loopGarden>,
    during: (key: string) => Promise<void>,
  ) =>
    loop.g.swap({
      kind: "toolkit",
      toolkit: {
        ...build,
        tools: {
          ...build.tools,
          assign: {
            ...build.tools.assign,
            call: async (tend, input) => {
              await during(String(input.key));
              return build.tools.assign.call(
                tend,
                input as Parameters<typeof build.tools.assign.call>[1],
              );
            },
          },
        },
      },
    });

  test("a ticket given another brief while its Builder starts keeps the brief it started from", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, shows } = loop;
    const briefed: Answer[] = [];
    const asked = new Set<string>();
    assignSwapped(loop, async (key) => {
      if (asked.has(key) || key !== "jars") return;
      asked.add(key);
      briefed.push(
        await lead.call("build-and-land.start", {
          key: "jars",
          brief: "Put the jars on the shelf, labels out.",
          waitsOn: ["shelf"],
        }),
      );
    });
    const first = await start("shelf", "Build the shelf.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    await firstRound(loop, first);
    shows(first, { state: "MERGED" });
    await look();
    await look();
    expect([
      briefed.map(refusedAs),
      g
        .record()
        .starts.filter((one) => String(one.role) === "builder")
        .map((one) => one.brief),
    ]).toEqual([
      [["invalid", otherBriefWords("jars")]],
      ["Build the shelf.", "Put the jars on the shelf."],
    ] as never);
  });

  test("a ticket given another brief after a look read it and before that look claims it starts once, from the brief kept last", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, shows } = loop;
    const replaced: string[] = [];
    const briefOf = (key: string) => `Fill the ${key}.`;
    assignSwapped(loop, async (key) => {
      const other = key === "jars" ? "lids" : key === "lids" ? "jars" : null;
      if (replaced.length > 0 || other === null) return;
      replaced.push(other);
      doneOf(
        await lead.call("build-and-land.start", {
          key: other,
          brief: `${briefOf(other)} Twice.`,
          waitsOn: ["shelf"],
        }),
      );
    });
    const first = await start("shelf", "Build the shelf.");
    for (const key of ["jars", "lids"])
      doneOf(
        await lead.call("build-and-land.start", {
          key,
          brief: briefOf(key),
          waitsOn: ["shelf"],
        }),
      );
    await firstRound(loop, first);
    shows(first, { state: "MERGED" });
    const briefs = () =>
      g
        .record()
        .starts.filter((one) => String(one.role) === "builder")
        .map((one) => one.brief)
        .sort();
    await look();
    const once = briefs();
    await look();
    await look();
    const other = replaced[0]!;
    const own = other === "jars" ? "lids" : "jars";
    const kept = [
      "Build the shelf.",
      briefOf(own),
      `${briefOf(other)} Twice.`,
    ].sort();
    expect([once, briefs()]).toEqual([kept, kept] as never);
  });

  test("a ticket that waits on one dropped as it was started raises the ask that it will not land, and starts nothing", async () => {
    const loop = loopGarden();
    const { g, lead, start, look, asked } = loop;
    await start("shelf", "Build the shelf.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    const both = await Promise.all([
      lead.call("build-and-land.start", {
        key: "lids",
        brief: "Lid the jars.",
        waitsOn: ["jars"],
      }),
      lead.call("build-and-land.drop", { key: "jars" }),
    ]);
    await look();
    await look();
    expect([
      both,
      asked("waits-on-closed-lids").map((one) => one.context),
      g.record().starts.filter((one) => String(one.role) === "builder").length,
    ]).toEqual([
      [done("waits", { key: "lids", on: ["jars"] }), done("dropped", "jars")],
      [waitClosedTrouble(ticket("lids"), ticket("jars"), "dropped", 0).context],
      1,
    ] as never);
  });
});

describe("build-and-land.take puts work already in progress in", () => {
  const plantedFixer = async (
    loop: ReturnType<typeof loopGarden>,
    name: string,
  ): Promise<TendyId> => {
    const started = await loop.lead.start({
      role: "fixer",
      parent: actsFor(loop.lead.caller),
      name,
      brief: "Fix the kettle.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    return String(doneOf(started).started) as TendyId;
  };

  test.each(["person", "garden"] as const)(
    "after the %s ends the holder, a replacement can take the pull and enter review",
    async (by) => {
      const loop = loopGarden();
      const { g, head, lead, reviewers } = loop;
      const first = await plantedFixer(loop, "Shelf");
      const next = await plantedFixer(loop, "Desk");
      const ref = { owner: "o", repo: "r", number: 1 };
      doneOf(await loop.takes(first, ref));
      const holder = async () =>
        doneOf(await lead.call("seam.ask", { call: "pr.tender", input: ref }))
          .tender;
      const enter = () =>
        lead.call("build-and-land.take", { ...ref, tendy: next });
      expect(await holder()).toBe(first);
      expect(refusedAs(await enter())[1]).toContain("Shelf");
      await g.leave(
        first,
        by === "person" ? { kind: "person" } : { kind: "tendy", tendy: head },
      );
      expect(await holder()).toBeNull();
      expect(refusedAs(await enter())[1]).toContain("Nobody tends");
      expect(reviewers()).toHaveLength(0);
      doneOf(await loop.takes(next, ref));
      expect(await holder()).toBe(next);
      const shown = detailOf(
        { ...pull(1, 1), headRefOid: g.offer(REMOTE).commit, baseRefOid: BASE },
        { login: TEND },
      );
      answer(g.world.http, shown);
      answer(g.world.http, shown);
      doneOf(await enter());
      expect(reviewers()).toHaveLength(1);
    },
  );

  test("a replacement taking the same pull request keeps one change and one live Reviewer on the board", async () => {
    const loop = loopGarden();
    const { g, lead, reviewers, flow } = loop;
    const ref = { owner: "o", repo: "r", number: 1 };
    const shown = detailOf(
      { ...pull(1, 1), headRefOid: g.offer(REMOTE).commit, baseRefOid: BASE },
      { login: TEND },
    );
    const enter = async (fixer: TendyId): Promise<void> => {
      doneOf(await loop.takes(fixer, ref));
      answer(g.world.http, shown);
      answer(g.world.http, shown);
      doneOf(await lead.call("build-and-land.take", { ...ref, tendy: fixer }));
    };
    const first = await plantedFixer(loop, "Shelf");
    await enter(first);
    await g.leave(first, { kind: "person" });
    const next = await plantedFixer(loop, "Desk");
    await enter(next);
    const sent = g.world.http.sent().length;
    const read = await flow();
    const nodes = (read as { readonly nodes: readonly (readonly Json[])[] })
      .nodes;
    expect(drawable(read)).toEqual([]);
    expect(reviewers()).toHaveLength(1);
    expect(nodes.filter((one) => one[5] === LINK)).toHaveLength(1);
    expect(
      nodes.filter((one) => one[0] === "tendy").map((one) => one[1]),
    ).toEqual([next, reviewers()[0]!]);
    expect(g.world.http.sent()).toHaveLength(sent);
  });

  const stoppedFixer = async (
    loop: ReturnType<typeof loopGarden>,
  ): Promise<TendyId> => {
    const { g, lead } = loop;
    const built = String(
      doneOf(
        await lead.call("build-and-land.start", {
          key: "shelf",
          brief: "Build the shelf.",
          waitsOn: [],
        }),
      ).started,
    ) as TendyId;
    doneOf(
      await g
        .tendOf(built)
        .call("build.stop", { why: "The hand-in was refused." }),
    );
    doneOf(await lead.changeRole(built, "fixer"));
    doneOf(await loop.takes(built, { owner: "o", repo: "r", number: 1 }));
    return built;
  };

  test("a Tendy whose own work here stopped before a pull request is taken with the one it tends now: a Reviewer is assigned, it reads in review, and a ticket that waits on it waits for that pull request", async () => {
    const loop = loopGarden();
    const { g, lead, look, reviewers, flow, stepOf } = loop;
    const built = await stoppedFixer(loop);
    const before = stepOf(await flow(), "shelf");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    const shown = (state: string): Answered =>
      detailOf(
        {
          ...pull(1, 1),
          headRefOid: offered.commit,
          baseRefOid: BASE,
          state,
        },
        { login: TEND },
      );
    const offered = g.offer(REMOTE);
    answer(g.world.http, shown("OPEN"));
    answer(g.world.http, shown("OPEN"));
    const taken = await lead.call("build-and-land.take", {
      owner: "o",
      repo: "r",
      number: 1,
      tendy: built,
    });
    const read = await flow();
    const { nodes, edges } = read as {
      readonly nodes: readonly (readonly Json[])[];
      readonly edges: readonly (readonly Json[])[];
    };
    const change = nodes.find((one) => one[5] === LINK)!;
    const assigned = reviewers().length;
    answer(g.world.http, shown("MERGED"));
    await look();
    await look();
    expect([
      before,
      doneOf(taken),
      assigned,
      change[1],
      stepOf(read, "shelf"),
      edges.filter((one) => one[1] === change[0]).map((one) => one[2]),
      g
        .record()
        .starts.filter((one) => String(one.role) === "builder")
        .map((one) => one.brief),
    ]).toEqual([
      "stopped",
      { taken: { link: LINK, reviewer: reviewers()[0]! } },
      1,
      "shelf",
      "in review",
      ["tends", "reviews", "waits on"],
      ["Build the shelf.", "Put the jars on the shelf."],
    ] as never);
  });

  test("a stopped entry whose pull request cannot be reviewed stays as it was", async () => {
    const loop = loopGarden();
    const { g, lead, reviewers, flow, stepOf } = loop;
    const built = await stoppedFixer(loop);
    const before = stepOf(await flow(), "shelf");
    const forked = detailOf(
      {
        ...pull(1, 1),
        headRefOid: g.offer(REMOTE).commit,
        baseRefOid: BASE,
        isCrossRepository: true,
      },
      { login: TEND },
    );
    answer(g.world.http, forked);
    answer(g.world.http, forked);
    const taken = await lead.call("build-and-land.take", {
      owner: "o",
      repo: "r",
      number: 1,
      tendy: built,
    });
    expect([
      before,
      refusedAs(taken),
      stepOf(await flow(), "shelf"),
      reviewers(),
    ]).toEqual(["stopped", ["denied", FORKED_PULL], "stopped", []] as never);
  });

  const shownOpen = (
    loop: ReturnType<typeof loopGarden>,
    number: number,
  ): Answered =>
    detailOf(
      {
        ...pull(number, 1),
        id: `PR${number}`,
        headRefOid: loop.g.offer(REMOTE).commit,
        baseRefOid: BASE,
      },
      { login: TEND },
    );

  const tendsAndTaken = async (
    loop: ReturnType<typeof loopGarden>,
    tendy: TendyId,
    number: number,
  ): Promise<Answer> => {
    const ref = { owner: "o", repo: "r", number };
    doneOf(await loop.takes(tendy, ref));
    answer(loop.g.world.http, shownOpen(loop, number));
    return loop.lead.call("build-and-land.take", { ...ref, tendy });
  };

  test("a Tendy whose own work here still runs is taken with another pull request it tends, beside that work", async () => {
    const loop = loopGarden();
    const { lead, reviewers, flow, stepOf } = loop;
    const built = String(
      doneOf(
        await lead.call("build-and-land.start", {
          key: "shelf",
          brief: "Build the shelf.",
          waitsOn: [],
        }),
      ).started,
    ) as TendyId;
    doneOf(await lead.changeRole(built, "fixer"));
    const before = stepOf(await flow(), "shelf");
    const taken = await tendsAndTaken(loop, built, 1);
    const read = await flow();
    expect([
      doneOf(taken),
      stepOf(read, "shelf") === before,
      stepOf(read, "o/r#1"),
      reviewers().length,
    ]).toEqual([
      { taken: { link: LINK, reviewer: reviewers()[0]! } },
      true,
      "in review",
      1,
    ] as never);
  });

  test("a Fixer whose pull request landed here is taken with each one it tends next, two of them in at once, each with its own Reviewer and drawn on the flow", async () => {
    const loop = loopGarden();
    const { g, look, reviewers, flow, stepOf } = loop;
    const built = await plantedFixer(loop, "Kettle");
    doneOf(await tendsAndTaken(loop, built, 1));
    answer(
      g.world.http,
      detailOf(
        { ...pull(1, 1), id: "PR1", baseRefOid: BASE, state: "MERGED" },
        { login: TEND },
      ),
    );
    await look();
    const before = reviewers();
    const second = await tendsAndTaken(loop, built, 2);
    const third = await tendsAndTaken(loop, built, 3);
    const again = await tendsAndTaken(loop, built, 2);
    const fresh = reviewers().filter((one) => !before.includes(one));
    const read = await flow();
    expect([
      doneOf(second),
      doneOf(third),
      doneOf(again),
      fresh.length,
      stepOf(read, "o/r#1"),
      stepOf(read, "o/r#2"),
      stepOf(read, "o/r#3"),
      drawable(read),
    ]).toEqual([
      {
        taken: { link: "https://github.com/o/r/pull/2", reviewer: fresh[0]! },
      },
      {
        taken: { link: "https://github.com/o/r/pull/3", reviewer: fresh[1]! },
      },
      {
        taken: { link: "https://github.com/o/r/pull/2", reviewer: fresh[0]! },
      },
      2,
      "landed",
      "in review",
      "in review",
      [],
    ] as never);
  });

  test("a record kept by the earlier version, one per Tendy, still holds its pull request: taking it again starts no Reviewer, and another the Tendy tends goes in beside it", async () => {
    const loop = loopGarden();
    const { g, lead, head, reviewers, flow, stepOf } = loop;
    const fixer = await plantedFixer(loop, "Kettle");
    doneOf(await tendsAndTaken(loop, fixer, 1));
    const older = defineToolkit({
      id: "build-and-land",
      name: "Build and land",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        older: {
          says: "Keeps each record under its Tendy, as an older Tend kept it.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend) => {
            const kept = `${head}/${fixer}/o/r/1`;
            const record = await tend.store.get(kept);
            await tend.store.put(`${head}/${fixer}`, record);
            await tend.store.remove(kept);
            return done("kept", (await tend.store.keys()) as Json);
          },
        },
      },
      listens: [],
      base: false,
      supervises: null,
      words: {},
      publishes: {},
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    g.swap({ kind: "toolkit", toolkit: older });
    const keys = doneOf(
      await lead.call("seam.ask", { call: "build-and-land.older", input: {} }),
    ).kept;
    g.swap({ kind: "toolkit", toolkit: buildAndLand });
    const first = reviewers()[0]!;
    const again = await tendsAndTaken(loop, fixer, 1);
    const next = await tendsAndTaken(loop, fixer, 2);
    const read = await flow();
    expect([
      (keys as readonly string[]).includes(`${head}/${fixer}`),
      doneOf(again),
      doneOf(next),
      reviewers().length,
      stepOf(read, "o/r#1"),
      stepOf(read, "o/r#2"),
    ]).toEqual([
      true,
      { taken: { link: LINK, reviewer: first } },
      {
        taken: {
          link: "https://github.com/o/r/pull/2",
          reviewer: reviewers()[1]!,
        },
      },
      2,
      "in review",
      "in review",
    ] as never);
  });

  test("a pull request a Tendy of the garden tends outside Build and land reads stalled at its address, saying nobody reviews it; once taken it is drawn once, in review", async () => {
    const loop = loopGarden();
    const { g, flow, standOf } = loop;
    const fixer = await plantedFixer(loop, "Kettle");
    doneOf(await loop.takes(fixer, { owner: "o", repo: "r", number: 1 }));
    const outside = await flow();
    const tends = (outside as { readonly edges: readonly (readonly Json[])[] })
      .edges;
    const shown = shownOpen(loop, 1);
    answer(g.world.http, shown);
    answer(g.world.http, shown);
    doneOf(
      await loop.lead.call("build-and-land.take", {
        owner: "o",
        repo: "r",
        number: 1,
        tendy: fixer,
      }),
    );
    const inside = await flow();
    expect([
      standOf(outside, "o/r#1"),
      tends.map((one) => [one[0], one[2]]),
      drawable(outside),
      standOf(inside, "o/r#1")?.[0],
      (inside as { readonly nodes: readonly (readonly Json[])[] }).nodes.filter(
        (one) => one[5] === LINK,
      ).length,
    ]).toEqual([
      ["stalled", TENDED_OUTSIDE_LINE, LINK],
      [[fixer, "tends"]],
      [],
      "in review",
      1,
    ] as never);
  });

  test("a replacement taking a ticket's pull request keeps the edge from a ticket waiting on it", async () => {
    const loop = loopGarden();
    const { g, lead, flow } = loop;
    const first = await fixerOf(loop);
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    await g.leave(first, { kind: "person" });
    const next = await plantedFixer(loop, "Desk");
    const ref = { owner: "o", repo: "r", number: 1 };
    doneOf(await loop.takes(next, ref));
    loop.shows(first);
    loop.shows(first);
    doneOf(await lead.call("build-and-land.take", { ...ref, tendy: next }));
    const read = await flow();
    const { nodes, edges } = read as {
      readonly nodes: readonly (readonly Json[])[];
      readonly edges: readonly (readonly Json[])[];
    };
    const pull = nodes.filter((one) => one[5] === LINK);
    expect(drawable(read)).toEqual([]);
    expect(pull).toHaveLength(1);
    expect(
      edges.filter((one) => one[1] === pull[0]![0]).map((one) => one[2]),
    ).toEqual(["tends", "reviews", "waits on"]);
  });

  test("a taken pull request the loop approved, idle Fixer, held only by a change request on an earlier head: the head is told once naming who clears it, the flow reads stalled, and clear of it the look merges nothing", async () => {
    const loop = loopGarden();
    const { g, lead, look, reviewers, toHead, entry } = loop;
    const fixer = await plantedFixer(loop, "Kettle");
    doneOf(await loop.takes(fixer, { owner: "o", repo: "r", number: 1 }));
    const offered = g.offer(REMOTE);
    const shownAs = (more: { readonly [field: string]: Json }) =>
      detailOf(
        {
          ...pull(1, 1),
          id: "PR1",
          headRefOid: offered.commit,
          baseRefOid: BASE,
          isDraft: false,
          commits: {
            nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }],
          },
          ...more,
        },
        { login: TEND },
      );
    const clear = shownAs({
      reviews: startOf([
        {
          id: "R9",
          author: { __typename: "User", login: "ana" },
          authorAssociation: "MEMBER",
          state: "APPROVED",
          body: "",
          commit: { oid: offered.commit },
        },
      ]),
    });
    const stale = shownAs(heldOnGitHub(offered.commit));
    answer(g.world.http, clear);
    doneOf(
      await lead.call("build-and-land.take", {
        tendy: fixer,
        owner: "o",
        repo: "r",
        number: 1,
      }),
    );
    doneOf(
      await g.tendOf(reviewers()[0]!).call("review.post", {
        head: offered.commit,
        verdict: "approve",
        summary: "Ran the kettle tests.",
        findings: [],
      }),
    );
    g.roster.put({
      ...entry(fixer)!,
      owing: "nothing",
      state: { kind: "idle" },
    });
    for (const _ of [1, 2]) {
      answer(g.world.http, stale);
      answer(g.world.http, stale);
      await look();
    }
    const told = toHead().filter((one) => one.includes("kim"));
    const held = loop.standOf(await loop.flow(), "o/r#1");
    expect([held?.[1], drawable(await loop.flow())]).toEqual([
      "Changes @kim",
      [],
    ] as never);
    answer(g.world.http, clear);
    answer(g.world.http, clear);
    g.world.http.respond(
      "PUT",
      MERGE,
      ok({ merged: true, sha: offered.commit }),
    );
    await look();
    const cleared = loop.standOf(await loop.flow(), "o/r#1");
    expect([
      told.length,
      told[0]?.includes(LINK),
      held?.[0],
      String(held?.[1]).includes("kim"),
      merges(loop),
      landsAsked(loop),
      cleared?.[0],
      String(cleared?.[1]).includes("kim"),
      FLOW_SAYS.includes("not on GitHub"),
    ]).toEqual([
      1,
      true,
      "stalled",
      true,
      [],
      [],
      "approved",
      false,
      true,
    ] as never);
    const letter = String(told[0]);
    expect([
      letter.includes("pr.owes"),
      letter.includes("pr.view"),
      /do not ask again/i.test(letter),
      /approved/i.test(letter.replace(/^- .*$/gm, "")),
      /approved/i.test(String(held?.[1])),
      /[;]/.test(letter.replace(/^- .*$/gm, "")),
      /:\n/.test(letter),
    ]).toEqual([true, true, false, false, false, false, false]);
  });

  test("a taken pull request the loop approved, idle Fixer, waiting only on an ordinary GitHub approval: the flow shows the wait without waking the head, and a change request on the same head tells the head once", async () => {
    const loop = loopGarden();
    const { g, lead, look, reviewers, toHead, entry } = loop;
    const fixer = await plantedFixer(loop, "Kettle");
    doneOf(await loop.takes(fixer, { owner: "o", repo: "r", number: 1 }));
    const offered = g.offer(REMOTE);
    const shownAs = (more: { readonly [field: string]: Json }) =>
      detailOf(
        {
          ...pull(1, 1),
          id: "PR1",
          headRefOid: offered.commit,
          baseRefOid: BASE,
          isDraft: false,
          commits: {
            nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }],
          },
          ...more,
        },
        { login: TEND },
      );
    const unapproved = shownAs({ reviews: startOf([]) });
    const changed = shownAs({
      reviewDecision: "CHANGES_REQUESTED",
      reviews: startOf([
        {
          id: "R7",
          author: { __typename: "User", login: "kim" },
          authorAssociation: "MEMBER",
          state: "CHANGES_REQUESTED",
          body: "Rename the lid.",
          commit: { oid: offered.commit },
        },
      ]),
    });
    answer(g.world.http, unapproved);
    answer(g.world.http, unapproved);
    doneOf(
      await lead.call("build-and-land.take", {
        tendy: fixer,
        owner: "o",
        repo: "r",
        number: 1,
      }),
    );
    answer(g.world.http, unapproved);
    g.world.http.respond(
      "POST",
      `${PULLS}/1/reviews`,
      ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }),
    );
    doneOf(
      await g.tendOf(reviewers()[0]!).call("review.post", {
        head: offered.commit,
        verdict: "approve",
        summary: "Ran the kettle tests.",
        findings: [],
      }),
    );
    g.roster.put({
      ...entry(fixer)!,
      owing: "nothing",
      state: { kind: "idle" },
    });
    const before = toHead().length;
    for (const _ of [1, 2]) {
      answer(g.world.http, unapproved);
      answer(g.world.http, unapproved);
      await look();
    }
    const waiting = [
      toHead().length - before,
      loop.standOf(await loop.flow(), "o/r#1")?.slice(0, 2),
      drawable(await loop.flow()),
    ];
    for (const _ of [1, 2]) {
      answer(g.world.http, changed);
      answer(g.world.http, changed);
      await look();
    }
    const told = toHead().slice(before);
    expect([
      waiting,
      told.length,
      told[0]?.includes("@kim requested changes"),
      loop.standOf(await loop.flow(), "o/r#1")?.slice(0, 2),
      drawable(await loop.flow()),
      merges(loop),
      landsAsked(loop),
    ]).toEqual([
      [0, ["in review", "Needs GitHub approval"], []],
      1,
      true,
      ["stalled", "Changes @kim · needs GitHub approval"],
      [],
      [],
      [],
    ] as never);
  });

  test("a Tendy not one level down and one that does not tend the pull request are refused in words; a Fixer that tends it is put in, stays a Fixer, and one Reviewer is assigned at its head, whose review stays in Tend and is not posted on the pull request", async () => {
    const loop = loopGarden();
    const { g, lead, head, entry, look, reviewers } = loop;
    const fixer = await plantedFixer(loop, "Kettle");
    const other = await plantedFixer(loop, "Lamp");
    const stranger = idOf(g.wear("fixer"));
    doneOf(await loop.takes(fixer, { owner: "o", repo: "r", number: 1 }));
    const notBelow = await lead.call("build-and-land.take", {
      tendy: stranger,
      owner: "o",
      repo: "r",
      number: 1,
    });
    const notTender = await lead.call("build-and-land.take", {
      tendy: other,
      owner: "o",
      repo: "r",
      number: 1,
    });
    const offered = g.offer(REMOTE);
    const shown = detailOf(
      {
        ...pull(1, 1),
        id: "PR1",
        headRefOid: offered.commit,
        baseRefOid: BASE,
        isDraft: false,
      },
      { login: TEND },
    );
    answer(g.world.http, shown);
    const taken = await lead.call("build-and-land.take", {
      tendy: fixer,
      owner: "o",
      repo: "r",
      number: 1,
    });
    const reviewer = reviewers()[0]!;
    const posted = await g.tendOf(reviewer).call("review.post", {
      head: offered.commit,
      verdict: "approve",
      summary: "Ran the kettle tests.",
      findings: [],
    });
    answer(g.world.http, shown);
    await look();
    const reviewsPosted = g.world.http
      .sent()
      .filter(
        (one) => one.method === "POST" && one.url === `${PULLS}/1/reviews`,
      ).length;
    expect([
      refusedAs(notBelow),
      refusedAs(notTender),
      doneOf(taken),
      reviewers().length,
      entry(reviewer)?.parent,
      g.standsAt(reviewer),
      posted.kind,
      reviewsPosted,
      entry(fixer)?.role,
      g.record().roleChanges,
      loop.toHead(),
    ]).toEqual([
      ["denied", notBelowWords(stranger)],
      ["denied", notTenderWords("Lamp", LINK, "Kettle")],
      { taken: { link: LINK, reviewer } },
      1,
      head,
      offered.commit,
      "done",
      0,
      "fixer",
      [],
      [],
    ] as never);
  });

  test("a take whose pull request cannot be reviewed is refused and keeps nothing, promising no retry: taking it again mails nothing, the next look asks GitHub nothing and the flow draws it as tended outside Build and land", async () => {
    const loop = loopGarden();
    const { g, lead, look, reviewers, flow, stepOf, toHead } = loop;
    const fixer = await plantedFixer(loop, "Kettle");
    doneOf(await loop.takes(fixer, { owner: "o", repo: "r", number: 1 }));
    const forked = detailOf(
      {
        ...pull(1, 1),
        id: "PR1",
        headRefOid: g.offer(REMOTE).commit,
        baseRefOid: BASE,
        isDraft: false,
        isCrossRepository: true,
      },
      { login: TEND },
    );
    answer(g.world.http, forked);
    answer(g.world.http, forked);
    const taken = await lead.call("build-and-land.take", {
      tendy: fixer,
      owner: "o",
      repo: "r",
      number: 1,
    });
    answer(g.world.http, forked);
    answer(g.world.http, forked);
    const again = await lead.call("build-and-land.take", {
      tendy: fixer,
      owner: "o",
      repo: "r",
      number: 1,
    });
    const sent = g.world.http.sent().length;
    await look();
    expect([
      refusedAs(taken),
      refusedAs(again),
      reviewers(),
      g.world.http.sent().length - sent,
      stepOf(await flow(), "o/r#1"),
      toHead(),
    ]).toEqual([
      ["denied", FORKED_PULL],
      ["denied", FORKED_PULL],
      [],
      0,
      "stalled",
      [],
    ] as never);
  });

  test("a taken pull request whose Reviewer ended raises the one ask, and Hand it in again gives it to exactly one new live Reviewer under the head at its head, so it reads in review", async () => {
    const loop = loopGarden();
    const { g, lead, head, entry, look, reviewers, asked, flow, stepOf } = loop;
    const fixer = await plantedFixer(loop, "Kettle");
    doneOf(await loop.takes(fixer, { owner: "o", repo: "r", number: 1 }));
    const at = g.offer(REMOTE).commit;
    const shown = detailOf(
      {
        ...pull(1, 1),
        id: "PR1",
        headRefOid: at,
        baseRefOid: BASE,
        isDraft: false,
      },
      { login: TEND },
    );
    const looked = async (reads: number): Promise<void> => {
      for (const _ of Array.from({ length: reads }))
        answer(g.world.http, shown);
      await look();
    };
    answer(g.world.http, shown);
    answer(g.world.http, shown);
    doneOf(
      await lead.call("build-and-land.take", {
        tendy: fixer,
        owner: "o",
        repo: "r",
        number: 1,
      }),
    );
    const gone = reviewers()[0]!;
    await g.leave(gone, { kind: "person" });
    await looked(1);
    const raised = asked(reviewerGoneKey(`${fixer}/o/r/1`));
    const picked = await g.answer(raised[0]!.id, "Hand it in again");
    await looked(2);
    await looked(1);
    const fresh = reviewers().filter((one) => one !== gone);
    expect([
      raised.map((one) =>
        questionsOf(one)[0]!.options.map((option) => option.label),
      ),
      picked.kind,
      fresh.map((one) => [
        entry(one)?.parent,
        entry(one) !== null,
        g.standsAt(one),
      ]),
      stepOf(await flow(), "o/r#1"),
    ]).toEqual([
      [["Hand it in again"]],
      "done",
      [[head, true, at]],
      "in review",
    ] as never);
  });

  const tendingChanged = (
    number: number,
    change: { readonly [field: string]: Json },
  ) =>
    defineToolkit({
      id: "pr",
      name: "Pull requests",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        change: {
          says: "Changes one pull request's tending, as pr does once it reads it.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend) => {
            for (const key of await tend.store.keys())
              await tend.store.update(key, (now) => {
                const record = now as {
                  readonly tending?: {
                    readonly pull: { readonly number: number };
                  } | null;
                } | null;
                return record?.tending?.pull.number === number
                  ? ({
                      ...record,
                      tending: { ...record.tending, ...change },
                    } as unknown as Json)
                  : now;
              });
            return done("changed", number);
          },
        },
      },
      listens: [],
      base: false,
      supervises: null,
      words: {},
      publishes: {},
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });

  test("a pull request its Tendy still tends but no longer watches, as once it merged or closed, is not drawn as tended outside Build and land", async () => {
    const loop = loopGarden();
    const { g, lead, flow, stepOf } = loop;
    const fixer = await plantedFixer(loop, "Kettle");
    for (const number of [1, 2])
      doneOf(await loop.takes(fixer, { owner: "o", repo: "r", number }));
    g.swap({
      kind: "toolkit",
      toolkit: tendingChanged(1, { watching: false }),
    });
    doneOf(await lead.call("seam.ask", { call: "pr.change", input: {} }));
    g.swap({ kind: "toolkit", toolkit: pr });
    const read = await flow();
    expect([stepOf(read, "o/r#1"), stepOf(read, "o/r#2")]).toEqual([
      null,
      "stalled",
    ] as never);
  });

  test("a pull request a Tendy tends from a fork reads that the person reviews it by hand, not that build-and-land.take puts it in, which refuses it", async () => {
    const loop = loopGarden();
    const { g, lead, flow, standOf } = loop;
    const fixer = await plantedFixer(loop, "Kettle");
    doneOf(
      await g
        .tendOf(fixer)
        .call("seam.take", { owner: "o", repo: "r", number: 1 }),
    );
    const unread = standOf(await flow(), "o/r#1")?.[1];
    g.swap({ kind: "toolkit", toolkit: tendingChanged(1, { fork: true }) });
    doneOf(await lead.call("seam.ask", { call: "pr.change", input: {} }));
    g.swap({ kind: "toolkit", toolkit: pr });
    expect([unread, standOf(await flow(), "o/r#1")?.[1]]).toEqual([
      TENDED_OUTSIDE_LINE,
      FORKED_OUTSIDE_LINE,
    ] as never);
  });

  test("past 40 nodes, one Fixer beside a landed change and many open ones is drawn once, and what is kept fits the graph", async () => {
    const loop = loopGarden();
    const { g, look, flow } = loop;
    const fixer = await plantedFixer(loop, "Kettle");
    doneOf(await tendsAndTaken(loop, fixer, 1));
    answer(
      g.world.http,
      detailOf(
        { ...pull(1, 1), id: "PR1", baseRefOid: BASE, state: "MERGED" },
        { login: TEND },
      ),
    );
    await look();
    for (const number of Array.from({ length: 40 }, (_, at) => at + 2))
      doneOf(await loop.takes(fixer, { owner: "o", repo: "r", number }));
    const read = (await flow()) as {
      readonly name: string;
      readonly nodes: readonly (readonly Json[])[];
    };
    expect([
      read.nodes.length,
      drawable(read),
      read.nodes.some((one) => one[1] === "o/r#1"),
      read.name,
    ]).toEqual([40, [], false, leftOutName(2, 1)] as never);
  });

  test("a Builder put in with build-and-land.take after its hand-in, before a look found its pull request, keeps one record: one Reviewer and one change for that pull request", async () => {
    const loop = loopGarden();
    const { lead, start, handIn, found, shows, look, reviewers, flow } = loop;
    const built = await start("shelf", "Build the shelf.");
    doneOf(await handIn(built, "Build the shelf"));
    found(built);
    shows(built);
    const taken = await lead.call("build-and-land.take", {
      owner: "o",
      repo: "r",
      number: 1,
      tendy: built,
    });
    shows(built);
    await look();
    const read = await flow();
    expect([
      doneOf(taken),
      reviewers().length,
      (read as { readonly nodes: readonly (readonly Json[])[] }).nodes.filter(
        (one) => one[5] === LINK,
      ).length,
    ]).toEqual([
      { taken: { link: LINK, reviewer: reviewers()[0]! } },
      1,
      1,
    ] as never);
  });

  const pushedTo = (
    loop: ReturnType<typeof loopGarden>,
    commit: string,
  ): Answered =>
    detailOf(
      {
        ...pull(1, 1),
        id: "PR1",
        headRefOid: commit,
        baseRefOid: BASE,
        isDraft: false,
      },
      { login: TEND },
    );

  const takenAt = async (
    loop: ReturnType<typeof loopGarden>,
  ): Promise<{ readonly fixer: TendyId; readonly first: string }> => {
    const fixer = await plantedFixer(loop, "Kettle");
    doneOf(await loop.takes(fixer, { owner: "o", repo: "r", number: 1 }));
    const first = loop.g.offer(REMOTE).commit;
    answer(loop.g.world.http, pushedTo(loop, first));
    doneOf(
      await loop.lead.call("build-and-land.take", {
        tendy: fixer,
        owner: "o",
        repo: "r",
        number: 1,
      }),
    );
    return { fixer, first };
  };

  test.each([0, 1])(
    "findings on a head its Fixer pushed over reach the Fixer once, even when keeping the look's save %d fails and the next look tries again",
    async (broken) => {
      const loop = loopGarden();
      const { g, look, reviewers } = loop;
      const { fixer, first } = await takenAt(loop);
      const reviewer = reviewers()[0]!;
      doneOf(
        await g.tendOf(reviewer).call("review.post", {
          head: first,
          verdict: "changes",
          summary: "Ran the kettle tests.",
          findings: [FINDING],
        }),
      );
      const second = g.offer(REMOTE).commit;
      g.breakOnce({ keep: "build-and-land" }, broken);
      for (const _ of [1, 2, 3]) {
        answer(g.world.http, pushedTo(loop, second));
        await look();
      }
      expect([
        mailedTo(loop, fixer).filter((one) => one.includes(FINDING.body))
          .length,
        g.standsAt(reviewer),
        reviewers(),
      ]).toEqual([1, second, [reviewer]] as never);
    },
  );

  test("findings past the third round on a head its Fixer pushed over go to the garden head as a step back, not to the Fixer", async () => {
    const loop = loopGarden();
    const { g, look, reviewers, toHead } = loop;
    const { fixer } = await takenAt(loop);
    const reviewer = reviewers()[0]!;
    const moved = async (): Promise<string> => {
      const commit = g.offer(REMOTE).commit;
      answer(g.world.http, pushedTo(loop, commit));
      await look();
      return commit;
    };
    await moved();
    await moved();
    const fourth = await moved();
    doneOf(
      await g.tendOf(reviewer).call("review.post", {
        head: fourth,
        verdict: "changes",
        summary: "Ran the kettle tests.",
        findings: [FINDING],
      }),
    );
    const fifth = await moved();
    expect([
      mailedTo(loop, fixer).filter((one) => one.includes(FINDING.body)).length,
      toHead().filter(
        (one) => one.includes("step-back") && one.includes(FINDING.body),
      ).length,
      g.standsAt(reviewer),
    ]).toEqual([0, 1, fifth] as never);
  });

  test("a taken pull request keeps its Reviewer on the fourth and fifth heads without asking the person", async () => {
    const loop = loopGarden();
    const { g, lead, look, reviewers, asked, toHead } = loop;
    const fixer = await plantedFixer(loop, "Kettle");
    doneOf(await loop.takes(fixer, { owner: "o", repo: "r", number: 1 }));
    const shownAt = (commit: string) =>
      detailOf(
        {
          ...pull(1, 1),
          id: "PR1",
          headRefOid: commit,
          baseRefOid: BASE,
          isDraft: false,
        },
        { login: TEND },
      );
    const moved = async (looks: number): Promise<string> => {
      const commit = g.offer(REMOTE).commit;
      for (const _ of Array.from({ length: looks }))
        answer(g.world.http, shownAt(commit));
      await look();
      return commit;
    };
    const first = g.offer(REMOTE).commit;
    answer(g.world.http, shownAt(first));
    await lead.call("build-and-land.take", {
      tendy: fixer,
      owner: "o",
      repo: "r",
      number: 1,
    });
    const reviewer = reviewers()[0]!;
    const second = await moved(1);
    const atSecond = g.standsAt(reviewer);
    const third = await moved(1);
    const atThird = [g.standsAt(reviewer), asked(roundsKey(fixer)).length];
    const fourth = await moved(1);
    expect(String(g.standsAt(reviewer))).toBe(fourth);
    expect(mailedTo(loop, reviewer).at(-1)).toContain("Step back");
    const fifth = await moved(1);
    expect(String(g.standsAt(reviewer))).toBe(fifth);
    expect(reviewers()).toEqual([reviewer]);
    expect(asked(roundsKey(fixer))).toHaveLength(0);
    expect(toHead()).toEqual([]);
    expect([atSecond, atThird]).toEqual([second, [third, 0]] as never);
    expect(loop.stepOf(await loop.flow(), "o/r#1")).toBe("in review");
  });
});

const gardenUnder = async (
  loop: ReturnType<typeof loopGarden>,
  name: string,
): Promise<TendyId> =>
  String(
    doneOf(
      await loop.lead.start({
        role: "lead",
        parent: loop.head,
        name,
        brief: "Run the beds.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    ).started,
  ) as TendyId;

const startIn = async (
  loop: ReturnType<typeof loopGarden>,
  garden: TendyId,
  key: string,
): Promise<TendyId> => {
  const builder = String(
    doneOf(
      await loop.g.tendOf(garden).call("build-and-land.start", {
        key,
        brief: `Build the ${key}.`,
        waitsOn: [],
      }),
    ).started,
  ) as TendyId;
  loop.g.worktree(builder, REMOTE);
  return builder;
};

const flowAt = async (tend: Tend): Promise<Json> =>
  doneOf(await tend.call("build-and-land.flow", {})).flow ?? null;

describe("the flow on the head's board", () => {
  test("with nothing started it draws no Tendy and says in one line how a Builder is started", async () => {
    const { g, head } = loopGarden();
    await g.advance(FLOW_EVERY_MS);
    const read = g.reading(head, "build-and-land.flow", {});
    expect(read !== null && read.kind === "read" ? read.value : null).toEqual({
      name: FLOW_NAME,
      none: NOTHING_STARTED,
      nodes: [],
      edges: [],
    });
  });

  test("one change walks every state in order, from assigned to landed, its pull request's address on the node once the look finds it", async () => {
    const loop = loopGarden();
    const { g, start, flow, standOf, shows, look, post } = loop;
    const built = await start("shelf", "Build the shelf.");
    const seen: (readonly Json[] | null)[] = [];
    const now = async (): Promise<void> =>
      void seen.push(standOf(await flow(), "shelf"));
    await now();
    g.endTurn(built);
    await now();
    await loop.handIn(built, "Build the shelf");
    await now();
    loop.found(built);
    shows(built);
    await look();
    await now();
    const reviewer = loop.reviewers().at(-1)!;
    await post(reviewer, built, "changes");
    await now();
    shows(built);
    await look();
    await loop.handIn(built, "Keep the lid on");
    await now();
    shows(built);
    await look();
    await now();
    await post(reviewer, built, "approve");
    await now();
    shows(built);
    await look();
    Array.from({ length: 3 }).forEach(() => shows(built, { ci: "SUCCESS" }));
    answer(
      g.world.http,
      graphqlOk({ done: { pullRequest: { isDraft: false } } }),
    );
    await look();
    await now();
    const inQueue: Shown = { ...LANDABLE, more: { isMergeQueueEnabled: true } };
    Array.from({ length: 3 }).forEach(() => shows(built, inQueue));
    answer(
      g.world.http,
      graphqlOk({ enqueuePullRequest: { mergeQueueEntry: { position: 1 } } }),
    );
    await look();
    await now();
    shows(built, { ...inQueue, state: "MERGED" });
    await look();
    await now();
    const approved = "round 2, approved";
    expect(seen).toEqual([
      ["assigned", "", ""],
      ["building", "", ""],
      ["handed in", "round 1", ""],
      ["in review", "round 1", LINK],
      ["changes asked", "round 1, changes asked", LINK],
      ["handed in", "round 2", LINK],
      ["in review", "round 2", LINK],
      ["approved", approved, LINK],
      ["ready", approved, LINK],
      ["in merge queue", approved, LINK],
      ["landed", approved, LINK],
    ] as never);
  });

  test("a pull request closed unmerged reads stopped; a merged one reads landed, and stays drawn after its Builder ends", async () => {
    const merging = loopGarden();
    const merged = await merging.start("shelf", "Build the shelf.");
    await firstRound(merging, merged);
    merging.shows(merged, { state: "MERGED" });
    await merging.look();
    await merging.g.leave(merged, { kind: "person" });
    const closing = loopGarden();
    const closed = await closing.start("shelf", "Build the shelf.");
    await firstRound(closing, closed);
    closing.shows(closed, { state: "CLOSED" });
    await closing.look();
    expect([
      merging.standOf(await merging.flow(), "shelf"),
      closing.standOf(await closing.flow(), "shelf"),
    ]).toEqual([
      ["landed", "round 1", LINK],
      ["stopped", CLOSED_LINE, LINK],
    ] as never);
  });

  test("a land ask in a garden reads waits on you there and in the garden above, and once the person answers it the step moves on in both", async () => {
    const loop = loopGarden();
    const { g, lead } = loop;
    const alder = await gardenUnder(loop, "Alder");
    const built = await startIn(loop, alder, "shelf");
    const reviewer = await firstRound(loop, built);
    await loop.post(reviewer, built, "approve");
    loop.shows(built);
    await loop.look();
    await heldByPerson(loop, built);
    const looked = async (): Promise<readonly Json[]> => {
      Array.from({ length: 3 }).forEach(() => loop.shows(built, HELD));
      await loop.look();
      return [
        loop.stepOf(await flowAt(lead), "shelf"),
        loop.stepOf(await flowAt(g.tendOf(alder)), "shelf"),
      ];
    };
    const asked = await looked();
    const ask = g
      .record()
      .asks.find(
        (one) =>
          one.from === alder &&
          one.key !== null &&
          one.key.startsWith("lands-by-you-"),
      )!;
    doneOf(await g.answer(ask.id, "I do it"));
    expect([asked, await looked()]).toEqual([
      ["waits on you", "waits on you"],
      ["approved", "approved"],
    ] as never);
  });

  test("an approved change whose Fixer ends while its land ask stands still waits on you, and merged on GitHub after, the next look reads landed", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    Array.from({ length: 2 }).forEach(() =>
      loop.shows(built, {
        ...LANDABLE,
        more: { labels: { nodes: [{ name: "adr" }] } },
      }),
    );
    await loop.look();
    await loop.g.leave(built, { kind: "person" });
    const ended = loop.standOf(await loop.flow(), "shelf");
    loop.shows(built, { ...LANDABLE, state: "MERGED" });
    await loop.look();
    expect([ended, loop.standOf(await loop.flow(), "shelf")]).toEqual([
      ["waits on you", "round 1, approved", LINK],
      ["landed", "round 1, approved", LINK],
    ] as never);
  });

  test("a change in the merge queue whose Fixer ended, taken out of the queue by GitHub, reads approved again, and the next look raises the one ask, naming that it left the queue", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const inQueue: Shown = { ...LANDABLE, more: { isMergeQueueEnabled: true } };
    Array.from({ length: 3 }).forEach(() => loop.shows(built, inQueue));
    answer(
      loop.g.world.http,
      graphqlOk({ enqueuePullRequest: { mergeQueueEntry: { position: 1 } } }),
    );
    await loop.look();
    await loop.g.leave(built, { kind: "person" });
    const queued = loop.stepOf(await loop.flow(), "shelf");
    loop.shows(built, inQueue);
    await loop.look();
    const dequeued = loop.stepOf(await loop.flow(), "shelf");
    Array.from({ length: 2 }).forEach(() => loop.shows(built, inQueue));
    await loop.look();
    const raised = loop
      .asked(builderEndedKey(1, loop.heads.get(built)!))
      .map((one) => one.context.includes(githubNoReason(DEQUEUED)));
    expect([
      queued,
      dequeued,
      raised,
      loop.stepOf(await loop.flow(), "shelf"),
    ]).toEqual(["in merge queue", "approved", [true], "waits on you"] as never);
  });

  test("a Reviewer gone reads waits on you with why, and once the person answers the ask a ticket waited on that closed raised, the step no longer waits on them", async () => {
    const gone = loopGarden();
    const built = await gone.start("shelf", "Build the shelf.");
    const reviewer = await firstRound(gone, built);
    await gone.g.leave(reviewer, { kind: "person" });
    gone.shows(built);
    await gone.look();
    const asked = gone.standOf(await gone.flow(), "shelf");
    const closing = loopGarden();
    const first = await closing.start("shelf", "Build the shelf.");
    doneOf(
      await closing.lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    await firstRound(closing, first);
    closing.shows(first, { state: "CLOSED" });
    await closing.look();
    await closing.look();
    const waits = closing.stepOf(await closing.flow(), "jars");
    doneOf(
      await closing.g.answer(
        closing.asked("waits-on-closed-jars")[0]!.id,
        "I do it",
      ),
    );
    await closing.look();
    expect([
      asked,
      waits,
      closing.stepOf(await closing.flow(), "jars"),
    ]).toEqual([
      ["waits on you", REVIEWER_ENDED_LINE, LINK],
      "waits on you",
      "stalled",
    ] as never);
  });

  test("a Builder idle with no result reads building after its first miss and stalled after its second; one waiting on the person reads its step through both", async () => {
    const { g, start, entry, flow, stepOf } = loopGarden();
    const idle = await start("shelf", "Build the shelf.");
    const waiting = await start("nets", "Hang the nets.");
    g.endTurn(idle);
    g.endTurn(waiting);
    const owes = (
      tendy: TendyId,
      owing: "reminded" | "missed",
      onYou: boolean,
    ): void =>
      g.roster.put({
        ...entry(tendy)!,
        owing,
        stall: owing === "missed" ? stallAt(stampOf(g.clock.now())) : null,
        restsOn: "nothing",
        state: onYou
          ? {
              kind: "waitingOnYou",
              ask: "a-1" as never,
              since: stampOf(g.clock.now()),
            }
          : owing === "missed"
            ? {
                kind: "missed",
                owes: "build.handIn or build.stop",
                owedTo: "Yarrow",
                failure: IDLE_AGAIN,
                at: stampOf(g.clock.now()),
              }
            : { kind: "idle" },
      });
    const both = async (): Promise<readonly Json[]> => {
      const read = await flow();
      return [stepOf(read, "shelf"), stepOf(read, "nets")];
    };
    owes(idle, "reminded", false);
    owes(waiting, "reminded", true);
    const first = await both();
    owes(idle, "missed", false);
    owes(waiting, "missed", true);
    expect([first, await both()]).toEqual([
      ["building", "building"],
      ["stalled", "building"],
    ] as never);
  });

  test("a Builder stalled on its result still reads stalled after a restart cut its conversation, as the round it missed is kept", async () => {
    const { g, start, entry, flow, stepOf } = loopGarden();
    const built = await start("shelf", "Build the shelf.");
    g.endTurn(built);
    g.roster.put({
      ...entry(built)!,
      owing: "missed",
      stall: stallAt(stampOf(g.clock.now())),
      restsOn: "nothing",
      state: { kind: "stoppedByDaemon", revival: { kind: "untried" } },
    });
    expect(stepOf(await flow(), "shelf")).toBe("stalled" as never);
  });

  test("a Builder whose round stalled reads its step while its row reads it working or waiting, and stalled only once it rests or a restart stops it, as its row does", async () => {
    const { g, start, entry, flow, stepOf } = loopGarden();
    const built = await start("shelf", "Build the shelf.");
    g.endTurn(built);
    const stalled = stallAt(stampOf(g.clock.now()));
    const reads = async (state: RosterEntry["state"]): Promise<Json> => {
      g.roster.put({
        ...entry(built)!,
        owing: "missed",
        stall: stalled,
        restsOn: "nothing",
        state,
      });
      return stepOf(await flow(), "shelf");
    };
    const steps = [
      await reads({ kind: "working", verb: "editing", silentFor: null }),
      await reads({ kind: "waits", forStep: "background work" }),
      await reads({
        kind: "missed",
        owes: "build.handIn or build.stop",
        owedTo: null,
        failure: IDLE_AGAIN,
        at: stalled.at,
      }),
      await reads({ kind: "stoppedByDaemon", revival: { kind: "untried" } }),
    ];
    expect(steps).toEqual([
      "building",
      "building",
      "stalled",
      "stalled",
    ] as never);
  });

  test("a hand-in whose Reviewer is refused reads stalled with the cause and its pull request, tells the head once, keeps retrying, and reads in review once a Reviewer starts", async () => {
    const loop = loopGarden();
    const { g, start, shows, look, flow, standOf, reviewers, toHead } = loop;
    const built = await start("shelf", "Build the shelf.");
    await start("desk", "Build the desk.");
    g.swap({
      kind: "role",
      role: role("reviewer", ["pr.view"], "reading", "board.garden", []),
    });
    await loop.handIn(built, "Build the shelf");
    loop.found(built);
    shows(built);
    await look();
    const stuck = standOf(await flow(), "shelf");
    shows(built);
    await look();
    const mailed = toHead();
    g.swap({
      kind: "role",
      role: role(
        "reviewer",
        ["review.post", "pr.view", "pr.logs"],
        "reading",
        "board.garden",
        [],
      ),
    });
    shows(built);
    await look();
    expect(drawable(await flow())).toEqual([]);
    expect([
      stuck?.[0],
      String(stuck?.[1]).includes("no Reviewer"),
      stuck?.[2],
      mailed.length,
      mailed[0]?.includes(LINK),
      mailed[0]?.includes("review.post"),
      reviewers().length,
      standOf(await flow(), "shelf")?.[0],
      loop.stepOf(await flow(), "desk"),
    ]).toEqual([
      "stalled",
      true,
      LINK,
      1,
      true,
      true,
      1,
      "in review",
      "assigned",
    ] as never);
  });

  test("a hand-in whose Reviewer is refused still reads stalled with the cause after a restart, tells the head no second time, and goes to one Reviewer once one can start", async () => {
    const loop = loopGarden();
    const { g, start, shows, look, flow, standOf, reviewers, toHead } = loop;
    const built = await start("shelf", "Build the shelf.");
    g.swap({
      kind: "role",
      role: role("reviewer", ["pr.view"], "reading", "board.garden", []),
    });
    await loop.handIn(built, "Build the shelf");
    loop.found(built);
    shows(built);
    await look();
    g.restart();
    shows(built);
    await look();
    const stuck = [
      standOf(await flow(), "shelf")?.[0],
      String(standOf(await flow(), "shelf")?.[1]).includes("no Reviewer"),
      toHead().length,
      reviewers().length,
    ];
    g.swap({
      kind: "role",
      role: role(
        "reviewer",
        ["review.post", "pr.view", "pr.logs"],
        "reading",
        "board.garden",
        [],
      ),
    });
    shows(built);
    await look();
    shows(built);
    await look();
    expect([
      stuck,
      reviewers().length,
      standOf(await flow(), "shelf")?.[0],
    ]).toEqual([["stalled", true, 1, 0], 1, "in review"] as never);
  });

  test("a new round whose Reviewer is refused drops the last round's Reviewer, reads stalled with the cause, raises no Reviewer-ended ask, and retries until one starts", async () => {
    const loop = loopGarden();
    const { g, start, look, flow, standOf, reviewers } = loop;
    const built = await start("shelf", "Build the shelf.");
    const first = await firstRound(loop, built);
    await changesAsked(loop, built, first);
    await g.leave(first, { kind: "person" });
    g.swap({
      kind: "role",
      role: role("reviewer", ["pr.view"], "reading", "board.garden", []),
    });
    await nextRound(loop, built, "Keep the lid on");
    const stuck = standOf(await flow(), "shelf");
    g.swap({
      kind: "role",
      role: role(
        "reviewer",
        ["review.post", "pr.view", "pr.logs"],
        "reading",
        "board.garden",
        [],
      ),
    });
    loop.shows(built);
    await look();
    expect([
      stuck?.[0],
      String(stuck?.[1]).includes("no Reviewer"),
      loop.asked(reviewerGoneKey(built)).length,
      reviewers().length,
      standOf(await flow(), "shelf")?.[0],
    ]).toEqual(["stalled", true, 0, 2, "in review"] as never);
  });

  const assignAlone = async (
    loop: ReturnType<typeof loopGarden>,
    key: string,
  ): Promise<TendyId> => {
    const builder = String(
      doneOf(
        await loop.lead.call("seam.ask", {
          call: "build.assign",
          input: {
            key,
            role: "builder",
            work: { kind: "brief", brief: `Build the ${key}.` },
            then: { kind: "draft" },
          },
        }),
      ).started,
    ) as TendyId;
    loop.g.worktree(builder, REMOTE);
    return builder;
  };

  test("a Builder assigned through build alone that handed in a pull request reads stalled outside Build and land at its address, and the flow's words say to check it and put it in with build-and-land.take; one still building is not drawn", async () => {
    const loop = loopGarden();
    const { flow, standOf } = loop;
    const handed = await assignAlone(loop, "shelf");
    await assignAlone(loop, "desk");
    expect((await loop.handIn(handed, "Build the shelf")).kind).toBe("done");
    const read = await flow();
    expect([
      standOf(read, "shelf")?.[0],
      String(standOf(read, "shelf")?.[1]).includes("outside Build and land"),
      String(standOf(read, "shelf")?.[1]).includes("no Reviewer"),
      standOf(read, "shelf")?.[2],
      standOf(read, "desk"),
      FLOW_SAYS.includes("build-and-land.take"),
      FLOW_SAYS.includes("no Reviewer"),
    ]).toEqual(["stalled", true, false, LINK, null, true, false] as never);
  });

  const directReview = async (
    loop: ReturnType<typeof loopGarden>,
    builder: TendyId,
    key: string,
  ): Promise<TendyId> => {
    const change = {
      repository: REMOTE,
      base: BASE,
      head: loop.heads.get(builder)!,
      from: { kind: "clone" },
    };
    const input = {
      key,
      role: "reviewer",
      change,
      round: 1,
      against: "Build the shelf.",
      then: { kind: "keep" },
    };
    return String(
      doneOf(await loop.lead.call("seam.ask", { call: "review.assign", input }))
        .reviewer,
    ) as TendyId;
  };

  test("a direct hand-in only leaves the board for a review of its own pull request and head", async () => {
    const loop = loopGarden();
    const { g, handIn, post, flow, standOf } = loop;
    const builder = await assignAlone(loop, "shelf");
    doneOf(await handIn(builder, "Build the shelf"));
    await directReview(loop, builder, LINK + "0");
    expect(standOf(await flow(), "shelf")?.[2]).toBe(LINK);
    const reviewer = await directReview(loop, builder, LINK);
    expect(standOf(await flow(), "shelf")).toBeNull();
    doneOf(await post(reviewer, builder, "approve"));
    await g.leave(reviewer, { kind: "person" });
    expect(standOf(await flow(), "shelf")).toBeNull();
    doneOf(await handIn(builder, "Add a lid"));
    const sent = g.world.http.sent().length;
    const read = await flow();
    expect([
      standOf(read, "shelf")?.[0],
      standOf(read, "shelf")?.[2],
      drawable(read),
      g.world.http.sent().length,
    ]).toEqual(["stalled", LINK, [], sent] as never);
  });

  test("a direct hand-in returns to the board if its Reviewer ends before posting", async () => {
    const loop = loopGarden();
    const builder = await assignAlone(loop, "shelf");
    doneOf(await loop.handIn(builder, "Build the shelf"));
    const reviewer = await directReview(loop, builder, LINK);
    expect(loop.standOf(await loop.flow(), "shelf")).toBeNull();
    await loop.g.leave(reviewer, { kind: "person" });
    expect(loop.standOf(await loop.flow(), "shelf")?.[0]).toBe("stalled");
  });

  test("a direct hand-in at a new head replaces an ended holder of the same pull request on the board", async () => {
    const loop = loopGarden();
    const first = await fixerOf(loop);
    await loop.g.leave(first, { kind: "person" });
    const builder = await assignAlone(loop, "desk");
    loop.numbers.set(builder, loop.numbers.get(first)!);
    doneOf(await loop.handIn(builder, "Add a lid"));
    const read = await loop.flow();
    expect(drawable(read)).toEqual([]);
    expect([
      loop.standOf(read, "shelf"),
      loop.standOf(read, "desk")?.[2],
    ]).toEqual([null, LINK]);
  });

  test("two Builders outside Build and land that handed in the same pull request read as one change, and one that stopped is not drawn", async () => {
    const loop = loopGarden();
    const { flow, standOf, numbers } = loop;
    const first = await assignAlone(loop, "shelf");
    const second = await assignAlone(loop, "lid");
    const stopped = await assignAlone(loop, "desk");
    await loop.handIn(first, "Build the shelf");
    numbers.set(second, numbers.get(first)!);
    await loop.handIn(second, "Build the shelf lid");
    expect(
      (await loop.g.tendOf(stopped).call("build.stop", { why: "No wood." }))
        .kind,
    ).toBe("done");
    const read = await flow();
    const nodes = (
      read as { readonly nodes: readonly (readonly Json[])[] }
    ).nodes.filter((one) => one.length === 6);
    expect([
      nodes.length,
      standOf(read, "shelf")?.[2],
      standOf(read, "lid"),
      standOf(read, "desk"),
    ]).toEqual([1, LINK, null, null] as never);
  });

  test("a Builder idle with changes asked and nothing owed reads stalled, naming it; one still working on them reads changes asked", async () => {
    const loop = loopGarden();
    const { g, start, entry, flow, standOf } = loop;
    const built = await start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    await changesAsked(loop, built, reviewer);
    g.roster.put({
      ...entry(built)!,
      owing: "nothing",
      state: { kind: "working", verb: "fixing", silentFor: null },
    });
    const working = standOf(await flow(), "shelf");
    g.roster.put({
      ...entry(built)!,
      owing: "nothing",
      state: { kind: "idle" },
    });
    const idle = standOf(await flow(), "shelf");
    expect([
      working?.[0],
      idle?.[0],
      String(idle?.[1]).includes("shelf"),
      idle?.[2],
      drawable(await flow()),
    ]).toEqual(["changes asked", "stalled", true, LINK, []] as never);
  });

  test("a Builder that leaves stopped reads stopped with its why as the line, and one that ends with no result reads stopped", async () => {
    const { g, start, flow, standOf } = loopGarden();
    const stopping = await start("shelf", "Build the shelf.");
    const leaving = await start("nets", "Hang the nets.");
    doneOf(
      await g
        .tendOf(stopping)
        .call("build.stop", { why: "The shelf needs a wall to hang on." }),
    );
    await g.leave(leaving, { kind: "person" });
    const read = await flow();
    expect([standOf(read, "shelf"), standOf(read, "nets")]).toEqual([
      ["stopped", "The shelf needs a wall to hang on.", ""],
      ["stopped", ENDED_LINE, ""],
    ] as never);
  });

  test("a ticket that waits reads waiting, its line naming what it waits on, with an edge to it beside its Builder's; a Tendy reads the same flow the person sees", async () => {
    const { g, lead, head, entry, start, flow } = loopGarden();
    const built = await start("shelf", "Build the shelf.");
    doneOf(
      await lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    await g.advance(FLOW_EVERY_MS);
    const read = g.reading(head, "build-and-land.flow", {});
    const lane = `${entry(head)!.name}'s garden`;
    expect([
      await flow(),
      read !== null && read.kind === "read" ? read.value : null,
    ]).toEqual([
      {
        name: FLOW_NAME,
        none: NOTHING_STARTED,
        nodes: [
          ["w1", "shelf", "", ["assigned", "plain"], lane, ""],
          ["tendy", built, lane],
          [
            "w2",
            "jars",
            "Waiting for shelf to land",
            ["waiting", "plain"],
            lane,
            "",
          ],
        ],
        edges: [
          [built, "w1", "builds", "built by"],
          ["w2", "w1", "waits on", "waited on by"],
        ],
      },
      await flow(),
    ] as never);
  });

  test("a garden above reads the changes of each garden under it as work nodes in that garden's lane; each garden under it reads only its own, its Builder and Reviewer in its lane", async () => {
    const loop = loopGarden();
    const { g, lead, reviewers } = loop;
    const alder = await gardenUnder(loop, "Alder");
    const birch = await gardenUnder(loop, "Birch");
    const seed = await startIn(loop, alder, "seed");
    const nets = await startIn(loop, birch, "nets");
    await firstRound(loop, seed);
    const reviewer = reviewers().at(-1)!;
    const seedNode = [
      "w1",
      "seed",
      "round 1",
      ["in review", "plain"],
      "Alder's garden",
      LINK,
    ];
    const netsNode = (id: string) => [
      id,
      "nets",
      "",
      ["assigned", "plain"],
      "Birch's garden",
      "",
    ];
    expect([
      await flowAt(lead),
      await flowAt(g.tendOf(alder)),
      await flowAt(g.tendOf(birch)),
    ]).toEqual([
      {
        name: FLOW_NAME,
        none: NOTHING_STARTED,
        nodes: [seedNode, netsNode("w2")],
        edges: [],
      },
      {
        name: FLOW_NAME,
        none: NOTHING_STARTED,
        nodes: [
          seedNode,
          ["tendy", seed, "Alder's garden"],
          ["tendy", reviewer, "Alder's garden"],
        ],
        edges: [
          [seed, "w1", "builds", "built by"],
          [reviewer, "w1", "reviews", "reviewed by"],
        ],
      },
      {
        name: FLOW_NAME,
        none: NOTHING_STARTED,
        nodes: [netsNode("w1"), ["tendy", nets, "Birch's garden"]],
        edges: [[nets, "w1", "builds", "built by"]],
      },
    ] as never);
  });

  test("past 40 nodes in one garden, the landed change leaves first, then the stopped one, and the name says how many were left out", async () => {
    const loop = loopGarden();
    const { g, start, look, shows, flow } = loop;
    const landed = await start("k1", "Build k1.");
    await firstRound(loop, landed);
    shows(landed, { state: "MERGED" });
    await look();
    const stopped = await start("k2", "Build k2.");
    doneOf(
      await g.tendOf(stopped).call("build.stop", { why: "Nothing to build." }),
    );
    for (const n of Array.from({ length: 20 }, (_, at) => at + 3))
      await start(`k${n}`, `Build k${n}.`);
    const read = (await flow()) as {
      readonly name: string;
      readonly nodes: readonly (readonly Json[])[];
    };
    const titles = read.nodes
      .filter((one) => one.length === 6)
      .map((one) => one[1]);
    expect([
      read.nodes.length,
      titles.includes("k1"),
      titles.includes("k2"),
      titles.length,
      read.name,
    ]).toEqual([40, false, false, 20, leftOutName(2, 0)] as never);
  });

  test("past 40 nodes of open changes only, the ones that moved last leave and the one waiting longest stays, and the name says how many left out are open", async () => {
    const loop = loopGarden();
    const { g, start, flow } = loop;
    for (const n of Array.from({ length: 22 }, (_, at) => at + 1)) {
      await start(`k${n}`, `Build k${n}.`);
      await g.advance(1_000);
    }
    const read = (await flow()) as {
      readonly name: string;
      readonly nodes: readonly (readonly Json[])[];
    };
    const titles = read.nodes
      .filter((one) => one.length === 6)
      .map((one) => one[1]);
    expect([
      read.nodes.length,
      ["k1", "k2", "k21", "k22"].filter((key) => titles.includes(key)),
      read.name,
    ]).toEqual([40, ["k1", "k2"], leftOutName(2, 2)] as never);
  });

  test("past 40 changes under a garden above, landed changes leave first, the one that landed first before the other, then stopped ones, and the name says how many were left out", async () => {
    const loop = loopGarden();
    const { g, flow, shows, look } = loop;
    const alder = await gardenUnder(loop, "Alder");
    const stopped = await startIn(loop, alder, "k1");
    doneOf(
      await g.tendOf(stopped).call("build.stop", { why: "Nothing to build." }),
    );
    const later = await startIn(loop, alder, "k2");
    const sooner = await startIn(loop, alder, "k3");
    for (const builder of [sooner, later]) {
      await firstRound(loop, builder);
      shows(builder, { state: "MERGED" });
      await look();
    }
    for (const n of Array.from({ length: 38 }, (_, at) => at + 4))
      await startIn(loop, alder, `k${n}`);
    const drawn = async (): Promise<readonly Json[]> => {
      const read = (await flow()) as {
        readonly name: string;
        readonly nodes: readonly (readonly Json[])[];
      };
      return [
        read.nodes.length,
        ["k1", "k2", "k3"].filter((key) =>
          read.nodes.some((one) => one[1] === key),
        ),
        read.name,
      ];
    };
    const one = await drawn();
    await startIn(loop, alder, "k42");
    expect([one, await drawn()]).toEqual([
      [40, ["k1", "k2"], leftOutName(1, 0)],
      [40, ["k1"], leftOutName(2, 0)],
    ] as never);
  });

  const fixerIn = async (starter: Tend, name: string): Promise<TendyId> =>
    String(
      doneOf(
        await starter.start({
          role: "fixer",
          parent: actsFor(starter.caller),
          name,
          brief: "Fix the kettle.",
          machine: null,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        }),
      ).started,
    ) as TendyId;

  test("a pull request tended outside Build and land in a garden below is drawn where that garden carries Build and land, so its head can put it in, and not where it does not", async () => {
    const loop = loopGarden();
    const { g, lead, head, standOf } = loop;
    const alder = await gardenUnder(loop, "Alder");
    const birch = await fixerIn(lead, "Birch");
    for (const [garden, number] of [
      [alder, 1],
      [birch, 2],
    ] as const)
      doneOf(
        await g
          .tendOf(await fixerIn(g.tendOf(garden), `Kettle ${number}`))
          .call("seam.take", { owner: "o", repo: "r", number }),
      );
    const read = await flowAt(lead);
    const node = (
      read as { readonly nodes: readonly (readonly Json[])[] }
    ).nodes.find((one) => one[1] === "o/r#1");
    expect([
      standOf(read, "o/r#1"),
      node?.[4],
      standOf(read, "o/r#2"),
      standOf(await flowAt(g.tendOf(alder)), "o/r#1"),
      head !== alder,
    ]).toEqual([
      ["stalled", TENDED_OUTSIDE_LINE, LINK],
      "Alder's garden",
      null,
      ["stalled", TENDED_OUTSIDE_LINE, LINK],
      true,
    ] as never);
  });

  test("a head whose board does not show the flow gets it proposed by its first start; once dropped, no start proposes it again", async () => {
    const { g, head, start } = loopGarden();
    g.swap({
      kind: "role",
      role: role("lead", ["seam.ask"], "folder", "board.garden", [
        "build-and-land",
      ]),
    });
    await start("seed", "Order the seed.");
    const proposed = g.board(head).proposals.map((proposal) => proposal.edit);
    const dropped = g
      .board(head)
      .proposals.map((proposal) => g.drop(head, proposal.id).kind);
    await start("nets", "Hang the nets.");
    expect([proposed, dropped, g.board(head).proposals]).toEqual([
      [
        {
          kind: "add",
          region: {
            id: "flow",
            title:
              "Who builds what: each Builder, its Reviewer and where it stands",
            component: "build-and-land.flow",
          },
        },
      ],
      ["done"],
      [],
    ] as never);
  });

  test("a head whose board already shows the flow gets no proposal from its starts", async () => {
    const { g, head, start } = loopGarden();
    await start("seed", "Order the seed.");
    expect(g.board(head).proposals).toEqual([]);
  });
});

test("Build and land's look is every two minutes and is the toolkit's one listener", () => {
  expect(buildAndLand.listens.map((one) => [one.id, one.every])).toEqual([
    ["look", LOOK_MS],
  ] as never);
});
