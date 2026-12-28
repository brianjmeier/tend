import { defineRole, isRecord, type Answer, type Json, type Tend } from "tend";
import { garden, type FakeWorld, type Garden } from "tend/testing";

import github from "./index";
import {
  LIST_QUERY,
  type Author,
  type PrFacts,
  type Review,
  type Thread,
} from "./facts";
import type { Item } from "./looks";

export const GRAPHQL = "https://api.github.com/graphql";

export const TEND = "tend-agent";

export type Http = FakeWorld["http"];

export type Answered = Parameters<Http["respond"]>[2];

export const picks = (id: string) =>
  defineRole({
    id,
    tools: ["github.pulls"],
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

const bytes = (body: string): Uint8Array => new TextEncoder().encode(body);

export type Processes = FakeWorld["processes"];

export const ends = (
  code: number,
  stdout: string,
): Parameters<Processes["script"]>[1] => ({
  kind: "ends",
  output: {
    exit: { kind: "code", code },
    stdout: bytes(stdout),
    stderr: new Uint8Array(),
  },
});

export const signedIn = (processes: Processes, token: string): void =>
  processes.scriptArgs("gh", ["auth", "token"], ends(0, `${token}\n`));

export const planted = (token: string | null): Garden => {
  const g = garden({
    toolkits: [github],
    roles: [picks("lander"), picks("reviewer")],
  });
  if (token !== null) signedIn(g.world.processes, token);
  return g;
};

export const ok = (body: Json): Answered => ({
  kind: "response",
  status: 200,
  headers: [],
  body: bytes(JSON.stringify(body)),
});

export const submittedReview = (
  state: "APPROVED" | "COMMENTED" | "CHANGES_REQUESTED",
  id: number,
  html_url = "",
): Answered =>
  ok({ id, state, html_url, submitted_at: "2026-01-05T09:00:00Z" });

export const status = (
  code: number,
  headers: readonly (readonly [string, string])[],
  body: string,
): Answered => ({ kind: "response", status: code, headers, body: bytes(body) });

export const answer = (http: Http, answered: Answered): void =>
  http.respond("POST", GRAPHQL, answered);

export const head = (n: number, version: number): string =>
  `${String(n).padStart(20, "0")}${String(version).padStart(20, "0")}`;

export const listed = (n: number, version: number): Json => ({
  number: n,
  updatedAt: `2026-01-0${version}T00:00:00Z`,
  headRefOid: head(n, version),
  baseRefOid: head(0, 1),
  mergeable: "MERGEABLE",
  mergeQueueEntry: null,
  autoMergeRequest: null,
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
});

export const listPage = (
  prs: readonly (readonly [number, number])[],
): Answered =>
  ok({
    data: {
      rateLimit: { cost: 1, remaining: 4000, resetAt: "2026-01-05T10:00:00Z" },
      repository: {
        pullRequests: {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: prs.map(([n, version]) => listed(n, version)),
        },
      },
    },
  });

const decoder = new TextDecoder();

const asked = (request: { readonly body: Uint8Array }): string => {
  try {
    const body = JSON.parse(decoder.decode(request.body)) as Json;
    return isRecord(body) ? String(body.query) : "";
  } catch {
    return "";
  }
};

export const isListing = (request: { readonly body: Uint8Array }): boolean =>
  asked(request) === LIST_QUERY;

/** GitHub shows a pull request like this from now on, to every read of one and until it is told otherwise. Writes stay scripted. */
export const showsPull = (http: Http, shown: () => Answered): void =>
  http.respondAlways((request) =>
    request.url === GRAPHQL &&
    !isListing(request) &&
    asked(request).trimStart().startsWith("query")
      ? shown()
      : null,
  );

/** What was sent to GitHub beside the listing every look shares. */
export const readsSent = ({ http }: Pick<FakeWorld, "http">) =>
  http.sent().filter((request) => !isListing(request));

/** What GitHub lists as open from now on, for every look that asks. */
export const listsOpen = (http: Http, nodes: readonly Json[]): void =>
  http.respondAlways((request) =>
    isListing(request)
      ? ok({
          data: {
            rateLimit: {
              cost: 1,
              remaining: 4000,
              resetAt: "2026-01-05T10:00:00Z",
            },
            viewer: { login: TEND },
            repository: {
              defaultBranchRef: { name: "main" },
              pullRequests: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes,
              },
            },
          },
        })
      : null,
  );

/** A signed-in machine whose GitHub lists nothing as open, so each look reads the pull request a test scripts in full. */
export const onGitHub = (
  world: Pick<FakeWorld, "http" | "processes">,
  token: string,
): void => {
  signedIn(world.processes, token);
  listsOpen(world.http, []);
};

export const startOf = (nodes: readonly Json[]): Json => ({
  pageInfo: { hasPreviousPage: false, startCursor: null },
  nodes,
});

export const pageBefore = (
  cursor: string | null,
  nodes: readonly Json[],
): Json => ({
  pageInfo: { hasPreviousPage: true, startCursor: cursor },
  nodes,
});

export const filesOf = (
  paths: readonly string[],
  more = false,
  changeType = "MODIFIED",
): Json => ({
  pageInfo: { hasNextPage: more },
  nodes: paths.map((path) => ({ path, changeType })),
});

export const draftsOf = (
  events: readonly ("ConvertToDraft" | "ReadyForReview")[],
): Json => ({
  pageInfo: { hasPreviousPage: false },
  nodes: events.map((event, at) => ({
    __typename: `${event}Event`,
    id: `E${at + 1}`,
  })),
});

export type Pull = { [field: string]: Json };

export const pull = (n: number, version: number): Pull => ({
  number: n,
  title: `PR ${n}`,
  url: `https://github.com/o/r/pull/${n}`,
  author: { __typename: "User", login: "robin" },
  authorAssociation: "MEMBER",
  isCrossRepository: false,
  headRefOid: head(n, version),
  headRefName: `robin/pr-${n}`,
  baseRefName: "main",
  baseRefOid: head(0, 1),
  state: "OPEN",
  isDraft: false,
  mergeable: "MERGEABLE",
  isMergeQueueEnabled: false,
  mergeQueueEntry: null,
  autoMergeRequest: null,
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
  reviewRequests: { nodes: [] },
  reviews: startOf([
    {
      id: `R${n}`,
      author: { __typename: "User", login: "ana" },
      authorAssociation: "MEMBER",
      state: "APPROVED",
      body: "",
      commit: { oid: head(n, version) },
    },
  ]),
  timelineItems: startOf([]),
  comments: {
    nodes: [
      {
        id: `C${n}`,
        author: { __typename: "Bot", login: "review-bot" },
        body: "walkthrough",
      },
    ],
  },
  reviewThreads: {
    nodes: [
      {
        id: `T${n}`,
        isResolved: false,
        comments: {
          totalCount: 1,
          nodes: [
            {
              author: { __typename: "User", login: "ana" },
              authorAssociation: "MEMBER",
              body: "why a loop?",
              pullRequestReview: { state: "COMMENTED" },
            },
          ],
        },
        latest: { nodes: [{ author: { __typename: "User", login: "ana" } }] },
      },
    ],
  },
  files: filesOf(["src/kettle.ts"]),
});

export const compareUrl = (base: string, at: string): string =>
  `https://api.github.com/repos/o/r/compare/${base}...${at}`;

export const compared = (behind: number): Answered =>
  ok({
    status: behind === 0 ? "ahead" : "diverged",
    ahead_by: 1,
    behind_by: behind,
    total_commits: 1,
  });

export const detailIn = (
  repository: { readonly [field: string]: Json },
  shown: Json,
  viewer: Json,
): Answered =>
  ok({
    data: {
      rateLimit: { cost: 1, remaining: 3999, resetAt: "2026-01-05T10:00:00Z" },
      viewer,
      repository: {
        ...repository,
        defaultBranchRef: { name: "main" },
        pullRequest: isRecord(shown)
          ? {
              drafts: draftsOf([]),
              ...shown,
            }
          : shown,
      },
    },
  });

export const detailOf = (shown: Json, viewer: Json): Answered =>
  detailIn({}, shown, viewer);

export const SQUASH_ONLY: { readonly [field: string]: Json } = {
  squashMergeAllowed: true,
  mergeCommitAllowed: false,
  rebaseMergeAllowed: false,
};

export const detail = (n: number, version: number): Answered =>
  detailOf(pull(n, version), { login: TEND });

export const older = (field: string, page: Json): Answered =>
  ok({
    data: {
      rateLimit: { cost: 1, remaining: 3998, resetAt: "2026-01-05T10:00:00Z" },
      repository: { pullRequest: { [field]: page } },
    },
  });

export const QUERY = { owner: "o", repo: "r" };

export const pulls = (tend: Tend): Promise<Answer> =>
  tend.call("github.pulls", QUERY);

export const itemsOf = (answer: Answer): readonly Item[] => {
  if (answer.kind !== "done")
    throw new Error(
      `github.pulls did not answer items: ${JSON.stringify(answer)}`,
    );
  return answer.done.items as unknown as readonly Item[];
};

export const heads = (items: readonly Item[]): readonly string[] =>
  items.map((item) =>
    item.item === "read" ? item.facts.head : `#${item.number} failed`,
  );

export const why = (answer: Answer): string =>
  answer.kind === "refused"
    ? answer.refusal.why
    : `not refused: ${answer.kind}`;

export const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;

export const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
};

