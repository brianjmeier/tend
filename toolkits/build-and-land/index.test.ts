import { describe, expect, test } from "bun:test";

import {
  actsFor,
  questionsOf,
  refused,
  defineRole,
  defineToolkit,
  done,
  getTendy,
  isRecord,
  stampOf,
  type Answer,
  type CommitId,
  type ResultId,
  type Json,
  type RosterEntry,
  type Tend,
  type TendyId,
  ComponentId,
} from "tend";
import { gardenDescribedBy } from "tend/testing";
import board from "../board/index";
import { KIT_DESCRIBER } from "../../packages/kit/src/index";
import {
  decodeWith,
  listed,
  RegionId,
} from "../../packages/protocol/src/index";

import build from "../build/index";
import github from "../github/index";
import {
  answer,
  detailIn,
  detailOf,
  draftsOf,
  drive,
  ends,
  flush,
  GRAPHQL,
  head as pullHead,
  listsOpen,
  showsPull,
  ok,
  pull,
  onGitHub,
  startOf,
  status,
  TEND,
  type Answered,
} from "../github/fixtures";
import pr from "../pr/index";
import { ORPHAN_LOOK_MS } from "../pr/orphans";
import { OPEN_PULLS_LOOK_MS } from "../pr/open-pulls";
import type { Stand } from "../pr/stand";
import { DETAIL_QUERY } from "../github/facts";
import { branchKey } from "../pr/agreement";
import {
  allSent,
  graphqlOk,
  keeping,
  oldTrain,
  ONE,
  PROOF,
  proves,
  GIVEN_BACK,
} from "../pr/fixtures";
import { yesKey } from "../pr/card";
import { NOT_YET, YES } from "../pr/yes";
import { FORKED_PULL } from "../pr/reviewing";
import { graphOf } from "../../packages/kit/src/parts/graph/graph";
import {
  CUT_WHILE_MOVING,
  LEFT_UNTOLD,
  LETTERS_HANG,
  startedAgain,
} from "../review/fixtures";
import review, { STANDS_BY_APPROVED, type Reviewed } from "../review/index";
import buildAndLand, {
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
  NEWS_MS,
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
  FORKED_OUTSIDE_LINE,
  TENDED_OUTSIDE_LINE,
  unknownWaitWords,
  waitClosedTrouble,
  waitedOnWords,
} from "./index";
import {
  CI_WAITING,
  draftLine,
  LATER_PUSH_LINE,
  unreviewedLetter,
} from "./words";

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

const ticket = (key: string) => ({ key, brief: null });

const BASE = pullHead(0, 1);

const receipts: Json[] = [];

const UNIT_PASSED = {
  nodes: [
    {
      commit: {
        statusCheckRollup: {
          state: "SUCCESS",
          contexts: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [
              {
                __typename: "CheckRun",
                name: "unit",
                status: "COMPLETED",
                conclusion: "SUCCESS",
              },
            ],
          },
        },
      },
    },
  ],
};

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

