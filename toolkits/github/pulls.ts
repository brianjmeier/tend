import {
  decodeWith,
  flag,
  json,
  list,
  stampOf as stamp,
  text,
  whole,
  type Decoder,
  type Json,
  type Tend,
  type World,
} from "tend";

import {
  client,
  faultWords,
  type Client,
  type Fault,
  type Read,
} from "./client";
import {
  absentOr,
  allowedFields,
  compared,
  ciOf,
  PULL_HEAD_QUERY,
  PULL_STATES,
  rawHead,
  type RawHead,
  DETAIL_QUERY,
  REVIEW_QUERY,
  dismissal,
  factsOf,
  headCommit,
  MORE_CHECKS,
  isWhole,
  LIST_QUERY,
  methodsOf,
  MOST_PAGES,
  OLDER_DISMISSALS,
  OLDER_COMMENTS,
  comment,
  COMMENT_WINDOW,
  OLDER_THREADS,
  thread,
  OLDER_REVIEWS,
  paged,
  rawPull,
  restRuns,
  review,
  reviewsIn,
  REVIEWS_BY,
  shape,
  withRuns,
  type Allowed,
  type Check,
  type HeadCommit,
  type Rollup,
  type Paged,
  type PrFacts,
  type RawPull,
  type Review,
} from "./facts";

export const DETAIL_MAX_AGE_MS = 10 * 60_000;
export const DETAIL_READS_AT_ONCE = 4;
export const DETAIL_STALL_MS = 20_000;
export const DETAILS_DEADLINE_MS = 45_000;

export type Query = { readonly owner: string; readonly repo: string };

export type Item =
  | { readonly item: "read"; readonly facts: PrFacts; readonly readAt: string }
  | {
      readonly item: "failed";
      readonly number: number;
      readonly fault: Fault;
      readonly why: string;
    };

export type Pass = { readonly items: readonly Item[]; readonly spent: number };

export const caughtUp = (item: Item, actedAt: string): boolean =>
  item.item === "read" && Date.parse(item.readAt) > Date.parse(actedAt);

const faulted = <T>(fault: Fault): Read<T> => ({ kind: "fault", fault });

const decoded = <T>(decoder: Decoder<T>, value: Json): Read<T> => {
  const read = decodeWith(decoder, value);
  return read.kind === "decoded"
    ? { kind: "read", value: read.value }
    : faulted({ kind: "decode", why: read.why });
};

type ListPage = {
  readonly repository: {
    readonly pullRequests: {
      readonly pageInfo: {
        readonly hasNextPage: boolean;
        readonly endCursor: string | null;
      };
      readonly nodes: readonly Json[];
    };
  };
};

const listPage = shape<ListPage>({
  repository: shape({
    pullRequests: shape({
      pageInfo: shape({ hasNextPage: flag, endCursor: absentOr(text, null) }),
      nodes: list(json),
    }),
  }),
});

const listed = async (
  github: Client,
  query: Query,
  after: string | null,
  so: readonly Json[],
): Promise<Read<readonly Json[]>> => {
  const data = await github.graphql(LIST_QUERY, {
    owner: query.owner,
    name: query.repo,
    after,
  });
  if (data.kind === "fault") return data;
  const page = decodeWith(listPage, data.value);
  if (page.kind === "refused")
    return faulted({
      kind: "decode",
      why: `no open pull requests listed for ${query.owner}/${query.repo}: ${page.why}`,
    });
  const { pageInfo, nodes } = page.value.repository.pullRequests;
  const all = [...so, ...nodes];
  const next = pageInfo.endCursor;
  if (!pageInfo.hasNextPage || next === null || next === after)
    return { kind: "read", value: all };
  return listed(github, query, next, all);
};

const pullRequestOf = shape<{
  readonly repository: { readonly pullRequest: Json };
}>({ repository: shape({ pullRequest: json }) });