export const drive = async <T>(
  g: Garden,
  work: Promise<T>,
  stepMs: number,
  most: number,
  settle: () => Promise<void> = flush,
): Promise<{ readonly answer: T; readonly waited: number }> => {
  const ended: { answer: T | null; done: boolean } = {
    answer: null,
    done: false,
  };
  void work.then((answer) => {
    ended.answer = answer;
    ended.done = true;
  });
  const step = async (
    waited: number,
  ): Promise<{ readonly answer: T; readonly waited: number }> => {
    await settle();
    if (ended.done) return { answer: ended.answer as T, waited };
    if (waited >= most)
      throw new Error(`the work had not ended after ${most} ms`);
    g.clock.advance(stepMs);
    return step(waited + stepMs);
  };
  return step(0);
};

export const person = (login: string): Author => ({ login, bot: false });

export const bot = (login: string): Author => ({ login, bot: true });

export const HEAD = "a".repeat(40);

export const OLD_HEAD = "b".repeat(40);

export const submittedOf = (id: string): string =>
  `2026-01-05T09:${String(Number(id.replace(/\D/g, "") || "0")).padStart(2, "0")}:00Z`;

export const reviewed = (
  id: string,
  by: Author,
  state: Review["state"],
  at: string | null,
): Review => ({
  id,
  by,
  association: "MEMBER",
  state,
  submittedAt: submittedOf(id),
  head: at,
  body: "",
});