const EARLIER = {
  ...buildAndLand,
  tools: {
    ...buildAndLand.tools,
    leaveOpen: {
      says: "Raises an ask under a key and keeps the key on a Tendy's record.",
      input: { tendy: "string", key: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (
        tend: Tend,
        input: { readonly tendy: string; readonly key: string },
      ) => {
        const raised = await tend.trouble({
          ...waitClosedTrouble(ticket("lids"), ticket("jars"), "dropped", 0),
          key: input.key,
        });
        if (raised.kind === "refused") return raised;
        const at = `${actsFor(tend.caller)}/${input.tendy}`;
        await tend.store.update(at, (raw) =>
          isRecord(raw)
            ? {
                ...raw,
                asking: input.key,
                adr: { head: "abc", offered: true },
              }
            : raw,
        );
        return done("left", input.key);
      },
    },
    graphOffered: {
      says: "Keeps that the graph was offered, as versions before the ticket board did.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend: Tend) => {
        await tend.store.put(`flow/${actsFor(tend.caller)}`, "proposed");
        return done("kept", "proposed");
      },
    },
    heldBefore: {
      says: "Keeps on a taken change what an earlier version kept of a reviewer's hold there.",
      input: { tendy: "string", at: "string", told: "boolean" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (
        tend: Tend,
        input: {
          readonly tendy: string;
          readonly at: string;
          readonly told: boolean;
        },
      ) => {
        const key = `${actsFor(tend.caller)}/${input.tendy}/o/r/1`;
        await tend.store.update(key, (raw) =>
          isRecord(raw)
            ? {
                ...raw,
                held: {
                  head: input.at,
                  why: ["@kim requested changes"],
                  told: input.told,
                  changes: ["kim"],
                  waiting: [],
                  unknown: false,
                  unapproved: false,
                },
              }
            : raw,
        );
        return done("kept", input.at);
      },
    },
    promisedBefore: {
      says: "Promises the head words of an earlier version, and keeps them as it did.",
      input: { words: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend: Tend, { words }: { readonly words: string }) => {
        const head = actsFor(tend.caller);
        await tend.store.put(`lands/${head}`, {
          words,
          at: tend.world.clock.now(),
        });
        return tend.promise(head, "lands", words, 1_000_000);
      },
    },
    seedRecords: {
      says: "Restores persisted data from an earlier installation.",
      input: { records: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend: Tend, { records }: { readonly records: string }) => {
        const values = JSON.parse(records) as { readonly [key: string]: Json };
        await tend.store.transact(
          () =>
            new Map<string, Json | null>([
              ...Object.entries(values),
              ["records/version", null],
            ]),
        );
        return done("seeded", true);
      },
    },
    legacyCopies: {
      says: "Restores two records made by the former per-garden writer.",
      input: { tendy: "string", from: "string", to: "string", round: "number" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (
        tend: Tend,
        input: {
          readonly tendy: string;
          readonly from: string;
          readonly to: string;
          readonly round: number;
        },
      ) => {
        for (const key of await tend.store.keys()) {
          const raw = await tend.store.get(key);
          if (
            !isRecord(raw) ||
            raw.tendy !== input.tendy ||
            !isRecord(raw.pull)
          )
            continue;
          const {
            garden: _garden,
            plannedIn: _planned,
            builders: _builders,
            ...legacy
          } = raw;
          await tend.store.transact(
            () =>
              new Map<string, Json | null>([
                [key, null],
                [
                  `${input.from}/${input.tendy}/o/r/1`,
                  { ...legacy, verdict: legacy.verdict ?? "approve", round: 1 },
                ],
                [
                  `${input.to}/${input.tendy}/o/r/1`,
                  {
                    ...legacy,
                    assigned: { kind: "taken" },
                    verdict: null,
                    round: input.round,
                    movedAt: tend.world.clock.now() + 1,
                  },
                ],
              ]),
          );
          break;
        }
        await tend.store.remove("records/version");
        return done("restored", input.tendy);
      },
    },
    pullRecords: {
      says: "Reads persisted pull records, including old copies, for migration verification.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend: Tend) => {
        const records = await Promise.all(
          (await tend.store.keys()).map((key) => tend.store.get(key)),
        );
        return done(
          "records",
          records.filter((raw) => isRecord(raw) && isRecord(raw.pull)),
        );
      },
    },
    strays: {
      says: "Imports an old garden copy, including its obsolete timestamp.",
      input: { tendy: "string", garden: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (
        tend: Tend,
        input: { readonly tendy: string; readonly garden: string },
      ) => {
        for (const key of await tend.store.keys()) {
          const raw = await tend.store.get(key);
          if (
            !isRecord(raw) ||
            raw.tendy !== input.tendy ||
            !isRecord(raw.pull)
          )
            continue;
          const {
            garden: _garden,
            plannedIn: _planned,
            builders: _builders,
            ...legacy
          } = raw;
          await tend.store.put(`${input.garden}/${input.tendy}/o/r/1`, {
            ...legacy,
            movedAt: tend.world.clock.now() + 1_000_000,
          });
          break;
        }
        await tend.store.remove("records/version");
        return done("kept", input.garden);
      },
    },
    keptOf: {
      says: "What is stored of a Tendy's change.",
      input: { tendy: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend: Tend, input: { readonly tendy: string }) => {
        const [key] = (await tend.store.keys()).filter((one) =>
          one.startsWith(`${actsFor(tend.caller)}/${input.tendy}`),
        );
        return done("kept", {
          loop: await tend.store.get(key!),
          last: await tend.store.get(`last/${key}`),
        });
      },
    },
  },
} as typeof buildAndLand;

const BY_ITS_CLOCK = {
  ...EARLIER,
  listens: EARLIER.listens.filter((one) => String(one.id) === "look"),
} as typeof buildAndLand;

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

const leadOn = (board: string) =>
  role("lead", ["seam.ask", "build-and-land.leaveOpen"], "folder", board, [
    "build-and-land",
  ]);

const LEAD = leadOn("build-and-land.head");
const VERIFYING_FIXER = role(
  "fixer",
  ["seam.take", "seam.ask", "pr.agree", "pr.proved"],
  "folder",
  "board.garden",
  [],
);

const ROLES = [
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
  role("mender", ["seam.take", "seam.ask"], "folder", "board.garden", []),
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
  readonly repository?: { readonly [field: string]: Json };
};

const gardenOf = (
  loop: typeof buildAndLand,
  pulls: typeof keeping,
  wears: typeof LEAD,
) => {
  receipts.length = 0;
  const g = gardenDescribedBy(
    {
      toolkits: [loop, github, pulls, build, review, SEAM, board],
      roles: [wears, ...ROLES],
    },
    KIT_DESCRIBER,
  );
  onGitHub(g.world, "t0ken");
  g.choose("repository", REMOTE);
  g.has(REMOTE, BASE as CommitId);
  const lead = g.wear("lead");
  const head = idOf(lead);
  const entry = (id: TendyId) => getTendy(g.roster.roster(), id);
  const start = async (key: string, brief: string): Promise<TendyId> => {
    const builder = String(
      doneOf(
        await lead.call("build-and-land.start", { key, brief, waitsOn: [] }),
      ).started,
    ) as TendyId;
    titles.set(builder, key);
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
  const titles = new Map<TendyId, string>();
  const heads = new Map<TendyId, string>();
  const provesAt = (builder: TendyId, at: string): Promise<void> => {
    const working = g.tendOf(builder);
    return proves(
      { call: (call, input) => working.call("seam.ask", { call, input }) },
      at,
    );
  };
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
            pressed: null,
          }),
        },
      }),
    );
    return taken;
  };
  const leavesOpen = async (tendy: TendyId, key: string): Promise<void> => {
    doneOf(await lead.call("build-and-land.leaveOpen", { tendy, key }));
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
    detailIn(
      shown.repository ?? {},
      {
        ...pull(number, 1),
        ...(titles.has(branch as TendyId)
          ? { title: titles.get(branch as TendyId)! }
          : {}),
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
  const passes = async (ms: number): Promise<void> => {
    for (let left = ms; left > 0; left -= FLOW_EVERY_MS) {
      await g.advance(Math.min(left, FLOW_EVERY_MS));
      await g.acted();
    }
  };
  const look = (): Promise<void> => passes(LOOK_MS);
  const reviewers = () =>
    g
      .record()
      .starts.filter((one) => String(one.role) === "reviewer")
      .map((one) => one.tendy);
  const post = async (
    reviewer: TendyId,
    builder: TendyId,
    verdict: "approve" | "changes",
    round?: number,
  ): Promise<Answer> => {
    const posting = () =>
      g.tendOf(reviewer).call("review.post", {
        head: heads.get(builder)!,
        ...(round === undefined ? {} : { round }),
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
    ).nodes.find(
      (one) =>
        one.length === 6 &&
        (one[1] === title || String(one[1]).replace(/ #\d+$/, "") === title),
    );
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
    shownAt,
    found,
    look,
    passes,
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
    leavesOpen,
    heads,
    numbers,
    titles,
  };
};

const loopGarden = () => gardenOf(BY_ITS_CLOCK, keeping, LEAD);

const firstRound = async (
  loop: ReturnType<typeof loopGarden>,
  builder: TendyId,
  shown: Shown = {},
): Promise<TendyId> => {
  await loop.handIn(builder, "Build the shelf");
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

test("a slow head stays pending without a failed look and retries behind another ticket", async () => {
  const loop = loopGarden();
  const first = await loop.start("shelf", "Build the shelf.");
  const next = await loop.start("desk", "Build the desk.");
  await loop.handIn(first, "Shelf");
  await loop.handIn(next, "Desk");
  const { g } = loop;
  const before = (await g.acted()).length;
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
  loop.shows(next);
  g.world.http.respondNever("POST", GRAPHQL);
  await g.advance(LOOK_MS - waited);
  const second = await drive(g, g.acted(), 500, 35_000);
  expect(loop.reviewers()).toHaveLength(1);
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
});

test("a slow review look continues with the next pull instead of spending a minute on the first ones", async () => {
  const loop = loopGarden();
  const first = await loop.start("shelf", "Build a shelf.");
  const next = await loop.start("desk", "Build a desk.");
  await loop.handIn(first, "Build the shelf");
  await loop.handIn(next, "Build the desk");
  for (const builder of [first, next]) {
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
      .filter((body) => body.query === DETAIL_QUERY)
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

const shownTo = (
  loop: ReturnType<typeof loopGarden>,
  built: TendyId,
  shown: Shown,
  times: number,
): void =>
  Array.from({ length: times }).forEach(() => loop.shows(built, shown));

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

const kettlePicture = {
  kind: "drawn",
  arrows: [
    ["Cook", "sets down", "Kettle"],
    ["Kettle", "rests on", "Shelf"],
  ],
  marks: [{ name: "Shelf", is: "changed" }],
  risks: [{ at: "Kettle", could: "Could fall" }],
};

const explains = async (
  g: ReturnType<typeof gardenOf>["g"],
  tendy: TendyId,
  head: string,
  picture: Json = { kind: "none", why: "A sentence says it all." },
): Promise<void> => {
  doneOf(
    await g.tendOf(tendy).call("seam.ask", {
      call: "pr.agree",
      input: {
        explain: {
          head,
          picture,
          changes: "The shelf holds a kettle.",
          risks: [{ risk: "It could fall.", prevention: "Two nails." }],
          checked: {
            kind: "none",
            untried: "Nobody has put a full kettle on it.",
            would: "A day under one would show it.",
          },
        },
      },
    }),
  );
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
      ["shelf to land (our Reviewer, draft · round 1)"],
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
      ["2 changes to land, first shelf"],
      ["shelf to land (its Builder, starts)"],
    ] as never);
  });
});

describe("what the head waits for stays short, and the board says the rest", () => {
  const PROOF = Array.from({ length: 60 }, (_, n) => `proof${n}`).join(" ");

  const named = (n: number): string => `shelf${n}`;

  test("nine changes promise the head their number and the first one's name, and the graph says of each where it stands", async () => {
    const loop = loopGarden();
    const { g, lead, head, look } = loop;
    for (let n = 1; n <= 9; n++)
      await lead.call("build-and-land.start", {
        key: named(n),
        brief: "Build it.",
        waitsOn: n === 1 ? [] : [named(1)],
      });
    await look();
    const flow = JSON.stringify(await loop.flow());
    expect([
      g.promised(head).map((one) => one.words),
      Array.from({ length: 9 }, (_, n) => flow.includes(named(n + 1))),
    ]).toEqual([
      ["9 changes to land, first shelf1"],
      Array(9).fill(true),
    ] as never);
  });

  test("one change with a whole proof for a title promises a line that holds its first words", async () => {
    const loop = loopGarden();
    const built = await loop.start("THE-12", PROOF);
    loop.titles.set(built, "A different change title");
    await loop.handIn(built, "Build the shelf");
    loop.shows(built);
    await loop.look();
    const [words] = loop.g.promised(loop.head).map((one) => one.words);
    expect([
      words!.includes("proof0"),
      words!.split(/\s+/).length < 25,
    ]).toEqual([true, true]);
  });

  test("the long words an earlier version promised are said again once, and a later look leaves them", async () => {
    const { g, lead, head, look, start } = loopGarden();
    await start("shelf", "Build the shelf.");
    await start("lid", "Build the lid.");
    await look();
    await lead.call("build-and-land.promisedBefore", { words: PROOF });
    const before = g.promised(head)[0]!;
    await look();
    const renewed = g.promised(head)[0]!;
    await look();
    expect([
      before.words,
      renewed.words,
      renewed.until !== before.until,
      g.promised(head),
      g.record().mails,
    ]).toEqual([
      PROOF,
      "2 changes to land, first shelf",
      true,
      [renewed],
      [],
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
      "our Reviewer",
      "nothing",
    ] as never);
  });

  test("a hand-in whose receipt is kept but whose Builder is not released goes to one Reviewer; the same hand-in after a restart releases the Builder and starts no second Reviewer", async () => {
    const loop = loopGarden();
    const { g, entry, start, look, flow, stepOf, reviewers } = loop;
    const built = await start("shelf", "Build the shelf.");
    g.breakOnce("leaveResult", 0);
    const unreleased = await loop.handIn(built, "Build the shelf");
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
      ["unreachable", 1, "our Reviewer", "open", null],
      { number: 1, url: LINK, opened: true, owes: [] },
      1,
      1,
      "our Reviewer",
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
      "our Reviewer",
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
      "our Reviewer",
      "draft · round 4",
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
    expect(stepOf(await flow(), "shelf")).toBe("its Builder");
    expect(readies()).toBe(0);
    expect(g.record().asks).toHaveLength(0);

    await loop.lead.mail(
      built,
      "Check the hinge and prove that the lid stays on.",
    );
    await nextRound(loop, built, "The hinge now holds under load");
    expect(String(g.standsAt(reviewer))).toBe(heads.get(built)!);
    expect(reviewers()).toEqual([reviewer]);
    expect(stepOf(await flow(), "shelf")).toBe("our Reviewer");
    expect(toHead()).toHaveLength(1);
  });

  test("the look that sends the step-back letter keeps the head's promise, so a head that answers within one look is not reminded; the next look drops it while the Builder stays idle", async () => {
    const { loop, built, reviewer } = await handedInAgain();
    const { g, head, look } = loop;
    await changesAsked(loop, built, reviewer);
    const lettered = g.promised(head).length;
    loop.shows(built);
    await look();
    expect([lettered, g.promised(head)]).toEqual([1, []] as never);
  });

  test("a stepped-back change saved again for a later push stays the head's own: its grace counts from the verdict, not from the save", async () => {
    const { loop, built, reviewer } = await handedInAgain();
    const { g, head, look } = loop;
    await changesAsked(loop, built, reviewer);
    loop.shows(built);
    await look();
    const dropped = g.promised(head);
    pushedOnly(loop, built);
    loop.shows(built);
    await look();
    expect([dropped, g.promised(head)]).toEqual([[], []] as never);
  });

  test("a change past the step-back limit whose Builder has ended is the head's own, with nobody working on it", async () => {
    const { loop, built, reviewer } = await handedInAgain();
    const { g, head, look } = loop;
    await changesAsked(loop, built, reviewer);
    g.roster.remove(built);
    loop.shows(built);
    await look();
    expect(g.promised(head)).toEqual([]);
  });

  test("a change past the step-back limit whose Builder works on the head's next step is waited on again, as the Builder works toward it", async () => {
    const { loop, built, reviewer } = await handedInAgain();
    const { g, shows, look, head, entry } = loop;
    await changesAsked(loop, built, reviewer);
    shows(built);
    await look();
    const withLead = g.promised(head);
    await loop.lead.mail(
      built,
      "Check the hinge and prove that the lid stays on.",
    );
    g.roster.put({
      ...entry(built)!,
      state: { kind: "working", verb: "reading", silentFor: null },
    });
    await look();
    expect([withLead, g.promised(head).map((one) => one.key)]).toEqual([
      [],
      ["lands"],
    ] as never);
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
    g.swap({ kind: "toolkit", toolkit: BY_ITS_CLOCK });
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
    expect(stepOf(await flow(), "shelf")).toBe("our Reviewer");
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
    expect(loop.stepOf(await loop.flow(), "shelf")).toBe("our Reviewer");
  });

  for (const after of [0, 1])
    test(`an interruption after ${after} saves when retiring the old question cannot strand a change`, async () => {
      const { loop, built, reviewer } = await previousRoundLimit();
      loop.g.breakOnce({ keep: "build-and-land" }, after);
      for (let i = 0; i < 2; i++) {
        loop.shows(built);
        await loop.look();
      }
      expect(loop.stepOf(await loop.flow(), "shelf")).toBe("our Reviewer");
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
    g.swap({ kind: "toolkit", toolkit: BY_ITS_CLOCK });
    loop.shows(built);
    await loop.look();
    expect(answers.map((answer) => answer.kind)).toEqual(["done"]);
    expect(mailedTo(loop, reviewer)).toEqual(before);
    expect(loop.stepOf(await loop.flow(), "shelf")).toBe("our Reviewer");
  });

  test("the earlier version's Wait for me is respected if the person already chose it", async () => {
    const { loop, built, reviewer, ask } = await previousRoundLimit();
    expect((await loop.g.answer(ask.id, "Wait for me")).kind).toBe("done");
    const messages = mailedTo(loop, reviewer);
    loop.shows(built);
    await loop.look();
    expect(mailedTo(loop, reviewer)).toEqual(messages);
    expect(loop.stepOf(await loop.flow(), "shelf")).toBe("our Reviewer");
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
    await explains(g, built, heads.get(built)!, kettlePicture);
    shows(built);
    await look();
    const brief = g
      .record()
      .starts.find((one) => String(one.role) === "reviewer")?.brief;
    for (const fact of [
      "The shelf holds a kettle.",
      "It could fall.",
      "Nobody has put a full kettle on it.",
      "Cook sets down Kettle.",
      "Kettle rests on Shelf.",
      "Changed: Shelf.",
      "Risk at Kettle: Could fall.",
      "Check the explanation and picture",
    ])
      expect(brief).toContain(fact);
    expect([
      waiting,
      reviewers().length,
      brief?.includes("> - a demo of the lid: the lid holds at 40 cm"),
    ]).toEqual([[0, 1], 1, true]);
  });

  test.each(["before", "after"] as const)(
    "a picture supplied %s approval gets one review of its own and a correction gets another",
    async (when) => {
      const loop = loopGarden();
      const { g, start, post, look, reviewers, readies, heads } = loop;
      const built = await start("shelf", "Build the shelf.");
      const reviewer = await firstRound(loop, built);
      const explain = (picture: Json) =>
        explains(g, built, heads.get(built)!, picture);
      const seen = async () => {
        shownTo(loop, built, {}, 3);
        await look();
      };
      if (when === "before") await explain(kettlePicture);
      doneOf(await post(reviewer, built, "approve"));
      await seen();
      if (when === "after") await explain(kettlePicture);
      await seen();
      const rounds = () =>
        mailedTo(loop, reviewer).filter((line) =>
          line.includes("Kettle rests on Shelf."),
        );
      expect(rounds()).toHaveLength(1);
      expect(rounds()[0]).toContain("Risk at Kettle: Could fall.");
      const corrected = {
        ...kettlePicture,
        risks: [{ at: "Kettle", could: "Could leak" }],
      };
      await explain(corrected);
      doneOf(await post(reviewer, built, "approve", 2));
      await seen();
      await seen();
      expect(rounds()).toHaveLength(2);
      expect(rounds()[1]).toContain("Risk at Kettle: Could leak.");
      expect(readies()).toBe(0);
      doneOf(await post(reviewer, built, "approve", 3));
      await seen();
      await explain(corrected);
      g.restart();
      await seen();
      expect(rounds()).toHaveLength(2);
      expect(reviewers()).toEqual([reviewer]);
      expect(loop.stepOf(await loop.flow(), "shelf")).toBe("checks");
    },
  );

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
    shownTo(loop, built, { ci: "SUCCESS" }, 2);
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
      "its Builder",
    ] as never);
  });

  test("a garden whose repository is a checkout here, its origin on GitHub, has a hand-in assigned its Reviewer as one chosen by its address", async () => {
    const loop = loopGarden();
    const { g, start, found, shows, look, reviewers, heads, numbers } = loop;
    const HERE = "/work/shelf";
    g.choose("repository", HERE);
    g.has(HERE, BASE as CommitId);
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
    ]).toEqual(["builder", [], [], "our Reviewer"] as never);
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
    ]).toEqual([1, [reviewerGoneLetter(entry(built)!.name)], "you"] as never);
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
      "our Reviewer",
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
    await post(reviewer, built, "approve", 2);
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

  const pushedOnly = (
    loop: ReturnType<typeof loopGarden>,
    built: TendyId,
  ): string => {
    const at = pullHead(8, 8);
    loop.heads.set(built, at);
    return at;
  };

  const postedAt = async (
    loop: ReturnType<typeof loopGarden>,
    reviewer: TendyId,
    at: string,
    verdict: "approve" | "changes",
  ): Promise<void> => {
    doneOf(
      await loop.g.tendOf(reviewer).call("review.post", {
        head: at,
        verdict,
        summary: "Ran the shelf tests.",
        findings: verdict === "changes" ? [FINDING] : [],
      }),
    );
  };

  const findingsTo = (
    loop: ReturnType<typeof loopGarden>,
    tendy: TendyId,
  ): readonly string[] =>
    mailedTo(loop, tendy).filter((one) => one.includes(FINDING.body));

  test("findings on the head a Builder handed in reach it once, though it pushed another since and did not hand that in", async () => {
    const loop = loopGarden();
    const built = await loop.start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    const read = loop.heads.get(built)!;
    pushedOnly(loop, built);
    loop.shows(built);
    await loop.look();
    await postedAt(loop, reviewer, read, "changes");
    for (const _ of [1, 2, 3]) {
      loop.shows(built);
      await loop.look();
    }
    const letters = findingsTo(loop, built);
    expect([
      letters.length,
      letters[0]?.includes(read),
      loop.standOf(await loop.flow(), "shelf")?.slice(0, 2),
    ]).toEqual([
      1,
      true,
      ["its Builder", "draft · changes asked, round 1"],
    ] as never);
  });

  test("findings on the head of taken work reach whoever tends it once, though it pushed another before the look", async () => {
    const loop = loopGarden();
    const built = await loop.start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    const read = await approvedThenPushed(loop, built, reviewer);
    await postedAt(loop, reviewer, read, "changes");
    const next = pullHead(9, 9);
    loop.heads.set(built, next);
    loop.shows(built);
    for (const _ of [1, 2, 3]) {
      loop.shows(built);
      await loop.look();
    }
    const letters = findingsTo(loop, built);
    expect([letters.length, letters[0]?.includes(read.slice(0, 7))]).toEqual([
      1,
      true,
    ]);
  });

  test("an approval of the head a Builder handed in counts for that head: the one it pushed since goes to the same Reviewer, and nothing lands on the old approval", async () => {
    const loop = loopGarden();
    const built = await loop.start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    const read = loop.heads.get(built)!;
    const pushed = pushedOnly(loop, built);
    await postedAt(loop, reviewer, read, "approve");
    const said: Json[] = [];
    for (const _ of [1, 2]) {
      shownTo(loop, built, LANDABLE, 3);
      await loop.look();
      said.push(loop.standOf(await loop.flow(), "shelf")!.slice(0, 2));
    }
    expect(said).toEqual([
      ["Tend", LATER_PUSH_LINE],
      ["its Fixer", "owes its proof: the tests pass at the…"],
    ]);
    expect([
      merges(loop),
      mailedTo(loop, built).filter(
        (one) => one.includes("pr.proved") && one.includes(pushed.slice(0, 7)),
      ).length,
      mailedTo(loop, built).filter((one) => one.includes("no agreed proof")),
    ]).toEqual([[], 1, []] as never);
  });

  test("an approval of a head Tend saw pushed past never reads as landing next", async () => {
    const loop = loopGarden();
    const built = await loop.start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    const read = loop.heads.get(built)!;
    pushedOnly(loop, built);
    loop.shows(built);
    await loop.look();
    await postedAt(loop, reviewer, read, "approve");
    expect(loop.standOf(await loop.flow(), "shelf")?.slice(0, 2)).toEqual([
      "Tend",
      draftLine(LATER_PUSH_LINE),
    ]);
  });

  test("once the branch returns to the reviewed head, the graph shows the approval without promising a merge", async () => {
    const loop = loopGarden();
    const built = await loop.start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    const read = loop.heads.get(built)!;
    pushedOnly(loop, built);
    loop.shows(built);
    await loop.look();
    loop.heads.set(built, read);
    loop.shows(built);
    await loop.look();
    await postedAt(loop, reviewer, read, "approve");
    expect(loop.standOf(await loop.flow(), "shelf")?.slice(0, 2)).toEqual([
      "Tend",
      "draft · our Reviewer approved",
    ]);
  });

  test("the graph says changes were asked only once whoever works on it was told", async () => {
    const loop = loopGarden();
    const built = await loop.start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    await loop.post(reviewer, built, "changes");
    const before = loop.stepOf(await loop.flow(), "shelf");
    loop.shows(built);
    await loop.look();
    expect([before, loop.stepOf(await loop.flow(), "shelf")]).toEqual([
      "our Reviewer",
      "its Builder",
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
    ]).toEqual([[landedLetter(LINK)], "landed", [], "closed"] as never);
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

const openLanding = (
  loop: ReturnType<typeof loopGarden>,
): readonly (string | null)[] => {
  const open = loop.lead.openAsks();
  return open.kind === "asks"
    ? open.asks
        .map((one) => one.key)
        .filter((key) => key?.startsWith("lands-by-you-"))
    : [];
};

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
  loop: Pick<ReturnType<typeof loopGarden>, "g">,
  tendy: TendyId,
): readonly string[] =>
  loop.g
    .record()
    .mails.filter((one) => one.to === tendy)
    .map((one) => one.body);

const pressed = (
  loop: Pick<ReturnType<typeof loopGarden>, "g">,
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

const mutated = (loop: Pick<ReturnType<typeof loopGarden>, "g">): void =>
  answer(
    loop.g.world.http,
    graphqlOk({ done: { pullRequest: { isDraft: false } } }),
  );

const HELD: Shown = { ...LANDABLE, isDraft: true };

const draftedByPerson = async (
  loop: ReturnType<typeof loopGarden>,
  built: TendyId,
): Promise<void> => {
  Array.from({ length: 3 }).forEach(() => loop.shows(built, HELD));
  mutated(loop);
  await loop.look();
  loop.shows(built, LANDABLE);
  mutated(loop);
  doneOf(await pressed(loop, "pr.draft", ONE));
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

  test("its Reviewer waits for nothing once the person closes the change", async () => {
    const loop = loopGarden();
    await fixerOf(loop);
    const reviewer = loop.reviewers().at(-1)!;
    const before = loop.g.promised(reviewer).length;
    loop.g.world.http.respond("PATCH", `${PULLS}/1`, ok({ html_url: LINK }));
    const closed = await pressed(loop, "pr.close", {
      owner: "o",
      repo: "r",
      number: 1,
      comment: null,
    });
    expect([before, closed.kind, loop.g.promised(reviewer)]).toEqual([
      1,
      "done",
      [],
    ] as never);
  });

  test("its Reviewer waits for the next head from its approval until the change lands", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const waits = () =>
      loop.g.promised(loop.reviewers().at(-1)!).map((one) => one.words);
    const approved = waits();
    shownTo(loop, built, LANDABLE, 3);
    loop.g.world.http.respond(
      "PUT",
      MERGE,
      ok({ merged: true, sha: loop.heads.get(built)! }),
    );
    await loop.look();
    expect([approved, merges(loop).length, waits()]).toEqual([
      [STANDS_BY_APPROVED],
      1,
      [],
    ]);
  });

  test("where the repository allows a rebase alone, the head's look merges by it and the person is asked nothing", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const repository = {
      squashMergeAllowed: false,
      mergeCommitAllowed: false,
      rebaseMergeAllowed: true,
    };
    for (const _ of [1, 2, 3]) loop.shows(built, { ...LANDABLE, repository });
    loop.g.world.http.respond(
      "PUT",
      MERGE,
      ok({ merged: true, sha: loop.heads.get(built)! }),
    );
    await loop.look();
    expect(merges(loop)).toEqual([
      { merge_method: "rebase", sha: loop.heads.get(built)! },
    ]);
    expect(loop.g.record().asks).toEqual([]);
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
      await pressed(loop, "pr.waitFor", {
        owner: "o",
        repo: "r",
        number: 1,
        on: "check: e2e",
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

  test("an ask raised about landing that a change request on GitHub overtakes is closed, and one whose pull request closes is closed too", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const refused = async (): Promise<void> => {
      shownTo(loop, built, LANDABLE, 3);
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
    };
    const openLands = (): readonly string[] => {
      const open = loop.lead.openAsks();
      return open.kind === "asks"
        ? open.asks.flatMap((one) =>
            one.key.startsWith("lands-by-you-") ? [one.key] : [],
          )
        : [];
    };
    await refused();
    const first = openLands().length;
    Array.from({ length: 2 }).forEach(() =>
      loop.shows(built, {
        ...LANDABLE,
        more: heldOnGitHub(loop.heads.get(built)!),
      }),
    );
    await loop.look();
    const overtaken = openLands().length;
    await loop.leavesOpen(built, `lands-by-you-1-${loop.heads.get(built)!}`);
    const again = openLands().length;
    loop.shows(built, { ...LANDABLE, state: "CLOSED" });
    await loop.look();
    expect([
      first,
      overtaken,
      again,
      openLands().length,
      loop.stepOf(await loop.flow(), "shelf"),
    ]).toEqual([1, 0, 1, 0, "closed"] as never);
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
    ]).toEqual(["merge queue", "landed", 1, true, 1, 1] as never);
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
        "Try again",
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

  test("dismissal of a retry never retries the merge or approves a replacement question", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    shownTo(loop, built, LANDABLE, 3);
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
    const [ask] = loop.g
      .record()
      .asks.filter((one) => one.key?.startsWith("lands-by-you-"));
    expect(ask).toBeDefined();
    await loop.g.dismiss(ask!.id);
    loop.g.restart();
    shownTo(loop, built, LANDABLE, 5);
    await loop.look();
    await loop.look();
    expect(merges(loop)).toHaveLength(1);
    expect(openLanding(loop)).toHaveLength(1);
    expect(openLanding(loop)[0]).not.toBe(ask!.key);
    expect((await loop.g.answer(ask!.id, "Try again")).kind).toBe("refused");
  });

  test("not yet: an approvals: 2 block with one approval at its head sends no merge, raises no ask and tells nobody; with two, the next look merges", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    loop.shows(built, LANDABLE);
    mutated(loop);
    commented(loop, 2);
    doneOf(
      await pressed(loop, "pr.waitFor", {
        owner: "o",
        repo: "r",
        number: 1,
        on: "approvals: 2",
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
    shownTo(loop, built, { ...asked, ci: "PENDING" }, 2);
    commented(loop, 1);
    doneOf(
      await pressed(loop, "pr.waitFor", {
        owner: "o",
        repo: "r",
        number: 1,
        on: "review: kim",
      }),
    );
    Array.from({ length: 3 }).forEach(() => loop.shows(built, asked));
    mutated(loop);
    await loop.look();
    const readied = loop.readies();
    loop.shows(built, { ...asked, isDraft: false });
    mutated(loop);
    doneOf(await pressed(loop, "pr.draft", ONE));
    loop.shows(built, asked);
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
    shownTo(loop, built, { ...held, ci: "PENDING" }, 2);
    commented(loop, 1);
    doneOf(
      await pressed(loop, "pr.waitFor", {
        owner: "o",
        repo: "r",
        number: 1,
        on: "review: lee",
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
      await pressed(loop, "pr.waitFor", {
        owner: "o",
        repo: "r",
        number: 1,
        on: "review: kim",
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

  test("a Draft press closes the old landing ask; an explained decision can ready that head", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await draftedByPerson(loop, built);
    await loop.leavesOpen(built, `lands-by-you-1-${loop.heads.get(built)!}`);
    shownTo(loop, built, HELD, 3);
    await loop.look();
    expect([
      loop.readies(),
      merges(loop),
      openOf(loop),
      loop.stepOf(await loop.flow(), "shelf"),
    ]).toEqual([1, [], [], "Tend"] as never);
    await explains(loop.g, built, loop.heads.get(built)!);
    shownTo(loop, built, HELD, 5);
    await loop.look();
    const card = loop.g
      .record()
      .asks.find((one) => one.key?.startsWith(yesKey(ONE)));
    expect(card).toBeDefined();
    doneOf(await loop.g.answer(card!.id, YES));
    shownTo(loop, built, HELD, 3);
    mutated(loop);
    await loop.look();
    expect(loop.readies()).toBe(2);
  });

  const READY: Shown = {
    ...LANDABLE,
    more: { drafts: draftsOf(["ReadyForReview"]) },
  };

  const pushedAfterDraft = async (
    drafts: (
      loop: ReturnType<typeof loopGarden>,
      built: TendyId,
    ) => Promise<void>,

    looks: { readonly before: number; readonly after: number },
  ) => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const [reviewer] = loop.reviewers();
    const drafted = (...log: Parameters<typeof draftsOf>[0]): Shown => ({
      ...LANDABLE,
      isDraft: true,
      more: { drafts: draftsOf(log) },
    });
    shownTo(loop, built, drafted(), 3);
    mutated(loop);
    await loop.look();
    const log = ["ReadyForReview", "ConvertToDraft"] as const;
    await drafts(loop, built);
    for (let look = 0; look < looks.before; look += 1) {
      shownTo(loop, built, drafted(...log), 2);
      await loop.look();
    }
    const pushed = loop.g.commitIn(built);
    loop.heads.set(built, pushed);
    await loop.provesAt(built, pushed);
    shownTo(loop, built, drafted(...log), 2);
    await loop.look();
    const approval = await loop.post(reviewer!, built, "approve");
    doneOf(approval);
    for (let look = 0; look < looks.after; look += 1) {
      shownTo(loop, built, drafted(...log), 3);
      mutated(loop);
      await loop.look();
    }
    return {
      readies: loop.readies(),
      asked: landsAsked(loop).length,
      step: loop.stepOf(await loop.flow(), "shelf"),
      merges: merges(loop),
      open: openLanding(loop),
      pushed,
    };
  };

  test("a draft made by hand on GitHub stays in draft across a push while Tend seeks an explanation", async () => {
    expect(
      await pushedAfterDraft(async () => {}, { before: 0, after: 2 }),
    ).toMatchObject({
      readies: 1,
      asked: 0,
      step: "Tend",
      merges: [],
    });
  });

  test("one Tend marked ready and drafted again for a wait, before GitHub's log told of the ready, says its turn and never manual", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const logged = (...log: Parameters<typeof draftsOf>[0]) => ({
      more: { drafts: draftsOf(log) },
    });
    shownTo(loop, built, { ...HELD, ...logged() }, 3);
    mutated(loop);
    await loop.look();
    loop.shows(built, { ...LANDABLE, ...logged() });
    mutated(loop);
    commented(loop, 2);
    const until = `until ${new Date(loop.g.clock.now() + 24 * 60 * 60_000).toISOString().slice(0, 16)}Z`;
    doneOf(await pressed(loop, "pr.waitFor", { ...ONE, on: until }));
    const log = ["ReadyForReview", "ConvertToDraft"] as const;
    shownTo(loop, built, { ...HELD, ...logged(...log) }, 4);
    await loop.look();
    expect([
      loop.readies(),
      loop.standOf(await loop.flow(), "shelf")?.slice(0, 2),
    ]).toEqual([1, ["its turn", "draft · after 2026-01-06 09:06 UTC"]]);
  });

  test("a push after the person's Draft press still owes proof", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await draftedByPerson(loop, built);
    loop.heads.set(built, loop.g.commitIn(built));
    loop.shows(built, HELD);
    for (const _ of [1, 2]) {
      loop.shows(built, HELD);
      await loop.look();
    }
    expect([
      loop.readies(),
      merges(loop),
      landsAsked(loop),
      mailedTo(loop, built),
      loop.stepOf(await loop.flow(), "shelf"),
    ]).toEqual([
      1,
      [],
      [],
      [expect.stringContaining("pr.proved")],
      "its Fixer",
    ] as never);
    loop.shows(built, HELD);
    await loop.look();
    expect(loop.stepOf(await loop.flow(), "shelf")).toBe("its Fixer");
    loop.shows(built, HELD);
    doneOf(await pressed(loop, "pr.draft", ONE));
    loop.shows(built, HELD);
    await loop.look();
    expect(loop.stepOf(await loop.flow(), "shelf")).toBe("its Fixer");
  });

  test("a manual draft seen both before and after a push leaves no old card", async () => {
    const { asked, open } = await pushedAfterDraft(async () => {}, {
      before: 1,
      after: 2,
    });
    expect([asked, open]).toEqual([0, []]);
  });

  test("a draft a Tendy made while it worked is marked ready once the next head is approved, and nobody is asked", async () => {
    const seen = await pushedAfterDraft(
      async (loop, built) => {
        loop.shows(built, READY);
        mutated(loop);
        doneOf(
          await loop.lead.call("seam.ask", { call: "pr.draft", input: ONE }),
        );
      },
      { before: 0, after: 1 },
    );
    expect([seen.readies, seen.asked]).toEqual([2, 0]);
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
        "Try again",
      ),
    );
    await joined();
    expect([
      standing,
      left,
      enqueues(),
      loop.stepOf(await loop.flow(), "shelf"),
    ]).toEqual([
      [1, "merge queue"],
      [1, "you", 1, 1],
      2,
      "merge queue",
    ] as never);
  });

  test.each([
    ["", false],
    [", though they had said yes before they put it on the train", true],
  ])(
    "an approved pull request an older version kept on a merge train waits for the person's yes, on its card and on the board, and lands once they gave it%s",
    async (_name, saidBefore) => {
      const loop = loopGarden();
      const built = await fixerOf(loop);
      const saysYes = async () =>
        doneOf(
          await loop.g.press(loop.g.home).call("pr.sayYes", {
            ...ONE,
            head: loop.heads.get(built)!,
            covers: [`every-change:1:${loop.heads.get(built)!}`],
          }),
        );
      await explains(loop.g, built, loop.heads.get(built)!);
      if (saidBefore) {
        loop.shows(built, LANDABLE);
        await saysYes();
      }
      loop.shows(built, LANDABLE);
      loop.shows(built, LANDABLE);
      doneOf(
        await loop.lead.call("seam.ask", {
          call: "pr.plant",
          input: oldTrain(loop.g.home, [1], []),
        }),
      );
      Array.from({ length: 3 }).forEach(() => loop.shows(built, LANDABLE));
      loop.g.world.http.respond(
        "PUT",
        MERGE,
        ok({ merged: true, sha: loop.heads.get(built)! }),
      );
      await loop.look();
      Array.from({ length: 4 }).forEach(() => loop.shows(built, LANDABLE));
      await loop.look();
      const cards = (): readonly string[] =>
        loop.g
          .record()
          .asks.flatMap((one) =>
            one.key?.startsWith("yes:o/r#1") === true ? [one.context] : [],
          );
      const waiting = [
        merges(loop),
        cards().map((one) => one.includes("nothing lands without you")),
        loop.stepOf(await loop.flow(), "shelf"),
      ];
      Array.from({ length: 4 }).forEach(() => loop.shows(built, LANDABLE));
      await saysYes();
      await loop.look();
      expect([waiting, merges(loop).length]).toEqual([
        [[], [true], "you"],
        1,
      ] as never);
    },
  );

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

  const pushedBeforeGates = (
    loop: ReturnType<typeof loopGarden>,
    built: TendyId,
  ) => {
    loop.shows(built, LANDABLE);
    loop.heads.set(built, loop.g.commitIn(built));
    loop.shows(built, LANDABLE);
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

  test("a draft that pr.ready refuses because CI started again since the look read it is a wait: nobody is asked", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const draft: Shown = { ...LANDABLE, isDraft: true };
    Array.from({ length: 2 }).forEach(() => loop.shows(built, draft));
    loop.shows(built, { ...draft, ci: "PENDING" });
    await loop.look();
    expect([loop.readies(), landsAsked(loop)]).toEqual([0, []] as never);
  });

  test("while CI is pending or failing at an approved head, the flow says so rather than a plain approval", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await lookedAs(loop, built, { ...LANDABLE, approved: false }, 2);
    const before = JSON.stringify(loop.standOf(await loop.flow(), "shelf"));
    await lookedAs(loop, built, { ...LANDABLE, ci: "PENDING" }, 1);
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
      pending.includes("CI running"),
      failing.includes("CI failing"),
      openOf(loop),
    ]).toEqual([false, true, true, []] as never);
  });
});

const fixerStarted = async (
  loop: ReturnType<typeof loopGarden>,
  name: string,
): Promise<TendyId> =>
  String(
    doneOf(
      await loop.lead.start({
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
      }),
    ).started,
  ) as TendyId;

const greenAt = (at: string): Answered =>
  detailOf(
    {
      ...pull(1, 1),
      id: "PR1",
      headRefOid: at,
      baseRefOid: BASE,
      isDraft: false,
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
      commits: UNIT_PASSED,
    },
    { login: TEND },
  );

describe("one way to land, whoever built it", () => {
  const LOOK = "the lid";

  const needsYou = [
    {
      why: "choice",
      what: LOOK,
      look: "the demo on the pull request",
      files: ["docs/**"],
    },
  ];

  const mergeable = (
    loop: ReturnType<typeof loopGarden>,
    built: TendyId,
  ): void =>
    loop.g.world.http.respond(
      "PUT",
      MERGE,
      ok({ merged: true, sha: loop.heads.get(built)! }),
    );

  const yesCards = (loop: ReturnType<typeof loopGarden>) =>
    loop.g.record().asks.filter((one) => one.key?.startsWith(yesKey(ONE)));

  const approvedNeeding = async (
    loop: ReturnType<typeof loopGarden>,
  ): Promise<TendyId> => {
    const built = await loop.start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    doneOf(
      await loop.g.tendOf(built).call("seam.ask", {
        call: "pr.agree",
        input: {
          proof: [{ kind: "shown", what: PROOF }],
          needsYou,
          safe: [],
        },
      }),
    );
    await loop.post(reviewer, built, "approve");
    shownTo(loop, built, {}, 2);
    await loop.look();
    await loop.post(reviewer, built, "approve", 2);
    await explains(loop.g, built, loop.heads.get(built)!);
    loop.shows(built);
    await loop.look();
    return built;
  };

  test("a change that needs the person waits in draft for their yes before GitHub review, then opens and lands", async () => {
    const loop = loopGarden();
    const built = await approvedNeeding(loop);
    const draft = { ...HELD, approved: false };
    shownTo(loop, built, draft, 3);
    await loop.look();
    expect([
      loop.readies(),
      merges(loop),
      yesCards(loop).map((one) => one.from),
      loop.standOf(await loop.flow(), "shelf")?.slice(0, 2),
      landsAsked(loop),
    ]).toEqual([
      0,
      [],
      [loop.head],
      ["you", `draft · your yes: ${LOOK}`],
      [],
    ] as never);
    loop.shows(built, draft);
    doneOf(await loop.g.answer(yesCards(loop)[0]!.id, YES));
    shownTo(loop, built, draft, 3);
    mutated(loop);
    await loop.look();
    expect([loop.readies(), merges(loop)]).toEqual([1, []] as never);
    shownTo(loop, built, LANDABLE, 3);
    mergeable(loop, built);
    await loop.look();
    expect([merges(loop).length, yesCards(loop).length]).toEqual([1, 1]);
  });

  test("a change that waits for a time before the person's yes says its turn while no card is open, and you once one is", async () => {
    const loop = loopGarden();
    const built = await approvedNeeding(loop);
    const draft = { ...HELD, approved: false };
    commented(loop, 3);
    const until = `until ${new Date(loop.g.clock.now() + 24 * 60 * 60_000).toISOString().slice(0, 16)}Z`;
    shownTo(loop, built, draft, 3);
    doneOf(await pressed(loop, "pr.waitFor", { ...ONE, on: until }));
    const stands = async () => {
      shownTo(loop, built, draft, 4);
      await loop.look();
      return [
        yesCards(loop).length,
        ...(loop.standOf(await loop.flow(), "shelf")?.slice(0, 2) ?? []),
      ];
    };
    const waits = await stands();
    shownTo(loop, built, draft, 3);
    doneOf(await pressed(loop, "pr.unblock", { ...ONE, by: until }));
    expect([waits, await stands()]).toEqual([
      [0, "its turn", "draft · after 2026-01-06 09:06 UTC, then you"],
      [1, "you", `draft · your yes: ${LOOK}`],
    ]);
    expect([loop.readies(), merges(loop)]).toEqual([0, []]);
  });

  test("once the person answered the card, the change is no longer theirs, also before the next look", async () => {
    const loop = loopGarden();
    const built = await approvedNeeding(loop);
    shownTo(loop, built, HELD, 3);
    await loop.look();
    const before = loop.stepOf(await loop.flow(), "shelf");
    loop.shows(built, HELD);
    doneOf(await loop.g.answer(yesCards(loop)[0]!.id, YES));
    expect([before, loop.stepOf(await loop.flow(), "shelf")]).toEqual([
      "you",
      "Tend",
    ]);
  });

  test("Not yet holds the draft without sending an empty proof assignment or asking again at that head", async () => {
    const loop = loopGarden();
    const built = await approvedNeeding(loop);
    shownTo(loop, built, HELD, 3);
    await loop.look();
    loop.shows(built, HELD);
    doneOf(await loop.g.answer(yesCards(loop)[0]!.id, NOT_YET));
    for (const _ of [1, 2]) {
      shownTo(loop, built, HELD, 2);
      await loop.look();
    }
    expect([
      loop.readies(),
      merges(loop),
      yesCards(loop).length,
      mailedTo(loop, built).filter((one) => one.includes("pr.proved")),
      loop.standOf(await loop.flow(), "shelf")?.slice(0, 2),
    ]).toEqual([
      0,
      [],
      1,
      [],
      ["its turn", "draft · waiting until tomorrow to ask again"],
    ] as never);
  });

  test("approved, proved and green after its Fixer ended, it lands with nobody asked", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await loop.g.leave(built, { kind: "person" });
    shownTo(loop, built, LANDABLE, 3);
    mergeable(loop, built);
    await loop.look();
    expect([
      merges(loop).length,
      loop.lead.openAsks(),
      loop.stepOf(await loop.flow(), "shelf"),
    ]).toEqual([1, { kind: "asks", asks: [] }, "landed"] as never);
  });

  test("a head pushed after its Fixer ended lands nothing, and the garden's head is told once to give it to someone", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    await loop.g.leave(built, { kind: "person" });
    const pushed = pullHead(9, 9);
    loop.heads.set(built, pushed);
    const before = loop.toHead().length;
    loop.shows(built, LANDABLE);
    for (const _ of [1, 2]) {
      shownTo(loop, built, LANDABLE, 1);
      await loop.look();
    }
    expect([merges(loop), loop.toHead().slice(before)]).toEqual([
      [],
      [unreviewedLetter(LINK, pushed)],
    ] as never);
  });

  test("work put in with take leaves draft and merges like a Builder's, with nobody asked", async () => {
    const loop = loopGarden();
    const { g, lead, reviewers } = loop;
    const fixer = await fixerStarted(loop, "Kettle");
    doneOf(await loop.takes(fixer, ONE));
    const at = g.offer(REMOTE).commit;
    const shown = (isDraft: boolean, times: number): void =>
      Array.from({ length: times }).forEach(() =>
        answer(
          g.world.http,
          detailOf(
            {
              ...pull(1, 1),
              id: "PR1",
              headRefOid: at,
              baseRefOid: BASE,
              isDraft,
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
              commits: UNIT_PASSED,
            },
            { login: TEND },
          ),
        ),
      );
    shown(true, 1);
    doneOf(await lead.call("build-and-land.take", { tendy: fixer, ...ONE }));
    doneOf(
      await g.tendOf(reviewers()[0]!).call("review.post", {
        head: at,
        verdict: "approve",
        summary: "Ran the kettle tests.",
        findings: [],
      }),
    );
    shown(true, 3);
    mutated(loop);
    await loop.look();
    const readied = loop.readies();
    shown(false, 3);
    g.world.http.respond("PUT", MERGE, ok({ merged: true, sha: at }));
    await loop.look();
    expect([readied, merges(loop).length, loop.lead.openAsks()]).toEqual([
      1,
      1,
      { kind: "asks", asks: [] },
    ] as never);
  });

  test("a change taken without terms stays manual: no proof assignment, Reviewer or merge, even for its own Fixer", async () => {
    const loop = loopGarden();
    const { g, lead, reviewers } = loop;
    const fixer = await fixerStarted(loop, "Kettle");
    doneOf(await g.tendOf(fixer).call("seam.take", ONE));
    const at = g.offer(REMOTE).commit;
    const shown = (): void => answer(g.world.http, greenAt(at));
    shown();
    doneOf(await lead.call("build-and-land.take", { tendy: fixer, ...ONE }));
    shown();
    await loop.look();
    const merged = await g.tendOf(fixer).call("seam.ask", {
      call: "pr.merge",
      input: { ...ONE, how: "squash", head: at },
    });
    expect([
      refusedAs(merged)[0],
      mailedTo(loop, fixer),
      loop.stepOf(await loop.flow(), "PR 1"),
      reviewers(),
      merges(loop),
    ]).toEqual(["denied", [], "its Fixer", [], []] as never);
  });

  const peeked = async (
    loop: ReturnType<typeof loopGarden>,
    key: string,
  ): Promise<{ readonly [field: string]: Json }> =>
    doneOf(
      await loop.lead.call("seam.ask", { call: "pr.peek", input: { key } }),
    ).value as { readonly [field: string]: Json };

  const planted = async (
    loop: ReturnType<typeof loopGarden>,
    key: string,
    value: Json,
  ): Promise<void> => {
    doneOf(
      await loop.lead.call("seam.ask", {
        call: "pr.plant",
        input: { key, value: JSON.stringify(value) },
      }),
    );
  };

  const waitsForPreview = async (
    loop: ReturnType<typeof loopGarden>,
  ): Promise<void> => {
    const preview = { kind: "preview" };
    await planted(loop, "pr:o/r#1", {
      ...(await peeked(loop, "pr:o/r#1")),
      blocked: {
        blocks: [
          {
            block: preview,
            reasons: [{ kind: "hand", by: "person", at: 0 }],
          },
        ],
        proofs: [],
        unmet: [preview],
        judgedAt: null,
        drafted: false,
        requeue: false,
        requeueMethod: null,
        merged: [],
        noted: null,
        answeredNo: [],
      },
    });
  };

  test.each([
    ["without terms it requests a plan", true, [false]],
    ["with terms its Fixer is told which proof is owed once", false, [true]],
  ] as const)(
    "a proof an earlier version still waited for holds the change it approved: %s",
    async (_name, unnamed, told) => {
      const loop = loopGarden();
      loop.g.swap({ kind: "role", role: VERIFYING_FIXER });
      const built = await fixerOf(loop);
      const key = branchKey("o", "r", built);
      await planted(loop, key, {
        ...(await peeked(loop, key)),
        ...(unnamed ? { terms: null, shown: [] } : {}),
        review: null,
      });
      await waitsForPreview(loop);
      for (const _ of [1, 2, 3]) {
        shownTo(loop, built, LANDABLE, 3);
        await loop.look();
      }
      expect([
        merges(loop),
        mailedTo(loop, built)
          .filter((one) => one.includes("pr.proved"))
          .map((one) => one.includes("a preview round")),
      ]).toEqual([[], told] as never);
    },
  );

  test("a proof an earlier version waited for is asked for once, by name, where the record does not know its branch yet", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const key = branchKey("o", "r", built);
    await planted(loop, key, { ...(await peeked(loop, key)), review: null });
    await waitsForPreview(loop);
    const kept = await peeked(loop, "pr:o/r#1");
    await planted(loop, "pr:o/r#1", {
      ...kept,
      tending: { ...(kept.tending as object), branch: null },
    });
    await planted(loop, "stand:pr:o/r#1", null);
    const told: number[] = [];
    for (const _ of [1, 2, 3, 4]) {
      shownTo(loop, built, LANDABLE, 3);
      await loop.look();
      told.push(
        mailedTo(loop, built).filter((one) => one.includes("still needs"))
          .length,
      );
    }
    expect([
      told,
      mailedTo(loop, built).filter((one) => one.includes("a preview round"))
        .length,
      merges(loop),
    ]).toEqual([[1, 1, 1, 1], 1, []] as never);
  });

  test("a restart after a Reviewer was marked asked, and before it was, asks it at the next look", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const [reviewer] = loop.reviewers();
    const key = branchKey("o", "r", built);
    const kept = await peeked(loop, key);
    await planted(loop, key, {
      ...kept,
      review: { ...(kept.review as object), kind: "asked" },
    });
    const before = mailedTo(loop, reviewer!).length;
    shownTo(loop, built, LANDABLE, 3);
    await loop.look();
    expect([mailedTo(loop, reviewer!).length - before, merges(loop)]).toEqual([
      1,
      [],
    ] as never);
  });

  test("terms named after an earlier version approved a change are read before it lands: their proof is owed, and nothing merges on the old approval", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    doneOf(
      await loop.lead.call("seam.ask", {
        call: "pr.plant",
        input: {
          key: branchKey("o", "r", built),
          value: JSON.stringify({
            terms: {
              proof: [{ kind: "shown", what: "a run on a copy of the shelf" }],
              needsYou: [],
              safe: [],
              by: `tendy:${built}`,
              at: 0,
            },
            shown: [],
            review: null,
            yes: [],
            notYet: null,
            pressed: null,
          }),
        },
      }),
    );
    shownTo(loop, built, LANDABLE, 3);
    mergeable(loop, built);
    await loop.look();
    expect([
      merges(loop),
      mailedTo(loop, built).filter((one) =>
        one.includes("a run on a copy of the shelf"),
      ).length,
    ]).toEqual([[], 1] as never);
  });

  test("a change whose Tendy ended goes on under the one that takes its pull request up, with a Reviewer at the head it pushed", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    const { g } = loop;
    await g.leave(built, { kind: "person" });
    const next = await fixerStarted(loop, "Lamp");
    doneOf(await g.tendOf(next).call("seam.take", ONE));
    const pushed = g.offer(REMOTE).commit;
    loop.heads.set(built, pushed);
    shownTo(loop, built, LANDABLE, 4);
    await loop.look();
    const letters = mailedTo(loop, next).filter((one) =>
      one.includes("pr.proved"),
    );
    const flow = await loop.flow();
    expect([letters.length, loop.standOf(flow, "shelf")]).toEqual([
      1,
      ["its Fixer", "owes its proof: the tests pass at the…", LINK],
    ] as never);
  });

  test.each([["adr-merge-o/r#1-abc"], ["builder-ended-1-abc"]])(
    "an ask an earlier version left open under %s is closed at the next look",
    async (key) => {
      const loop = loopGarden();
      const built = await fixerOf(loop);
      await loop.leavesOpen(built, key);
      const open = (): number => {
        const read = loop.lead.openAsks();
        return read.kind === "asks" ? read.asks.length : -1;
      };
      const before = open();
      shownTo(loop, built, { ...LANDABLE, ci: "PENDING" }, 1);
      await loop.look();
      expect([before, open()]).toEqual([1, 0]);
    },
  );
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
      [1, "you"],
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
      ["you", "Stalled · desk's Builder ended, no pull request", ""],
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
    g.swap({ kind: "toolkit", toolkit: BY_ITS_CLOCK });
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
      [1, "you"],
      [0, "waiting", 2],
      ["Build the shelf.", "Build the shelf.", "Put the jars on the shelf."],
      "its Builder",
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
      ["its Builder"],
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
      "its Builder",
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
        if (!replaced && query === DETAIL_QUERY) {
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
        if (replaced.length === 0 && query === DETAIL_QUERY)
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
      "its Builder",
    ] as never);
  });

  test.each(["MERGED", "CLOSED"] as const)(
    "a ticket dropped while a look reads what it waits on, which shows %s, is not started, and the ask that look raised about it closes",
    async (state) => {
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
      doneOf(await loop.handIn(first, "Build the shelf"));
      await g.leave(first, { kind: "person" });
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
          if (drops.length === 0 && query === DETAIL_QUERY)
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
      "its Builder",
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
  test.each(["person", "garden"] as const)(
    "after the %s ends the holder, a replacement can take the pull and enter review",
    async (by) => {
      const loop = loopGarden();
      const { g, head, lead, reviewers } = loop;
      const first = await fixerStarted(loop, "Shelf");
      const next = await fixerStarted(loop, "Desk");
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
    const first = await fixerStarted(loop, "Shelf");
    await enter(first);
    await g.leave(first, { kind: "person" });
    const next = await fixerStarted(loop, "Desk");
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
      "our Reviewer",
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
      stepOf(read, "PR 1"),
      reviewers().length,
    ]).toEqual([
      { taken: { link: LINK, reviewer: reviewers()[0]! } },
      true,
      "our Reviewer",
      1,
    ] as never);
  });

  test("a Fixer whose pull request landed here is taken with each one it tends next, two of them in at once, each with its own Reviewer and drawn on the flow", async () => {
    const loop = loopGarden();
    const { g, look, reviewers, flow, stepOf } = loop;
    const built = await fixerStarted(loop, "Kettle");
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
      stepOf(read, "PR 1"),
      stepOf(read, "PR 2"),
      stepOf(read, "PR 3"),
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
      "our Reviewer",
      "our Reviewer",
      [],
    ] as never);
  });

  test("a record kept by the earlier version, one per Tendy, still holds its pull request: taking it again starts no Reviewer, and another the Tendy tends goes in beside it", async () => {
    const loop = loopGarden();
    const { g, lead, head, reviewers, flow, stepOf } = loop;
    const fixer = await fixerStarted(loop, "Kettle");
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
    g.swap({ kind: "toolkit", toolkit: BY_ITS_CLOCK });
    const first = reviewers()[0]!;
    const again = await tendsAndTaken(loop, fixer, 1);
    const next = await tendsAndTaken(loop, fixer, 2);
    const read = await flow();
    expect([
      (keys as readonly string[]).includes(`${head}/${fixer}`),
      doneOf(again),
      doneOf(next),
      reviewers().length,
      stepOf(read, "PR 1"),
      stepOf(read, "PR 2"),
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
      "our Reviewer",
      "our Reviewer",
    ] as never);
  });

  test("a pull request a Tendy of the garden tends outside Build and land reads stalled at its address, saying nobody reviews it; once taken it is drawn once, in review", async () => {
    const loop = loopGarden();
    const { g, flow, standOf } = loop;
    const fixer = await fixerStarted(loop, "Kettle");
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
      standOf(inside, "PR 1")?.[0],
      (inside as { readonly nodes: readonly (readonly Json[])[] }).nodes.filter(
        (one) => one[5] === LINK,
      ).length,
    ]).toEqual([
      ["stalled", TENDED_OUTSIDE_LINE, LINK],
      [[fixer, "tends"]],
      [],
      "our Reviewer",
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
    const next = await fixerStarted(loop, "Desk");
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
    const fixer = await fixerStarted(loop, "Kettle");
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
          commits: UNIT_PASSED,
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
    const held = loop.standOf(await loop.flow(), "PR 1");
    expect([held?.[1], drawable(await loop.flow())]).toEqual([
      "changes asked by kim",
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
    const cleared = loop.standOf(await loop.flow(), "PR 1");
    expect([
      told.length,
      told[0]?.includes(LINK),
      held?.[0],
      String(held?.[1]).includes("kim"),
      merges(loop),
      landsAsked(loop),
      cleared?.[0],
      String(cleared?.[1]).includes("kim"),
    ]).toEqual([1, true, "stalled", true, [], [], "Tend", false] as never);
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
    const fixer = await fixerStarted(loop, "Kettle");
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
          commits: UNIT_PASSED,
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
      loop.standOf(await loop.flow(), "PR 1")?.slice(0, 2),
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
      loop.standOf(await loop.flow(), "PR 1")?.slice(0, 2),
      drawable(await loop.flow()),
      merges(loop),
      landsAsked(loop),
    ]).toEqual([
      [0, ["people on GitHub", "approval on GitHub"], []],
      1,
      true,
      ["stalled", "changes asked by kim"],
      [],
      [],
      [],
    ] as never);
  });

  test("a Tendy not one level down and one that does not tend the pull request are refused in words; a Fixer that tends it is put in, stays a Fixer, and one Reviewer is assigned at its head, whose review stays in Tend and is not posted on the pull request", async () => {
    const loop = loopGarden();
    const { g, lead, head, entry, look, reviewers } = loop;
    const fixer = await fixerStarted(loop, "Kettle");
    const other = await fixerStarted(loop, "Lamp");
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
    const fixer = await fixerStarted(loop, "Kettle");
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
      doneOf(
        await lead.call("seam.ask", {
          call: "pr.peek",
          input: { key: branchKey("o", "r", "robin/pr-1") },
        }),
      ).value,
    ]).toEqual([
      ["denied", FORKED_PULL],
      ["denied", FORKED_PULL],
      [],
      0,
      "stalled",
      [],
      expect.objectContaining({ review: null }),
    ] as never);
  });

  test("a taken pull request whose Reviewer ended raises the one ask, and Hand it in again gives it to exactly one new live Reviewer under the head at its head, so it reads in review", async () => {
    const loop = loopGarden();
    const { g, lead, head, entry, look, reviewers, asked, flow, stepOf } = loop;
    const fixer = await fixerStarted(loop, "Kettle");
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
      stepOf(await flow(), "PR 1"),
    ]).toEqual([
      [["Hand it in again"]],
      "done",
      [[head, true, at]],
      "our Reviewer",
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

  test("a pull request tended outside Build and land goes by its title once Tend has read it", async () => {
    const loop = loopGarden();
    const fixer = await fixerStarted(loop, "Kettle");
    doneOf(await loop.takes(fixer, ONE));
    const stand: Stand = {
      by: fixer,
      head: BASE,
      branch: "robin/pr-1",
      title: "Oil the hinge",
      at: 0,
      stage: "reviews",
      short: "needs approval",
      tone: "plain",
      yours: false,
      waits: [],
    };
    doneOf(
      await loop.lead.call("seam.ask", {
        call: "pr.plant",
        input: { key: "stand:pr:o/r#1", value: JSON.stringify(stand) },
      }),
    );
    expect(loop.standOf(await loop.flow(), "Oil the hinge")).toEqual([
      "stalled",
      TENDED_OUTSIDE_LINE,
      LINK,
    ]);
  });

  test("a pull request its Tendy still tends but no longer watches, as once it merged or closed, is not drawn as tended outside Build and land", async () => {
    const loop = loopGarden();
    const { g, lead, flow, stepOf } = loop;
    const fixer = await fixerStarted(loop, "Kettle");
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
    const fixer = await fixerStarted(loop, "Kettle");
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
    const fixer = await fixerStarted(loop, "Kettle");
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
    const { lead, start, handIn, shows, look, reviewers, flow } = loop;
    const built = await start("shelf", "Build the shelf.");
    doneOf(await handIn(built, "Build the shelf"));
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
    const fixer = await fixerStarted(loop, "Kettle");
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

  test("a pushed head that GitHub is slow to confirm is delayed, not a failed look, and is reviewed at the next one", async () => {
    const loop = loopGarden();
    const { g } = loop;
    const { first } = await takenAt(loop);
    const reviewer = loop.reviewers()[0]!;
    const second = g.offer(REMOTE).commit;
    const before = (await g.acted()).length;
    answer(g.world.http, pushedTo(loop, second));
    g.world.http.respondNever("POST", GRAPHQL);
    await g.advance(LOOK_MS);
    const { waited } = await drive(g, g.acted(), 500, 35_000);
    expect(g.standsAt(reviewer) as string).toBe(first);
    answer(g.world.http, pushedTo(loop, second));
    answer(g.world.http, pushedTo(loop, second));
    await g.advance(LOOK_MS - waited);
    await g.acted();
    expect(g.standsAt(reviewer) as string).toBe(second);
    expect(
      (await g.acted())
        .slice(before)
        .filter((one) => one.outcome.kind !== "settled"),
    ).toEqual([]);
  });

  test("findings past the third round on a head its Fixer pushed over go to the garden head as a step back, not to the Fixer", async () => {
    const loop = loopGarden();
    const { g, look, reviewers, toHead } = loop;
    const { fixer } = await takenAt(loop);
    const reviewer = reviewers()[0]!;
    const moved = async (): Promise<string> => {
      const commit = g.offer(REMOTE).commit;
      answer(g.world.http, pushedTo(loop, commit));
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
    const fixer = await fixerStarted(loop, "Kettle");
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
    const moved = async (reads: number): Promise<string> => {
      const commit = g.offer(REMOTE).commit;
      for (const _ of Array.from({ length: reads }))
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
    const second = await moved(2);
    const atSecond = g.standsAt(reviewer);
    const third = await moved(2);
    const atThird = [g.standsAt(reviewer), asked(roundsKey(fixer)).length];
    const fourth = await moved(2);
    expect(String(g.standsAt(reviewer))).toBe(fourth);
    expect(mailedTo(loop, reviewer).at(-1)).toContain("Step back");
    const fifth = await moved(2);
    expect(String(g.standsAt(reviewer))).toBe(fifth);
    expect(reviewers()).toEqual([reviewer]);
    expect(asked(roundsKey(fixer))).toHaveLength(0);
    expect(toHead()).toEqual([]);
    expect([atSecond, atThird]).toEqual([second, [third, 0]] as never);
    expect(loop.stepOf(await loop.flow(), "PR 1")).toBe("our Reviewer");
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
  loop.titles.set(builder, key);
  return builder;
};

const flowAt = async (tend: Tend): Promise<Json> =>
  doneOf(await tend.call("build-and-land.flow", {})).flow ?? null;

describe("the tickets on the head's board", () => {
  type Shown = {
    readonly groups: readonly { readonly name: string }[];
    readonly items: readonly {
      readonly title: string;
      readonly opens: string | null;
      readonly group: string;
      readonly word: string | null;
      readonly address: string | null;
    }[];
  };
  const shownIn = async (
    loop: ReturnType<typeof loopGarden>,
  ): Promise<Shown> => {
    await loop.passes(FLOW_EVERY_MS);
    const read = loop.g.reading(loop.head, "build-and-land.tickets", {});
    if (read === null || read.kind !== "read")
      throw new Error(`not read: ${JSON.stringify(read)}`);
    return read.value as unknown as Shown;
  };
  const ticketGarden = () =>
    gardenOf(BY_ITS_CLOCK, keeping, leadOn("build-and-land.tickets"));
  const idIn = (answer: Answer) => String(doneOf(answer).started);
  const groupsOf = (shown: Shown) =>
    Object.fromEntries(
      shown.items.map((one) => [one.opens ?? "none", one.group]),
    );

  test("only a toolkit can read all the ticket gardens of its own board, including those past the sixty most recent endings", async () => {
    const loop = ticketGarden();
    const read = (caller: Tend) =>
      caller.call("seam.ask", { call: "build-and-land.ticketRows", input: {} });
    const another = loop.g.wear("lead");
    const apart = idIn(
      await another.draft("builder", "A different garden", "inside", []),
    );
    const all = [];
    for (let n = 0; n < 61; n++) {
      const id = idIn(
        await loop.lead.draft("builder", `Shelf ${n}`, "inside", []),
      );
      doneOf(await loop.lead.end(id as TendyId, "Not needed"));
      all.push(id);
    }
    const board = await shownIn(loop);
    expect(board.items.filter((row) => row.opens !== null)).toHaveLength(60);
    const tickets = doneOf(await read(loop.lead)).tickets;
    if (!isRecord(tickets) || !Array.isArray(tickets.items))
      throw new Error("No ticket rows");
    const ended = tickets.items.filter(
      (row) => isRecord(row) && row.group === "Cancelled",
    );
    expect(ended.map((row) => row.opens).sort()).toEqual(all.sort());
    expect(tickets.items.some((row) => row.opens === apart)).toBe(false);
    expect(doneOf(await read(another)).tickets).toMatchObject({
      items: [expect.anything(), expect.objectContaining({ opens: apart })],
    });
    for (const caller of [loop.lead, loop.g.press(loop.head)]) {
      expect(
        refusedAs(await caller.call("build-and-land.ticketRows", {}))[0],
      ).toBe("denied");
    }
  });

  test("a Builder's garden goes from Ongoing to In review with its change, back when it is sent back, and stands in Done once it merged, also after it ended", async () => {
    const loop = ticketGarden();
    const builder = await loop.start("shelf", "Build the shelf.");
    const seen = [groupsOf(await shownIn(loop))[builder]];
    const reviewer = await firstRound(loop, builder);
    seen.push(groupsOf(await shownIn(loop))[builder]);
    await changesAsked(loop, builder, reviewer);
    seen.push(groupsOf(await shownIn(loop))[builder]);
    loop.shows(builder, { state: "MERGED" });
    await loop.look();
    seen.push(groupsOf(await shownIn(loop))[builder]);
    await loop.lead.end(builder, "its change merged");
    const after = await shownIn(loop);
    seen.push(groupsOf(after)[builder]);
    expect(seen).toEqual(["Ongoing", "In review", "Ongoing", "Done", "Done"]);
    expect(after.groups.map((one) => one.name)).toEqual([
      "New",
      "Ongoing",
      "In review",
      "Done",
      "Cancelled",
    ]);
    expect(after.items.find((one) => one.opens === builder)?.address).toBe(
      LINK,
    );
  });

  test("a draft is New and a Builder's garden that ended with nothing merged is Cancelled; a Reviewer's is no ticket", async () => {
    const loop = ticketGarden();
    const draft = idIn(
      await loop.lead.draft("builder", "Fix the clock", "inside", []),
    );
    const dropped = await loop.start("desk", "Build the desk.");
    await loop.lead.end(dropped, "not wanted");
    await shownIn(loop);
    const builder = await loop.start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, builder);
    const shown = groupsOf(await shownIn(loop));
    expect([shown[draft], shown[dropped], shown[reviewer]]).toEqual([
      "New",
      "Cancelled",
      undefined,
    ]);
  });

  test("the person's press on New ticket stands a Builder's garden in New with an empty ticket on it; a Tendy that calls it is told how to draft one", async () => {
    const loop = ticketGarden();
    const press = (await shownIn(loop)).items.find(
      (one) => one.title === "New ticket",
    );
    const own = await loop.lead.call("build-and-land.newTicket", {});
    const made = idIn(
      await loop.g.press(loop.head).call("build-and-land.newTicket", {}),
    ) as TendyId;
    const entry = loop.entry(made)!;
    expect([press?.group, refusedAs(own)[0], String(entry.role)]).toEqual([
      "New",
      "invalid",
      "builder",
    ]);
    expect([entry.parent, groupsOf(await shownIn(loop))[made]]).toEqual([
      loop.head,
      "New",
    ]);
    expect(JSON.stringify(loop.g.described(made))).toContain("Writing(");
  });

  const taking = async (
    { g, lead, takes }: ReturnType<typeof loopGarden>,
    tendy: TendyId,
    number: number,
  ) => {
    const ref = { owner: "o", repo: "r", number };
    doneOf(await takes(tendy, ref));
    const shown = (state: string) =>
      detailOf(
        { ...pull(number, 1), headRefOid: commit, baseRefOid: BASE, state },
        { login: TEND },
      );
    const { commit } = g.offer(REMOTE);
    for (let n = 0; n < 2; n += 1) answer(g.world.http, shown("OPEN"));
    doneOf(await lead.call("build-and-land.take", { ...ref, tendy }));
    return shown;
  };

  test("a ticket whose Builder stopped before a pull request follows the one it takes on after, to Done, and a Fixer that takes on a change nobody's ticket holds has a row of its own", async () => {
    const loop = ticketGarden();
    const { g, lead } = loop;
    const built = idIn(
      await lead.call("build-and-land.start", {
        key: "shelf",
        brief: "Build the shelf.",
        waitsOn: [],
      }),
    ) as TendyId;
    doneOf(await g.tendOf(built).call("build.stop", { why: "Refused." }));
    const stopped = groupsOf(await shownIn(loop))[built];
    doneOf(await lead.changeRole(built, "fixer"));
    const changed = groupsOf(await shownIn(loop))[built];
    const shown = await taking(loop, built, 1);
    const reviewed = groupsOf(await shownIn(loop))[built];
    answer(g.world.http, shown("MERGED"));
    await loop.look();
    await loop.look();
    const merged = groupsOf(await shownIn(loop))[built];
    await taking(loop, built, 3);
    const again = groupsOf(await shownIn(loop))[built];
    await g.leave(built, { kind: "person" });
    const ended = groupsOf(await shownIn(loop))[built];
    expect([stopped, changed, reviewed, merged, again, ended]).toEqual([
      "Ongoing",
      "Ongoing",
      "In review",
      "Done",
      "In review",
      "Done",
    ]);
    const fixer = await fixerStarted(loop, "Lamp");
    await taking(loop, fixer, 2);
    const first = groupsOf(await shownIn(loop))[fixer];
    await g.leave(fixer, { kind: "person" });
    const next = await fixerStarted(loop, "Desk");
    await taking(loop, next, 2);
    const after = groupsOf(await shownIn(loop));
    expect([first, after[fixer], after[next]]).toEqual([
      "In review",
      undefined,
      "In review",
    ]);
  });

  test("a Fixer on an archived ticket's change and on one of its own has a row for its own, and the ticket keeps its row", async () => {
    const loop = ticketGarden();
    const { g } = loop;
    const builder = await loop.start("shelf", "Build the shelf.");
    await shownIn(loop);
    await firstRound(loop, builder);
    await g.leave(builder, { kind: "person" });
    const fixer = await fixerStarted(loop, "Desk");
    await taking(loop, fixer, 1);
    await taking(loop, fixer, 7);
    const rows = (await shownIn(loop)).items.map((one) => [
      one.opens,
      one.group,
      one.address,
    ]);
    expect(rows.filter(([opens]) => opens !== null)).toEqual([
      [fixer, "In review", "https://github.com/o/r/pull/7"],
      [builder, "In review", LINK],
    ]);
  });

  test("a ticket the person made keeps its change once its Builder ended and a Fixer carries it on, to Done, and the Fixer has no row for it", async () => {
    const loop = ticketGarden();
    const { g } = loop;
    const builder = idIn(
      await g.press(loop.head).call("build-and-land.newTicket", {}),
    ) as TendyId;
    doneOf(await loop.lead.begin(builder, "Build the shelf."));
    g.worktree(builder, REMOTE);
    loop.titles.set(builder, "shelf");
    await shownIn(loop);
    await firstRound(loop, builder);
    await g.leave(builder, { kind: "person" });
    const fixer = await fixerStarted(loop, "Desk");
    const shown = await taking(loop, fixer, 1);
    const seen = [groupsOf(await shownIn(loop))];
    for (let n = 0; n < 4; n += 1) {
      answer(g.world.http, shown("MERGED"));
      await loop.look();
    }
    seen.push(groupsOf(await shownIn(loop)));
    expect(seen.map((one) => [one[builder], one[fixer]])).toEqual([
      ["In review", undefined],
      ["Done", undefined],
    ]);
  });

  test.each(["the person", "the head"] as const)(
    "two Builders on one change of a ticket %s made both stand where it stands, to Done, also once both ended",
    async (by) => {
      const loop = ticketGarden();
      const { g, lead } = loop;
      const first =
        by === "the head"
          ? await loop.start("shelf", "Build the shelf.")
          : (idIn(
              await g.press(loop.head).call("build-and-land.newTicket", {}),
            ) as TendyId);
      if (by === "the person") {
        doneOf(await lead.begin(first, "Build the shelf."));
        g.worktree(first, REMOTE);
        loop.titles.set(first, "shelf");
      }
      await shownIn(loop);
      await firstRound(loop, first);
      await g.leave(first, { kind: "person" });
      const second = await fixerStarted(loop, "Desk");
      const shown = await taking(loop, second, 1);
      doneOf(await lead.changeRole(second, "builder"));
      const both = async () => {
        const groups = groupsOf(await shownIn(loop));
        return [groups[first], groups[second]];
      };
      const seen = [await both()];
      for (let n = 0; n < 4; n += 1) {
        answer(g.world.http, shown("MERGED"));
        await loop.look();
      }
      seen.push(await both());
      await g.leave(second, { kind: "person" });
      seen.push(await both());
      expect(seen).toEqual([
        ["In review", "In review"],
        ["Done", "Done"],
        ["Done", "Done"],
      ]);
    },
  );

  test("one whose Reviewer stalled stays In review, and says it stalled", async () => {
    const loop = ticketGarden();
    const builder = await loop.start("shelf", "Build the shelf.");
    await shownIn(loop);
    const reviewer = await firstRound(loop, builder);
    loop.g.roster.put({
      ...loop.entry(reviewer)!,
      state: { kind: "idle" },
      stall: stallAt("2026-01-05T09:05:00.000Z"),
    });
    const row = (await shownIn(loop)).items.find(
      (one) => one.opens === builder,
    );
    expect([row?.group, row?.word]).toEqual([
      "In review",
      expect.stringMatching(/^Stalled: /),
    ]);
  });

  test("one whose pull request closed unmerged goes back to Ongoing while its Builder is there, and says it closed", async () => {
    const loop = ticketGarden();
    const builder = await loop.start("shelf", "Build the shelf.");
    await firstRound(loop, builder);
    loop.shows(builder, { state: "CLOSED" });
    await loop.look();
    const row = (await shownIn(loop)).items.find(
      (one) => one.opens === builder,
    );
    expect([row?.group, row?.word]).toEqual([
      "Ongoing",
      `Closed: ${CLOSED_LINE}`,
    ]);
  });

  test("one whose Builder ended with its pull request open is Cancelled, also while its Reviewer still stands", async () => {
    const loop = ticketGarden();
    const builder = await loop.start("shelf", "Build the shelf.");
    await shownIn(loop);
    await firstRound(loop, builder);
    await loop.g.leave(builder, { kind: "person" });
    expect(groupsOf(await shownIn(loop))[builder]).toBe("Cancelled");
  });

  test("a Builder that ended on a linked machine, whose archive is not here, still stands as Done or Cancelled", async () => {
    const loop = ticketGarden();
    const merged = await loop.start("shelf", "Build the shelf.");
    await firstRound(loop, merged);
    loop.shows(merged, { state: "MERGED" });
    await loop.look();
    const dropped = await loop.start("desk", "Build the desk.");
    loop.g.roster.remove(merged);
    loop.g.roster.remove(dropped);
    const shown = groupsOf(await shownIn(loop));
    expect([shown[merged], shown[dropped]]).toEqual(["Done", "Cancelled"]);
  });

  test("one that waits for the person, one that stalled and one whose machine is off stand where their work stands", async () => {
    const loop = ticketGarden();
    const asks = await loop.start("shelf", "Build the shelf.");
    const off = await loop.start("desk", "Build the desk.");
    loop.g.roster.put({
      ...loop.entry(asks)!,
      state: {
        kind: "waitingOnYou",
        ask: "ask-1",
        since: "2026-01-05T09:00:00.000Z",
      } as never,
    });
    loop.g.roster.put({ ...loop.entry(off)!, machine: "devbox" as never });
    const stalled = await loop.start("lamp", "Build the lamp.");
    const reviewer = await firstRound(loop, stalled);
    await changesAsked(loop, stalled, reviewer);
    loop.g.roster.put({
      ...loop.entry(stalled)!,
      state: { kind: "idle" },
      stall: stallAt("2026-01-05T09:05:00.000Z"),
    });
    const shown = await shownIn(loop);
    const rowOf = (tendy: TendyId) => {
      const row = shown.items.find((one) => one.opens === tendy);
      return [row?.group, row?.word];
    };
    expect([rowOf(asks), rowOf(off), rowOf(stalled)]).toEqual([
      ["Ongoing", "Starts"],
      ["Ongoing", "Starts"],
      ["Ongoing", expect.stringMatching(/^Stalled: /)],
    ]);
  });

  test("the board and garden wait on the same ticket goal before and after the pull opens", async () => {
    const loop = ticketGarden();
    const goal = "Keep the lid shut";
    const built = await loop.start("THE-12", goal + "\n\nIt slides off.");
    expect(loop.g.promised(loop.head).map((one) => one.words)).toEqual([
      goal + " to land",
    ]);
    doneOf(
      await loop.lead.call("build-and-land.start", {
        key: "THE-13",
        brief: "Stack the jars",
        waitsOn: ["THE-12"],
      }),
    );
    loop.titles.set(built, "fix: add a latch");
    await firstRound(loop, built);
    const rows = (await shownIn(loop)).items;
    expect(rows.find((one) => one.opens === built)).toMatchObject({
      title: goal,
      reference: "View change",
      address: LINK,
    });
    expect(rows.find((one) => one.title === "Stack the jars")?.word).toBe(
      "Waiting for Keep the lid shut to land",
    );
  });

  test("one that waits on another ticket stands in New with what it waits for, and opens no garden", async () => {
    const loop = ticketGarden();
    await loop.start("shelf", "Build the shelf.");
    doneOf(
      await loop.lead.call("build-and-land.start", {
        key: "jars",
        brief: "Put the jars on the shelf.",
        waitsOn: ["shelf"],
      }),
    );
    const jars = (await shownIn(loop)).items.find(
      (one) => one.title === "jars",
    );
    expect([jars?.group, jars?.word]).toEqual([
      "New",
      expect.stringContaining("shelf"),
    ]);
  });
});

describe("the flow on the head's board", () => {
  test("a missing PR setting warns the lead without losing a successful start", async () => {
    const { g, lead } = gardenOf(
      BY_ITS_CLOCK,
      { ...keeping, settings: [] },
      LEAD,
    );
    const request = { key: "lids", brief: "Keep the lids on.", waitsOn: [] };
    const start = async () =>
      doneOf(await lead.call("build-and-land.start", request));
    const first = await start();
    expect(first.landing).toContain("pr.nothingWithoutYou");
    expect(first.started).toBeDefined();
    expect((await start()).started).toEqual(first.started);
    expect(g.record().starts).toHaveLength(1);
  });

  test("the lead learns about a blanket approval rule before any PR exists and sees it expire", async () => {
    const { g, lead } = loopGarden();
    g.choose("pr.nothingWithoutYou", "until 2026-01-05T09:20:00Z");
    const flow = async () => doneOf(await lead.call("build-and-land.flow", {}));
    expect((await flow()).landing).toContain("until 2026-01-05T09:20:00Z");
    const start = doneOf(
      await lead.call("build-and-land.start", {
        key: "shelf",
        brief: "Build the shelf.",
        waitsOn: [],
      }),
    );
    expect(start.landing).toContain("every change");
    await g.advance(20 * 60_000);
    expect((await flow()).landing).toBeUndefined();
    g.choose("listeners", "off");
    expect((await flow()).landing).toContain("Listeners");
  });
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

  test("an approved open change shows the verdict until the look names the GitHub hold", async () => {
    const loop = loopGarden();
    const built = await loop.start("shelf", "Build the shelf.");
    const open = { ...LANDABLE, approved: false };
    const reviewer = await firstRound(loop, built, open);
    doneOf(await loop.post(reviewer, built, "approve"));
    const before = loop.standOf(await loop.flow(), "shelf");
    shownTo(loop, built, open, 2);
    await loop.look();
    expect([before, loop.standOf(await loop.flow(), "shelf")]).toEqual([
      ["Tend", "our Reviewer approved", LINK],
      ["people on GitHub", "approval on GitHub", LINK],
    ]);
  });

  test("a held draft at a new head shows its approval, not the previous head's CI wait or a promise to land", async () => {
    const loop = loopGarden();
    const built = await fixerOf(loop);
    expect(loop.stepOf(await loop.flow(), "shelf")).toBe("checks");
    const next = loop.g.commitIn(built);
    loop.heads.set(built, next);
    await loop.provesAt(built, next);
    await explains(loop.g, built, next);
    loop.g.choose("pr.nothingWithoutYou", "always");
    shownTo(loop, built, HELD, 2);
    await loop.look();
    doneOf(await loop.post(loop.reviewers()[0]!, built, "approve"));
    expect(loop.standOf(await loop.flow(), "shelf")).toEqual([
      "Tend",
      "draft · our Reviewer approved",
      LINK,
    ]);
    shownTo(loop, built, HELD, 3);
    await loop.look();
    expect(loop.standOf(await loop.flow(), "shelf")).toEqual([
      "you",
      expect.stringContaining("draft · your yes:"),
      LINK,
    ]);
    expect([loop.readies(), merges(loop).length]).toEqual([0, 0]);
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
    shows(built);
    await look();
    await now();
    const reviewer = loop.reviewers().at(-1)!;
    await post(reviewer, built, "changes");
    await now();
    shows(built);
    await look();
    await now();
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
    expect(seen).toEqual([
      ["its Builder", "starts", ""],
      ["its Builder", "works on it", ""],
      ["our Reviewer", "round 1", ""],
      ["our Reviewer", "draft · round 1", LINK],
      ["our Reviewer", "draft · round 1", LINK],
      ["its Builder", "draft · changes asked, round 1", LINK],
      ["our Reviewer", "draft · round 2", LINK],
      ["our Reviewer", "draft · round 2", LINK],
      ["Tend", "draft · our Reviewer approved", LINK],
      ["people on GitHub", "approval on GitHub", LINK],
      ["merge queue", "", LINK],
      ["landed", "round 2", LINK],
    ] as never);
  });

  test("a ticket keeps its goal once there is a pull request", async () => {
    const loop = loopGarden();
    const built = await loop.start(
      "THE-12",
      "Keep the lid on the shelf.\n\nIt slides off.",
    );
    const titled = async (): Promise<readonly Json[]> =>
      (
        (await loop.flow()) as {
          readonly nodes: readonly (readonly Json[])[];
        }
      ).nodes
        .filter((one) => one.length === 6)
        .map((one) => one[1]!);
    const before = await titled();
    loop.titles.set(built, "fix(shelf): Keep the lid on when the door shuts");
    await firstRound(loop, built);
    expect([before, await titled()]).toEqual([
      ["Keep the lid on the shelf."],
      ["Keep the lid on the shelf."],
    ]);
  });

  test("a pull request closed unmerged reads closed; a merged one reads landed, and stays drawn after its Builder ends", async () => {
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
      ["closed", CLOSED_LINE, LINK],
    ] as never);
  });

  test("a closed pull request reads closed in a plain tone, also once its Builder stopped, and the garden waits for it no more", async () => {
    const loop = loopGarden();
    const built = await loop.start("shelf", "Build the shelf.");
    await firstRound(loop, built);
    loop.shows(built, { state: "CLOSED" });
    await loop.look();
    const drawn = async () =>
      (
        (await loop.flow()) as {
          readonly nodes: readonly (readonly Json[])[];
        }
      ).nodes.find((one) => one[5] === LINK)?.[3];
    const closed = await drawn();
    doneOf(await loop.g.tendOf(built).call("build.stop", { why: "No wall." }));
    await loop.look();
    expect([closed, await drawn(), loop.g.promised(loop.head)]).toEqual([
      ["closed", "plain"],
      ["closed", "plain"],
      [],
    ] as never);
  });

  test("a closed pull request opened again reads closed under the Tendy that had it, and moves on once another one is put in for it", async () => {
    const loop = loopGarden();
    const built = await loop.start("shelf", "Build the shelf.");
    await firstRound(loop, built);
    loop.shows(built, { state: "CLOSED" });
    await loop.look();
    for (const _ of [1, 2]) {
      loop.shows(built);
      await loop.look();
    }
    const opened = loop.stepOf(await loop.flow(), "shelf");
    await loop.g.leave(built, { kind: "person" });
    const fixer = await fixerStarted(loop, "Kettle");
    doneOf(await loop.takes(fixer, ONE));
    shownTo(loop, built, {}, 3);
    await loop.lead.call("build-and-land.take", { tendy: fixer, ...ONE });
    expect([opened, loop.stepOf(await loop.flow(), "shelf")]).toEqual([
      "closed",
      "our Reviewer",
    ]);
  });

  test("a manual change with no card open reads manual in its garden and the garden above, and raises no landing ask", async () => {
    const loop = loopGarden();
    const { g, lead } = loop;
    const alder = await gardenUnder(loop, "Alder");
    const built = await startIn(loop, alder, "shelf");
    const reviewer = await firstRound(loop, built);
    await loop.post(reviewer, built, "approve");
    loop.shows(built);
    await loop.look();
    await draftedByPerson(loop, built);
    const looked = async (): Promise<readonly Json[]> => {
      Array.from({ length: 3 }).forEach(() => loop.shows(built, HELD));
      await loop.look();
      return [
        loop.stepOf(await flowAt(lead), "shelf"),
        loop.stepOf(await flowAt(g.tendOf(alder)), "shelf"),
      ];
    };
    expect([
      await looked(),
      await looked(),
      g.record().asks.filter((one) => one.key?.startsWith("lands-by-you-")),
    ]).toEqual([["Tend", "Tend"], ["its Fixer", "its Fixer"], []] as never);
  });

  test("only a red check GitHub does not require is left: the change waits on the person, and goes on once they do without it", async () => {
    const loop = loopGarden();
    const { g } = loop;
    const built = await loop.start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, built);
    await loop.post(reviewer, built, "approve");
    const check = (name: string, conclusion: string, isRequired: boolean) => ({
      __typename: "CheckRun",
      name,
      status: "COMPLETED",
      conclusion,
      startedAt: "2026-01-04T00:00:00Z",
      isRequired,
    });
    const red: Shown = {
      ...HELD,
      more: {
        commits: {
          nodes: [
            {
              commit: {
                statusCheckRollup: {
                  state: "FAILURE",
                  contexts: {
                    pageInfo: { hasNextPage: false },
                    nodes: [
                      check("unit", "SUCCESS", true),
                      check("browser", "FAILURE", false),
                    ],
                  },
                },
              },
            },
          ],
        },
      },
    };
    const looks = async (times: number): Promise<void> => {
      for (let look = 0; look < times; look += 1) {
        Array.from({ length: 5 }).forEach(() => loop.shows(built, red));
        await loop.look();
      }
    };
    await looks(3);
    expect(loop.stepOf(await loop.flow(), "shelf")).toBe("you");
    expect(loop.readies()).toBe(0);
    const card = g
      .record()
      .asks.find((one) => one.key?.startsWith(yesKey(ONE)));
    expect(card?.context).toContain("browser failed");
    loop.shows(built, red);
    doneOf(await g.answer(card!.id, "Go on without it"));
    mutated(loop);
    await looks(1);
    expect(loop.readies()).toBe(1);
  });

  test("a required check that waits for approvals holds no review back; named by the person, the approved change leaves draft and waits for people, and does not merge", async () => {
    const GATE = "enough-approvals";
    const ran = async (named: boolean) => {
      const loop = loopGarden();
      if (named) loop.g.choose("pr.approvalChecks", GATE);
      const shown = (isDraft: boolean): Shown => ({
        isDraft,
        approved: !isDraft,
        more: {
          commits: {
            nodes: [
              {
                commit: {
                  statusCheckRollup: {
                    state: "FAILURE",
                    contexts: {
                      pageInfo: { hasNextPage: false },
                      nodes: [
                        ["unit", "SUCCESS"],
                        [GATE, "FAILURE"],
                      ].map(([name, conclusion]) => ({
                        __typename: "CheckRun",
                        name: name!,
                        status: "COMPLETED",
                        conclusion: conclusion!,
                        startedAt: "2026-01-04T00:00:00Z",
                        isRequired: true,
                      })),
                    },
                  },
                },
              },
            ],
          },
        },
      });
      const built = await loop.start("shelf", "Build the shelf.");
      const reviewer = await firstRound(loop, built, shown(true));
      doneOf(await loop.post(reviewer, built, "approve"));
      const looks = async (isDraft: boolean): Promise<void> => {
        Array.from({ length: 6 }).forEach(() =>
          loop.shows(built, shown(isDraft)),
        );
        mutated(loop);
        await loop.look();
      };
      await looks(true);
      await looks(true);
      for (let look = 0; look < 6; look += 1) await looks(!named);
      return [
        loop.readies(),
        loop.standOf(await loop.flow(), "shelf")?.slice(0, 2),
        merges(loop),
      ];
    };
    expect(await ran(false)).toEqual([
      0,
      ["its Fixer", "draft · CI failing"],
      [],
    ]);
    expect(await ran(true)).toEqual([
      1,
      ["people on GitHub", `${GATE} needs more approvals or a look`],
      [],
    ]);
  });

  test("a change that turns manual while it could land asks the person at that look, on one card in its garden", async () => {
    const loop = loopGarden();
    const { g } = loop;
    const alder = await gardenUnder(loop, "Alder");
    const built = await startIn(loop, alder, "shelf");
    const reviewer = await firstRound(loop, built);
    await loop.post(reviewer, built, "approve");
    loop.shows(built, LANDABLE);
    await loop.look();
    loop.shows(built, HELD);
    mutated(loop);
    doneOf(await pressed(loop, "pr.ready", ONE));
    for (let look = 0; look < 3; look += 1) {
      Array.from({ length: 4 }).forEach(() => loop.shows(built, LANDABLE));
      await loop.look();
    }
    const cards = g
      .record()
      .asks.filter(
        (one) =>
          one.wants.kind === "answer" &&
          one.wants.questions[0]?.question.startsWith("Merge ") === true,
      );
    expect(cards.map((one) => one.from)).toEqual([alder]);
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
    const answered = closing.stepOf(await closing.flow(), "jars");
    await closing.look();
    expect([
      asked,
      waits,
      answered,
      closing.stepOf(await closing.flow(), "jars"),
    ]).toEqual([
      ["you", draftLine(REVIEWER_ENDED_LINE), LINK],
      "you",
      "stalled",
      "stalled",
    ] as never);
  });

  test("a ticket that waits is not yours because another garden's ticket of the same key asks you", async () => {
    const loop = loopGarden();
    const alder = await gardenUnder(loop, "Alder");
    const jars = (on: string) => ({
      key: "jars",
      brief: `Put the jars on the ${on}.`,
      waitsOn: [on],
    });
    await loop.start("shelf", "Build the shelf.");
    doneOf(await loop.lead.call("build-and-land.start", jars("shelf")));
    const other = await startIn(loop, alder, "desk");
    doneOf(
      await loop.g.tendOf(alder).call("build-and-land.start", jars("desk")),
    );
    await loop.g.leave(other, { kind: "person" });
    await loop.look();
    expect(loop.asked("waits-on-closed-jars")).toEqual([]);
    expect([
      loop.stepOf(await loop.flow(), "jars"),
      loop.stepOf(await flowAt(loop.g.tendOf(alder)), "jars"),
    ]).toEqual(["waiting", "you"]);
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
      ["its Builder", "its Builder"],
      ["stalled", "its Builder"],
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
      "its Builder",
      "its Builder",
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
      "our Reviewer",
      "its Builder",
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
    ]).toEqual([["stalled", true, 1, 0], 1, "our Reviewer"] as never);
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
    ]).toEqual(["stalled", true, 0, 2, "our Reviewer"] as never);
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

  const takenChange = async (
    loop: ReturnType<typeof loopGarden>,
    kind: "fixer" | "mender",
  ) => {
    const { g, lead } = loop;
    const worker = String(
      doneOf(
        await lead.start({
          role: kind,
          parent: actsFor(lead.caller),
          name: "Kettle",
          brief: "Fix the lid.",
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
    g.worktree(worker, REMOTE);
    const head = g.commitIn(worker);
    loop.heads.set(worker, head);
    loop.titles.set(worker, "Kettle");
    listsOpen(g.world.http, [
      {
        ...pull(1, 1),
        title: "Kettle",
        author: { login: TEND },
        headRefName: worker,
        headRefOid: head,
        updatedAt: "2026-01-04T00:00:00Z",
      },
    ]);
    showsPull(g.world.http, () => loop.shownAt(1, head, worker, LANDABLE));
    doneOf(await g.tendOf(worker).call("seam.take", ONE));
    await loop.provesAt(worker, head);
    return worker;
  };

  test("a change whose holder ended before the first review still waits for review", async () => {
    const loop = loopGarden();
    const worker = await takenChange(loop, "fixer");
    await loop.g.leave(worker, { kind: "person" });
    for (let n = 0; n < 10; n++) await loop.look();
    const seen = doneOf(await loop.g.press(loop.head).call("pr.gates", ONE));
    expect(seen).toMatchObject({
      manual: false,
      lands: false,
      holds: [{ line: expect.stringContaining("Build and land") }],
    });
    expect([loop.readies(), merges(loop).length]).toEqual([0, 0]);
  });

  test("an eligible garden takes a custom role's change for one review too", async () => {
    const loop = loopGarden();
    await takenChange(loop, "mender");
    await loop.look();
    await loop.look();
    expect(loop.reviewers()).toHaveLength(1);
    expect(merges(loop)).toHaveLength(0);
  });

  test("a garden without take does not gain the right to adopt a change just by seeing it", async () => {
    const loop = loopGarden();
    loop.g.swap({
      kind: "role",
      role: role(
        "lead",
        ["seam.ask", "build-and-land.leaveOpen"],
        "folder",
        "build-and-land.head",
        [],
      ),
    });
    await takenChange(loop, "fixer");
    await loop.look();
    expect(loop.reviewers()).toHaveLength(0);
    expect(
      doneOf(await loop.g.press(loop.g.home).call("pr.gates", ONE)),
    ).toMatchObject({
      manual: false,
      lands: false,
      holds: [{ who: "ourReviewer" }],
    });
  });

  test("a refused assignment preserves the agreement and retries until a Reviewer takes it", async () => {
    const loop = loopGarden();
    const reviewer = ROLES.find((one) => one.id === "reviewer")!;
    loop.g.swap({
      kind: "role",
      role: role("reviewer", ["pr.view"], "reading", "board.garden", []),
    });
    await takenChange(loop, "fixer");
    await loop.look();
    const status = async () =>
      doneOf(await loop.g.press(loop.g.home).call("pr.gates", ONE));
    expect(await status()).toMatchObject({
      manual: false,
      lands: false,
      holds: [{ line: expect.stringContaining("Build and land") }],
    });
    expect(loop.reviewers()).toHaveLength(0);
    loop.g.swap({ kind: "role", role: reviewer });
    await loop.look();
    await loop.look();
    expect(loop.reviewers()).toHaveLength(1);
    expect(await status()).toMatchObject({
      manual: false,
      lands: false,
      holds: [{ who: "ourReviewer", line: "round 1" }],
    });
  });

  test("a garden-only carry gives Home, the person there and the worker the same control decision", async () => {
    const loop = loopGarden();
    const { g } = loop;
    g.swap({
      kind: "role",
      role: role(
        "lead",
        ["seam.ask", "build-and-land.leaveOpen"],
        "folder",
        "build-and-land.head",
        [],
      ),
    });
    doneOf(g.carry(loop.head, "lead", "build-and-land"));
    const worker = await takenChange(loop, "fixer");
    const home = g.press(g.home);
    const local = g.press(loop.head);
    const modes = async () => [
      doneOf(await home.call("pr.gates", ONE)).manual,
      doneOf(await local.call("pr.gates", ONE)).manual,
      doneOf(
        await g
          .tendOf(worker)
          .call("seam.ask", { call: "pr.gates", input: ONE }),
      ).manual,
    ];
    expect(await modes()).toEqual([false, false, false]);
    mutated(loop);
    doneOf(await local.call("pr.draft", ONE));
    expect(await modes()).toEqual([true, true, true]);
    expect(
      (
        await g
          .tendOf(worker)
          .call("seam.ask", { call: "pr.whoLands", input: GIVEN_BACK })
      ).kind,
    ).toBe("refused");
    expect((await home.call("pr.whoLands", GIVEN_BACK)).kind).toBe("refused");
    await loop.look();
    expect(loop.reviewers()).toHaveLength(1);
    expect(await modes()).toEqual([true, true, true]);
  });

  const proofRequested = async (loop: ReturnType<typeof loopGarden>) => {
    loop.g.swap({ kind: "role", role: VERIFYING_FIXER });
    const fixer = await fixerStarted(loop, "Kettle");
    loop.g.worktree(fixer, REMOTE);
    const head = loop.g.commitIn(fixer);
    loop.heads.set(fixer, head);
    loop.titles.set(fixer, "Kettle");
    const show = (isDraft: boolean, more: Shown["more"] = {}) => {
      listsOpen(loop.g.world.http, [
        {
          ...pull(1, 1),
          title: "Kettle",
          author: { login: TEND },
          headRefName: fixer,
          headRefOid: loop.heads.get(fixer)!,
          isDraft,
          updatedAt: "2026-01-04T00:00:00Z",
        },
      ]);
      showsPull(loop.g.world.http, () =>
        loop.shownAt(1, loop.heads.get(fixer)!, fixer, {
          ...LANDABLE,
          isDraft,
          more,
        }),
      );
    };
    show(true);
    doneOf(await loop.g.tendOf(fixer).call("seam.take", ONE));
    loop.g.swap({
      kind: "role",
      role: role(
        "lead",
        ["seam.ask", "pr.tended"],
        "folder",
        "build-and-land.head",
        ["build-and-land"],
      ),
    });
    await loop.g.advance(OPEN_PULLS_LOOK_MS);
    await loop.g.acted();
    expect(
      loop.g.record().asks.filter((one) => one.context.includes("Kettle")),
    ).toEqual([]);
    loop.g.swap({ kind: "role", role: LEAD });
    expect(
      mailedTo(loop, fixer).some((letter) => letter.includes("pr.agree")),
    ).toBe(true);
    await loop.g.advance(LOOK_MS - (OPEN_PULLS_LOOK_MS % LOOK_MS));
    await loop.g.acted();
    expect(loop.reviewers()).toEqual([]);
    return { fixer, head, show };
  };

  test("an eligible garden protects an agreed change while waiting for proof, then assigns one Reviewer", async () => {
    const loop = loopGarden();
    const { fixer, head, show } = await proofRequested(loop);
    const worker = loop.g.tendOf(fixer);
    doneOf(
      await worker.call("seam.ask", {
        call: "pr.agree",
        input: {
          proof: [{ kind: "shown", what: PROOF }],
          needsYou: [],
          safe: [],
        },
      }),
    );
    show(false, { autoMergeRequest: { mergeMethod: "SQUASH" } });
    mutated(loop);
    mutated(loop);
    const keep = async () =>
      doneOf(
        await pressed(loop, "pr.keepBlocks", {
          ...ONE,
        }),
      );
    expect((await keep()).wrote).toEqual(["auto-merge off", "draft"]);
    show(true, { drafts: draftsOf(["ConvertToDraft"]) });
    for (let n = 0; n < 5; n++) {
      await loop.look();
      expect((await keep()).wrote).toEqual([]);
    }
    expect(loop.reviewers()).toHaveLength(0);
    doneOf(
      await worker.call("seam.ask", {
        call: "pr.proved",
        input: { what: PROOF, head, evidence: "12 pass" },
      }),
    );
    await loop.look();
    await loop.look();
    expect(loop.reviewers()).toHaveLength(1);
    expect([loop.readies(), merges(loop).length]).toEqual([0, 0]);
  });

  test("a Fixer outside Build and land who proves the requested agreement gets one review in its own garden and lands only after approval", async () => {
    const loop = loopGarden();
    const { fixer, head, show } = await proofRequested(loop);
    await loop.provesAt(fixer, head);
    show(true);
    await loop.look();
    expect(loop.reviewers()).toHaveLength(1);
    const reviewer = loop.reviewers()[0]!;
    expect(loop.entry(reviewer)?.parent).toBe(loop.head);
    expect(String(loop.g.standsAt(reviewer))).toBe(head);
    expect(
      loop.g.record().starts.find((one) => one.tendy === reviewer)?.brief,
    ).toContain("12 pass");
    loop.g.restart();
    await loop.look();
    expect([loop.reviewers(), loop.readies(), merges(loop)]).toEqual([
      [reviewer],
      0,
      [],
    ] as never);
    doneOf(await loop.post(reviewer, fixer, "approve"));
    mutated(loop);
    await loop.look();
    expect(loop.readies()).toBe(1);
    show(false);
    loop.g.world.http.respond("PUT", MERGE, ok({ merged: true, sha: head }));
    await loop.look();
    expect(loop.stepOf(await loop.flow(), "Kettle")).toBe("landed");
  });

  const takenForReview = async () => {
    const loop = loopGarden();
    const { fixer, head, show } = await proofRequested(loop);
    await loop.provesAt(fixer, head);
    show(true);
    await loop.look();
    const reviewer = loop.reviewers()[0]!;
    return { loop, fixer, head, reviewer, show };
  };

  const takenWithFindings = async () => {
    const taken = await takenForReview();
    doneOf(await taken.loop.post(taken.reviewer, taken.fixer, "changes"));
    await taken.loop.look();
    return taken;
  };

  const heldForChanges = async () => {
    const taken = await takenForReview();
    const { loop, fixer, head, reviewer } = taken;
    const { g } = loop;
    let listed = 4;
    const shows = (shown: Shown): void => {
      listed += 1;
      listsOpen(g.world.http, [
        {
          ...pull(1, 1),
          author: { login: TEND },
          headRefName: fixer,
          headRefOid: head,
          isDraft: shown.isDraft ?? false,
          updatedAt: `2026-01-0${listed}T00:00:00Z`,
        },
      ]);
      showsPull(g.world.http, () =>
        loop.shownAt(1, head, fixer, { ...LANDABLE, ...shown }),
      );
    };
    doneOf(await loop.post(reviewer, fixer, "approve"));
    shows({ more: heldOnGitHub(head) });
    g.roster.put({
      ...loop.entry(fixer)!,
      owing: "nothing",
      state: { kind: "idle" },
    });
    await loop.look();
    await loop.look();
    const stands = async () =>
      loop.standOf(await loop.flow(), "Kettle")?.slice(0, 2);
    const told = () => loop.toHead().filter((one) => one.includes("@kim"));
    expect(await stands()).toEqual(["stalled", "changes asked by kim"]);
    expect(told()).toHaveLength(1);
    return { ...taken, shows, stands, told };
  };

  type HeldChange = Awaited<ReturnType<typeof heldForChanges>>;

  const MANUAL_STANDS = [
    "you",
    "your yes: someone changed the draft or requested…",
  ] as const;

  const MANUAL_UNASKED = ["its Fixer", "needs a verification plan"] as const;

  const YES_STANDS = [
    "you",
    "your yes: you asked that nothing lands without…",
  ] as const;

  const plantsNoTerms = async ({ loop, fixer }: HeldChange) => {
    doneOf(
      await loop.lead.call("seam.ask", {
        call: "pr.plant",
        input: {
          key: branchKey("o", "r", fixer),
          value: JSON.stringify({
            terms: null,
            shown: [],
            review: null,
            yes: [],
            notYet: null,
            pressed: null,
          }),
        },
      }),
    );
  };

  const cardsRefused = ({ loop }: HeldChange): void => {
    const listens = BY_ITS_CLOCK.listens.map((listener) => ({
      ...listener,
      then: (tend: Tend, seen: Parameters<typeof listener.then>[1]) =>
        listener.then(
          {
            ...tend,
            call: async (name, input) =>
              name === "pr.askYes"
                ? refused("unreachable", "No card can be raised now")
                : tend.call(name, input),
          },
          seen,
        ),
    }));
    loop.g.swap({ kind: "toolkit", toolkit: { ...EARLIER, listens } });
  };

  const earlierVersionRan = async (
    { loop, fixer, head }: HeldChange,
    told = true,
  ) => {
    doneOf(
      await loop.lead.call("build-and-land.heldBefore", {
        tendy: fixer,
        at: head,
        told,
      }),
    );
  };

  const afterApproval: readonly {
    readonly when: string;
    readonly shown: Shown;
    readonly first: (held: HeldChange) => Promise<unknown>;
    readonly stands: readonly string[];
  }[] = [
    {
      when: "nobody agreed how it is verified",
      shown: {},
      first: plantsNoTerms,
      stands: MANUAL_UNASKED,
    },
    {
      when: "the person took it over",
      shown: {},
      first: async ({ loop }) => doneOf(await pressed(loop, "pr.ready", ONE)),
      stands: MANUAL_STANDS,
    },
    {
      when: "it was manual already when an earlier version ran again and kept its own copy",
      shown: {},
      first: async (held) => {
        await plantsNoTerms(held);
        await held.loop.look();
        await earlierVersionRan(held);
      },
      stands: MANUAL_UNASKED,
    },
    {
      when: "nothing lands without the person's yes",
      shown: {},
      first: async ({ loop, fixer, head }) => {
        loop.g.choose("pr.nothingWithoutYou", "always");
        await explains(loop.g, fixer, head);
      },
      stands: YES_STANDS,
    },
    {
      when: "nothing lands without the person's yes, and the card that asks for it is refused",
      shown: {},
      first: async (held) => {
        held.loop.g.choose("pr.nothingWithoutYou", "always");
        await explains(held.loop.g, held.fixer, held.head);
        cardsRefused(held);
      },
      stands: ["Tend", "then your yes: you asked that nothing lands…"],
    },
    {
      when: "its checks run again",
      shown: { ci: "PENDING" },
      first: async () => {},
      stands: ["checks", CI_WAITING],
    },
    {
      when: "it is a draft again",
      shown: { isDraft: true },
      first: async () => {},
      stands: ["Tend", draftLine("checking draft history")],
    },
  ];

  test.each(afterApproval.map((one) => [one.when, one] as const))(
    "once whoever asked for changes approves, the next look says who has the change and merges nothing: %s",
    async (_, { shown, first, stands }) => {
      const held = await heldForChanges();
      const { loop } = held;
      await first(held);
      held.shows(shown);
      await loop.look();
      expect(await held.stands()).toEqual([...stands]);
      await loop.look();
      expect(await held.stands()).toEqual([...stands]);
      expect([merges(loop), loop.readies(), held.told().length]).toEqual([
        [],
        0,
        1,
      ]);
    },
  );

  test("a change request that stands waits for the person's yes first where nothing lands without it, and merges nothing", async () => {
    const held = await heldForChanges();
    held.loop.g.choose("pr.nothingWithoutYou", "always");
    await held.loop.look();
    await held.loop.look();
    expect(await held.stands()).toEqual([
      "its Fixer",
      "owes its explanation for your yes: what changes…",
    ]);
    await explains(held.loop.g, held.fixer, held.head);
    await held.loop.look();
    expect(await held.stands()).toEqual([...YES_STANDS]);
    expect(merges(held.loop)).toEqual([]);
  });

  test("a change that waits its turn does not stall on the changes asked of it", async () => {
    const held = await heldForChanges();
    commented(held.loop, 3);
    mutated(held.loop);
    const tomorrow = new Date(held.loop.g.clock.now() + 24 * 60 * 60_000);
    doneOf(
      await pressed(held.loop, "pr.waitFor", {
        ...ONE,
        on: `until ${tomorrow.toISOString().slice(0, 16)}Z`,
      }),
    );
    await held.loop.look();
    expect((await held.stands())?.[0]).toBe("its turn");
  });

  test("while its Fixer works, a change request on GitHub is with the people there and the garden's head is not told", async () => {
    const { loop, fixer, stands, told, shows } = await heldForChanges();
    const { state: _, ...entry } = loop.entry(fixer)!;
    loop.g.roster.put({ ...entry, state: { kind: "working" } } as RosterEntry);
    expect((await stands())?.[0]).toBe("people on GitHub");
    shows({ isDraft: true });
    await loop.look();
    shows({ more: heldOnGitHub(loop.heads.get(fixer)!) });
    await loop.look();
    expect(await stands()).toEqual([
      "people on GitHub",
      "changes asked by kim",
    ]);
    expect(told()).toHaveLength(1);
  });

  test("a change whose reviews GitHub cannot tell apart stalls and tells the garden's head", async () => {
    const { loop, fixer, head, stands } = await heldForChanges();
    const before = loop.toHead().length;
    listsOpen(loop.g.world.http, [
      {
        ...pull(1, 1),
        author: { login: TEND },
        headRefName: fixer,
        headRefOid: head,
        isDraft: true,
        updatedAt: "2026-01-08T00:00:00Z",
      },
    ]);
    showsPull(loop.g.world.http, () =>
      loop.shownAt(1, head, fixer, { ...LANDABLE, isDraft: true }),
    );
    await loop.look();
    listsOpen(loop.g.world.http, [
      {
        ...pull(1, 1),
        author: { login: TEND },
        headRefName: fixer,
        headRefOid: head,
        isDraft: false,
        updatedAt: "2026-01-09T00:00:00Z",
      },
    ]);
    showsPull(loop.g.world.http, () =>
      detailOf(
        {
          ...pull(1, 1),
          id: "PR1",
          title: "Kettle",
          headRefOid: head,
          headRefName: fixer,
          baseRefOid: BASE,
          isDraft: false,
          commits: UNIT_PASSED,
          reviews: startOf([]),
        },
        null,
      ),
    );
    await loop.look();
    expect(await stands()).toEqual(["stalled", "reviews partly read"]);
    expect(loop.toHead()).toHaveLength(before + 1);
  });

  test("what the version before kept is drawn before the first look, and a hold its head was not told of is told", async () => {
    const held = await heldForChanges();
    await earlierVersionRan(held, false);
    expect(await held.stands()).toEqual([
      "people on GitHub",
      "changes asked by kim",
    ]);
    await held.loop.look();
    expect(await held.stands()).toEqual(["stalled", "changes asked by kim"]);
    expect(held.told()).toHaveLength(2);
  });

  test("a change record keeps its garden and builder provenance beside the review and the last view", async () => {
    const { loop, fixer, head } = await heldForChanges();
    const { kept } = doneOf(
      await loop.lead.call("build-and-land.keptOf", { tendy: fixer }),
    );
    const { loop: record, last } = kept as unknown as {
      readonly loop: { readonly [field: string]: Json };
      readonly last: { readonly [field: string]: Json };
    };
    const fieldsOf = (one: Json | undefined) =>
      Object.keys(one as object).sort();
    expect(fieldsOf(record)).toEqual([
      "asked",
      "askedAt",
      "asking",
      "assigned",
      "builders",
      "ciWait",
      "garden",
      "handedBackAt",
      "handedIn",
      "held",
      "movedAt",
      "plannedIn",
      "pull",
      "readiedAt",
      "reviewKey",
      "reviewer",
      "round",
      "stuck",
      "tendy",
      "toldAt",
      "toldWhy",
      "tookOver",
      "verdict",
      "warned",
    ]);
    expect(fieldsOf(record.pull)).toEqual([
      "number",
      "owner",
      "repo",
      "state",
      "url",
    ]);
    expect(record.held).toEqual({ head, why: [], told: true });
    expect(fieldsOf(last)).toEqual(["draft", "owes", "stand", "title"]);
    expect(fieldsOf(last.stand)).toEqual(["head", "line", "who"]);
  });

  test("a head told of a hold by the version before is not told again at that commit", async () => {
    const held = await heldForChanges();
    await earlierVersionRan(held);
    held.shows({ more: heldOnGitHub(held.head) });
    await held.loop.look();
    await held.loop.look();
    expect(held.told()).toHaveLength(1);
    expect(await held.stands()).toEqual(["stalled", "changes asked by kim"]);
  });

  test("a head hears again of a hold that ended and came back at that commit", async () => {
    const held = await heldForChanges();
    held.shows({ isDraft: true });
    await held.loop.look();
    expect((await held.stands())?.[0]).toBe("Tend");
    held.shows({ more: heldOnGitHub(held.head) });
    await held.loop.look();
    expect(held.told()).toHaveLength(2);
    expect(merges(held.loop)).toEqual([]);
  });

  const agreesOnUnit = async (
    loop: ReturnType<typeof loopGarden>,
    fixer: TendyId,
  ): Promise<void> => {
    doneOf(
      await loop.lead.call("seam.ask", {
        call: "pr.plant",
        input: {
          key: branchKey("o", "r", fixer),
          value: JSON.stringify({
            terms: {
              proof: [{ kind: "check", check: "unit" }],
              needsYou: [],
              safe: [],
              by: `tendy:${fixer}`,
              at: 0,
            },
            shown: [],
            review: null,
            yes: [],
            notYet: null,
            pressed: null,
          }),
        },
      }),
    );
  };

  const listedAt = async () => {
    const loop = gardenOf(EARLIER, keeping, LEAD);
    const { g } = loop;
    const fixer = await fixerStarted(loop, "Kettle");
    g.worktree(fixer, REMOTE);
    const first = g.commitIn(fixer);
    let updated = 0;
    const lists = (head: string): void => {
      updated += 1;
      listsOpen(g.world.http, [
        {
          ...pull(1, 1),
          author: { login: TEND },
          headRefName: fixer,
          headRefOid: head,
          isDraft: true,
          updatedAt: `2026-01-0${updated}T00:00:00Z`,
        },
      ]);
    };
    const stands = (head: string, more: Shown = {}): void => {
      loop.heads.set(fixer, head);
      showsPull(g.world.http, () =>
        loop.shownAt(1, head, fixer, { ...HELD, ...more }),
      );
    };
    lists(first);
    stands(first);
    doneOf(await loop.takes(fixer, ONE));
    await agreesOnUnit(loop, fixer);
    const takes = async () =>
      doneOf(
        await loop.lead.call("build-and-land.take", { tendy: fixer, ...ONE }),
      );
    await takes();
    await loop.look();
    const reviewer = loop.reviewers()[0]!;
    const rounds = () =>
      mailedTo(loop, reviewer).flatMap(
        (one) => /^Round \d+/.exec(one)?.[0] ?? [],
      );
    return { loop, fixer, first, reviewer, rounds, lists, stands, takes };
  };

  test("a look at what GitHub listed before a push does not send the Reviewer back to the head before it, and still passes its findings on", async () => {
    const { loop, fixer, reviewer, rounds, lists, stands, takes } =
      await listedAt();
    const { g } = loop;
    const second = g.commitIn(fixer);
    stands(second);
    await takes();
    expect([g.standsAt(reviewer), rounds()]).toEqual([
      second,
      ["Round 2"],
    ] as never);
    doneOf(await loop.post(reviewer, fixer, "changes", 2));
    await g.advance(NEWS_MS);
    await g.acted();
    const findings = () =>
      mailedTo(loop, fixer).filter((one) => one.includes(FINDING.body));
    expect(findings()).toHaveLength(1);
    lists(second);
    await loop.look();
    await loop.look();
    expect([
      g.standsAt(reviewer),
      rounds(),
      findings().length,
      loop.toHead(),
    ]).toEqual([second, ["Round 2"], 1, []] as never);
  });

  test("a Fixer that takes the pull request up after a push does not send its Reviewer back to the head before it", async () => {
    const { loop, fixer, reviewer, rounds, stands, takes } = await listedAt();
    const { g } = loop;
    const second = g.commitIn(fixer);
    stands(second);
    await takes();
    expect(g.standsAt(reviewer) as string).toBe(second);
    await g.leave(fixer, { kind: "person" });
    const next = await fixerStarted(loop, "Lamp");
    doneOf(await g.tendOf(next).call("seam.take", ONE));
    await loop.look();
    await loop.look();
    expect(loop.reviewers()).toEqual([reviewer]);
    expect(g.standsAt(reviewer) as string).toBe(second);
    expect(
      mailedTo(loop, reviewer).filter((one) => !one.includes(second)),
    ).toEqual([]);
    expect(rounds().at(0)).toBe("Round 2");
    expect(loop.stepOf(await loop.flow(), "PR 1")).toBe("our Reviewer");
  });

  test("a Fixer that gave the pull request up, and whose change needs another round, does not send the Reviewer back to the head it left", async () => {
    const { loop, fixer, reviewer, rounds, stands } = await listedAt();
    const { g } = loop;
    doneOf(await loop.post(reviewer, fixer, "approve"));
    await loop.look();
    doneOf(
      await g.tendOf(fixer).call("seam.ask", {
        call: "pr.leave",
        input: { ...ONE, why: "Another Fixer takes it." },
      }),
    );
    const next = await fixerStarted(loop, "Lamp");
    doneOf(await g.tendOf(next).call("seam.take", ONE));
    const second = g.commitIn(fixer);
    stands(second);
    doneOf(
      await loop.lead.call("build-and-land.take", { tendy: next, ...ONE }),
    );
    doneOf(await loop.post(reviewer, fixer, "approve"));
    await loop.look();
    await loop.look();
    expect([g.standsAt(reviewer), rounds().length]).toEqual([
      second,
      1,
    ] as never);
  });

  test("a change merged since the looks last read it gets no other round for its changed terms", async () => {
    const { loop, fixer, first, reviewer, rounds, stands } = await listedAt();
    doneOf(await loop.post(reviewer, fixer, "approve"));
    await loop.look();
    stands(first, { state: "MERGED" });
    doneOf(
      await loop.g.tendOf(fixer).call("seam.ask", {
        call: "pr.agree",
        input: {
          proof: [{ kind: "check", check: "lint" }],
          needsYou: [],
          safe: [],
        },
      }),
    );
    await loop.look();
    await loop.look();
    expect(rounds()).toEqual([]);
  });

  test("a head taken while a look assigns the one before it waits its turn, so the Reviewer ends at the newer one", async () => {
    const { loop, fixer, reviewer, rounds, lists, stands, takes } =
      await listedAt();
    const { g } = loop;
    const second = g.commitIn(fixer);
    const third = g.commitIn(fixer);
    lists(second);
    stands(second);
    let taking: Promise<unknown> | null = null;
    const listens = EARLIER.listens.map((listener) => ({
      ...listener,
      then: (tend: Tend, seen: Parameters<typeof listener.then>[1]) =>
        listener.then(
          {
            ...tend,
            call: async (name, input) => {
              if (name === "review.assign" && taking === null) {
                stands(third);
                taking = takes();
                for (let turn = 0; turn < 50; turn += 1) await flush();
              }
              return tend.call(name, input);
            },
          },
          seen,
        ),
    }));
    g.swap({ kind: "toolkit", toolkit: { ...EARLIER, listens } });
    await loop.look();
    expect(taking).not.toBeNull();
    await taking;
    expect([g.standsAt(reviewer), rounds()]).toEqual([
      third,
      ["Round 2", "Round 3"],
    ] as never);
    lists(third);
    await loop.look();
    expect([g.standsAt(reviewer), rounds()]).toEqual([
      third,
      ["Round 2", "Round 3"],
    ] as never);
  });

  const endedAfterApproval = async () => {
    const taken = await listedAt();
    const { loop, fixer, reviewer, stands, takes } = taken;
    const second = loop.g.commitIn(fixer);
    stands(second);
    await takes();
    doneOf(await loop.post(reviewer, fixer, "approve"));
    await takes();
    await loop.g.leave(fixer, { kind: "person" });
    return { ...taken, second };
  };

  test("a change whose Fixer ended right after its approval is not called moved by a look at what GitHub listed before", async () => {
    const { loop, lists, second } = await endedAfterApproval();
    await loop.look();
    expect(loop.toHead()).toEqual([]);
    lists(second);
    await loop.look();
    expect(loop.toHead()).toEqual([]);
    expect(loop.stepOf(await loop.flow(), "PR 1")).toBe("checks");
  });

  test("a branch that nobody carries and that stands at its approved head again goes on from there", async () => {
    const { loop, fixer, lists, stands, second } = await endedAfterApproval();
    const moved = loop.g.commitIn(fixer);
    stands(moved);
    lists(moved);
    await loop.look();
    expect(loop.toHead()).toEqual([unreviewedLetter(LINK, moved)]);
    expect(loop.stepOf(await loop.flow(), "PR 1")).toBe("stopped");
    const reads = (): number =>
      loop.g.world.http.sent().filter((one) => one.url === GRAPHQL).length;
    const before = reads();
    await loop.look();
    expect(reads() - before).toBe(1);
    stands(second);
    lists(second);
    for (const _ of [1, 2]) await loop.look();
    expect(loop.stepOf(await loop.flow(), "PR 1")).toBe("checks");
    expect(loop.toHead()).toHaveLength(1);
  });

  test("a branch its author moved back to an earlier commit is reviewed there again", async () => {
    const { loop, fixer, first, reviewer, rounds, lists, stands } =
      await listedAt();
    const { g } = loop;
    const second = g.commitIn(fixer);
    stands(second);
    lists(second);
    await loop.look();
    expect(g.standsAt(reviewer) as string).toBe(second);
    stands(first);
    lists(first);
    await loop.look();
    expect([g.standsAt(reviewer), rounds()]).toEqual([
      first,
      ["Round 2", "Round 3"],
    ] as never);
    expect((await loop.post(reviewer, fixer, "approve", 3)).kind).toBe("done");
  });

  const movedToAlder = async () => {
    const taken = await listedAt();
    const { loop, fixer, reviewer, lists, stands } = taken;
    const { g } = loop;
    const alder = await gardenUnder(loop, "Alder");
    const movesTo = (garden: TendyId): void =>
      g.roster.put({ ...loop.entry(fixer)!, parent: garden });
    const takes = async (garden: TendyId) =>
      doneOf(
        await g
          .tendOf(garden)
          .call("build-and-land.take", { tendy: fixer, ...ONE }),
      );
    const showsNow = (head: string, more: Shown = {}): void => {
      stands(head, more);
      lists(head);
    };
    const pushes = (): string => {
      const head = g.commitIn(fixer);
      showsNow(head);
      return head;
    };
    const kept = async () =>
      doneOf(
        await loop.lead.call("seam.ask", {
          call: "review.reviewed",
          input: { key: LINK },
        }),
      ).reviewed as unknown as Reviewed;
    const asksRound = async (
      head: string,
      round: number,
      revision: string | null,
    ) =>
      doneOf(
        await loop.lead.call("seam.ask", {
          call: "review.assign",
          input: {
            key: LINK,
            role: "reviewer",
            change: { ...(await kept())!.change, head } as unknown as Json,
            round,
            ...(revision === null ? {} : { revision }),
            against: "the kettle",
            then: { kind: "keep" },
          },
        }),
      );
    const posts = async (
      head: string,
      round: number,
      verdict: "approve" | "changes",
    ) => {
      const posting = () =>
        g.tendOf(reviewer).call("review.post", {
          head,
          round,
          verdict,
          summary: "Read the kettle.",
          findings: verdict === "approve" ? [] : [FINDING],
        });
      const post = await posting();
      return doneOf(post.kind === "done" ? post : await posting());
    };
    const inAlder = async () =>
      loop.standOf(await flowAt(g.tendOf(alder)), "PR 1")?.slice(0, 2);
    return {
      ...taken,
      alder,
      movesTo,
      takesIn: takes,
      showsNow,
      pushes,
      kept,
      asksRound,
      posts,
      inAlder,
    };
  };

  const movedReviewed = async () => {
    const moved = await movedToAlder();
    const { loop, fixer, first, alder, reviewer } = moved;
    doneOf(await loop.post(reviewer, fixer, "approve", 1));
    await loop.look();
    moved.movesTo(alder);
    await moved.takesIn(alder);
    const head = moved.pushes();
    await loop.look();
    const own = (await moved.kept())!.rounds.filter((one) => one.head === head);
    const terms = own.at(-1)!.revision!;
    return { ...moved, first, head, terms };
  };

  const changeTerms = async (
    loop: ReturnType<typeof loopGarden>,
    fixer: TendyId,
    what: string,
  ) =>
    doneOf(
      await loop.g.tendOf(fixer).call("seam.ask", {
        call: "pr.agree",
        input: { proof: [{ kind: "shown", what }], needsYou: [], safe: [] },
      }),
    );

  const showTerms = async (
    loop: ReturnType<typeof loopGarden>,
    fixer: TendyId,
    head: string,
    what: string,
  ) =>
    doneOf(
      await loop.g.tendOf(fixer).call("seam.ask", {
        call: "pr.proved",
        input: { head, what, evidence: "The load test passed" },
      }),
    );

  const PASSES: Shown = { more: { commits: UNIT_PASSED } };

  test.each(["live", "ended"] as const)(
    "a moved change with an earlier approval replaces waits only for its recorded tender or current garden, with its Fixer %s",
    async (state) => {
      const moved = await movedToAlder();
      const { loop, fixer, reviewer, first, alder } = moved;
      doneOf(await loop.post(reviewer, fixer, "approve", 1));
      await loop.look();
      commented(loop, 8);
      const wait = (who: TendyId, on: Json) =>
        loop.g.tendOf(who).call("seam.ask", {
          call: "pr.waitFor",
          input: { ...ONE, on },
        });
      doneOf(await wait(fixer, ["check: lint", "approvals: 9"]));
      moved.movesTo(alder);
      expect((await wait(alder, [])).kind).toBe("refused");
      doneOf(await wait(loop.head, "check: release"));
      await moved.takesIn(alder);
      if (state === "ended") await loop.g.leave(fixer, { kind: "person" });
      else moved.movesTo(loop.head);
      expect((await wait(loop.head, ["check: wrong"])).kind).toBe("refused");
      const region = RegionId.spelled("canvas");
      for (const who of [loop.head, alder]) {
        const press = {
          label: "Wait",
          tool: "pr.waitFor",
          input: { ...ONE, on: [] },
        };
        doneOf(
          await loop.g.tendOf(who).draw(
            region,
            {
              kind: "stack",
              items: [{ kind: "press", ...press, open: [], glyph: null }],
            },
            "own",
          ),
        );
        const result = await loop.g.pressOn(who, { region, at: 0, ...press });
        expect(result.kind).toBe(who === alder ? "done" : "refused");
      }
      doneOf(await wait(alder, ["check: deploy", "approvals: 3"]));
      const replaced = doneOf(await wait(alder, ["check: smoke"]));
      expect(replaced.blocks).toMatchObject([
        { by: "check: lint" },
        { by: "approvals: 9" },
        { by: "check: release" },
        { by: "check: smoke" },
      ]);
      if (state === "live") {
        const cleared = doneOf(await wait(fixer, []));
        expect(cleared.blocks).toMatchObject([
          { by: "check: release" },
          { by: "check: smoke" },
        ]);
      }
      moved.showsNow(first, PASSES);
      await loop.look();
      expect([loop.readies(), merges(loop)]).toEqual([0, []]);
      const kept = doneOf(
        await loop.lead.call("seam.ask", {
          call: "pr.peek",
          input: { key: "pr:o/r#1" },
        }),
      ).value;
      expect(kept).toMatchObject({ tending: { garden: null } });
      expect(
        doneOf(await loop.lead.call("build-and-land.garden", ONE)).garden,
      ).toBe(alder);
    },
  );

  const restorePair = async (
    moved: Awaited<ReturnType<typeof movedToAlder>>,
  ) => {
    const { loop, fixer, alder } = moved;
    doneOf(
      await loop.lead.call("build-and-land.legacyCopies", {
        tendy: fixer,
        from: loop.head,
        to: alder,
        round: 2,
      }),
    );
    const records = () =>
      loop.lead
        .call("build-and-land.pullRecords", {})
        .then(doneOf)
        .then((one) => one.records);
    const owner = () =>
      loop.lead
        .call("build-and-land.garden", ONE)
        .then(doneOf)
        .then((one) => one.garden);
    return { ...moved, records, owner };
  };

  const legacyPair = async (approved: boolean) => {
    const moved = await movedToAlder();
    const { loop, fixer, reviewer, alder, first } = moved;
    if (approved) doneOf(await loop.post(reviewer, fixer, "approve", 1));
    await loop.look();
    const terms = (await moved.kept())!.rounds[0]!.revision!;
    await moved.asksRound(first, 2, terms);
    moved.movesTo(alder);
    return restorePair(moved);
  };

  test("a move cannot pass a wait replacement between its owner read and its atomic write", async () => {
    const moved = await movedToAlder();
    const { loop, alder } = moved;
    commented(loop, 3);
    const wait = (on: Json) =>
      loop.lead.call("seam.ask", {
        call: "pr.waitFor",
        input: { ...ONE, on },
      });
    doneOf(await wait("check: old"));
    const reached = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    let held = false;
    const edits: Json[] = [];
    loop.g.swap({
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
                    transact: async (change) => {
                      if (!held) {
                        held = true;
                        reached.resolve();
                        await resume.promise;
                      }
                      return tend.store.transact((stored) => {
                        const writes = change(stored);
                        const before = stored.get("pr:o/r#1");
                        const after = writes.get("pr:o/r#1");
                        if (
                          isRecord(before) &&
                          isRecord(after) &&
                          JSON.stringify(before.blocked) !==
                            JSON.stringify(after.blocked)
                        )
                          edits.push(after.blocked as Json);
                        return writes;
                      });
                    },
                  },
                },
                input,
              ),
          },
        },
      },
    });
    const replacing = wait(["check: lint", "approvals: 3"]);
    await reached.promise;
    moved.movesTo(alder);
    const moving = moved.takesIn(alder);
    try {
      for (let turn = 0; turn < 50; turn += 1) await flush();
      expect(
        doneOf(await loop.lead.call("build-and-land.garden", ONE)).garden,
      ).toBe(loop.head);
    } finally {
      resume.resolve();
    }
    doneOf(await replacing);
    await moving;
    expect(edits).toHaveLength(1);
    expect(edits[0]).toMatchObject({
      blocks: [
        { block: { kind: "check", check: "lint" } },
        { block: { kind: "approvals", count: 3 } },
      ],
    });
    expect((await wait([])).kind).toBe("refused");
    expect(
      doneOf(await loop.lead.call("build-and-land.garden", ONE)).garden,
    ).toBe(alder);
  });

  test.each(["add first read", "add second read", "replace read"] as const)(
    "a blocked linked %s permits unrelated work and a move, then checks the current owner",
    async (stage) => {
      const moved = await movedToAlder();
      const { loop, alder } = moved;
      const { g } = loop;
      const birch = await gardenUnder(loop, "Birch");
      const closing = await gardenUnder(loop, "Closing");
      commented(loop, 4);
      const wait = (on: Json) =>
        loop.lead.call("seam.ask", {
          call: "pr.waitFor",
          input: { ...ONE, on },
        });
      doneOf(await wait("check: old"));
      const key = "pr:o/r#1";
      const blocks = async () => {
        const raw = doneOf(
          await loop.lead.call("seam.ask", { call: "pr.peek", input: { key } }),
        ).value;
        return isRecord(raw) ? raw.blocked : null;
      };
      const before = await blocks();
      g.link("devbox", { kind: "answers", held: [], lacks: [] });
      g.world.http.respondAlways((request) =>
        request.method === "GET" && request.url === `${PULLS}/2`
          ? ok({ number: 2, merged: false, state: "open" })
          : null,
      );
      const reached = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      let reads = 0;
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
                    onMachine: async (
                      ...args: Parameters<Tend["onMachine"]>
                    ) => {
                      reads += 1;
                      if (reads === (stage === "add second read" ? 2 : 1)) {
                        reached.resolve();
                        await resume.promise;
                      }
                      return tend.onMachine(...args);
                    },
                  },
                  input,
                ),
            },
          },
        },
      });
      const waiting = wait(
        stage === "replace read" ? ["check: new", "#2"] : "#2",
      );
      await reached.promise;
      moved.movesTo(alder);
      let movedDone = false;
      let started = false;
      let closed = false;
      const moving = moved.takesIn(alder).then(() => {
        movedDone = true;
      });
      const starting = g
        .tendOf(birch)
        .call("build-and-land.start", {
          key: "lamp",
          brief: "Build the lamp.",
          waitsOn: [],
        })
        .then((answer) => {
          doneOf(answer);
          started = true;
        });
      const ending = g.leave(closing, { kind: "person" }).then(() => {
        closed = true;
      });
      try {
        for (
          let turn = 0;
          turn < 100 && !(movedDone && started && closed);
          turn += 1
        )
          await flush();
        expect({ movedDone, started, closed }).toEqual({
          movedDone: true,
          started: true,
          closed: true,
        });
      } finally {
        resume.resolve();
        await Promise.all([moving, starting, ending, waiting]);
      }
      const answer = await waiting;
      expect(answer.kind).toBe(
        stage === "add second read" ? "done" : "refused",
      );
      if (stage !== "add second read") expect(await blocks()).toEqual(before);
      else
        expect(await blocks()).toMatchObject({
          blocks: [
            { block: { kind: "check", check: "old" } },
            { block: { kind: "pr", pr: 2 } },
          ],
        });
      expect(
        doneOf(await loop.lead.call("build-and-land.garden", ONE)).garden,
      ).toBe(alder);
    },
  );

  test.each(["asked", "accepted"] as const)(
    "a moved change's new drawing supersedes its earlier review and question, and its %s review survives only the right garden's closure",
    async (kind) => {
      const moved = await movedToAlder();
      const { loop, fixer, reviewer, first, alder } = moved;
      loop.g.choose("pr.nothingWithoutYou", "always");
      await explains(loop.g, fixer, first);
      doneOf(await loop.post(reviewer, fixer, "approve", 1));
      moved.showsNow(first, PASSES);
      await loop.look();
      const before = loop.g
        .record()
        .asks.filter((one) => one.key?.startsWith(yesKey(ONE)))
        .at(-1)!;
      expect(before).toBeDefined();
      moved.movesTo(alder);
      await moved.takesIn(alder);
      await explains(loop.g, fixer, first, kettlePicture);
      await loop.look();
      const newest = (await moved.kept())!.rounds.at(-1)!;
      expect(newest.round).toBe(2);
      expect(newest.revision).toContain("Could fall");
      expect([loop.readies(), merges(loop)]).toEqual([0, []]);
      await loop.g.leave(loop.head, { kind: "person" });
      const peek = () =>
        loop.g
          .tendOf(alder)
          .call("seam.ask", {
            call: "pr.peek",
            input: { key: branchKey("o", "r", fixer) },
          })
          .then(doneOf)
          .then((one) => one.value);
      expect(await peek()).toMatchObject({
        review: { kind: "asked", round: 2, terms: newest.revision },
      });
      if (kind === "accepted") {
        doneOf(await loop.post(reviewer, fixer, "approve", 2));
        await loop.look();
        const after = loop.g
          .record()
          .asks.filter((one) => one.key?.startsWith(yesKey(ONE)))
          .at(-1)!;
        expect(after.from).toBe(alder);
        expect(after.key).not.toBe(before.key);
        expect([loop.readies(), merges(loop)]).toEqual([0, []]);
      }
      await loop.g.leave(alder, { kind: "person" });
      const value = doneOf(
        await loop.g.press(loop.g.home).call("pr.peek", {
          key: branchKey("o", "r", fixer),
        }),
      ).value;
      expect(value).toMatchObject({
        review:
          kind === "asked"
            ? null
            : { kind: "accepted", round: 2, terms: newest.revision },
      });
    },
  );

  test("moving a live Fixer alone does not transfer the managed pull's landing authority", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, reviewer, alder, first } = moved;
    doneOf(await loop.post(reviewer, fixer, "approve", 1));
    await loop.look();
    moved.movesTo(alder);
    moved.showsNow(first, PASSES);
    mutated(loop);
    for (const _ of [1, 2, 3]) await loop.look();
    expect(
      doneOf(await loop.lead.call("build-and-land.garden", ONE)).garden,
    ).toBe(loop.head);
    expect(loop.readies()).toBe(1);
  });

  test("a review retry paused before saving cannot restore the worker replaced by a same-garden take", async () => {
    const { loop, fixer, first, reviewer } = await listedAt();
    const { g } = loop;
    await g.leave(reviewer, { kind: "person" });
    const next = await fixerStarted(loop, "Lamp");
    const retry = EARLIER.tools.reviewAgain!;
    let handed = false;
    let afterTake: readonly Json[] = [];
    const records = async () =>
      doneOf(await loop.lead.call("build-and-land.pullRecords", {}))
        .records as readonly Json[];
    g.swap({
      kind: "toolkit",
      toolkit: {
        ...EARLIER,
        tools: {
          ...EARLIER.tools,
          reviewAgain: {
            ...retry,
            call: (tend: Tend, input: Parameters<typeof retry.call>[1]) =>
              retry.call(
                {
                  ...tend,
                  store: {
                    ...tend.store,
                    get: async (key) => {
                      const previous = await tend.store.get(key);
                      if (
                        !handed &&
                        isRecord(previous) &&
                        previous.tendy === fixer
                      ) {
                        handed = true;
                        doneOf(
                          await g.tendOf(fixer).call("seam.ask", {
                            call: "pr.leave",
                            input: { ...ONE, why: "Another Fixer takes it." },
                          }),
                        );
                        doneOf(await g.tendOf(next).call("seam.take", ONE));
                        doneOf(
                          await loop.lead.call("build-and-land.take", {
                            ...ONE,
                            tendy: next,
                          }),
                        );
                        afterTake = await records();
                      }
                      return previous;
                    },
                  },
                },
                input,
              ),
          },
        },
      },
    });
    const answer = await g.press(loop.head).call("build-and-land.reviewAgain", {
      tendy: fixer,
      head: first,
      round: 1,
    });
    expect(handed).toBe(true);
    expect(await records()).toEqual(afterTake);
    expect(refusedAs(answer)).toEqual(["invalid", MOVED_SINCE_ASKED]);
    expect(JSON.stringify(await loop.flow())).toContain(next);
  });

  test.each([
    "review refusal",
    "record write",
    "final write",
    "migration write",
  ] as const)(
    "closure rejects on %s and a later attempt releases the unfinished review and ownership",
    async (failure) => {
      const moved = await movedToAlder();
      const { loop, fixer, alder } = moved;
      moved.movesTo(alder);
      await moved.takesIn(alder);
      doneOf(
        await loop.g.tendOf(alder).call("build-and-land.promisedBefore", {
          words: "Finish the kettle",
        }),
      );
      if (failure === "migration write")
        doneOf(
          await loop.lead.call("build-and-land.seedRecords", { records: "{}" }),
        );
      let failed = false;
      let writes = 0;
      loop.g.swap({
        kind: "toolkit",
        toolkit: {
          ...EARLIER,
          ended: (tend, ending) =>
            EARLIER.ended(
              {
                ...tend,
                call: (name, input) => {
                  if (
                    failure === "review refusal" &&
                    name === "pr.endReview" &&
                    !failed
                  ) {
                    failed = true;
                    return Promise.resolve(
                      refused("unreachable", "review cleanup unavailable"),
                    );
                  }
                  return tend.call(name, input);
                },
                store: {
                  ...tend.store,
                  transact: (change) => {
                    writes += 1;
                    if (
                      failure !== "review refusal" &&
                      writes === (failure === "final write" ? 2 : 1)
                    ) {
                      failed = true;
                      return Promise.resolve({ kind: "closed" as const });
                    }
                    return tend.store.transact(change);
                  },
                },
              },
              ending,
            ),
          tools: {
            ...EARLIER.tools,
            cleanupLeft: {
              says: "Reads the garden's remaining cleanup.",
              input: {},
              onlyReads: true,
              calledBy: "anyone",
              call: async (tend: Tend) =>
                done("left", await tend.store.get(`lands/${alder}`)),
            },
            retryClosure: {
              says: "Retries the unfinished ending with a fresh scope.",
              input: {},
              onlyReads: false,
              calledBy: "anyone",
              call: async (tend: Tend) => {
                await EARLIER.ended(tend, {
                  tendy: alder,
                  by: { kind: "person" },
                });
                return done("closed", alder);
              },
            },
          },
        },
      });
      await expect(loop.g.leave(alder, { kind: "person" })).rejects.toThrow();
      expect(failed).toBe(true);
      const owner = async () =>
        doneOf(await loop.lead.call("build-and-land.garden", ONE)).garden;
      expect(await owner()).toBe(failure === "final write" ? null : alder);
      expect(
        doneOf(await loop.lead.call("build-and-land.cleanupLeft", {})).left,
      ).not.toBeNull();
      doneOf(await loop.lead.call("build-and-land.retryClosure", {}));
      expect(await owner()).toBeNull();
      expect(
        doneOf(await loop.lead.call("build-and-land.cleanupLeft", {})).left,
      ).toBeNull();
      const agreement = doneOf(
        await loop.lead.call("seam.ask", {
          call: "pr.peek",
          input: { key: branchKey("o", "r", fixer) },
        }),
      ).value;
      expect(agreement).toMatchObject({ review: null });
      doneOf(await loop.lead.call("build-and-land.retryClosure", {}));
      expect(await owner()).toBeNull();
    },
  );

  test.each(["look", "news"] as const)(
    "an unrelated garden takes its pull while the %s listener waits for GitHub",
    async (listenerId) => {
      const { loop, fixer, reviewer } = await listedAt();
      const { g } = loop;
      const alder = await gardenUnder(loop, "Alder");
      const other = await fixerStarted(loop, "Lamp");
      g.roster.put({ ...loop.entry(other)!, parent: alder });
      const ref = { ...ONE, number: 2 };
      doneOf(await loop.takes(other, ref));
      const shown = loop.shownAt(2, g.offer(REMOTE).commit, "robin/pr-2", HELD);
      g.world.http.respondAlways((request) =>
        request.url === GRAPHQL &&
        JSON.parse(new TextDecoder().decode(request.body)).variables?.number ===
          2
          ? shown
          : null,
      );
      if (listenerId === "news")
        doneOf(await loop.post(reviewer, fixer, "changes"));
      const held = Promise.withResolvers<void>();
      const reached = Promise.withResolvers<void>();
      const send = g.world.http.send;
      Object.assign(g.world.http, {
        send: async (...args: Parameters<typeof send>) => {
          const [request] = args;
          if (
            request.url === GRAPHQL &&
            JSON.parse(new TextDecoder().decode(request.body)).variables
              ?.number === 1
          ) {
            reached.resolve();
            await held.promise;
          }
          return send(...args);
        },
      });
      const listener = EARLIER.listens.find((one) => one.id === listenerId)!;
      g.swap({
        kind: "toolkit",
        toolkit: {
          ...EARLIER,
          listens: [],
          tools: {
            ...EARLIER.tools,
            runListener: {
              says: "Runs the listener against the garden's current facts.",
              input: {},
              onlyReads: false,
              calledBy: "anyone",
              call: async (tend: Tend) => {
                const seen = await listener.when(tend);
                if (seen === null) throw new Error("listener has no work");
                await listener.then(tend, seen);
                return done("looked", true);
              },
            },
          },
        },
      });
      const looking = loop.lead.call("build-and-land.runListener", {});
      await reached.promise;
      let completed = false;
      const taking = g
        .tendOf(alder)
        .call("build-and-land.take", { ...ref, tendy: other })
        .then((answer) => {
          doneOf(answer);
          completed = true;
        });
      try {
        for (let turn = 0; turn < 100 && !completed; turn += 1) await flush();
        expect(completed).toBe(true);
        expect(
          doneOf(await loop.lead.call("build-and-land.garden", ref)).garden,
        ).toBe(alder);
      } finally {
        held.resolve();
        await looking;
        await taking;
      }
    },
  );

  test("a moved managed pull authorizes its new garden after its Fixer ends", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, reviewer, alder, first } = moved;
    doneOf(await loop.post(reviewer, fixer, "approve", 1));
    await loop.look();
    moved.movesTo(alder);
    await moved.takesIn(alder);
    await loop.g.leave(fixer, { kind: "person" });
    moved.showsNow(first, PASSES);
    mutated(loop);
    for (const _ of [1, 2, 3]) await loop.look();
    expect(loop.readies()).toBe(1);
    expect(await lanesOf(loop.g.tendOf(loop.head))).not.toContain("PR 1");
    const record = doneOf(
      await loop.lead.call("seam.ask", {
        call: "pr.peek",
        input: { key: "pr:o/r#1" },
      }),
    ).value;
    expect(record).toMatchObject({ tending: { garden: null } });
  });

  test.each(["accepted", "other terms", "other head", "unposted"] as const)(
    "legacy approval with an ended Fixer is reconciled only for exact head and terms: %s",
    async (kind) => {
      const pair = await legacyPair(kind !== "unposted");
      const { loop, fixer, first, alder } = pair;
      if (kind === "other terms") await changeTerms(loop, fixer, PROOF);
      const head = kind === "other head" ? pair.pushes() : first;
      loop.g.roster.remove(fixer);
      pair.showsNow(head, PASSES);
      mutated(loop);
      expect(await pair.owner()).toBe(alder);
      expect(await pair.records()).toHaveLength(1);
      expect(loop.readies()).toBe(0);
      for (const _ of [1, 2, 3]) await loop.look();
      expect(loop.readies()).toBe(kind === "accepted" ? 1 : 0);
      expect(merges(loop)).toEqual([]);
    },
  );

  test.each(["asked", "changes", "accepted"] as const)(
    "ending the authoritative garden releases only its unfinished review: %s",
    async (kind) => {
      const moved = await movedToAlder();
      const { loop, fixer, reviewer, alder } = moved;
      moved.movesTo(alder);
      await moved.takesIn(alder);
      if (kind !== "asked") {
        doneOf(
          await loop.post(
            reviewer,
            fixer,
            kind === "accepted" ? "approve" : "changes",
            1,
          ),
        );
        await loop.look();
      }
      const key = branchKey("o", "r", fixer);
      const agreement = async () =>
        doneOf(
          await loop.lead.call("seam.ask", {
            call: "pr.peek",
            input: { key },
          }),
        ).value as { readonly review: Json };
      expect((await agreement()).review).toMatchObject({ kind });
      await loop.g.leave(alder, { kind: "person" });
      expect((await agreement()).review).toEqual(
        kind === "accepted" ? expect.objectContaining({ kind }) : null,
      );
    },
  );

  test("an interrupted migration does not report a managed pull as unowned", async () => {
    const pair = await legacyPair(true);
    pair.loop.g.breakOnce({ keep: "build-and-land" }, 0);
    const first = await pair.loop.lead.call("build-and-land.garden", ONE);
    expect(first.kind).toBe("refused");
    expect(await pair.owner()).toBe(pair.alder);
    expect(await pair.records()).toHaveLength(1);
  });

  test("an interrupted owner lookup leaves a wait edit uncommitted until retry", async () => {
    const { loop, fixer, alder, owner } = await legacyPair(true);
    commented(loop, 3);
    const wait = () =>
      loop.g.tendOf(fixer).call("seam.ask", {
        call: "pr.waitFor",
        input: { ...ONE, on: "check: test" },
      });
    loop.g.breakOnce({ keep: "build-and-land" }, 0);
    expect((await wait()).kind).toBe("refused");
    expect(await owner()).toBe(alder);
    doneOf(await wait());
  });

  test("migration keeps delivered changes until the terms change without assigning the findings again", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, reviewer, alder, first } = moved;
    doneOf(await loop.post(reviewer, fixer, "changes", 1));
    await loop.look();
    const findings = () =>
      mailedTo(loop, fixer).filter((one) => one.includes(FINDING.body));
    expect(findings()).toHaveLength(1);
    const terms = (await moved.kept())!.rounds[0]!.revision!;
    await moved.asksRound(first, 2, terms);
    moved.movesTo(alder);
    const pair = await restorePair(moved);
    expect(await pair.owner()).toBe(alder);
    for (const _ of [1, 2]) await loop.look();
    expect(findings()).toHaveLength(1);
    expect((await moved.kept())!.rounds).toHaveLength(2);
    expect((await moved.inAlder())?.[1]).toContain("changes asked");
    await changeTerms(loop, fixer, PROOF);
    await showTerms(loop, fixer, first, PROOF);
    await loop.look();
    const next = (await moved.kept())!.rounds.at(-1)!;
    expect(next).toMatchObject({ head: first, round: 3, review: null });
    expect(next.revision).not.toBe(terms);
    expect(findings()).toHaveLength(1);
  });

  test("migration keeps the surviving garden reviewing pushes when the newer legacy copy belongs to an archived garden", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, reviewer, alder } = moved;
    doneOf(await loop.post(reviewer, fixer, "approve", 1));
    await loop.look();
    await loop.g.leave(alder, { kind: "person" });
    const pair = await restorePair(moved);
    const pushed = moved.pushes();
    await loop.look();
    expect((await moved.kept())!.rounds.at(-1)?.head).toBe(pushed);
    expect(await pair.owner()).toBe(loop.head);
    expect(await pair.records()).toHaveLength(1);
  });

  test("migration follows the persisted move even when another garden contains the live Fixer", async () => {
    const pair = await legacyPair(true);
    pair.movesTo(pair.loop.head);
    pair.loop.g.roster.remove(pair.alder);
    expect(await pair.owner()).toBe(pair.alder);
    expect(await pair.records()).toHaveLength(1);
    expect(pair.loop.readies()).toBe(0);
  });

  test("a malformed legacy record does not hide another pull, and indexed reads do not revisit unrelated records", async () => {
    const pair = await legacyPair(true);
    const { loop, alder } = pair;
    const seed = (records: Json) =>
      loop.lead.call("build-and-land.seedRecords", {
        records: JSON.stringify(records),
      });
    doneOf(await seed({ "broken/old": { tendy: "old", round: "unreadable" } }));
    expect(await pair.owner()).toBe(alder);
    const [record] = (await pair.records()) as {
      readonly [field: string]: Json;
    }[];
    const unrelated = Object.fromEntries(
      Array.from({ length: 64 }, (_, at) => [
        `other/t-${at}/o/r/${at + 2}`,
        {
          ...record,
          garden: "other",
          tendy: `unrelated-${at}`,
          pull: {
            ...(record!.pull as object),
            number: at + 2,
            url: `https://github.com/o/r/pull/${at + 2}`,
          },
        },
      ]),
    );
    let gets = 0;
    let scans = 0;
    const measured = {
      ...EARLIER,
      tools: {
        ...EARLIER.tools,
        garden: {
          ...EARLIER.tools.garden!,
          call: (
            tend: Tend,
            input: Parameters<
              NonNullable<typeof EARLIER.tools.garden>["call"]
            >[1],
          ) =>
            EARLIER.tools.garden!.call(
              {
                ...tend,
                store: {
                  ...tend.store,
                  get: (key) => {
                    gets += 1;
                    return tend.store.get(key);
                  },
                  keys: () => {
                    scans += 1;
                    return tend.store.keys();
                  },
                },
              },
              input,
            ),
        },
      },
    };
    loop.g.swap({ kind: "toolkit", toolkit: measured });
    await pair.owner();
    const before = gets;
    doneOf(await seed(unrelated));
    await pair.owner();
    gets = 0;
    scans = 0;
    expect(await pair.owner()).toBe(alder);
    expect(gets).toBe(before);
    expect(scans).toBe(0);
    expect(gets).toBeLessThanOrEqual(4);
  });

  test("legacy ownership is released even when Build and land closes before pr's ending hook", async () => {
    const pair = await legacyPair(true);
    const { loop, alder } = pair;
    const key = "pr:o/r#1";
    const value = doneOf(
      await loop.lead.call("seam.ask", { call: "pr.peek", input: { key } }),
    ).value;
    if (!isRecord(value) || !isRecord(value.tending))
      throw new Error("no tending");
    doneOf(
      await loop.lead.call("seam.ask", {
        call: "pr.plant",
        input: {
          key,
          value: JSON.stringify({
            ...value,
            tending: { ...value.tending, garden: loop.head },
          }),
        },
      }),
    );
    expect(await pair.owner()).toBe(alder);
    const closed = Promise.withResolvers<void>();
    loop.g.swap({
      kind: "toolkit",
      toolkit: {
        ...EARLIER,
        ended: async (tend, ending) => {
          await EARLIER.ended(tend, ending);
          closed.resolve();
        },
      },
    });
    loop.g.swap({
      kind: "toolkit",
      toolkit: {
        ...keeping,
        ended: async (tend, ending) => {
          await closed.promise;
          await keeping.ended(tend, ending);
        },
      },
    });
    await loop.g.leave(alder, { kind: "person" });
    expect(await pair.owner()).toBeNull();
    const after = doneOf(
      await loop.lead.call("seam.ask", { call: "pr.peek", input: { key } }),
    ).value;
    expect(after).toMatchObject({ tending: { garden: null } });
  });

  test("closure preserves a replacement review written after the unfinished review was observed", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, alder } = moved;
    moved.movesTo(alder);
    await moved.takesIn(alder);
    const key = branchKey("o", "r", fixer);
    let replaced = false;
    loop.g.swap({
      kind: "toolkit",
      toolkit: {
        ...keeping,
        tools: {
          ...keeping.tools,
          endReview: {
            ...keeping.tools.endReview!,
            call: (
              tend: Tend,
              input: Parameters<typeof keeping.tools.endReview.call>[1],
            ) =>
              keeping.tools.endReview!.call(
                {
                  ...tend,
                  store: {
                    ...tend.store,
                    transact: async (change) => {
                      if (!replaced) {
                        replaced = true;
                        await tend.store.update(key, (raw) =>
                          isRecord(raw) && isRecord(raw.review)
                            ? {
                                ...raw,
                                review: {
                                  ...raw.review,
                                  round: 99,
                                  terms: "newer terms",
                                },
                              }
                            : raw,
                        );
                      }
                      return tend.store.transact(change);
                    },
                  },
                },
                input,
              ),
          },
        },
      },
    });
    await loop.g.leave(alder, { kind: "person" });
    expect(replaced).toBe(true);
    const value = doneOf(
      await loop.lead.call("seam.ask", { call: "pr.peek", input: { key } }),
    ).value;
    expect(value).toMatchObject({
      review: { round: 99, terms: "newer terms" },
    });
  });

  test("a managed pull without an agreement keeps one owner; an external pull without one keeps its own garden", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, alder } = moved;
    doneOf(
      await loop.lead.call("seam.ask", {
        call: "pr.plant",
        input: {
          key: branchKey("o", "r", fixer),
          value: "null",
        },
      }),
    );
    moved.movesTo(alder);
    await moved.takesIn(alder);
    const peek = (key: string) =>
      loop.lead
        .call("seam.ask", { call: "pr.peek", input: { key } })
        .then(doneOf)
        .then((one) => one.value);
    expect(await peek("pr:o/r#1")).toMatchObject({ tending: { garden: null } });
    expect(
      doneOf(await loop.lead.call("build-and-land.garden", ONE)).garden,
    ).toBe(alder);
    expect((await moved.inAlder())?.[0]).toBe("its Fixer");
    const external = await fixerStarted(loop, "External");
    doneOf(
      await loop.g.tendOf(external).call("seam.take", { ...ONE, number: 2 }),
    );
    expect(await peek("pr:o/r#2")).toMatchObject({
      tending: { garden: loop.head },
    });
    expect(
      doneOf(
        await loop.lead.call("build-and-land.garden", { ...ONE, number: 2 }),
      ).garden,
    ).toBeNull();
  });

  test("a fresh external take regains its garden after the managed record closes", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, alder } = moved;
    moved.movesTo(alder);
    await moved.takesIn(alder);
    await loop.g.leave(alder, { kind: "person" });
    loop.g.roster.remove(fixer);
    const external = await fixerStarted(loop, "External");
    doneOf(await loop.g.tendOf(external).call("seam.take", ONE));
    const value = doneOf(
      await loop.lead.call("seam.ask", {
        call: "pr.peek",
        input: { key: "pr:o/r#1" },
      }),
    ).value;
    expect(value).toMatchObject({
      tending: { garden: loop.head, tendy: external },
    });
    expect(
      doneOf(await loop.lead.call("build-and-land.garden", ONE)).garden,
    ).toBeNull();
  });

  test("a not-yet response reaches the authoritative garden after the moved Fixer ends", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, alder, first, reviewer } = moved;
    loop.g.choose("pr.nothingWithoutYou", "always");
    await explains(loop.g, fixer, first);
    doneOf(await loop.post(reviewer, fixer, "approve", 1));
    await loop.look();
    moved.movesTo(alder);
    await moved.takesIn(alder);
    await loop.g.leave(fixer, { kind: "person" });
    moved.showsNow(first, PASSES);
    for (const _ of [1, 2, 3]) await loop.look();
    const card = loop.g
      .record()
      .asks.filter((one) => one.key?.startsWith(yesKey(ONE)))
      .at(-1)!;
    expect(card.from).toBe(alder);
    const oldLetters = mailedTo(loop, loop.head).length;
    const letters = mailedTo(loop, alder).length;
    await loop.g.answer(card.id, NOT_YET);
    expect(mailedTo(loop, alder)).toHaveLength(letters + 1);
    expect(mailedTo(loop, loop.head)).toHaveLength(oldLetters);
  });

  test("an orphaned moved pull starts its next Fixer in the authoritative garden", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, alder, first, reviewer } = moved;
    doneOf(await loop.post(reviewer, fixer, "approve", 1));
    await loop.look();
    moved.movesTo(alder);
    await moved.takesIn(alder);
    await loop.g.leave(fixer, { kind: "tendy", tendy: alder });
    moved.showsNow(first, {
      isDraft: false,
      more: {
        commits: {
          nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }],
        },
      },
    });
    loop.g.swap({
      kind: "toolkit",
      toolkit: {
        ...keeping,
        listens: keeping.listens.filter((one) => one.id === "orphans"),
      },
    });
    loop.g.swap({
      kind: "role",
      role: { ...LEAD, carries: [...LEAD.carries, keeping.id] },
    });
    loop.g.swap({
      kind: "role",
      role: role(
        "fixer",
        ["seam.take", "seam.ask", "pr.owes"],
        "folder",
        "board.garden",
        [],
      ),
    });
    const turns = await loop.g.advance(ORPHAN_LOOK_MS);
    const outcomes = await loop.g.acted();
    const replacements = loop.g
      .record()
      .starts.filter((one) => one.role === "fixer" && one.tendy !== fixer);
    expect(replacements).toHaveLength(1);
    expect(
      turns
        .filter((one) => one.listener === "orphans" && one.seen === "acting")
        .map((one) => one.for),
    ).toEqual([{ kind: "tendy", tendy: alder }]);
    expect(
      outcomes
        .filter((one) => one.listener === "orphans")
        .map((one) => one.outcome.kind),
    ).toEqual(["settled"]);
    expect(loop.entry(replacements[0]!.tendy)?.parent).toBe(alder);
  });

  test("joining legacy records keeps a matching review, asks only in its new garden, and never grants the person's yes", async () => {
    const pair = await legacyPair(true);
    const { loop, first, fixer, alder } = pair;
    loop.g.choose("pr.nothingWithoutYou", "always");
    await explains(loop.g, fixer, first);
    pair.showsNow(first, PASSES);
    expect(await pair.records()).toHaveLength(2);
    expect(await pair.owner()).toBe(alder);
    expect(await pair.records()).toHaveLength(1);
    expect([loop.readies(), merges(loop)]).toEqual([0, []]);
    for (const _ of [1, 2, 3]) await loop.look();
    expect((await pair.inAlder())?.[0]).toBe("you");
    expect(
      loop.g
        .record()
        .asks.filter((one) => one.key?.startsWith(yesKey(ONE)))
        .map((one) => one.from),
    ).toEqual([alder]);
    expect([loop.readies(), merges(loop)]).toEqual([0, []]);
    loop.g.swap({ kind: "toolkit", toolkit: EARLIER });
    await pair.takesIn(alder);
    pair.movesTo(loop.head);
    await pair.takesIn(loop.head);
    expect(await pair.owner()).toBe(loop.head);
    expect(await pair.records()).toHaveLength(1);
    expect(await lanesOf(loop.g.tendOf(alder))).toEqual([]);
    await loop.g.leave(alder, { kind: "person" });
    expect(await pair.owner()).toBe(loop.head);
    expect(await pair.records()).toHaveLength(1);
  });

  test("joining a legacy ticket and its taken copy keeps the ticket's original dependencies", async () => {
    const loop = gardenOf(EARLIER, keeping, LEAD);
    const built = await loop.start("shelf", "Build the shelf.");
    doneOf(
      await loop.lead.call("build-and-land.start", {
        key: "jars",
        brief: "Fill the jars.",
        waitsOn: ["shelf"],
      }),
    );
    const reviewer = await firstRound(loop, built);
    doneOf(await loop.post(reviewer, built, "approve"));
    await loop.look();
    const alder = await gardenUnder(loop, "Alder");
    loop.g.roster.put({ ...loop.entry(built)!, parent: alder });
    doneOf(
      await loop.lead.call("build-and-land.legacyCopies", {
        tendy: built,
        from: loop.head,
        to: alder,
        round: 1,
      }),
    );
    expect(
      doneOf(await loop.lead.call("build-and-land.garden", ONE)).garden,
    ).toBe(alder);
    showsPull(loop.g.world.http, () =>
      loop.shownAt(1, loop.heads.get(built)!, built, { state: "MERGED" }),
    );
    for (const _ of [1, 2, 3]) await loop.look();
    expect(loop.stepOf(await loop.flow(), "jars")).toBe("its Builder");
    expect(loop.toHead()).toEqual([landedLetter(LINK)]);
    expect(
      doneOf(await loop.lead.call("build-and-land.pullRecords", {})).records,
    ).toHaveLength(1);
  });

  test.each(["unposted", "other terms", "other head"] as const)(
    "joining legacy records cannot manufacture acceptance from an %s approval",
    async (kind) => {
      const pair = await legacyPair(kind !== "unposted");
      const { loop, fixer, first, alder } = pair;
      if (kind === "other terms") await changeTerms(loop, fixer, PROOF);
      const head = kind === "other head" ? pair.pushes() : first;
      pair.showsNow(head, PASSES);
      expect(await pair.owner()).toBe(alder);
      for (const _ of [1, 2, 3]) await loop.look();
      expect(await pair.records()).toHaveLength(1);
      expect([loop.readies(), merges(loop)]).toEqual([0, []]);
      expect((await pair.inAlder())?.[0]).not.toBe("Tend");
    },
  );

  test("the garden a Fixer moved to counts the approval its Reviewer gave the garden it left, for that head and those terms, and opens it for review by itself", async () => {
    const two = await movedReviewed();
    const { loop, head, terms } = two;
    await two.asksRound(head, 13, terms);
    await two.posts(head, 13, "approve");
    two.showsNow(head, PASSES);
    mutated(loop);
    const letters = mailedTo(loop, two.reviewer).length;
    await loop.look();
    expect((await two.inAlder())?.[0]).toBe("Tend");
    await loop.look();
    expect(loop.readies()).toBe(1);
    expect(mailedTo(loop, two.reviewer)).toHaveLength(letters);
    expect(merges(loop)).toEqual([]);
  });

  test("an approval counted from another garden's round still waits for the person's yes, which their garden alone asks for", async () => {
    const two = await movedReviewed();
    const { loop, head, terms, alder } = two;
    loop.g.choose("pr.nothingWithoutYou", "always");
    await explains(loop.g, two.fixer, head);
    await two.asksRound(head, 13, terms);
    await two.posts(head, 13, "approve");
    two.showsNow(head, PASSES);
    for (const _ of [1, 2, 3]) await loop.look();
    expect((await two.inAlder())?.[0]).toBe("you");
    expect([loop.readies(), merges(loop)]).toEqual([0, []] as never);
    expect(
      loop.g
        .record()
        .asks.filter((one) => one.key?.startsWith(yesKey(ONE)))
        .map((one) => one.from),
    ).toEqual([alder]);
  });

  test("a yes the person gave an earlier head does not stand for the approval of this one", async () => {
    const two = await movedReviewed();
    const { loop, fixer, first, head, terms } = two;
    const key = branchKey("o", "r", fixer);
    const { value } = doneOf(
      await loop.lead.call("seam.ask", { call: "pr.peek", input: { key } }),
    );
    doneOf(
      await loop.lead.call("seam.ask", {
        call: "pr.plant",
        input: {
          key,
          value: JSON.stringify({
            ...(value as { readonly [field: string]: Json }),
            yes: [{ covers: `adr:${first}`, at: 0 }],
          }),
        },
      }),
    );
    await explains(loop.g, fixer, head);
    await two.asksRound(head, 13, terms);
    await two.posts(head, 13, "approve");
    two.showsNow(head, {
      more: { commits: UNIT_PASSED, labels: { nodes: [{ name: "adr" }] } },
    });
    for (const _ of [1, 2, 3]) await loop.look();
    expect((await two.inAlder())?.[0]).toBe("you");
    expect([loop.readies(), merges(loop)]).toEqual([0, []] as never);
  });

  test("changes asked for in the other garden's round reach the Fixer once, and nothing leaves draft", async () => {
    const two = await movedReviewed();
    const { loop, fixer, head, terms } = two;
    await two.asksRound(head, 13, terms);
    await two.posts(head, 13, "changes");
    two.showsNow(head, PASSES);
    for (const _ of [1, 2, 3]) await loop.look();
    expect(
      mailedTo(loop, fixer).filter((one) => one.includes(FINDING.body)),
    ).toHaveLength(1);
    expect((await two.inAlder())?.[1]).toContain("changes asked");
    expect([loop.readies(), merges(loop)]).toEqual([0, []] as never);
  });

  test.each([
    ["approval after changes", "changes", "approve", 1],
    ["changes after an approval", "approve", "changes", 0],
  ] as const)(
    "of two other rounds at a head for the same terms the Reviewer's later word stands: %s",
    async (_, before, after, readies) => {
      const two = await movedReviewed();
      const { loop, fixer, head, terms } = two;
      await two.asksRound(head, 12, terms);
      await two.posts(head, 12, before);
      await two.asksRound(head, 13, terms);
      await two.posts(head, 13, after);
      two.showsNow(head, PASSES);
      mutated(loop);
      for (const _look of [1, 2, 3]) await loop.look();
      expect([loop.readies(), merges(loop)]).toEqual([readies, []] as never);
      expect(
        mailedTo(loop, fixer).filter((one) => one.includes(FINDING.body)),
      ).toHaveLength(1 - readies);
    },
  );

  test("an approval the Reviewer gives in another round after its changes at that head ends them", async () => {
    const two = await movedReviewed();
    const { loop, head, terms } = two;
    await two.posts(head, (await two.kept())!.rounds.at(-1)!.round, "changes");
    await loop.look();
    expect((await two.inAlder())?.[1]).toContain("changes asked");
    await two.asksRound(head, 13, terms);
    await two.posts(head, 13, "approve");
    two.showsNow(head, PASSES);
    mutated(loop);
    for (const _ of [1, 2, 3]) await loop.look();
    expect([loop.readies(), merges(loop)]).toEqual([1, []] as never);
  });

  test("a round for changed terms never takes the number of the other garden's round, whose findings would come again", async () => {
    const two = await movedReviewed();
    const { loop, fixer, head } = two;
    const own = (await two.kept())!.rounds.at(-1)!.round;
    await two.posts(head, own, "approve");
    await loop.look();
    await two.asksRound(head, own + 1, "other terms");
    await two.posts(head, own + 1, "changes");
    doneOf(
      await loop.g.tendOf(fixer).call("seam.ask", {
        call: "pr.agree",
        input: {
          proof: [{ kind: "check", check: "lint" }],
          needsYou: [],
          safe: [],
        },
      }),
    );
    for (const _ of [1, 2, 3]) await loop.look();
    const newest = (await two.kept())!.rounds.at(-1)!;
    expect([newest.round, newest.head, newest.review]).toEqual([
      own + 2,
      head,
      null,
    ]);
    expect(
      mailedTo(loop, fixer).some((one) => one.includes(FINDING.body)),
    ).toBe(false);
  });

  test("changes the other garden's round asks for after this garden's own approval end that approval, and nothing leaves draft", async () => {
    const two = await movedReviewed();
    const { loop, fixer, head, terms } = two;
    const own = (await two.kept())!.rounds.at(-1)!.round;
    await two.posts(head, own, "approve");
    await loop.look();
    await two.asksRound(head, 13, terms);
    await two.posts(head, 13, "changes");
    two.showsNow(head, PASSES);
    for (const _ of [1, 2, 3]) await loop.look();
    expect(
      mailedTo(loop, fixer).filter((one) => one.includes(FINDING.body)),
    ).toHaveLength(1);
    expect(doneOf(await pressed(loop, "pr.gates", ONE))).toMatchObject({
      lands: false,
      holds: [{ who: "tender" }],
    });
    expect([loop.readies(), merges(loop)]).toEqual([0, []] as never);
  });

  test.each([
    ["approval", "an older head"],
    ["approval", "other terms"],
    ["request for changes", "an older head"],
    ["running round", "an older head"],
    ["running round", "other terms"],
  ] as const)(
    "the other garden's %s for %s does not count: this head gets one round of its own, which then does",
    async (what, about) => {
      const two = await movedReviewed();
      const { loop, fixer, first, head, terms } = two;
      const isOlder = about === "an older head";
      const at = isOlder ? first : head;
      await two.asksRound(at, 13, isOlder ? terms : "other terms");
      if (what !== "running round")
        await two.posts(at, 13, what === "approval" ? "approve" : "changes");
      two.showsNow(head, PASSES);
      const before = (await two.kept())!.rounds.length;
      for (const _ of [1, 2, 3]) await loop.look();
      const rounds = (await two.kept())!.rounds;
      const own = rounds.at(-1)!;
      expect([rounds.length - before, own.head, own.revision]).toEqual([
        1,
        head,
        terms,
      ]);
      expect([(await two.inAlder())?.[0], loop.readies()]).toEqual([
        "our Reviewer",
        0,
      ]);
      expect(
        mailedTo(loop, fixer).some((one) => one.includes(FINDING.body)),
      ).toBe(false);
      await two.posts(head, own.round, "approve");
      mutated(loop);
      for (const _ of [1, 2]) await loop.look();
      expect([loop.readies(), merges(loop)]).toEqual([1, []] as never);
    },
  );

  test.each([
    ["changes, then an approval", ["changes", "approve"], "same", 0, 1],
    ["an approval, then changes", ["approve", "changes"], "same", 1, 0],
    ["changes for terms nobody kept", ["changes"], null, 1, 0],
    ["changes for other terms", ["changes"], "other", 0, 0],
  ] as const)(
    "a garden that takes a pull request joins what its Reviewer said last at that head: %s",
    async (_, said, about, findings, readies) => {
      const moved = await movedToAlder();
      const { loop, fixer, reviewer, alder } = moved;
      doneOf(await loop.post(reviewer, fixer, "approve", 1));
      await loop.look();
      const terms = (await moved.kept())!.rounds.at(-1)!.revision!;
      moved.movesTo(alder);
      const head = moved.pushes();
      moved.showsNow(head, PASSES);
      let round = 1;
      for (const verdict of said) {
        round += 1;
        await moved.asksRound(
          head,
          round,
          about === null ? null : about === "same" ? terms : "other terms",
        );
        await moved.posts(head, round, verdict);
      }
      const before = (await moved.kept())!.rounds.length;
      await moved.takesIn(alder);
      mutated(loop);
      for (const _look of [1, 2, 3]) await loop.look();
      expect([
        (await moved.kept())!.rounds.length - before,
        mailedTo(loop, fixer).filter((one) => one.includes(FINDING.body))
          .length,
        loop.readies(),
      ]).toEqual([about === "same" ? 0 : 1, findings, readies]);
    },
  );

  test("moving a change preserves its delivered findings without starting another review", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, reviewer, alder } = moved;
    doneOf(await loop.post(reviewer, fixer, "changes", 1));
    await loop.look();
    const findings = () =>
      mailedTo(loop, fixer).filter((one) => one.includes(FINDING.body));
    expect(findings()).toHaveLength(1);
    moved.movesTo(alder);
    const before = (await moved.kept())!.rounds.length;
    await moved.takesIn(alder);
    for (const _ of [1, 2]) await loop.look();
    expect((await moved.kept())!.rounds.length - before).toBe(0);
    expect(findings()).toHaveLength(1);
  });

  test("taking a pull request approved at its head for other terms asks for a round on these", async () => {
    const moved = await movedToAlder();
    const { loop, alder } = moved;
    const terms = (await moved.kept())!.rounds.at(-1)!.revision;
    moved.movesTo(alder);
    const head = moved.pushes();
    await moved.asksRound(head, 13, "other terms");
    await moved.posts(head, 13, "approve");
    await moved.takesIn(alder);
    const newest = (await moved.kept())!.rounds.at(-1)!;
    expect([newest.head, newest.revision, newest.review]).toEqual([
      head,
      terms,
      null,
    ]);
    expect(loop.readies()).toBe(0);
  });

  test("a Builder's round that another one passed is not opened again at every look", async () => {
    const loop = loopGarden();
    const built = await loop.start("shelf", "Build the shelf.");
    await firstRound(loop, built);
    const kept = async () =>
      doneOf(
        await loop.lead.call("seam.ask", {
          call: "review.reviewed",
          input: { key: LINK },
        }),
      ).reviewed as unknown as Reviewed;
    doneOf(
      await loop.lead.call("seam.ask", {
        call: "review.assign",
        input: {
          key: LINK,
          role: "reviewer",
          change: (await kept())!.change as unknown as Json,
          round: 13,
          revision: "other terms",
          against: "the shelf",
          then: { kind: "keep" },
        },
      }),
    );
    const before = (await kept())!.rounds.length;
    for (const _ of [1, 2]) {
      shownTo(loop, built, {}, 2);
      await loop.look();
    }
    expect((await kept())!.rounds).toHaveLength(before);
  });

  test("a round of the other garden that still runs is waited for, without another, and its answer counts", async () => {
    const two = await movedReviewed();
    const { loop, head, terms } = two;
    await two.asksRound(head, 13, terms);
    two.showsNow(head, PASSES);
    const before = (await two.kept())!.rounds.length;
    for (const _ of [1, 2, 3]) await loop.look();
    expect((await two.kept())!.rounds).toHaveLength(before);
    expect([(await two.inAlder())?.[0], loop.readies()]).toEqual([
      "our Reviewer",
      0,
    ]);
    await two.posts(head, 13, "approve");
    mutated(loop);
    for (const _ of [1, 2]) await loop.look();
    expect(loop.readies()).toBe(1);
  });

  test("once the Reviewer of a round of the other garden ended without its review, a new one reads the head", async () => {
    const two = await movedReviewed();
    const { loop, head, terms, reviewer } = two;
    await two.asksRound(head, 13, terms);
    await loop.g.leave(reviewer, { kind: "person" });
    for (const _ of [1, 2]) await loop.look();
    expect(loop.reviewers()).toHaveLength(2);
    expect(String(loop.g.standsAt(loop.reviewers()[1]!))).toBe(head);
  });

  const lanesOf = async (tend: Tend): Promise<readonly Json[]> =>
    (
      (await flowAt(tend)) as {
        readonly nodes: readonly (readonly Json[])[];
      }
    ).nodes
      .filter((one) => one.length === 6 && one[5] === LINK)
      .map((one) => one[4]!);

  const birchUnder = async (
    loop: Awaited<ReturnType<typeof movedToAlder>>["loop"],
  ) => fixerIn(loop.lead, "Birch");

  test.each([
    "a garden that has not taken it",
    "a garden without Build and land",
  ])(
    "after a move to %s, the garden the Fixer left goes on: a push gets one round, findings reach the Fixer, and an approved change leaves draft, drawn once",
    async (to) => {
      const moved = await movedToAlder();
      const { loop, fixer, alder } = moved;
      const garden =
        to === "a garden without Build and land"
          ? await birchUnder(loop)
          : alder;
      moved.movesTo(garden);
      const second = moved.pushes();
      const before = (await moved.kept())!.rounds.length;
      for (const _ of [1, 2]) await loop.look();
      const asked = (await moved.kept())!.rounds.slice(before);
      expect(asked.map((one) => one.head)).toEqual([second]);
      await moved.posts(second, asked[0]!.round, "changes");
      await loop.look();
      expect(
        mailedTo(loop, fixer).filter((one) => one.includes(FINDING.body)),
      ).toHaveLength(1);
      const third = moved.pushes();
      moved.showsNow(third, PASSES);
      await loop.look();
      const newest = (await moved.kept())!.rounds.at(-1)!;
      expect(newest.head).toBe(third);
      await moved.posts(third, newest.round, "approve");
      mutated(loop);
      for (const _ of [1, 2]) await loop.look();
      expect(loop.readies()).toBe(1);
      expect(await lanesOf(loop.lead)).toHaveLength(1);
      if (garden === alder)
        expect(await lanesOf(loop.g.tendOf(alder))).toEqual([]);
    },
  );

  test("a change that its moved Fixer gave to another one of the garden it left stays on that garden's board and goes on", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, reviewer, alder, first } = moved;
    doneOf(await loop.post(reviewer, fixer, "approve", 1));
    await loop.look();
    moved.movesTo(alder);
    doneOf(
      await loop.g.tendOf(fixer).call("seam.ask", {
        call: "pr.leave",
        input: { ...ONE, why: "Another Fixer takes it." },
      }),
    );
    const next = await fixerStarted(loop, "Lamp");
    doneOf(await loop.g.tendOf(next).call("seam.take", ONE));
    expect(await lanesOf(loop.lead)).toHaveLength(1);
    moved.showsNow(first, PASSES);
    mutated(loop);
    for (const _ of [1, 2]) await loop.look();
    expect(loop.readies()).toBe(1);
    expect(await lanesOf(loop.lead)).toHaveLength(1);
  });

  test("a garden does not act with the record of a Fixer that gave the change up, once the one that has it moved in", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, alder } = moved;
    const { g } = loop;
    doneOf(
      await g.tendOf(fixer).call("seam.ask", {
        call: "pr.leave",
        input: { ...ONE, why: "Another Fixer takes it." },
      }),
    );
    const next = await fixerIn(g.tendOf(alder), "Lamp");
    doneOf(await g.tendOf(next).call("seam.take", ONE));
    doneOf(
      await g
        .tendOf(alder)
        .call("build-and-land.take", { tendy: next, ...ONE }),
    );
    g.roster.put({ ...loop.entry(next)!, parent: loop.head });
    const head = moved.pushes();
    for (const _ of [1, 2]) await loop.look();
    const asked = (await moved.kept())!.rounds.filter(
      (one) => one.head === head,
    );
    expect(asked).toHaveLength(1);
    await moved.posts(head, asked[0]!.round, "changes");
    for (const _ of [1, 2]) await loop.look();
    const findings = (tendy: TendyId) =>
      mailedTo(loop, tendy).filter((one) => one.includes(FINDING.body)).length;
    expect([findings(fixer), findings(next)]).toEqual([0, 1]);
  });

  test.each(["looks once more", "does not look again"] as const)(
    "a ticket's garden that knows no pull request yet does not become the one that moved last: it %s before the Builder ends elsewhere, and the approved change lands",
    async (then) => {
      const loop = loopGarden();
      const { g, start, shows } = loop;
      const built = await start("shelf", "Build the shelf.");
      const alder = await gardenUnder(loop, "Alder");
      g.roster.put({ ...loop.entry(built)!, parent: alder });
      doneOf(await loop.handIn(built, "Build the shelf"));
      shows(built);
      doneOf(
        await g
          .tendOf(alder)
          .call("build-and-land.take", { tendy: built, ...ONE }),
      );
      doneOf(await loop.post(loop.reviewers()[0]!, built, "approve"));
      const looks = async (times: number, shown: Shown) => {
        for (let look = 0; look < times; look += 1) {
          await g.advance(1_000);
          showsPull(g.world.http, () =>
            loop.shownAt(1, loop.heads.get(built)!, built, shown),
          );
          await loop.look();
        }
      };
      shows(built);
      doneOf(
        await g
          .tendOf(alder)
          .call("build-and-land.take", { tendy: built, ...ONE }),
      );
      if (then === "looks once more") await looks(1, {});
      await g.advance(1_000);
      await g.leave(built, { kind: "person" });
      g.world.http.respond(
        "PUT",
        MERGE,
        ok({ merged: true, sha: loop.heads.get(built)! }),
      );
      await looks(3, LANDABLE);
      expect(merges(loop)).toHaveLength(1);
    },
  );

  test.each([
    ["its own round", true],
    ["another round, before it looked at that head", false],
  ] as const)(
    "a garden that takes a pull request joins the changes asked for at its head that the garden before had not passed on, though it had those at an earlier head: %s",
    async (_, looks) => {
      const moved = await movedToAlder();
      const { loop, fixer, reviewer, alder } = moved;
      const findings = () =>
        mailedTo(loop, fixer).filter((one) => one.includes(FINDING.body))
          .length;
      doneOf(await loop.post(reviewer, fixer, "changes", 1));
      await loop.look();
      expect(findings()).toBe(1);
      const terms = (await moved.kept())!.rounds.at(-1)!.revision;
      const head = moved.pushes();
      if (looks) await loop.look();
      else await moved.asksRound(head, 2, terms);
      const rounds = (await moved.kept())!.rounds;
      await moved.posts(head, rounds.at(-1)!.round, "changes");
      moved.movesTo(alder);
      await moved.takesIn(alder);
      for (const _look of [1, 2]) await loop.look();
      expect((await moved.kept())!.rounds).toHaveLength(rounds.length);
      expect(findings()).toBe(2);
    },
  );

  test("a garden whose Fixer takes back what it had given up acts for it again, with the record it kept", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, alder } = moved;
    const { g } = loop;
    const leaves = async (tendy: TendyId) =>
      doneOf(
        await g.tendOf(tendy).call("seam.ask", {
          call: "pr.leave",
          input: { ...ONE, why: "Another Fixer takes it." },
        }),
      );
    await leaves(fixer);
    const next = await fixerIn(g.tendOf(alder), "Lamp");
    doneOf(await g.tendOf(next).call("seam.take", ONE));
    await g.advance(1_000);
    doneOf(
      await g
        .tendOf(alder)
        .call("build-and-land.take", { tendy: next, ...ONE }),
    );
    expect(await lanesOf(g.tendOf(alder))).toHaveLength(1);
    await leaves(next);
    doneOf(await g.tendOf(fixer).call("seam.take", ONE));
    await g.advance(1_000);
    await moved.takes();
    expect(await lanesOf(g.tendOf(alder))).toEqual([]);
    expect(await lanesOf(loop.lead)).toHaveLength(1);
  });

  test("what a garden still writes for a Fixer that gave the change up does not hold the change back once the one that has it moves on", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, alder } = moved;
    const { g } = loop;
    const gives = async (from: TendyId, to: TendyId) => {
      doneOf(
        await g.tendOf(from).call("seam.ask", {
          call: "pr.leave",
          input: { ...ONE, why: "Another Fixer takes it." },
        }),
      );
      doneOf(await g.tendOf(to).call("seam.take", ONE));
      doneOf(
        await loop.lead.call("build-and-land.take", { tendy: to, ...ONE }),
      );
    };
    const other = await fixerStarted(loop, "Lamp");
    await gives(fixer, other);
    await gives(other, fixer);
    moved.movesTo(alder);
    await moved.takesIn(alder);
    moved.movesTo(loop.head);
    await g.advance(1_000);
    await moved.takes();
    moved.pushes();
    for (const _ of [1, 2]) await loop.look();
    moved.movesTo(alder);
    await moved.takesIn(alder);
    expect(await lanesOf(loop.lead)).toEqual(["Alder's garden"]);
  });

  test("a garden does not take in by itself what the one its Fixer left still acts for", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, alder } = moved;
    const key = branchKey("o", "r", fixer);
    const { value } = doneOf(
      await loop.lead.call("seam.ask", { call: "pr.peek", input: { key } }),
    );
    doneOf(
      await loop.lead.call("seam.ask", {
        call: "pr.plant",
        input: {
          key,
          value: JSON.stringify({
            ...(value as { readonly [field: string]: Json }),
            review: null,
          }),
        },
      }),
    );
    moved.movesTo(alder);
    const before = (await moved.kept())!.rounds.length;
    for (const _ of [1, 2]) await loop.look();
    expect((await moved.kept())!.rounds).toHaveLength(before);
    expect(await lanesOf(loop.g.tendOf(alder))).toEqual([]);
    expect(await lanesOf(loop.lead)).toHaveLength(1);
  });

  test("once its new garden took it, the one the Fixer left asks for nothing and draws nothing", async () => {
    const two = await movedReviewed();
    const { loop, head } = two;
    const rounds = (await two.kept())!.rounds.filter(
      (one) => one.head === head,
    );
    expect(rounds).toHaveLength(1);
    expect(await lanesOf(loop.lead)).toEqual(["Alder's garden"]);
    expect(loop.g.record().asks).toEqual([]);
  });

  test("once a moved Fixer ended, only the garden its change was in is told that nobody carries a later push, and draws it", async () => {
    const loop = gardenOf(EARLIER, keeping, LEAD);
    const { g } = loop;
    const alder = await gardenUnder(loop, "Alder");
    const fixer = await fixerIn(g.tendOf(alder), "Kettle");
    g.worktree(fixer, REMOTE);
    const head = g.commitIn(fixer);
    loop.heads.set(fixer, head);
    showsPull(g.world.http, () =>
      loop.shownAt(1, loop.heads.get(fixer)!, fixer, {
        ...HELD,
        ...PASSES,
      }),
    );
    doneOf(await loop.takes(fixer, ONE));
    await agreesOnUnit(loop, fixer);
    const takesIn = async (garden: TendyId) =>
      doneOf(
        await g
          .tendOf(garden)
          .call("build-and-land.take", { tendy: fixer, ...ONE }),
      );
    await takesIn(alder);
    doneOf(await loop.post(loop.reviewers()[0]!, fixer, "approve"));
    await loop.look();
    g.roster.put({ ...loop.entry(fixer)!, parent: loop.head });
    await takesIn(loop.head);
    await loop.look();
    await g.leave(fixer, { kind: "person" });
    const pushed = pullHead(9, 9);
    loop.heads.set(fixer, pushed);
    for (const _ of [1, 2]) await loop.look();
    const letter = unreviewedLetter(LINK, pushed);
    expect(mailedTo(loop, loop.head).filter((one) => one === letter)).toEqual([
      letter,
    ]);
    expect(mailedTo(loop, alder)).toEqual([]);
    expect(await lanesOf(g.tendOf(alder))).toEqual([]);
    expect(await lanesOf(loop.lead)).toHaveLength(1);
  });

  test("taking a pull request whose head and terms its Reviewer approved for the garden before asks it for no other round", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, first, reviewer, alder, rounds } = moved;
    doneOf(await loop.post(reviewer, fixer, "approve", 1));
    moved.movesTo(alder);
    await moved.takesIn(alder);
    moved.showsNow(first, PASSES);
    mutated(loop);
    for (const _ of [1, 2, 3]) await loop.look();
    expect([rounds(), loop.readies()]).toEqual([[], 1] as never);
  });

  test("a Fixer that moved back is looked at again where it is, and no longer where it was", async () => {
    const two = await movedReviewed();
    const { loop, head, alder } = two;
    const own = (await two.kept())!.rounds.at(-1)!.round;
    await two.posts(head, own, "approve");
    two.movesTo(loop.head);
    await two.takesIn(loop.head);
    const pushed = two.pushes();
    two.showsNow(pushed, PASSES);
    await loop.look();
    const asked = (await two.kept())!.rounds.filter(
      (one) => one.head === pushed,
    );
    expect(asked).toHaveLength(1);
    await two.posts(pushed, asked[0]!.round, "approve");
    mutated(loop);
    for (const _ of [1, 2]) await loop.look();
    expect(loop.readies()).toBe(1);
    expect(await flowAt(loop.g.tendOf(alder))).toMatchObject({ nodes: [] });
  });

  test("the ask of a garden about a Reviewer that ended closes once another garden has the change, and comes again when the Fixer moves back", async () => {
    const moved = await movedToAlder();
    const { loop, reviewer, alder } = moved;
    await loop.g.leave(reviewer, { kind: "person" });
    await loop.look();
    const open = () => {
      const read = loop.lead.openAsks();
      return read.kind === "asks" ? read.asks.length : -1;
    };
    expect(open()).toBe(1);
    moved.movesTo(alder);
    await loop.look();
    expect(open()).toBe(1);
    await changeTerms(loop, moved.fixer, PROOF);
    await moved.takesIn(alder);
    await loop.look();
    expect(open()).toBe(0);
    moved.movesTo(loop.head);
    await moved.takesIn(loop.head);
    await loop.look();
    expect(open()).toBe(1);
  });

  test("a change of two gardens whose Fixer is snoozed stays with the one it grew in", async () => {
    const two = await movedReviewed();
    const { loop, fixer, alder } = two;
    loop.g.roster.put({
      ...loop.entry(fixer)!,
      parent: loop.head,
      snooze: {
        kind: "snoozed",
        until: stampOf(loop.g.clock.now() + 24 * 60 * 60_000),
        grewIn: alder,
      },
    } as RosterEntry);
    expect(await lanesOf(loop.lead)).toEqual(["Alder's garden"]);
  });

  test("a record that a garden left behind as it ended takes no change from the garden that looks at it", async () => {
    const { loop, fixer, reviewer } = await listedAt();
    doneOf(
      await loop.lead.call("build-and-land.strays", {
        tendy: fixer,
        garden: "t-gone",
      }),
    );
    doneOf(await loop.post(reviewer, fixer, "approve"));
    await loop.look();
    await loop.g.leave(fixer, { kind: "person" });
    await loop.look();
    expect(await lanesOf(loop.lead)).toHaveLength(1);
    expect(loop.stepOf(await loop.flow(), "PR 1")).toBe("checks");
  });

  test("a pull request that was closed in the garden before and opened again is the new garden's to take", async () => {
    const moved = await movedToAlder();
    const { loop, alder, first } = moved;
    moved.showsNow(first, { state: "CLOSED" });
    await loop.look();
    moved.movesTo(alder);
    moved.showsNow(first);
    await loop.look();
    expect(
      loop.standOf(await flowAt(loop.g.tendOf(alder)), "o/r#1")?.slice(0, 2),
    ).toEqual(["stalled", TENDED_OUTSIDE_LINE]);
  });

  test("taking a pull request again where a record of it was kept gives it back to that garden, also where nothing else changed", async () => {
    const moved = await movedToAlder();
    const { loop, fixer, reviewer, alder } = moved;
    doneOf(await loop.post(reviewer, fixer, "approve", 1));
    for (const _ of [1, 2]) await loop.look();
    moved.movesTo(alder);
    await moved.takesIn(alder);
    for (const _ of [1, 2]) await loop.look();
    expect(await lanesOf(loop.g.tendOf(alder))).toHaveLength(1);
    moved.movesTo(loop.head);
    await loop.g.advance(1_000);
    await moved.takesIn(loop.head);
    await loop.g.leave(fixer, { kind: "person" });
    expect(await lanesOf(loop.g.tendOf(alder))).toEqual([]);
    expect(await lanesOf(loop.lead)).toHaveLength(1);
  });

  test("terms given back after changes for others do not bring an earlier approval back", async () => {
    const { loop, fixer, first, reviewer, lists, stands } = await listedAt();
    const agrees = async (check: string) =>
      doneOf(
        await loop.g.tendOf(fixer).call("seam.ask", {
          call: "pr.agree",
          input: { proof: [{ kind: "check", check }], needsYou: [], safe: [] },
        }),
      );
    stands(first, PASSES);
    lists(first);
    doneOf(await loop.post(reviewer, fixer, "approve", 1));
    await agrees("lint");
    for (const _ of [1, 2]) await loop.look();
    doneOf(await loop.post(reviewer, fixer, "changes", 2));
    await loop.look();
    await agrees("unit");
    mutated(loop);
    for (const _ of [1, 2, 3]) await loop.look();
    expect(loop.readies()).toBe(0);
    expect(loop.stepOf(await loop.flow(), "PR 1")).toBe("our Reviewer");
  });

  test("a garden that acts again waits for the Reviewer the other one started", async () => {
    const moved = await movedToAlder();
    const { loop, reviewer, alder, first } = moved;
    await loop.g.leave(reviewer, { kind: "person" });
    moved.movesTo(alder);
    await moved.takesIn(alder);
    doneOf(
      await loop.g.press(alder).call("build-and-land.reviewAgain", {
        tendy: moved.fixer,
        head: first,
        round: 1,
      }),
    );
    await loop.look();
    expect(loop.reviewers()).toHaveLength(2);
    moved.movesTo(loop.head);
    await moved.takesIn(loop.head);
    for (const _ of [1, 2]) await loop.look();
    const open = loop.g.tendOf(alder).openAsks();
    expect(open.kind === "asks" ? open.asks : []).toEqual([]);
    expect(loop.reviewers()).toHaveLength(2);
    const newest = (await moved.kept())!.rounds.at(-1)!;
    doneOf(
      await loop.g.tendOf(loop.reviewers()[1]!).call("review.post", {
        head: first,
        round: newest.round,
        verdict: "approve",
        summary: "Read it.",
        findings: [],
      }),
    );
    await loop.look();
    expect(loop.stepOf(await loop.flow(), "PR 1")).not.toBe("our Reviewer");
  });

  test.each(["before", "after"] as const)(
    "a ticket whose Builder moved away %s a look found its pull request still starts what waits for it once it lands, and says so once",
    async (when) => {
      const loop = loopGarden();
      const { g, lead, start, shows, look } = loop;
      const built = await start("shelf", "Build the shelf.");
      doneOf(
        await lead.call("build-and-land.start", {
          key: "jars",
          brief: "Fill the jars.",
          waitsOn: ["shelf"],
        }),
      );
      doneOf(await loop.handIn(built, "Build the shelf"));
      if (when === "after") {
        shows(built);
        await look();
      }
      const alder = await gardenUnder(loop, "Alder");
      g.roster.put({ ...loop.entry(built)!, parent: alder });
      expect(await lanesOf(g.tendOf(alder))).toEqual([]);
      shows(built);
      await look();
      expect(loop.stepOf(await loop.flow(), "jars")).toBe("waiting");
      expect(await lanesOf(g.tendOf(alder))).toEqual([]);
      shownTo(loop, built, { state: "MERGED" }, 4);
      for (const _ of [1, 2, 3]) await look();
      expect(loop.stepOf(await loop.flow(), "jars")).toBe("its Builder");
      expect(loop.toHead()).toEqual([landedLetter(LINK)]);
    },
  );

  test.each(["before", "after"] as const)(
    "a ticket whose Builder moved, taken by the garden it moved to %s a look found its pull request, is drawn there alone and starts what waits for it where it was planned",
    async (when) => {
      const loop = loopGarden();
      const { g, lead, start, shows, look } = loop;
      const built = await start("shelf", "Build the shelf.");
      doneOf(
        await lead.call("build-and-land.start", {
          key: "jars",
          brief: "Fill the jars.",
          waitsOn: ["shelf"],
        }),
      );
      doneOf(await loop.handIn(built, "Build the shelf"));
      if (when === "after") {
        shows(built);
        await look();
      }
      const alder = await gardenUnder(loop, "Alder");
      g.roster.put({ ...loop.entry(built)!, parent: alder });
      shows(built);
      doneOf(
        await g
          .tendOf(alder)
          .call("build-and-land.take", { tendy: built, ...ONE }),
      );
      const titles = async () =>
        (
          (await loop.flow()) as {
            readonly nodes: readonly (readonly Json[])[];
          }
        ).nodes.flatMap((one) =>
          one.length === 6 && one[1] !== "jars" ? [one[4]] : [],
        );
      expect(await titles()).toEqual(["Alder's garden"]);
      for (const _ of [1, 2, 3, 4]) {
        shownTo(loop, built, { state: "MERGED" }, 4);
        await look();
      }
      expect(loop.stepOf(await loop.flow(), "jars")).toBe("its Builder");
      expect(loop.toHead()).toEqual([landedLetter(LINK)]);
      await g.leave(built, { kind: "person" });
      expect(await titles()).toEqual(["Alder's garden"]);
    },
  );

  test("a change whose Fixer is snoozed stays with the garden it grew in", async () => {
    const { loop, fixer, reviewer } = await listedAt();
    doneOf(await loop.post(reviewer, fixer, "approve"));
    const backyard = await gardenUnder(loop, "Alder");
    loop.g.roster.put({
      ...loop.entry(fixer)!,
      parent: backyard,
      snooze: {
        kind: "snoozed",
        until: stampOf(loop.g.clock.now() + 24 * 60 * 60_000),
        grewIn: loop.head,
      },
    } as RosterEntry);
    await loop.look();
    expect(loop.stepOf(await loop.flow(), "PR 1")).toBe("checks");
  });

  test("the garden a Fixer left hears nothing of a taken change that lands from the one it moved to", async () => {
    const two = await movedReviewed();
    const { loop, head } = two;
    two.showsNow(head, { state: "MERGED" });
    for (const _ of [1, 2]) await loop.look();
    expect(loop.toHead()).toEqual([]);
    expect((await two.inAlder())?.[0]).toBe("landed");
  });

  test.each(["has it reviewed", "leaves it to the person"] as const)(
    "a proof still needs evidence when the new garden %s",
    async (then) => {
      const moved = await movedToAlder();
      const { loop, fixer, alder, first } = moved;
      await changeTerms(loop, fixer, PROOF);
      doneOf(await loop.post(moved.reviewer, fixer, "approve", 1));
      for (const _ of [1, 2]) await loop.look();
      const owes = () =>
        loop.g.owed(fixer).filter((one) => one.includes("build-and-land"));
      expect(owes()).toHaveLength(1);
      moved.movesTo(alder);
      if (then === "has it reviewed")
        await showTerms(loop, fixer, first, PROOF);
      else doneOf(await pressed(loop, "pr.draft", ONE));
      await moved.takesIn(alder);
      expect(owes()).toHaveLength(then === "has it reviewed" ? 0 : 1);
    },
  );

  const interruptions = {
    "assignment reply lost": {
      tool: "review.assign",
      before: false,
      reason: "unreachable",
    },
    "assignment refused after delivery": {
      tool: "review.assign",
      before: false,
      reason: "invalid",
    },
    "recording refused": {
      tool: "pr.ourReview",
      before: true,
      reason: "invalid",
    },
    "recording reply lost": {
      tool: "pr.ourReview",
      before: false,
      reason: "unreachable",
    },
  } as const;

  type Interruption = keyof typeof interruptions;

  const interruptedLook = async (
    loop: ReturnType<typeof loopGarden>,
    loss: Interruption,
  ) => {
    let interrupted = false;
    const { tool, before, reason } = interruptions[loss];
    const connection = (tend: Tend): Tend => ({
      ...tend,
      call: async (name, input) => {
        if (
          interrupted ||
          name !== tool ||
          (name === "pr.ourReview" &&
            (!isRecord(input) || input.kind !== "asked"))
        )
          return tend.call(name, input);
        interrupted = true;
        if (!before) doneOf(await tend.call(name, input));
        return refused(reason, "No answer from the toolkit");
      },
    });
    const listens = BY_ITS_CLOCK.listens.map((listener) => ({
      ...listener,
      then: (tend: Tend, seen: Parameters<typeof listener.then>[1]) =>
        listener.then(connection(tend), seen),
    }));
    loop.g.swap({ kind: "toolkit", toolkit: { ...EARLIER, listens } });
    await loop.look();
    loop.g.swap({ kind: "toolkit", toolkit: BY_ITS_CLOCK });
    expect(interrupted).toBe(true);
    loop.g.restart();
  };

  const interruptedRound = async (
    prior: "approve" | "changes",
    loss: Interruption,
  ) => {
    const taken = await takenForReview();
    const { loop, reviewer, fixer, head } = taken;
    doneOf(await loop.post(reviewer, fixer, prior));
    if (prior === "changes") await loop.look();
    const second = "check the upper shelf";
    await changeTerms(loop, fixer, second);
    await showTerms(loop, fixer, head, second);
    await interruptedLook(loop, loss);
    const rounds = (what: string) =>
      mailedTo(loop, reviewer).filter((one) => one.includes(what));
    expect(rounds(second)).toHaveLength(1);
    return { ...taken, rounds, second };
  };

  for (const prior of ["changes", "approve"] as const) {
    for (const loss of Object.keys(interruptions) as Interruption[]) {
      test(`after ${prior}, ${loss}: the verdict stays with the assigned terms`, async () => {
        const { loop, fixer, head, reviewer, rounds, second } =
          await interruptedRound(prior, loss);
        const third = "check the lower shelf";
        await changeTerms(loop, fixer, third);
        await showTerms(loop, fixer, head, third);
        if (loss !== "recording refused") await loop.look();
        doneOf(await loop.post(reviewer, fixer, "approve", 2));
        mutated(loop);
        for (let i = 0; i < 3; i++) await loop.look();
        expect([loop.readies(), merges(loop).length]).toEqual([0, 0]);
        expect(rounds(second)).toHaveLength(1);
        expect(rounds(third)).toHaveLength(1);
        expect(rounds(third)[0]).toContain("Round 3");
        expect((await loop.post(reviewer, fixer, "approve", 2)).kind).toBe(
          "refused",
        );
        expect((await loop.post(reviewer, fixer, "approve")).kind).toBe(
          "refused",
        );
        await loop.look();
        expect(loop.readies()).toBe(0);
        expect(doneOf(await pressed(loop, "pr.gates", ONE))).toMatchObject({
          lands: false,
          holds: [{ who: "ourReviewer" }],
        });
        doneOf(await loop.post(reviewer, fixer, "approve", 3));
        await loop.look();
        expect(loop.readies()).toBe(1);
      });
    }
  }

  test.each([
    "matching",
    "head",
    "round",
    "reviewer",
    "terms",
    "accepted",
  ] as const)(
    "closure after a lost recording reply reconciles only the proven assignment: %s review",
    async (variant) => {
      const loop = loopGarden();
      const { fixer, head, show } = await proofRequested(loop);
      await loop.provesAt(fixer, head);
      show(true);
      await interruptedLook(loop, "recording reply lost");
      const records = doneOf(
        await loop.lead.call("build-and-land.pullRecords", {}),
      ).records;
      expect(records).toMatchObject([{ reviewer: null, round: 1 }]);
      const key = branchKey("o", "r", fixer);
      const read = async () =>
        doneOf(
          await loop.g.tendOf(fixer).call("seam.ask", {
            call: "pr.peek",
            input: { key },
          }),
        ).value;
      const before = await read();
      if (!isRecord(before) || !isRecord(before.review))
        throw new Error("review missing");
      const changes = {
        matching: {},
        head: { head: BASE },
        round: { round: 99 },
        reviewer: { by: "another-reviewer" },
        terms: { terms: "other terms" },
        accepted: { kind: "accepted" },
      };
      const review = { ...before.review, ...changes[variant] };
      doneOf(
        await loop.lead.call("seam.ask", {
          call: "pr.plant",
          input: { key, value: JSON.stringify({ ...before, review }) },
        }),
      );
      await loop.g.leave(loop.head, { kind: "person" });
      expect(
        doneOf(
          await loop.g
            .tendOf(fixer)
            .call("seam.ask", { call: "build-and-land.garden", input: ONE }),
        ).garden,
      ).toBeNull();
      expect(await read()).toMatchObject({
        review: variant === "matching" ? null : review,
      });
    },
  );

  test("an identical retry of the first assignment after restart owes only one review", async () => {
    const loop = loopGarden();
    const { fixer, head, show } = await proofRequested(loop);
    await loop.provesAt(fixer, head);
    show(true);
    await interruptedLook(loop, "assignment reply lost");
    const reviewer = loop.reviewers()[0]!;
    await loop.look();
    expect(mailedTo(loop, reviewer)).toEqual([]);
    doneOf(await loop.post(reviewer, fixer, "approve", 1));
    mutated(loop);
    await loop.look();
    expect(loop.readies()).toBe(1);
  });

  test("an unchanged assignment retries once across a missing recording and an ended Reviewer", async () => {
    const { loop, fixer, reviewer, second } = await interruptedRound(
      "changes",
      "recording refused",
    );
    await loop.g.leave(reviewer, { kind: "person" });
    await loop.look();
    await loop.look();
    expect(loop.reviewers()).toHaveLength(2);
    const next = loop.reviewers()[1]!;
    expect(
      loop.g.record().starts.find((one) => one.tendy === next)?.brief,
    ).toContain(second);
    expect(mailedTo(loop, next)).toEqual([]);
    doneOf(await loop.post(next, fixer, "approve", 2));
    mutated(loop);
    await loop.look();
    expect(loop.readies()).toBe(1);
  });

  test("a replacement Reviewer gets the interrupted round as assigned before considering newer terms", async () => {
    const { loop, fixer, head, reviewer, second } = await interruptedRound(
      "approve",
      "assignment reply lost",
    );
    const third = "inspect each hinge";
    await changeTerms(loop, fixer, third);
    await showTerms(loop, fixer, head, third);
    await loop.g.leave(reviewer, { kind: "person" });
    await loop.look();
    const replacement = loop.reviewers()[1]!;
    const brief = loop.g
      .record()
      .starts.find((one) => one.tendy === replacement)?.brief;
    expect(brief).toContain(second);
    expect(brief).not.toContain(third);
    doneOf(await loop.post(replacement, fixer, "approve", 2));
    await loop.look();
    expect(loop.readies()).toBe(0);
    expect(
      mailedTo(loop, replacement).filter((one) => one.includes(third)),
    ).toHaveLength(1);
    doneOf(await loop.post(replacement, fixer, "approve", 3));
    mutated(loop);
    await loop.look();
    expect(loop.readies()).toBe(1);
  });

  test("a draft press during interrupted review waits for the current answer", async () => {
    const { loop, fixer, reviewer, rounds, second, show } =
      await interruptedRound("changes", "recording reply lost");
    doneOf(await pressed(loop, "pr.draft", ONE));
    doneOf(await loop.post(reviewer, fixer, "approve", 2));
    await loop.look();
    expect(doneOf(await pressed(loop, "pr.gates", ONE))).toMatchObject({
      manual: true,
      lands: false,
    });
    expect(loop.readies()).toBe(0);
    await explains(loop.g, fixer, loop.heads.get(fixer)!);
    await loop.look();
    const card = loop.g
      .record()
      .asks.find((one) => one.key?.startsWith(yesKey(ONE)));
    expect(card).toBeDefined();
    doneOf(await loop.g.answer(card!.id, YES));
    mutated(loop);
    await loop.look();
    show(false);
    await loop.look();
    expect(rounds(second)).toHaveLength(1);
    expect(loop.readies()).toBe(1);
  });

  test("a changed agreement names the missing proof to its Fixer once without starting review", async () => {
    const { loop, fixer, reviewer } = await takenWithFindings();
    const proof = "both shelf heights";
    await changeTerms(loop, fixer, proof);
    await loop.look();
    loop.g.restart();
    await loop.look();
    expect(
      mailedTo(loop, reviewer).filter((one) => one.includes(proof)),
    ).toHaveLength(0);
    expect(
      mailedTo(loop, fixer).filter(
        (one) => one.includes(proof) && one.includes("pr.proved"),
      ),
    ).toHaveLength(1);
  });

  for (const mismatch of ["head", "round"] as const) {
    test(`a request for changes from a different ${mismatch} cannot trigger a follow-up at this commit`, async () => {
      const { loop, fixer, reviewer, head } = await takenWithFindings();
      const key = branchKey("o", "r", fixer);
      const { value } = doneOf(
        await loop.lead.call("seam.ask", { call: "pr.peek", input: { key } }),
      );
      if (!isRecord(value) || !isRecord(value.review))
        throw new Error("No earlier findings");
      const other = mismatch === "head" ? { head: BASE } : { round: 7 };
      doneOf(
        await loop.lead.call("seam.ask", {
          call: "pr.plant",
          input: {
            key,
            value: JSON.stringify({
              ...value,
              review: { ...value.review, ...other },
            }),
          },
        }),
      );
      const proof = "the weight of the lid";
      await changeTerms(loop, fixer, proof);
      await showTerms(loop, fixer, head, proof);
      await loop.look();
      expect(mailedTo(loop, reviewer).some((one) => one.includes(proof))).toBe(
        false,
      );
      expect(loop.readies()).toBe(0);
    });
  }

  test("restoring the original terms before proof leaves the original findings in force", async () => {
    const { loop, fixer, reviewer } = await takenWithFindings();
    const before = mailedTo(loop, reviewer);
    await changeTerms(loop, fixer, "a stricter proof");
    await loop.look();
    await changeTerms(loop, fixer, PROOF);
    await loop.look();
    expect(mailedTo(loop, reviewer)).toEqual(before);
    expect(doneOf(await pressed(loop, "pr.gates", ONE))).toMatchObject({
      holds: [{ who: "tender" }],
    });
  });

  test("a Builder still working on findings must hand in again even after proving changed terms", async () => {
    const loop = loopGarden();
    const builder = await loop.start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, builder);
    await changesAsked(loop, builder, reviewer);
    const what = "the shelf at both heights";
    await changeTerms(loop, builder, what);
    await showTerms(loop, builder, loop.heads.get(builder)!, what);
    loop.shows(builder);
    await loop.look();
    expect(mailedTo(loop, reviewer).some((mail) => mail.includes(what))).toBe(
      false,
    );
    expect(loop.readies()).toBe(0);
  });

  test("a Builder now fixing its ticket gets one new review for changed terms proved without another push", async () => {
    const loop = loopGarden();
    const fixer = await loop.start("shelf", "Build the shelf.");
    const reviewer = await firstRound(loop, fixer);
    const head = await approvedThenPushed(loop, fixer, reviewer);
    doneOf(await loop.post(reviewer, fixer, "changes"));
    const look = async () => {
      loop.shows(fixer, { ci: "SUCCESS" });
      await loop.look();
    };
    await look();
    const what = "the shelf at both heights";
    const reviews = () =>
      mailedTo(loop, reviewer).filter((mail) => mail.includes(what));
    expect((await changeTerms(loop, fixer, what)).reviewedAgain).toBe(true);
    await look();
    expect(reviews()).toHaveLength(0);
    await showTerms(loop, fixer, head, what);
    loop.shows(fixer, { ci: "SUCCESS" });
    await look();
    loop.g.restart();
    await look();
    expect(reviews()).toHaveLength(1);
    expect(loop.reviewers()).toEqual([reviewer]);
    expect(loop.readies()).toBe(0);
    expect(merges(loop)).toHaveLength(0);
    doneOf(await loop.post(reviewer, fixer, "approve", 2));
    shownTo(loop, fixer, { ci: "SUCCESS" }, 3);
    mutated(loop);
    await loop.look();
    expect(loop.readies()).toBe(1);
  });

  test("restoring approved terms removes the obsolete proof request and shows the outstanding checks again", async () => {
    const loop = loopGarden();
    const fixer = await fixerOf(loop);
    const standing = async () => loop.standOf(await loop.flow(), "shelf");
    const checks = await standing();
    expect(checks?.[0]).toBe("checks");
    await changeTerms(loop, fixer, "a different load test");
    loop.shows(fixer);
    await loop.look();
    expect((await standing())?.[1]).toContain("owes its proof");
    await changeTerms(loop, fixer, PROOF);
    loop.shows(fixer);
    await loop.look();
    expect(await standing()).toEqual(checks);
    expect(loop.readies()).toBe(0);
  });

  test("a taken change gets one new review of changed terms once proved at the same head", async () => {
    const { loop, fixer, head, reviewer } = await takenWithFindings();
    const letters = () => mailedTo(loop, reviewer);
    const before = letters().length;
    expect((await changeTerms(loop, fixer, PROOF)).reviewedAgain).toBe(false);
    await loop.look();
    expect(letters()).toHaveLength(before);
    const what = "a heavier load on the shelf";
    expect((await changeTerms(loop, fixer, what)).reviewedAgain).toBe(true);
    await loop.look();
    expect(letters()).toHaveLength(before);
    expect((await showTerms(loop, fixer, head, what)).owes).toEqual([]);
    await loop.look();
    expect(letters()).toHaveLength(before + 1);
    expect(letters().at(-1)).toContain(what);
    expect(letters().at(-1)).toContain("The load test passed");
    loop.g.restart();
    await loop.look();
    expect(letters()).toHaveLength(before + 1);
    expect(loop.reviewers()).toEqual([reviewer]);
    expect(loop.readies()).toBe(0);
    expect(merges(loop)).toHaveLength(0);
    doneOf(await loop.post(reviewer, fixer, "approve", 2));
    mutated(loop);
    await loop.look();
    expect(loop.readies()).toBe(1);
  });

  test("an unanswered review keeps its terms; a later approval at that commit cannot clear replacement terms", async () => {
    const { loop, fixer, head, reviewer } = await takenForReview();
    const what = "a second shelf";
    await changeTerms(loop, fixer, what);
    await showTerms(loop, fixer, head, what);
    const count = () =>
      mailedTo(loop, reviewer).filter((one) => one.includes(what)).length;
    await loop.look();
    expect(count()).toBe(0);
    doneOf(await loop.post(reviewer, fixer, "approve"));
    await loop.look();
    await loop.look();
    expect([count(), loop.readies(), merges(loop).length]).toEqual([1, 0, 0]);
  });

  test("a later push owes the replacement proof at the new head; the two triggers give it only one review", async () => {
    const { loop, fixer, head, reviewer, show } = await takenWithFindings();
    const what = "the shelf under twice the load";
    await changeTerms(loop, fixer, what);
    await showTerms(loop, fixer, head, what);
    const later = loop.g.commitIn(fixer);
    loop.heads.set(fixer, later);
    show(true);
    const count = () =>
      mailedTo(loop, reviewer).filter((one) => one.includes(what)).length;
    await loop.look();
    expect(count()).toBe(0);
    await showTerms(loop, fixer, later, what);
    await loop.look();
    await loop.look();
    expect([
      count(),
      String(loop.g.standsAt(reviewer)),
      loop.readies(),
    ]).toEqual([1, later, 0]);
  });

  test("changed terms on a person-made draft still start review but never ready it", async () => {
    const { loop, fixer, head, reviewer } = await takenWithFindings();
    doneOf(await pressed(loop, "pr.draft", ONE));
    const what = "the load at each end";
    await changeTerms(loop, fixer, what);
    await showTerms(loop, fixer, head, what);
    await loop.look();
    await loop.look();
    expect(
      mailedTo(loop, reviewer).filter((one) => one.includes(what)),
    ).toHaveLength(1);
    expect(loop.readies()).toBe(0);
  });

  test("a same-head review from before the requested proof never counts as accepting it", async () => {
    const loop = loopGarden();
    const { fixer, head, show } = await proofRequested(loop);
    const earlier = await directReview(loop, fixer, LINK);
    doneOf(await loop.post(earlier, fixer, "approve"));
    await loop.provesAt(fixer, head);
    show(true);
    doneOf(
      await loop.lead.call("build-and-land.take", { tendy: fixer, ...ONE }),
    );
    mutated(loop);
    await loop.look();
    expect([
      loop.reviewers(),
      loop.readies(),
      mailedTo(loop, earlier).filter((one) => one.includes("12 pass")).length,
    ]).toEqual([[earlier], 0, 1] as never);
  });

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
    ]).toEqual(["its Builder", "stalled", true, LINK, []] as never);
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
          ["w1", "shelf", "starts", ["its Builder", "plain"], lane, ""],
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
      "draft · round 1",
      ["our Reviewer", "plain"],
      "Alder's garden",
      LINK,
    ];
    const netsNode = (id: string) => [
      id,
      "nets",
      "starts",
      ["its Builder", "plain"],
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

  test("the live columns and totals keep older and newer work even when the graph is full", async () => {
    const loop = gardenOf(
      BY_ITS_CLOCK,
      keeping,
      leadOn("build-and-land.progress"),
    );
    const child = await gardenUnder(loop, "Alder");
    for (let n = 1; n <= 41; n++) await startIn(loop, child, `k${n}`);
    await loop.passes(FLOW_EVERY_MS);
    const read = loop.g.reading(loop.head, "build-and-land.progress", {});
    if (read?.kind !== "read") throw new Error("No live progress");
    const rows = decodeWith(listed, read.value);
    if (rows.kind !== "decoded" || !("items" in rows.value))
      throw new Error("No rows");
    expect(rows.value.items).toHaveLength(41);
    expect(new Set(rows.value.items.map((item) => item.id)).size).toBe(41);
    expect(
      rows.value.items.every((item) =>
        item.tags.some((tag) => tag.word.includes("Alder")),
      ),
    ).toBe(true);
    const answer = doneOf(await loop.lead.call("build-and-land.flow", {}));
    expect(answer.progress).toMatchObject({ "In progress": 41 });
    expect(answer.flow).toMatchObject({ name: leftOutName(1, 1) });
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

  test.each([
    ["MERGED", "MERGED"],
    ["CLOSED", "MERGED"],
    ["MERGED", "CLOSED"],
  ])(
    "past 40 changes under a garden above, one %s leaves first, then one %s after it, before one that stopped, and the name says how many were left out",
    async (first, second) => {
      const loop = loopGarden();
      const { g, flow, shows, look } = loop;
      const alder = await gardenUnder(loop, "Alder");
      const stopped = await startIn(loop, alder, "k1");
      doneOf(
        await g
          .tendOf(stopped)
          .call("build.stop", { why: "Nothing to build." }),
      );
      const later = await startIn(loop, alder, "k2");
      const sooner = await startIn(loop, alder, "k3");
      for (const [builder, state] of [
        [sooner, first],
        [later, second],
      ] as const) {
        await firstRound(loop, builder);
        shows(builder, { state });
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
            read.nodes.some((one) => String(one[1]).split(" #")[0] === key),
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
    },
  );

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

  test("a head whose board shows no tickets gets them proposed by its first start; once dropped, no start proposes it again", async () => {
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
            id: "tickets",
            title: "Tickets: the garden of each, in the column where it stands",
            component: "build-and-land.tickets",
          },
        },
      ],
      ["done"],
      [],
    ] as never);
  });

  describe("in a garden a version before the ticket board was in", () => {
    const TICKETS_OFFERED = [
      { kind: "add", region: "build-and-land.tickets" },
    ] as const;
    const before = async (graph: "open" | "dropped" | "kept" | "removed") => {
      const loop = loopGarden();
      const { g, head, lead } = loop;
      g.swap({
        kind: "role",
        role: role(
          "lead",
          ["seam.ask", "build-and-land.graphOffered"],
          "folder",
          "board.garden",
          ["build-and-land"],
        ),
      });
      doneOf(await lead.call("build-and-land.graphOffered", {}));
      doneOf(
        await lead.propose({
          kind: "add",
          region: {
            id: "flow",
            title:
              "Who builds what: each Builder, its Reviewer and where it stands",
            component: ComponentId.spelled("build-and-land.flow"),
          },
        }),
      );
      const [offered] = g.board(head).proposals;
      if (graph === "dropped") doneOf(g.drop(head, offered!.id));
      if (graph === "kept" || graph === "removed") doneOf(g.lock(head));
      if (graph === "removed") doneOf(await lead.erase("region", "flow"));
      return loop;
    };
    const offers = ({ g, head }: ReturnType<typeof loopGarden>) =>
      g.board(head).proposals.map(({ edit }) => ({
        kind: edit.kind,
        region: edit.kind === "add" ? String(edit.region.component) : "",
      }));

    test.each(["open", "dropped", "removed"] as const)(
      "the graph's offer %s: the next start offers the ticket board, alone and once",
      async (graph) => {
        const loop = await before(graph);
        await loop.start("seed", "Order the seed.");
        const offered = offers(loop);
        const [offer] = loop.g.board(loop.head).proposals;
        doneOf(loop.g.drop(loop.head, offer!.id));
        await loop.start("nets", "Hang the nets.");
        expect([offered, offers(loop)]).toEqual([[...TICKETS_OFFERED], []]);
      },
    );

    test("the graph kept on its board stays, and nothing is offered", async () => {
      const loop = await before("kept");
      await loop.start("seed", "Order the seed.");
      expect([
        offers(loop),
        loop.g
          .board(loop.head)
          .template.regions.some((region) => region.id === "flow"),
      ]).toEqual([[], true]);
    });
  });

  test("a head whose board already shows the flow gets no proposal from its starts", async () => {
    const { g, head, start } = loopGarden();
    await start("seed", "Order the seed.");
    expect(g.board(head).proposals).toEqual([]);
  });
});

