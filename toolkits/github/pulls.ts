import { decodeWith, json, list, text, type Decoder, type Json } from "tend";

import type { Client, Fault, Read } from "./client";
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

export type Query = { readonly owner: string; readonly repo: string };

const faulted = <T>(fault: Fault): Read<T> => ({ kind: "fault", fault });

const decoded = <T>(decoder: Decoder<T>, value: Json): Read<T> => {
  const read = decodeWith(decoder, value);
  return read.kind === "decoded"
    ? { kind: "read", value: read.value }
    : faulted({ kind: "decode", why: read.why });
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
  | "optionalRed"
  | "askedChecks"
  | "approvalChecks"
  | "checks"
  | "mergeQueue"
  | "queuePosition"
>;

/** The same facts from a whole read, for whoever asks only where the head stands. */
export const headOf = (facts: PrFacts): PullHead => ({
  title: facts.title,
  state: facts.state,
  decision: facts.decision,
  head: facts.head,
  headRef: facts.headRef,
  baseHead: facts.baseHead,
  baseRef: facts.baseRef,
  draft: facts.draft,
  mergeable: facts.mergeable,
  fork: facts.fork,
  ci: facts.ci,
  optionalRed: facts.optionalRed,
  askedChecks: facts.askedChecks,
  approvalChecks: facts.approvalChecks,
  checks: facts.checks,
  mergeQueue: facts.mergeQueue,
  queuePosition: facts.queuePosition,
});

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
  const { ci, optionalRed, checks } = ciOf(rollup?.value ?? null);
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
      ci,
      optionalRed,
      askedChecks: [],
      approvalChecks: [],
      checks,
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