export const threadOf = (
  id: string,
  by: Author,
  changes: Partial<Thread>,
): Thread => ({
  id,
  resolved: false,
  openedBy: by,
  association: "MEMBER",
  openedIn: "COMMENTED",
  severity: null,
  lastBy: by,
  words: "",
  wordsCut: false,
  replies: 0,
  path: null,
  line: null,
  tendSaid: null,
  ...changes,
});

export const handFacts = (changes: Partial<PrFacts>): PrFacts => ({
  id: "PR_1",
  number: 7,
  title: "Teach the kettle to whistle",
  body: "",
  url: "https://github.com/acme/kettle/pull/7",
  author: person("robin"),
  association: "MEMBER",
  fork: false,
  labels: [],
  head: HEAD,
  headAt: "2026-01-04T08:00:00Z",
  headRef: "robin/whistle",
  baseRef: "main",
  baseHead: "c".repeat(40),
  defaultBranch: "main",
  behindBase: null,
  state: "open",
  endedAt: null,
  mergedBy: null,
  draft: false,
  mergeable: "MERGEABLE",
  decision: null,
  mergeQueue: false,
  queuePosition: null,
  autoMerge: false,
  autoMergeMethod: null,
  arms: { log: [], whole: false },
  drafts: { log: [], whole: true },
  mergeMethods: null,
  ci: "green",
  passedChecks: ["unit"],
  succeededChecks: ["unit"],
  failedChecks: [],
  optionalRed: [],
  askedChecks: [],
  approvalChecks: [],
  checks: null,
  requestedReviewers: [],
  reviews: [reviewed("R1", person("ana"), "APPROVED", HEAD)],
  dismissals: [],
  tend: TEND,
  whole: true,
  comments: [],
  threads: [],
  changed: { paths: ["src/kettle.ts"], whole: true, moved: false },
  ...changes,
});