const pageBack = async <T>(
  github: Client,
  variables: { readonly [key: string]: Json },
  kept: Paged<T>,
  field: string,
  older: string,
  node: Decoder<T>,
  pages: number,
  reached?: (item: T) => boolean,
): Promise<Read<Paged<T>>> => {
  if (reached && kept.nodes.some(reached)) return { kind: "read", value: kept };
  const before =
    kept.pageInfo?.hasPreviousPage === true ? kept.pageInfo.startCursor : null;
  if (before === null || pages >= MOST_PAGES)
    return { kind: "read", value: kept };
  const data = await github.graphql(older, { ...variables, before });
  if (data.kind === "fault") return data;
  const pull = decodeWith(pullRequestOf, data.value);
  const raw =
    pull.kind === "decoded" &&
    typeof pull.value.repository.pullRequest === "object" &&
    pull.value.repository.pullRequest !== null
      ? (pull.value.repository.pullRequest as { readonly [key: string]: Json })[
          field
        ]
      : undefined;
  if (raw === undefined) return { kind: "read", value: kept };
  const page = decoded(paged(node), raw);
  if (page.kind === "fault") return page;
  if (page.value.pageInfo?.startCursor === before)
    return { kind: "read", value: kept };
  return pageBack(
    github,
    variables,
    {
      pageInfo: page.value.pageInfo,
      nodes: [...page.value.nodes, ...kept.nodes],
    },
    field,
    older,
    node,
    pages + 1,
    reached,
  );
};

type CheckPage = {
  readonly repository: {
    readonly pullRequest: {
      readonly headRefOid: string;
      readonly commits: HeadCommit;
    } | null;
  };
};
const checkPage = shape<CheckPage>({
  repository: shape({
    pullRequest: absentOr(
      shape({ headRefOid: text, commits: headCommit }),
      null,
    ),
  }),
});

export const allChecks = async (
  github: Client,
  variables: { readonly [key: string]: Json },
  raw: Pick<RawHead, "headRefOid" | "commits">,
): Promise<Read<Rollup | null>> => {
  const rollup = raw.commits.rollup;
  if (!rollup?.contexts) return { kind: "read", value: rollup };
  const checks = [...rollup.contexts.checks];
  const total = rollup.contexts.total;
  const seen = new Set<string>();
  let page = rollup.contexts;
  const incomplete = (): Read<Rollup> => ({
    kind: "read",
    value: { state: rollup.state, contexts: { cut: true, checks } },
  });
  if (raw.commits.oid !== null && raw.commits.oid !== raw.headRefOid)
    return incomplete();
  while (page.cut) {
    const after = page.after;
    if (!after || seen.has(after) || seen.size + 1 >= MOST_PAGES)
      return incomplete();
    seen.add(after);
    const data = await github.graphql(MORE_CHECKS, { ...variables, after });
    if (data.kind === "fault") return data;
    const decodedPage = decoded(checkPage, data.value);
    if (decodedPage.kind === "fault") return decodedPage;
    const next = decodedPage.value.repository.pullRequest;
    if (
      next?.headRefOid !== raw.headRefOid ||
      next.commits.oid !== raw.headRefOid
    )
      return incomplete();
    const more = next.commits.rollup;
    if (
      !more?.contexts ||
      more.state !== rollup.state ||
      more.contexts.total !== total ||
      more.contexts.checks.length === 0
    )
      return incomplete();
    page = more.contexts;
    checks.push(...page.checks);
  }
  if (total != null && total !== checks.length) return incomplete();
  return {
    kind: "read",
    value: { state: rollup.state, contexts: { cut: false, checks } },
  };
};

const checkRuns = async (
  github: Client,
  query: Query,
  head: string,
  page: number,
  so: readonly Check[],
): Promise<
  Read<{ readonly runs: readonly Check[]; readonly whole: boolean }>
> => {
  if (page > MOST_PAGES)
    return { kind: "read", value: { runs: so, whole: false } };
  const path = `/repos/${encodeURIComponent(query.owner)}/${encodeURIComponent(query.repo)}/commits/${encodeURIComponent(head)}/check-runs?per_page=100&page=${page}`;
  const read = await github.rest("GET", path, null);
  if (read.kind === "fault") return read;
  const listedRuns = decoded(restRuns, read.value);
  if (listedRuns.kind === "fault") return listedRuns;
  const runs = [...so, ...listedRuns.value.runs];
  const total = listedRuns.value.total;
  const readAll = total !== null && runs.length >= total;
  if (readAll || listedRuns.value.runs.length === 0)
    return { kind: "read", value: { runs, whole: readAll } };
  return checkRuns(github, query, head, page + 1, runs);
};

export const comparePath = (query: Query, base: string, head: string): string =>
  `/repos/${encodeURIComponent(query.owner)}/${encodeURIComponent(query.repo)}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`;