test("Build and land looks at every change each two minutes, and each five seconds only at whether a Tendy left something new", () => {
  expect(buildAndLand.listens.map((one) => [one.id, one.every])).toEqual([
    ["look", 120_000],
    ["news", 5_000],
  ] as never);
});

describe("Build and land looks at once at what its own Tendies just did", () => {
  type Kept = {
    readonly number: number;
    head: string;
    shown: Shown;
    open: boolean;
    readiedAt: number | null;
    readonly merged: { readonly at: number; readonly ci: Shown["ci"] }[];
  };

  const living = (kit: typeof buildAndLand, lead = LEAD) => {
    let looking = 0;
    let most = 0;
    const view = keeping.tools["view"]!;
    const pulls = {
      ...keeping,
      tools: {
        ...keeping.tools,
        view: {
          ...view,
          call: async (...asked: Parameters<typeof view.call>) => {
            looking += 1;
            most = Math.max(most, looking);
            try {
              return await view.call(...asked);
            } finally {
              looking -= 1;
            }
          },
        },
      },
    } as typeof keeping;
    const loop = gardenOf(kit, pulls, lead);
    const { g } = loop;
    const kept = new Map<string, Kept>();
    const now = () => g.clock.now();
    let down: Answered | null = null;
    let held: ReturnType<typeof Promise.withResolvers<void>> | null = null;
    let slow = 0;
    const byNumber = (number: number): readonly [string, Kept] =>
      [...kept].find(([, one]) => one.number === number)!;
    const send = g.world.http.send;
    Object.assign(g.world.http, {
      send: async (...asked: Parameters<typeof send>) => {
        const [{ url, body }] = asked;
        if (
          url !== GRAPHQL ||
          new TextDecoder().decode(body).includes("headRefName: $head")
        )
          return send(...asked);
        await held?.promise;
        if (slow > 0)
          await new Promise<void>((go) => g.clock.setTimeout(go, slow));
        return send(...asked);
      },
    });
    g.world.http.respondAlways((request) => {
      if (down !== null) return down;
      const body = new TextDecoder().decode(request.body);
      const merging = /\/pulls\/(\d+)\/merge$/.exec(request.url);
      if (merging !== null) {
        const [, one] = byNumber(Number(merging[1]));
        one.merged.push({ at: now(), ci: one.shown.ci });
        one.shown = { ...one.shown, state: "MERGED" };
        return ok({ merged: true, sha: one.head });
      }
      if (request.url === PULLS) {
        const one = kept.get(JSON.parse(body).head)!;
        one.open = true;
        return ok({
          number: one.number,
          html_url: `https://github.com/o/r/pull/${one.number}`,
          head: { sha: one.head },
        });
      }
      if (request.url !== GRAPHQL) return null;
      const { variables } = JSON.parse(body);
      if (body.includes("markPullRequestReadyForReview")) {
        const [, one] = byNumber(
          Number(/PR(\d+)/.exec(JSON.stringify(variables))![1]),
        );
        one.shown = { ...one.shown, isDraft: false };
        one.readiedAt = now();
        return ok({ data: { done: { pullRequest: { isDraft: false } } } });
      }
      if (body.includes("headRefName: $head")) {
        const one = kept.get(variables.head)!;
        const nodes = one.open
          ? [
              {
                number: one.number,
                url: `https://github.com/o/r/pull/${one.number}`,
                isCrossRepository: false,
              },
            ]
          : [];
        return ok({
          data: {
            repository: {
              defaultBranchRef: { name: "main" },
              branch: { target: { oid: one.head } },
              head: { name: variables.head },
              base: { name: "main" },
              pullRequests: { nodes },
            },
          },
        });
      }
      if (typeof variables?.number !== "number") return null;
      const [branch, one] = byNumber(variables.number);
      return loop.shownAt(one.number, one.head, branch, one.shown);
    });
    const starts = async (key: string): Promise<TendyId> => {
      const builder = await loop.start(key, `Build the ${key}.`);
      kept.set(builder, {
        number: kept.size + 1,
        head: "",
        shown: { isDraft: true, ci: "SUCCESS", approved: true },
        open: false,
        readiedAt: null,
        merged: [],
      });
      return builder;
    };
    const again = (builder: TendyId): Promise<Answer> =>
      g.tendOf(builder).call("build.handIn", {
        branch: builder,
        head: loop.heads.get(builder)!,
        why: "Silent.",
        summary: "Build it",
      });
    const handsIn = async (builder: TendyId): Promise<void> => {
      const at = g.commitIn(builder);
      loop.heads.set(builder, at);
      kept.get(builder)!.head = at;
      await loop.provesAt(builder, at);
      doneOf(await again(builder));
    };
    const told = (tendy: TendyId): number =>
      g.record().mails.filter((one) => one.to === tendy).length;
    const passes = async (ms: number): Promise<void> => {
      for (let left = ms; left > 0; left -= NEWS_MS) {
        await g.advance(Math.min(NEWS_MS, left));
        await g.acted();
      }
    };
    return {
      ...loop,
      kept,
      now,
      starts,
      again,
      handsIn,
      told,
      passes,
      soon: () => passes(NEWS_MS),
      sent: () => g.world.http.sent().length,
      readSince: (before: number): readonly number[] =>
        g.world.http
          .sent()
          .slice(before)
          .filter((one) => one.url === GRAPHQL)
          .map((one) => JSON.parse(new TextDecoder().decode(one.body)))
          .flatMap(({ variables }) => variables.number ?? []),
      most: () => most,
      holds: () => {
        held = Promise.withResolvers();
      },
      takes: (ms: number) => {
        slow = ms;
      },
      goesOn: () => {
        held?.resolve();
        held = null;
      },
      fails: (answer: Answered | null) => {
        down = answer;
      },
    };
  };

  const SECOND = 1_000;

  const approvedAfterChanges = async (
    loop: ReturnType<typeof living>,
    step: () => Promise<unknown>,
  ): Promise<{ readonly built: TendyId; readonly reviewer: TendyId }> => {
    const built = await loop.starts("shelf");
    await loop.handsIn(built);
    await step();
    const reviewer = loop.reviewers()[0]!;
    doneOf(await loop.post(reviewer, built, "changes"));
    await step();
    await loop.handsIn(built);
    await step();
    doneOf(await loop.post(reviewer, built, "approve"));
    await step();
    return { built, reviewer };
  };

  test("a hand-in, findings and the next hand-in each go on in seconds; the approval waits for the clock, and nothing is done twice", async () => {
    const loop = living(buildAndLand);
    const built = await loop.starts("shelf");
    await loop.handsIn(built);
    await loop.soon();
    const [reviewer] = loop.reviewers();
    expect(loop.reviewers()).toHaveLength(1);
    const before = [loop.told(built), loop.told(reviewer!)];
    doneOf(await loop.post(reviewer!, built, "changes"));
    await loop.soon();
    expect(loop.told(built)).toBe(before[0]! + 1);
    await loop.handsIn(built);
    await loop.soon();
    expect(loop.told(reviewer!)).toBe(before[1]! + 1);
    doneOf(await loop.post(reviewer!, built, "approve"));
    await loop.soon();
    const change = loop.kept.get(built)!;
    expect([loop.entry(built)?.role, change.shown.isDraft]).toEqual([
      "builder",
      true,
    ] as never);
    await loop.passes(4 * LOOK_MS);
    expect([
      loop.reviewers().length,
      loop.told(built),
      loop.told(reviewer!),
      loop.readies(),
      change.merged.length,
      loop.toHead(),
    ]).toEqual([1, before[0]! + 1, before[1]! + 1, 1, 1, [landedLetter(LINK)]]);
  });

  test.each(["never", "always"])(
    "unattended from ticket to board and merge with the personal approval rule set to %s",
    async (rule) => {
      const loop = living(buildAndLand, leadOn("build-and-land.progress"));
      loop.g.choose("pr.nothingWithoutYou", rule);
      const built = await loop.starts("shelf");
      const read = () => {
        const result = loop.g.reading(loop.head, "build-and-land.progress", {});
        if (result?.kind !== "read")
          throw new Error("Progress board was not read");
        const rows = decodeWith(listed, result.value);
        if (rows.kind !== "decoded") throw new Error(rows.why);
        return rows.value;
      };
      await loop.passes(FLOW_EVERY_MS);
      expect(read()).toMatchObject({
        items: [
          { group: "In progress", title: expect.stringContaining("shelf") },
        ],
      });
      await loop.handsIn(built);
      await loop.soon();
      await explains(loop.g, built, loop.heads.get(built)!);
      const reviewer = loop.reviewers()[0]!;
      doneOf(await loop.post(reviewer, built, "approve"));
      const change = loop.kept.get(built)!;
      change.shown = { ...change.shown, approved: false };
      await loop.passes(4 * LOOK_MS);
      const blocked = rule === "always";
      expect([loop.readies(), change.merged.length]).toEqual([
        blocked ? 0 : 1,
        0,
      ]);
      expect(read()).toMatchObject({
        items: [
          {
            address: LINK,
            group: blocked ? "Needs you" : "In progress",
            opens: blocked ? loop.head : null,
          },
        ],
      });
      const snapshot = doneOf(await loop.lead.call("build-and-land.flow", {}));
      expect(snapshot.progress).toMatchObject({
        "Needs you": blocked ? 1 : 0,
        Merged: 0,
      });
      change.shown = { ...change.shown, approved: true };
      await loop.passes(4 * LOOK_MS);
      expect(change.merged.length).toBe(blocked ? 0 : 1);
      expect(read()).toMatchObject({
        items: [{ address: LINK, group: blocked ? "Needs you" : "Merged" }],
      });
      expect(
        loop.g.record().asks.filter((ask) => ask.key?.startsWith(yesKey(ONE))),
      ).toHaveLength(blocked ? 1 : 0);
      if (blocked) {
        loop.g.choose("pr.nothingWithoutYou", "never");
        await loop.passes(4 * LOOK_MS);
        expect([loop.readies(), change.merged.length]).toEqual([1, 1]);
        expect(read()).toMatchObject({
          items: [{ address: LINK, group: "Merged" }],
        });
      }
    },
  );

  type Course = {
    readonly phase: number;
    readonly draft: boolean;
    readonly approves: number;
    readonly ci: (after: number) => Shown["ci"];
  };

  const landed = async (
    kit: typeof buildAndLand,
    { phase, draft, approves, ci }: Course,
  ) => {
    const loop = living(kit);
    const began = loop.now();
    const built = await loop.starts("shelf");
    const change = loop.kept.get(built)!;
    change.shown = { ...change.shown, isDraft: draft };
    await loop.passes(LOOK_MS + phase * SECOND);
    await loop.handsIn(built);
    const handed = loop.now();
    let started: number | null = null;
    let approved = false;
    for (let after = 0; after < 720; after += 5) {
      change.shown = { ...change.shown, ci: ci(after) };
      await loop.soon();
      const [reviewer] = loop.reviewers();
      if (reviewer !== undefined) started ??= loop.now();
      if (
        !approved &&
        started !== null &&
        loop.now() - started >= approves * SECOND
      ) {
        doneOf(await loop.post(reviewer!, built, "approve"));
        approved = true;
      }
    }
    const looksSince = (at: number): number =>
      Math.floor((at - began) / LOOK_MS) -
      Math.floor((handed - began) / LOOK_MS);
    return {
      merged: change.merged.map((one) => (one.at - handed) / SECOND),
      looks: change.merged.map((one) => looksSince(one.at)),
      readied: change.readiedAt === null ? null : looksSince(change.readiedAt),
    };
  };

  test.each([5, 60, 90, 105, 115])(
    "handed in %i s after the clock looked and approved at once, a change out of draft never merges on an early green check, as on the clock alone",
    async (phase) => {
      const course: Course = {
        phase,
        draft: false,
        approves: 0,
        ci: (after) => (after < 60 ? "SUCCESS" : "PENDING"),
      };
      expect((await landed(BY_ITS_CLOCK, course)).merged).toEqual([]);
      expect((await landed(buildAndLand, course)).merged).toEqual([]);
    },
  );

  test.each([
    [5, 0],
    [60, 0],
    [60, 100],
    [105, 0],
    [105, 130],
    [115, 5],
  ])(
    "handed in %i s after the clock looked and approved %i s after the review began, a change merges at the clock's second look since, or later, and never later than on the clock alone",
    async (phase, approves) => {
      for (const draft of [false, true]) {
        const course: Course = { phase, draft, approves, ci: () => "SUCCESS" };
        const now = await landed(buildAndLand, course);
        const clock = await landed(BY_ITS_CLOCK, course);
        expect([now.merged.length, clock.merged.length]).toEqual([1, 1]);
        expect(now.looks[0]!).toBeGreaterThanOrEqual(draft ? 3 : 2);
        expect(now.merged[0]!).toBeLessThanOrEqual(clock.merged[0]!);
        if (draft) expect(now.readied!).toBeGreaterThanOrEqual(2);
      }
    },
  );

  test("a head GitHub shows seconds late is looked at once more, and one it never shows is left to the clock", async () => {
    const loop = living(buildAndLand);
    const built = await loop.starts("shelf");
    await loop.handsIn(built);
    await loop.soon();
    const [reviewer] = loop.reviewers();
    doneOf(await loop.post(reviewer!, built, "changes"));
    await loop.soon();
    const change = loop.kept.get(built)!;
    const old = change.head;
    await loop.handsIn(built);
    const late = change.head;
    const told = loop.told(reviewer!);
    change.head = old;
    await loop.soon();
    change.head = late;
    await loop.soon();
    expect(loop.told(reviewer!)).toBe(told + 1);
    doneOf(await loop.post(reviewer!, built, "changes"));
    await loop.soon();
    await loop.handsIn(built);
    change.head = old;
    const before = loop.sent();
    await loop.passes(8 * NEWS_MS);
    expect(loop.readSince(before)).toEqual([1, 1]);
  });

  test("a change that needs the person's yes is asked about by the clock alone, once, and leaves draft only after it", async () => {
    const loop = living(buildAndLand);
    const built = await loop.starts("shelf");
    await loop.handsIn(built);
    doneOf(
      await loop.g.tendOf(built).call("seam.ask", {
        call: "pr.agree",
        input: {
          proof: [{ kind: "shown", what: PROOF }],
          needsYou: [
            {
              why: "choice",
              what: "the lid",
              look: "the demo",
              files: ["docs/**"],
            },
          ],
          safe: [],
        },
      }),
    );
    await loop.soon();
    await loop.post(loop.reviewers()[0]!, built, "approve");
    const cards = () =>
      loop.g.record().asks.filter((one) => one.key?.startsWith(yesKey(ONE)));
    await loop.passes(LOOK_MS - 2 * NEWS_MS);
    expect([cards().length, loop.readies()]).toEqual([0, 0]);
    const letters = () =>
      mailedTo(loop, built).filter((one) => one.includes("explain alone"));
    expect(letters()).toEqual([]);
    doneOf(
      await loop.lead.call("seam.ask", {
        call: "pr.plant",
        input: {
          key: "explain:last-letter",
          value: JSON.stringify(loop.g.clock.now() + LOOK_MS),
        },
      }),
    );
    await loop.passes(4 * LOOK_MS);
    expect([cards().length, letters().length, loop.readies()]).toEqual([
      0, 1, 0,
    ]);
    await explains(loop.g, built, loop.heads.get(built)!);
    await loop.passes(3 * LOOK_MS);
    expect([cards().map((one) => one.from), loop.readies()]).toEqual([
      [loop.head],
      0,
    ]);
    doneOf(await loop.g.answer(cards()[0]!.id, YES));
    await loop.passes(LOOK_MS);
    expect([cards().length, loop.readies()]).toEqual([1, 1]);
  });

  test("a hand-in the clock finds first is not read again for having just come", async () => {
    const loop = living(buildAndLand);
    const built = await loop.starts("shelf");
    await loop.passes(LOOK_MS - NEWS_MS);
    await loop.handsIn(built);
    const before = loop.sent();
    await loop.soon();
    const once = loop.sent();
    await loop.passes(4 * NEWS_MS);
    expect([once > before, loop.sent()]).toEqual([true, once]);
    expect(loop.reviewers()).toHaveLength(1);
  });

  test("a look at once reads the one change its Tendy moved, once, and no other", async () => {
    const loop = living(buildAndLand);
    const [shelf, desk] = [
      await loop.starts("shelf"),
      await loop.starts("desk"),
    ];
    const spends = async (what: () => Promise<unknown>) => {
      await what();
      const before = loop.sent();
      await loop.soon();
      return loop.readSince(before);
    };
    expect(await spends(() => loop.handsIn(shelf))).toEqual([1]);
    expect(await spends(() => loop.handsIn(desk))).toEqual([2]);
    const [reviewer] = loop.reviewers();
    expect(await spends(() => loop.post(reviewer!, shelf, "changes"))).toEqual([
      1,
    ]);
    expect(await spends(() => loop.handsIn(shelf))).toEqual([1]);
    expect(await spends(async () => {})).toEqual([]);
  });

  test("a hand-in repeated costs GitHub nothing, and an idle garden no more than on the clock alone", async () => {
    const idle = async (kit: typeof buildAndLand) => {
      const loop = living(kit);
      const built = await loop.starts("shelf");
      await loop.handsIn(built);
      await loop.passes(LOOK_MS);
      const before = loop.sent();
      for (let more = 0; more < 5; more += 1) {
        doneOf(await loop.again(built));
        await loop.soon();
      }
      expect(loop.sent()).toBe(before);
      await loop.passes(5 * LOOK_MS);
      return loop.sent() - before;
    };
    expect(await idle(buildAndLand)).toBeLessThanOrEqual(
      await idle(BY_ITS_CLOCK),
    );
  });

  test("twenty hand-ins at once are looked at one after another, each once", async () => {
    const loop = living(buildAndLand);
    const builders: TendyId[] = [];
    for (let n = 0; n < 20; n += 1) builders.push(await loop.starts(`t${n}`));
    for (const one of builders) await loop.handsIn(one);
    const before = loop.sent();
    await loop.soon();
    const looked = loop.sent() - before;
    expect([loop.reviewers().length, loop.most()]).toEqual([20, 1]);
    const alone = living(buildAndLand);
    await alone.handsIn(await alone.starts("t0"));
    const first = alone.sent();
    await alone.soon();
    expect(looked).toBeLessThanOrEqual(20 * (alone.sent() - first));
  });

  const slowDown: Answered = {
    kind: "response",
    status: 403,
    headers: [["retry-after", "30"]],
    body: new TextEncoder().encode('{"message":"secondary rate limit"}'),
  };

  test.each([
    ["cannot be reached", { kind: "unreachable", why: "no route" }],
    ["asks Tend to slow down", slowDown],
  ] as readonly (readonly [string, Answered])[])(
    "while GitHub %s a look at once does nothing and tells nobody, and the clock goes on once it answers",
    async (_, answer) => {
      const loop = living(buildAndLand);
      const built = await loop.starts("shelf");
      await loop.handsIn(built);
      loop.fails(answer);
      await loop.soon();
      expect([loop.reviewers(), loop.toHead()]).toEqual([[], []]);
      loop.fails(null);
      await loop.passes(LOOK_MS);
      expect([loop.reviewers().length, loop.toHead()]).toEqual([1, []]);
    },
  );

  test.each([
    ["the first hand-in", 0],
    ["the findings", 1],
    ["the next hand-in", 2],
    ["the approval", 3],
  ])(
    "a look at once at %s, cut short at any save, leaves the clock to finish it, and nothing is done twice",
    async (_, at) => {
      for (let saves = 0; saves < 6; saves += 1) {
        const loop = living(buildAndLand);
        await loop.passes(LOOK_MS / 2);
        let step = 0;
        const { built, reviewer } = await approvedAfterChanges(
          loop,
          async () => {
            if (step === at)
              loop.g.breakOnce({ keep: "build-and-land" }, saves);
            await loop.soon();
            if (step >= at) await loop.passes(LOOK_MS);
            step += 1;
          },
        );
        await loop.passes(3 * LOOK_MS);
        const { merged, readiedAt } = loop.kept.get(built)!;
        expect([
          saves,
          loop.reviewers(),
          loop
            .byHead()
            .filter(
              (one) => one.to === built && one.body.includes(FINDING.body),
            ).length,
          loop.readies(),
          merged.length,
          loop.toHead(),
          merged[0]!.at - readiedAt! >= LOOK_MS,
        ]).toEqual([
          saves,
          [reviewer],
          1,
          1,
          1,
          [landedLetter(LINK)],
          true,
        ] as never);
      }
    },
  );

  test("with Listeners off nothing is looked at, and the clock finds it once they are on", async () => {
    const loop = living(buildAndLand);
    const built = await loop.starts("shelf");
    loop.g.setListeners(loop.lead.caller.garden, "off");
    await loop.handsIn(built);
    await loop.passes(2 * LOOK_MS);
    expect(loop.reviewers()).toEqual([]);
    loop.g.setListeners(loop.lead.caller.garden, "on");
    await loop.passes(LOOK_MS);
    expect(loop.reviewers()).toHaveLength(1);
  });

  test.each(["news", "clock"])(
    "what Tendies do during a %s look waits for it, is looked at once after it, and the two never run together",
    async (during) => {
      const loop = living(buildAndLand);
      const [shelf, desk, lamp] = [
        await loop.starts("shelf"),
        await loop.starts("desk"),
        await loop.starts("lamp"),
      ];
      await loop.handsIn(shelf);
      if (during === "clock") {
        await loop.soon();
        await loop.g.advance(LOOK_MS - 2 * NEWS_MS);
      }
      loop.holds();
      await loop.g.advance(NEWS_MS);
      await loop.handsIn(desk);
      await loop.handsIn(lamp);
      await loop.g.advance(NEWS_MS);
      expect(loop.reviewers()).toHaveLength(during === "clock" ? 1 : 0);
      const before = loop.sent();
      loop.goesOn();
      await loop.g.acted();
      await loop.soon();
      expect([loop.reviewers().length, loop.most()]).toEqual([3, 1]);
      expect(loop.readSince(before).filter((number) => number !== 1)).toEqual([
        2, 3,
      ]);
      const after = loop.sent();
      await loop.g.advance(4 * NEWS_MS);
      expect(loop.sent()).toBe(after);
    },
  );

  test("its clock coming due during a look at once waits for it, and still looks at every change", async () => {
    const loop = living(buildAndLand);
    const [shelf, desk] = [
      await loop.starts("shelf"),
      await loop.starts("desk"),
    ];
    await loop.handsIn(desk);
    await loop.passes(LOOK_MS - 2 * NEWS_MS);
    await loop.handsIn(shelf);
    loop.takes(4 * SECOND);
    await loop.g.advance(NEWS_MS);
    const before = loop.sent();
    await loop.g.advance(NEWS_MS);
    await drive(loop.g, loop.g.acted(), 500, LOOK_MS);
    expect([
      loop.most(),
      loop.readSince(before).includes(2),
      loop.reviewers().length,
    ]).toEqual([1, true, 2]);
  });

  test("while GitHub is slow, what a look at once has no time left for is looked at by the next one, before the clock's", async () => {
    const loop = living(buildAndLand);
    const builders = [
      await loop.starts("shelf"),
      await loop.starts("desk"),
      await loop.starts("lamp"),
    ];
    for (const one of builders) await loop.handsIn(one);
    loop.takes(10 * SECOND);
    const began = loop.now();
    while (loop.reviewers().length < 3 && loop.now() - began < LOOK_MS) {
      await loop.g.advance(NEWS_MS);
      await drive(loop.g, loop.g.acted(), 500, LOOK_MS);
    }
    expect([loop.reviewers().length, loop.most()]).toEqual([3, 1]);
    expect(loop.now() - began).toBeLessThan(LOOK_MS);
  });

  test("a change GitHub keeps failing on is tried once for each thing its Tendies do, then only on the clock", async () => {
    const loop = living(buildAndLand);
    const built = await loop.starts("shelf");
    await loop.handsIn(built);
    loop.fails({ kind: "unreachable", why: "no route" });
    await loop.soon();
    const once = loop.sent();
    await loop.passes(LOOK_MS - 2 * NEWS_MS);
    expect(loop.sent()).toBe(once);
    await loop.passes(NEWS_MS);
    expect(loop.sent()).toBeGreaterThan(once);
  });

  test("a hand-in whose address build did not keep is found by GitHub's search, as before", async () => {
    const loop = living(buildAndLand);
    const built = await loop.starts("shelf");
    loop.g.world.http.respondAlways((request) =>
      request.url === PULLS
        ? ok({
            number: 1,
            html_url: "https://github.com/O/r/pull/1",
            head: { sha: loop.heads.get(built)! },
          })
        : null,
    );
    await loop.handsIn(built);
    loop.numbers.set(built, 1);
    loop.found(built);
    await loop.soon();
    expect(loop.reviewers()).toHaveLength(1);
  });

  const roundsTo = (
    loop: ReturnType<typeof living>,
    reviewer: TendyId,
  ): readonly string[] =>
    loop.g
      .record()
      .mails.filter(
        (one) => one.to === reviewer && one.body.startsWith("Round "),
      )
      .map((one) => one.body);

  const sentBack = async () => {
    const loop = living(buildAndLand);
    const built = await loop.starts("shelf");
    await loop.handsIn(built);
    await loop.soon();
    const reviewer = loop.reviewers()[0]!;
    doneOf(await loop.post(reviewer, built, "changes"));
    await loop.soon();
    return { loop, built, reviewer, change: loop.kept.get(built)! };
  };

  test("a look Tend cuts while the Reviewer's checkout moves gives it the round at the next look, once, and the change lands on that review", async () => {
    const { loop, built, reviewer, change } = await sentBack();
    const { g } = loop;
    g.swap({
      kind: "toolkit",
      toolkit: CUT_WHILE_MOVING,
    });
    await loop.handsIn(built);
    await g.advance(NEWS_MS);
    await drive(g, g.acted(), 5 * SECOND, 90 * SECOND);
    expect(roundsTo(loop, reviewer)).toEqual([]);
    g.swap({ kind: "toolkit", toolkit: review });
    await loop.passes(LOOK_MS);
    expect(roundsTo(loop, reviewer)).toHaveLength(1);
    expect(g.standsAt(reviewer)).toBe(loop.heads.get(built)! as CommitId);
    await loop.passes(3 * LOOK_MS);
    expect([
      roundsTo(loop, reviewer).length,
      loop.reviewers(),
      loop.readies(),
      change.merged.length,
    ]).toEqual([1, [reviewer], 0, 0]);
    doneOf(await loop.post(reviewer, built, "approve"));
    await loop.passes(4 * LOOK_MS);
    expect(change.merged).toHaveLength(1);
  });

  test("a letter that hangs holds back no other change of its garden", async () => {
    const landsIn = async (kit: typeof review): Promise<number> => {
      const { loop, built } = await sentBack();
      const { g } = loop;
      const other = await loop.starts("desk");
      g.swap({ kind: "toolkit", toolkit: kit });
      const began = loop.now();
      const passes = async (): Promise<void> => {
        await g.advance(NEWS_MS);
        await drive(g, g.acted(), NEWS_MS, 90 * SECOND, async () => {
          for (let turn = 0; turn < 10; turn += 1) await flush();
        });
      };
      await loop.handsIn(built);
      await passes();
      await loop.handsIn(other);
      let approved = false;
      while (loop.kept.get(other)!.merged.length === 0) {
        if (loop.now() - began > 30 * 60 * SECOND) return Infinity;
        await passes();
        const reviewer = loop.reviewers()[1];
        if (approved || reviewer === undefined) continue;
        doneOf(await loop.post(reviewer, other, "approve"));
        approved = true;
      }
      return loop.now() - began;
    };
    expect(await landsIn(LETTERS_HANG)).toBe(await landsIn(review));
  });

  const stuck = async () => {
    const at = await sentBack();
    const { g } = at.loop;
    g.swap({ kind: "toolkit", toolkit: LEFT_UNTOLD });
    await at.loop.handsIn(at.built);
    await at.loop.soon();
    expect(roundsTo(at.loop, at.reviewer)).toEqual([]);
    expect(
      JSON.stringify(at.loop.standOf(await at.loop.flow(), "shelf")),
    ).toContain("our Reviewer");
    g.swap({ kind: "toolkit", toolkit: startedAgain() });
    g.restart();
    return at;
  };

  test("a round an earlier version left with its Reviewer untold is given at the first look after the update, once and as the same round, and lands only once reviewed", async () => {
    const { loop, built, reviewer, change } = await stuck();
    const round = await loop.reviewedRound(built);
    await loop.passes(LOOK_MS);
    expect(roundsTo(loop, reviewer)).toHaveLength(1);
    expect(roundsTo(loop, reviewer)[0]).toContain(
      `Round 2: review ${LINK} at its head ${loop.heads.get(built)!}`,
    );
    await loop.passes(4 * LOOK_MS);
    expect([
      roundsTo(loop, reviewer).length,
      loop.reviewers(),
      await loop.reviewedRound(built),
      loop.readies(),
      change.merged.length,
      loop.toHead(),
    ]).toEqual([1, [reviewer], round, 0, 0, []]);
    doneOf(await loop.post(reviewer, built, "approve"));
    await loop.passes(4 * LOOK_MS);
    expect(change.merged).toHaveLength(1);
  });

  test("a round given after an update, once approved, still waits in draft for the person where nothing goes without them", async () => {
    const { loop, built, reviewer, change } = await stuck();
    loop.g.choose("pr.nothingWithoutYou", "always");
    await loop.passes(LOOK_MS);
    doneOf(await loop.post(reviewer, built, "approve"));
    await loop.passes(4 * LOOK_MS);
    expect([
      roundsTo(loop, reviewer).length,
      loop.readies(),
      change.merged.length,
    ]).toEqual([1, 0, 0]);
  });

  type Stuck = Awaited<ReturnType<typeof stuck>>;

  test.each<readonly [string, (at: Stuck) => Promise<void> | void]>([
    [
      "merged",
      ({ change }) => {
        change.shown = { ...change.shown, state: "MERGED" };
      },
    ],
    [
      "closed",
      ({ change }) => {
        change.shown = { ...change.shown, state: "CLOSED" };
      },
    ],
    [
      "pushed past without a hand-in",
      ({ loop, built, change }) => {
        change.head = loop.g.commitIn(built);
      },
    ],
    [
      "left by whoever tended it",
      async ({ loop, built }) => {
        doneOf(
          await loop.g.tendOf(built).call("seam.ask", {
            call: "pr.leave",
            input: { owner: "o", repo: "r", number: 1, why: "Not now." },
          }),
        );
      },
    ],
    [
      "without the Tendy that built it",
      ({ loop, built }) => loop.g.leave(built, { kind: "person" }),
    ],
    [
      "without its Reviewer",
      ({ loop, reviewer }) => loop.g.leave(reviewer, { kind: "person" }),
    ],
  ])(
    "an undelivered round of a change that is %s is not started again after an update",
    async (_how, turns) => {
      const at = await stuck();
      await turns(at);
      await at.loop.passes(4 * LOOK_MS);
      expect([roundsTo(at.loop, at.reviewer), at.loop.reviewers()]).toEqual([
        [],
        [at.reviewer],
      ]);
    },
  );

  test("a personal draft preserves an interrupted review without readying the change", async () => {
    const { loop, reviewer } = await stuck();
    mutated(loop);
    doneOf(await pressed(loop, "pr.draft", ONE));
    await loop.passes(4 * LOOK_MS);
    expect(roundsTo(loop, reviewer)).toHaveLength(1);
    expect(loop.reviewers()).toEqual([reviewer]);
    expect(loop.readies()).toBe(0);
  });

  test("an undelivered round whose Builder handed in again gives way: its Reviewer is told of the new head alone", async () => {
    const { loop, built, reviewer } = await stuck();
    await loop.handsIn(built);
    await loop.passes(4 * LOOK_MS);
    expect(roundsTo(loop, reviewer)).toHaveLength(1);
    expect(roundsTo(loop, reviewer)[0]).toContain(loop.heads.get(built)!);
  });
});