/** GitHub's own answer once the GraphQL allowance is gone, as it was received: a 200, with the reset only in its headers. */
export const spentAnswer = (resetAt: number): Answered =>
  status(
    200,
    [
      ["x-ratelimit-limit", "5000"],
      ["x-ratelimit-remaining", "0"],
      ["x-ratelimit-used", "5000"],
      ["x-ratelimit-resource", "graphql"],
      ["x-ratelimit-reset", String(Math.ceil(resetAt / 1_000))],
    ],
    JSON.stringify({
      errors: [
        {
          type: "RATE_LIMIT",
          code: "graphql_rate_limit",
          message: "API rate limit already exceeded for user ID 1.",
        },
      ],
    }),
  );

/** What GitHub charges a read of one pull request in full, as measured. */
export const FULL_READ_POINTS = 3;

type RanCheck = {
  readonly __typename?: string;
  readonly status?: string;
  readonly conclusion?: string | null;
  readonly state?: string;
};

// GitHub counts every state, those no check is in as well.
const countsOf = (states: readonly string[]): Json =>
  ["FAILURE", "IN_PROGRESS", "PENDING", "SUCCESS"].map((state) => ({
    state,
    count: states.filter((one) => one === state).length,
  }));

const togetherOf = (one: Pull): Json => {
  const { nodes } = (one.commits ?? { nodes: [] }) as {
    readonly nodes: readonly {
      readonly commit: {
        readonly statusCheckRollup: {
          readonly state: string;
          readonly contexts?: { readonly nodes?: readonly RanCheck[] };
        } | null;
      };
    }[];
  };
  const rollup = nodes[0]?.commit.statusCheckRollup ?? null;
  if (rollup === null) return null;
  const ran = rollup.contexts?.nodes ?? [];
  const isStatus = (check: RanCheck) => check.__typename === "StatusContext";
  return {
    state: rollup.state,
    contexts: {
      checkRunCountsByState: countsOf(
        ran
          .filter((check) => !isStatus(check))
          .map((check) => check.conclusion ?? check.status ?? ""),
      ),
      statusContextCountsByState: countsOf(
        ran.filter(isStatus).map((check) => check.state ?? ""),
      ),
    },
  };
};