const behindOf = async (
  github: Client,
  query: Query,
  base: string,
  head: string,
): Promise<number | null> => {
  const read = await github.rest("GET", comparePath(query, base, head), null);
  if (read.kind === "fault") return null;
  const behind = decodeWith(compared, read.value);
  return behind.kind === "decoded" ? behind.value : null;
};

type DetailAnswer = {
  readonly viewer: { readonly login: string } | null;
  readonly repository: Allowed & {
    readonly defaultBranchRef: { readonly name: string } | null;
    readonly pullRequest: RawPull | null;
  };
};

const detailAnswer = (discussion: boolean) =>
  shape<DetailAnswer>({
    viewer: absentOr(shape({ login: text }), null),
    repository: shape({
      ...allowedFields,
      defaultBranchRef: absentOr(shape({ name: text }), null),
      pullRequest: absentOr(rawPull(discussion), null),
    }),
  });

type ByBot = {
  readonly repository: {
    readonly pullRequest: {
      readonly comments: { readonly nodes: readonly { readonly id: string }[] };
      readonly byBot: Paged<Review | null>;
      readonly byBotApp: Paged<Review | null>;
    } | null;
  };
};

const byBotAnswer = shape<ByBot>({
  repository: shape({
    pullRequest: absentOr(
      shape({
        byBot: paged(review),
        byBotApp: paged(review),
        comments: absentOr(shape({ nodes: list(shape({ id: text })) }), {
          nodes: [],
        }),
      }),
      null,
    ),
  }),
});

export type ReviewsBy = {
  readonly lastComment: string | null;
  readonly whole: boolean;
  readonly reviews: readonly Review[];
};

export const reviewsBy = async (
  github: Client,
  query: Query,
  number: number,
  login: string,
): Promise<Read<ReviewsBy>> => {
  const data = await github.graphql(REVIEWS_BY, {
    owner: query.owner,
    name: query.repo,
    number,
    login,
    app: `${login}[bot]`,
  });
  if (data.kind === "fault") return data;
  const answer = decoded(byBotAnswer, data.value);
  if (answer.kind === "fault") return answer;
  const both = answer.value.repository.pullRequest;
  if (both === null)
    return {
      kind: "read",
      value: { whole: false, reviews: [], lastComment: null },
    };
  return {
    kind: "read",
    value: {
      lastComment: both.comments.nodes.at(-1)?.id ?? null,
      whole: isWhole(both.byBot) && isWhole(both.byBotApp),
      reviews: [...reviewsIn(both.byBot), ...reviewsIn(both.byBotApp)],
    },
  };
};

const checksAt = async (
  github: Client,
  query: Query,
  variables: { readonly [key: string]: Json },
  raw: RawHead,
  stacked: boolean,
): Promise<Read<Rollup | null>> => {
  const checks = await allChecks(github, variables, raw);
  if (checks.kind === "fault") return checks;
  const runs = stacked
    ? await checkRuns(github, query, raw.headRefOid, 1, [])
    : null;
  if (runs !== null && runs.kind === "fault") return runs;
  return {
    kind: "read",
    value:
      runs === null
        ? checks.value
        : withRuns(checks.value, runs.value.runs, runs.value.whole),
  };
};

type HeadAnswer = {
  readonly repository: {
    readonly defaultBranchRef: { readonly name: string } | null;
    readonly pullRequest: RawHead | null;
  };
};

const headAnswer = shape<HeadAnswer>({
  repository: shape({
    defaultBranchRef: absentOr(shape({ name: text }), null),
    pullRequest: absentOr(rawHead, null),
  }),
});

type PullHead = Pick<
  PrFacts,
  | "title"
  | "state"
  | "decision"
  | "head"
  | "headRef"
  | "baseHead"
  | "baseRef"
  | "draft"
  | "mergeable"
  | "fork"
  | "ci"
  | "mergeQueue"
  | "queuePosition"
>;

