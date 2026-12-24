import { defineRole, type Answer, type Json, type Tend } from "tend";
import { garden, type FakeWorld, type Garden } from "tend/testing";

import github from "./index";
import type { Author, PrFacts, Review, Thread } from "./facts";
import type { Item } from "./pulls";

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

/** GitHub's log of what set a pull request to land by itself, oldest first, by what each entry is. */
export const armsOf = (events: readonly string[], more = false): Json => ({
  pageInfo: { hasPreviousPage: more },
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
  arms: armsOf([]),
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
        pullRequest: shown,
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
    await flush();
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
  arms: { log: [], whole: true },
  mergeMethods: null,
  ci: "green",
  passedChecks: ["unit"],
  failedChecks: [],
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