/** A GitHub that holds its pull requests, shows each as it stands when asked, and charges the login's allowance for it. */
export const livingGitHub = (
  world: Pick<FakeWorld, "http" | "processes" | "clock">,
  token: string,
  standing: readonly Pull[],
) => {
  const pulls = new Map(standing.map((one) => [Number(one.number), one]));
  const updated = new Map<number, number>();
  const meter = { points: 0, listings: 0, full: [] as number[] };
  const window = { remaining: 5_000, resetAt: world.clock.now() + 3_600_000 };
  const charged = (cost: number, data: { readonly [field: string]: Json }) => {
    if (world.clock.now() >= window.resetAt) {
      window.remaining = 5_000;
      window.resetAt += 3_600_000;
    }
    if (window.remaining < cost) return spentAnswer(window.resetAt);
    meter.points += cost;
    window.remaining -= cost;
    return ok({
      data: {
        rateLimit: {
          cost,
          remaining: window.remaining,
          resetAt: new Date(window.resetAt).toISOString(),
        },
        viewer: { login: TEND },
        ...data,
      },
    });
  };
  const updatedAt = (number: number): string =>
    new Date(updated.get(number) ?? 0).toISOString();
  const isOpen = (one: Pull): boolean => one.state === "OPEN";
  // What LIST_QUERY asks for and no more: of the checks, what they come to together and how many stand in each state.
  const rowOf = (one: Pull): Json => ({
    number: one.number ?? 0,
    title: one.title ?? "",
    author: one.author ?? null,
    updatedAt: updatedAt(Number(one.number)),
    isDraft: one.isDraft ?? false,
    reviewDecision: one.reviewDecision ?? null,
    headRefOid: one.headRefOid ?? "",
    baseRefName: one.baseRefName ?? "",
    baseRef: { target: { oid: one.baseRefOid ?? null } },
    mergeable: one.mergeable ?? "UNKNOWN",
    mergeQueueEntry: one.mergeQueueEntry ?? null,
    autoMergeRequest: one.autoMergeRequest ?? null,
    commits: {
      nodes: [{ commit: { statusCheckRollup: togetherOf(one) } }],
    },
  });
  signedIn(world.processes, token);
  world.http.respondAlways((request) => {
    const query = asked(request).trimStart();
    if (request.url !== GRAPHQL || !query.startsWith("query")) return null;
    const { variables } = JSON.parse(decoder.decode(request.body)) as {
      readonly variables: {
        readonly number?: number;
        readonly after?: string | null;
      };
    };
    if (query.includes("pullRequests(states: OPEN")) {
      const all = [...pulls.values()];
      const open = all.filter(isOpen);
      const from = Number(variables.after ?? 0);
      const more = open.length > from + 100;
      meter.listings += 1;
      return charged(1, {
        repository: {
          defaultBranchRef: { name: "main" },
          ended: {
            nodes: all
              .filter((one) => !isOpen(one))
              .map((one) => ({
                number: one.number ?? 0,
                updatedAt: updatedAt(Number(one.number)),
                state: one.state ?? "CLOSED",
              })),
          },
          pullRequests: {
            pageInfo: {
              hasNextPage: more,
              endCursor: more ? String(from + 100) : null,
            },
            nodes: open.slice(from, from + 100).map(rowOf),
          },
        },
      });
    }
    if (query.includes("search(query:"))
      return charged(1, { search: { issueCount: 0, nodes: [] } });
    const number = variables.number ?? 0;
    const whole = query.includes("reviewThreads(last: 100) {");
    if (whole) meter.full.push(number);
    return charged(whole ? FULL_READ_POINTS : 1, {
      repository: {
        defaultBranchRef: { name: "main" },
        pullRequest: pulls.get(number) ?? null,
      },
    });
  });
  return {
    meter,
    window,
    /** Changes a pull request; unseen leaves when it was last updated as it was, as GitHub does for a check or its base. */
    change: (number: number, now: Pull, how: "seen" | "unseen"): void => {
      pulls.set(number, { ...pulls.get(number), ...now });
      if (how === "seen") updated.set(number, world.clock.now());
    },
  };
};

/** The variables a query uses and does not declare, which GitHub refuses and a fake one does not notice. */
export const undeclaredIn = (query: string): readonly string[] => {
  const [declared = "", ...body] = query.split("{");
  const named = (part: string): readonly string[] => part.match(/\$\w+/g) ?? [];
  return [...new Set(named(body.join("{")))].filter(
    (one) => !named(declared).includes(one),
  );
};