export const pullHead = async (
  github: Client,
  query: Query,
  number: number,
): Promise<Read<PullHead | null>> => {
  const variables = { owner: query.owner, name: query.repo, number };
  const data = await github.graphql(PULL_HEAD_QUERY, variables);
  if (data.kind === "fault") return data;
  const answer = decoded(headAnswer, data.value);
  if (answer.kind === "fault") return answer;
  const { pullRequest: raw, defaultBranchRef } = answer.value.repository;
  if (raw === null) return { kind: "read", value: null };
  const rollup =
    raw.state === "OPEN"
      ? await checksAt(
          github,
          query,
          variables,
          raw,
          defaultBranchRef !== null &&
            defaultBranchRef.name !== raw.baseRefName,
        )
      : null;
  if (rollup?.kind === "fault") return rollup;
  return {
    kind: "read",
    value: {
      title: raw.title,
      decision: raw.reviewDecision,
      state: PULL_STATES[raw.state],
      head: raw.headRefOid,
      headRef: raw.headRefName,
      baseHead: raw.baseRefOid,
      baseRef: raw.baseRefName,
      draft: raw.isDraft,
      mergeable: raw.mergeable,
      fork: raw.isCrossRepository,
      ci: ciOf(rollup?.value ?? null).ci,
      mergeQueue: raw.isMergeQueueEnabled,
      queuePosition: raw.mergeQueueEntry?.position ?? null,
    },
  };
};

export type History =
  "all" | "open" | "review" | { readonly since: ReadonlySet<string> };
export const pull = async (
  github: Client,
  query: Query,
  number: number,
  history: History,
): Promise<Read<PrFacts | null>> => {
  const variables = { owner: query.owner, name: query.repo, number };
  const discussion = history !== "review";
  const data = await github.graphql(
    discussion ? DETAIL_QUERY : REVIEW_QUERY,
    variables,
  );
  if (data.kind === "fault") return data;
  const answer = decoded(detailAnswer(discussion), data.value);
  if (answer.kind === "fault") return answer;
  const raw = answer.value.repository.pullRequest;
  if (raw === null) return { kind: "read", value: null };
  if (history === "open" && raw.state !== "OPEN")
    return {
      kind: "read",
      value: factsOf(
        raw,
        answer.value.viewer?.login ?? null,
        answer.value.repository.defaultBranchRef?.name ?? null,
        null,
        methodsOf(answer.value.repository),
      ),
    };
  const reviews = await pageBack(
    github,
    variables,
    raw.reviews,
    "reviews",
    OLDER_REVIEWS,
    review,
    0,
  );
  if (reviews.kind === "fault") return reviews;
  let reviewThreads = raw.reviewThreads;
  if (reviewThreads.pageInfo?.hasPreviousPage) {
    const threads = await pageBack(
      github,
      variables,
      reviewThreads,
      "reviewThreads",
      OLDER_THREADS,
      thread,
      0,
    );
    if (threads.kind === "fault") return threads;
    if (threads.value.pageInfo?.hasPreviousPage)
      return faulted({
        kind: "decode",
        why: "GitHub did not return every review thread",
      });
    reviewThreads = threads.value;
  }
  let comments = raw.comments;
  if (
    typeof history === "object" &&
    (comments.pageInfo?.hasPreviousPage ||
      comments.nodes.length >= COMMENT_WINDOW)
  ) {
    // A previously seen comment bounds every possible receipt, even on a
    // PR whose full history exceeds the paging budget.
    const reached = (item: { readonly id: string }) =>
      history.since.has(item.id);
    const earlier = await pageBack(
      github,
      variables,
      comments,
      "comments",
      OLDER_COMMENTS,
      comment,
      0,
      reached,
    );
    if (earlier.kind === "fault") return earlier;
    if (!isWhole(earlier.value) && !earlier.value.nodes.some(reached))
      return faulted({
        kind: "decode",
        why: "GitHub did not return enough comments to verify the last review request",
      });
    comments = earlier.value;
  }
  const dismissals =
    raw.timelineItems === null
      ? null
      : await pageBack(
          github,
          variables,
          raw.timelineItems,
          "timelineItems",
          OLDER_DISMISSALS,
          dismissal,
          0,
        );
  if (dismissals !== null && dismissals.kind === "fault") return dismissals;
  const defaultBranch = answer.value.repository.defaultBranchRef?.name ?? null;
  const stacked = defaultBranch !== null && defaultBranch !== raw.baseRefName;
  const rollup = await checksAt(github, query, variables, raw, stacked);
  if (rollup.kind === "fault") return rollup;
  const commits = { ...raw.commits, rollup: rollup.value };
  const behind =
    stacked && discussion
      ? await behindOf(github, query, raw.baseRefOid, raw.headRefOid)
      : null;
  const whole = {
    ...raw,
    reviews: reviews.value,
    reviewThreads,
    comments,
    timelineItems: dismissals === null ? null : dismissals.value,
    commits,
  };
  return {
    kind: "read",
    value: factsOf(
      whole,
      answer.value.viewer?.login ?? null,
      defaultBranch,
      behind,
      methodsOf(answer.value.repository),
    ),
  };
};

const detailWithin = (
  tend: Tend,
  github: Client,
  query: Query,
  number: number,
  by: number,
): Promise<Read<PrFacts | null>> => {
  const left = Math.min(by - tend.world.clock.now(), DETAIL_STALL_MS);
  return left <= 0
    ? Promise.resolve(faulted({ kind: "timeout" }))
    : github.within(left, (bounded) => pull(bounded, query, number, "all"));
};

type Kept = {
  readonly listed: string;
  readonly at: number;
  readonly facts: PrFacts;
};

const keptBy = new WeakMap<World, Map<string, Kept>>();

const keptIn = (world: World): Map<string, Kept> => {
  const found = keptBy.get(world);
  if (found !== undefined) return found;
  const made = new Map<string, Kept>();
  keptBy.set(world, made);
  return made;
};

const LEFT_BY_EARLIER_BUILDS = ["facts:", "detail:", "budget"] as const;

const keyPrefix = (query: Query): string => `${query.owner}/${query.repo}#`;

const numbered = shape<{ readonly number: number }>({ number: whole });

const itemOf = async (
  tend: Tend,
  github: Client,
  query: Query,
  kept: Map<string, Kept>,
  node: Json,
  now: number,
  by: number,
): Promise<Item | null> => {
  const named = decodeWith(numbered, node);
  if (named.kind === "refused")
    return {
      item: "failed",
      number: 0,
      fault: { kind: "decode", why: "a listed pull request has no number" },
      why: "a listed pull request has no number",
    };
  const number = named.value.number;
  const key = `${keyPrefix(query)}${number}`;
  const listedAs = JSON.stringify(node);
  const last = kept.get(key) ?? null;
  if (
    last !== null &&
    last.facts.mergeable !== "UNKNOWN" &&
    last.listed === listedAs &&
    now - last.at < DETAIL_MAX_AGE_MS
  )
    return { item: "read", facts: last.facts, readAt: stamp(now) };
  const read = await detailWithin(tend, github, query, number, by);
  if (read.kind === "read") {
    if (read.value === null) return null;
    kept.set(key, { listed: listedAs, at: now, facts: read.value });
    return { item: "read", facts: read.value, readAt: stamp(now) };
  }
  if (last !== null)
    return { item: "read", facts: last.facts, readAt: stamp(last.at) };
  return {
    item: "failed",
    number,
    fault: read.fault,
    why: faultWords(read.fault),
  };
};

const inFours = async <T, U>(
  all: readonly T[],
  each: (one: T) => Promise<U>,
): Promise<readonly U[]> => {
  const answered: U[] = [];
  const cursor = { next: 0 };
  const worker = async (): Promise<void> => {
    while (cursor.next < all.length) {
      const at = cursor.next;
      cursor.next += 1;
      answered[at] = await each(all[at] as T);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(DETAIL_READS_AT_ONCE, all.length) }, worker),
  );
  return answered;
};

export const readPulls = async (
  tend: Tend,
  query: Query,
): Promise<Read<Pass>> => {
  const earlier = (await tend.store.keys()).filter((key) =>
    LEFT_BY_EARLIER_BUILDS.some((prefix) => key.startsWith(prefix)),
  );
  await Promise.all(earlier.map((key) => tend.store.remove(key)));
  const github = client(tend);
  const by = tend.world.clock.now() + DETAILS_DEADLINE_MS;
  const open = await github.within(DETAILS_DEADLINE_MS, (bounded) =>
    listed(bounded, query, null, []),
  );
  if (open.kind === "fault") return open;
  const now = tend.world.clock.now();
  const kept = keptIn(tend.world);
  const items = await inFours(open.value, (node) =>
    itemOf(tend, github, query, kept, node, now, by),
  );
  if (github.signInRefused())
    return faulted({ kind: "sign-in-refused", status: 401 });
  if (tend.signal.aborted) return faulted({ kind: "cancelled" });
  const prefix = keyPrefix(query);
  const still = new Set(
    open.value.flatMap((node) => {
      const named = decodeWith(numbered, node);
      return named.kind === "decoded" ? [`${prefix}${named.value.number}`] : [];
    }),
  );
  for (const key of kept.keys())
    if (key.startsWith(prefix) && !still.has(key)) kept.delete(key);
  return {
    kind: "read",
    value: {
      items: items.filter((item): item is Item => item !== null),
      spent: github.spent(),
    },
  };
};
