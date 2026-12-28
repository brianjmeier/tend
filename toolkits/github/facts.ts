import {
  filledSince,
  flag,
  isRecord,
  json,
  list,
  nullable,
  quoted,
  struct,
  text,
  whole,
  words,
  type Decoder,
  type Json,
} from "tend";

import { HERE } from "../garden/voice";

// One point for each hundred pull requests: a second list inside a pull request would double it, and counts are no list.
export const LIST_QUERY = `
query($owner: String!, $name: String!, $after: String) {
  rateLimit { cost remaining resetAt }
  viewer { login }
  repository(owner: $owner, name: $name) {
    defaultBranchRef { name }
    ended: pullRequests(states: [CLOSED, MERGED], first: 100, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { number updatedAt state } }
    pullRequests(states: OPEN, first: 100, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes { number title author { login } updatedAt isDraft reviewDecision headRefOid headRefName isCrossRepository baseRefName baseRef { target { oid } } mergeable mergeQueueEntry { position } autoMergeRequest { enabledAt } commits(last: 1) { nodes { commit { statusCheckRollup { state contexts { checkRunCountsByState { state count } statusContextCountsByState { state count } } } } } } }
    }
  }
}`;

// Whether GitHub requires a check is a question about one pull request, so a query about none leaves it out.
const checksWith = (required: string): string =>
  `totalCount pageInfo { hasNextPage endCursor } nodes { __typename ... on CheckRun { name status conclusion startedAt completedAt checkSuite { databaseId app { slug } workflowRun { runNumber event workflow { id } } } ${required} } ... on StatusContext { context state creator { login } ${required} } }`;

/** The checks of the pull request a query names as $number. */
export const CHECKS = checksWith("isRequired(pullRequestNumber: $number)");

export const CHECKS_ANYWHERE = checksWith("");

export const MORE_CHECKS = `
query($owner: String!, $name: String!, $number: Int!, $after: String!) {
  rateLimit { cost remaining resetAt }
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      headRefOid
      commits(last: 1) { nodes { commit { oid statusCheckRollup { state contexts(first: 100, after: $after) { ${CHECKS} } } } } }
    }
  }
}`;

export const PULL_HEAD_QUERY = `
query($owner: String!, $name: String!, $number: Int!) {
  rateLimit { cost remaining resetAt }
  repository(owner: $owner, name: $name) {
    defaultBranchRef { name }
    pullRequest(number: $number) {
      title headRefOid headRefName baseRefName baseRefOid state isDraft mergeable isCrossRepository reviewDecision
      isMergeQueueEnabled mergeQueueEntry { position }
      commits(last: 1) { nodes { commit { oid statusCheckRollup { state contexts(first: 100) { ${CHECKS} } } } } }
    }
  }
}`;

const REVIEW_NODES =
  "pageInfo { hasPreviousPage startCursor } nodes { id author { __typename login } authorAssociation state submittedAt body commit { oid } comments(first: 10) { totalCount nodes { replyTo { id } } } }";

const THREAD_NODES =
  "pageInfo { hasPreviousPage startCursor } nodes { id isResolved path line comments(first: 1) { totalCount nodes { author { __typename login } authorAssociation body pullRequestReview { state } } } latest: comments(last: 30) { nodes { author { __typename login } body } } }";

export const OLDER_THREADS = `
query($owner: String!, $name: String!, $number: Int!, $before: String!) {
  rateLimit { cost remaining resetAt }
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviewThreads(last: 100, before: $before) { ${THREAD_NODES} }
    }
  }
}`;

const COMMENT_NODES =
  "pageInfo { hasPreviousPage startCursor } nodes { id author { __typename login } authorAssociation body createdAt lastEditedAt }";

export const COMMENT_WINDOW = 100;
export const OLDER_COMMENTS = `
query($owner: String!, $name: String!, $number: Int!, $before: String!) {
  rateLimit { cost remaining resetAt }
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      comments(last: ${COMMENT_WINDOW}, before: $before) { ${COMMENT_NODES} }
    }
  }
}`;

const detailQuery = (discussion: boolean) => `
query($owner: String!, $name: String!, $number: Int!) {
  rateLimit { cost remaining resetAt }
  viewer { login }
  repository(owner: $owner, name: $name) {
    defaultBranchRef { name } squashMergeAllowed mergeCommitAllowed rebaseMergeAllowed
    pullRequest(number: $number) {
      id number title ${discussion ? "body " : ""}url author { __typename login } authorAssociation isCrossRepository labels(first: 100) { pageInfo { hasNextPage } nodes { name } } headRefOid headRefName baseRefName baseRefOid state mergedAt mergedBy { login } closedAt isDraft mergeable reviewDecision
      isMergeQueueEnabled mergeQueueEntry { position } autoMergeRequest { enabledAt mergeMethod }
      drafts: timelineItems(itemTypes: [CONVERT_TO_DRAFT_EVENT, READY_FOR_REVIEW_EVENT], last: 50) { pageInfo { hasPreviousPage } nodes { __typename ... on Node { id } } }
      commits(last: 1) { nodes { commit { oid committedDate statusCheckRollup { state contexts(first: 100) { ${CHECKS} } } } } }
      reviewRequests(first: 100) { pageInfo { hasNextPage } nodes { requestedReviewer { __typename ... on User { login } ... on Bot { login } ... on Mannequin { login } ... on Team { slug organization { login } } } } }
      reviews(last: 100) { ${REVIEW_NODES} }
      timelineItems(itemTypes: [REVIEW_DISMISSED_EVENT], last: 100) { pageInfo { hasPreviousPage startCursor } nodes { ... on ReviewDismissedEvent { dismissalMessage actor { __typename login } previousReviewState pullRequestCommit { id } review { id } } } }
      ${
        discussion
          ? `comments(last: ${COMMENT_WINDOW}) { ${COMMENT_NODES} }
      reviewThreads(last: 100) { ${THREAD_NODES} }
      files(first: 100) { pageInfo { hasNextPage } nodes { path changeType } }`
          : ""
      }
    }
  }
}`;

export const DETAIL_QUERY = detailQuery(true);
export const REVIEW_QUERY = detailQuery(false);

export const REVIEWS_BY = `
query($owner: String!, $name: String!, $number: Int!, $login: String!, $app: String!) {
  rateLimit { cost remaining resetAt }
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      comments(last: 1) { nodes { id } }
      byBot: reviews(author: $login, last: 100) { ${REVIEW_NODES} }
      byBotApp: reviews(author: $app, last: 100) { ${REVIEW_NODES} }
    }
  }
}`;

export const OLDER_REVIEWS = `
query($owner: String!, $name: String!, $number: Int!, $before: String!) {
  rateLimit { cost remaining resetAt }
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviews(last: 100, before: $before) { ${REVIEW_NODES} }
    }
  }
}`;

export const OLDER_DISMISSALS = `
query($owner: String!, $name: String!, $number: Int!, $before: String!) {
  rateLimit { cost remaining resetAt }
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      timelineItems(itemTypes: [REVIEW_DISMISSED_EVENT], last: 100, before: $before) { pageInfo { hasPreviousPage startCursor } nodes { ... on ReviewDismissedEvent { dismissalMessage actor { __typename login } previousReviewState pullRequestCommit { id } review { id } } } }
    }
  }
}`;

export const MOST_PAGES = 20;

export const THREAD_WORDS_AT_MOST = 4000;

export type Author = { readonly login: string; readonly bot: boolean };

export type Association = "OWNER" | "MEMBER" | "COLLABORATOR" | "OTHER";

export type Mergeable = "MERGEABLE" | "CONFLICTING" | "UNKNOWN";

export type PullState = "open" | "closed" | "merged";

export const PULL_STATES = {
  OPEN: "open",
  CLOSED: "closed",
  MERGED: "merged",
} as const satisfies Readonly<Record<string, PullState>>;

export type Ci = "green" | "red" | "running";

export type CheckSeen = {
  readonly name: string;
  readonly by: string | null;
  readonly ci: Ci;
};

export type Decision = "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED";

const DECISIONS: readonly Decision[] = [
  "APPROVED",
  "CHANGES_REQUESTED",
  "REVIEW_REQUIRED",
];

export type ReviewState =
  "APPROVED" | "CHANGES_REQUESTED" | "COMMENTED" | "DISMISSED" | "PENDING";

export type Review = {
  readonly id: string;
  readonly by: Author | null;
  readonly association: Association;
  readonly state: ReviewState;
  readonly submittedAt: string | null;
  readonly head: string | null;
  readonly body: string;
};

export type Dismissal = {
  // Set by pr from its own record, never from the GitHub response.
  readonly confirmedByPerson?: boolean | null;
  readonly madeByTend?: boolean;
  readonly unread?: readonly string[];
  readonly viaTend?: boolean;
  readonly review: string;
  readonly by: Author | null;
  readonly was: ReviewState;
  readonly byPush: boolean;
};

export type Comment = {
  readonly id: string;
  readonly by: Author;
  readonly association: Association;
  readonly body: string;
  readonly at: string | null;
  readonly edited: string | null;
};

export type Severity = "P1" | "P2" | "P3";

export type Thread = {
  readonly id: string;
  readonly resolved: boolean;
  readonly openedBy: Author;
  readonly association: Association;
  readonly openedIn: ReviewState;
  readonly severity: Severity | null;
  readonly lastBy: Author;
  readonly words: string;
  readonly wordsCut: boolean;
  readonly replies: number;
  readonly path: string | null;
  readonly line: number | null;
  readonly tendSaid: string | null;
};

type RawThread = Omit<Thread, "tendSaid"> & { readonly said: readonly Said[] };

export const MERGE_METHODS = ["MERGE", "SQUASH", "REBASE"] as const;

export type MergeMethod = (typeof MERGE_METHODS)[number];

const methodOf = (request: Json): MergeMethod | null => {
  const said = isRecord(request) ? request.mergeMethod : null;
  return MERGE_METHODS.find((one) => one === said) ?? null;
};

export type Allowed = {
  readonly squashMergeAllowed: boolean | null;
  readonly mergeCommitAllowed: boolean | null;
  readonly rebaseMergeAllowed: boolean | null;
};

export const methodsOf = (allowed: Allowed): readonly MergeMethod[] | null => {
  const said: readonly (readonly [MergeMethod, boolean | null])[] = [
    ["MERGE", allowed.mergeCommitAllowed],
    ["SQUASH", allowed.squashMergeAllowed],
    ["REBASE", allowed.rebaseMergeAllowed],
  ];
  return said.some(([, on]) => on === null)
    ? null
    : said.flatMap(([method, on]) => (on === true ? [method] : []));
};

export type PrFacts = {
  readonly id: string;
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly url: string;
  readonly author: Author;
  readonly association: Association;
  readonly fork: boolean;
  readonly labels: readonly string[];
  readonly head: string;
  readonly headAt: string | null;
  readonly headRef: string;
  readonly baseRef: string;
  readonly baseHead: string;
  readonly defaultBranch: string | null;
  readonly behindBase: number | null;
  readonly state: PullState;
  readonly endedAt: string | null;
  readonly mergedBy: string | null;
  readonly draft: boolean;
  readonly mergeable: Mergeable;
  readonly decision: Decision | null;
  readonly mergeQueue: boolean;
  readonly queuePosition: number | null;
  readonly autoMerge: boolean;
  readonly autoMergeMethod: MergeMethod | null;
  readonly arms: Arms;
  readonly drafts: Drafts;
  readonly mergeMethods: readonly MergeMethod[] | null;
  readonly ci: Ci | null;
  /** Those that keep nothing waiting, one that was skipped or ended without a result among them. */
  readonly passedChecks: readonly string[];
  /** Those of them that ran and ended in success. */
  readonly succeededChecks: readonly string[];
  readonly failedChecks: readonly string[];
  /** The red checks, where GitHub requires others and none of these. */
  readonly optionalRed: readonly string[];
  /** Those of them that only the person can go on without now. Whoever reads the agreement fills it. */
  readonly askedChecks: readonly string[];
  /** The red checks, where all of them only wait for approvals. Whoever reads the rulings fills it. */
  readonly approvalChecks: readonly string[];
  readonly checks: readonly CheckSeen[] | null;
  readonly requestedReviewers: readonly string[];
  readonly reviews: readonly Review[];
  readonly dismissals: readonly Dismissal[];
  readonly tend: string | null;
  readonly whole: boolean;
  readonly comments: readonly Comment[];
  readonly threads: readonly Thread[];
  /** null where the reading did not ask GitHub which files changed. */
  readonly changed: Changed | null;
};

export const loginKey = (login: string): string => {
  const lower = login.toLowerCase();
  return lower.endsWith("[bot]") ? lower.slice(0, -"[bot]".length) : lower;
};

export const sameLogin = (one: string, other: string): boolean =>
  loginKey(one) === loginKey(other);

export const identityKey = (who: Author): string =>
  `${who.bot ? "bot" : "user"}:${loginKey(who.login)}`;

export const sameIdentity = (one: Author, other: Author): boolean =>
  identityKey(one) === identityKey(other);

const signedInAs = (tend: string | null, who: Author): boolean =>
  tend !== null && sameIdentity(who, { login: tend, bot: false });

export const isTend = (facts: PrFacts, who: Author): boolean =>
  signedInAs(facts.tend, who);

export const tends = (facts: PrFacts, who: Author): boolean =>
  facts.tend === null || isTend(facts, who);

export const dismissalOf = (facts: PrFacts, review: string): Dismissal | null =>
  [...facts.dismissals]
    .reverse()
    .find((dismissal) => dismissal.review === review) ?? null;

export const dismissedByTend = (facts: PrFacts, review: string): boolean => {
  const by = dismissalOf(facts, review)?.by ?? null;
  return by !== null && isTend(facts, by);
};

export const dismissedByPerson = (facts: PrFacts, review: string): boolean => {
  const event = dismissalOf(facts, review);
  if (!event?.by || event.by.bot || event.byPush || facts.tend === null)
    return false;
  return (
    event.confirmedByPerson ?? (!event.viaTend && !isTend(facts, event.by))
  );
};

export const dismissalCounts = (facts: PrFacts, review: string): boolean =>
  dismissedByPerson(facts, review) ||
  dismissalOf(facts, review)?.madeByTend === true;

type Fields<T> = { readonly [K in keyof T]-?: Decoder<T[K]> };

export const shape = <T>(fields: Fields<T>): Decoder<T> => ({
  decode: (value, where, refuse) => {
    if (!isRecord(value)) return refuse(`${where} must be an object`);
    return Object.fromEntries(
      Object.entries(fields).map(([name, decoder]) => [
        name,
        (decoder as Decoder<unknown>).decode(
          value[name],
          `${where}.${name}`,
          refuse,
        ),
      ]),
    ) as T;
  },
});

export const absentOr = <T>(decoder: Decoder<T>, otherwise: T): Decoder<T> => ({
  decode: (value, where, refuse) =>
    value === undefined || value === null
      ? otherwise
      : decoder.decode(value, where, refuse),
});

export const allowedFields = {
  squashMergeAllowed: absentOr<boolean | null>(flag, null),
  mergeCommitAllowed: absentOr<boolean | null>(flag, null),
  rebaseMergeAllowed: absentOr<boolean | null>(flag, null),
};

export const nodes = <T>(decoder: Decoder<T>): Decoder<readonly T[]> => {
  const page = shape<{ readonly nodes: readonly T[] }>({
    nodes: list(decoder),
  });
  return {
    decode: (value, where, refuse) => page.decode(value, where, refuse).nodes,
  };
};

const oneOf = <T extends string>(
  choices: readonly T[],
  otherwise: T,
): Decoder<T> => ({
  decode: (value, where, refuse) => {
    const named = text.decode(value, where, refuse);
    return (choices as readonly string[]).includes(named)
      ? (named as T)
      : otherwise;
  },
});

export const queueEntry = shape<{ readonly position: number }>({
  position: whole,
});

const rawAuthor = shape<{
  readonly __typename: string;
  readonly login: string;
}>({ __typename: text, login: text });

const authorOf = (
  raw: { readonly __typename: string; readonly login: string } | null,
): Author =>
  raw === null
    ? { login: "ghost", bot: false }
    : { login: raw.login, bot: raw.__typename === "Bot" };

const author: Decoder<Author> = {
  decode: (value, where, refuse) =>
    authorOf(absentOr(rawAuthor, null).decode(value, where, refuse)),
};

const knownAuthor: Decoder<Author | null> = {
  decode: (value, where, refuse) => {
    const raw = absentOr(rawAuthor, null).decode(value, where, refuse);
    return raw === null ? null : authorOf(raw);
  },
};

const reviewState = words<ReviewState>([
  "APPROVED",
  "CHANGES_REQUESTED",
  "COMMENTED",
  "DISMISSED",
  "PENDING",
]);

export type PageStart = {
  readonly hasPreviousPage: boolean;
  readonly startCursor: string | null;
};

export type Paged<T> = {
  readonly nodes: readonly T[];
  readonly pageInfo: PageStart | null;
};

export const paged = <T>(decoder: Decoder<T>): Decoder<Paged<T>> =>
  shape<Paged<T>>({
    nodes: list(decoder),
    pageInfo: absentOr(
      shape<PageStart>({
        hasPreviousPage: flag,
        startCursor: absentOr(text, null),
      }),
      null,
    ),
  });

export const isWhole = <T>(list: Paged<T>): boolean =>
  list.pageInfo !== null && !list.pageInfo.hasPreviousPage;

const association = absentOr(
  oneOf<Association>(["OWNER", "MEMBER", "COLLABORATOR"], "OTHER"),
  "OTHER",
);

export const reviewsIn = (page: Paged<Review | null>): readonly Review[] =>
  page.nodes.filter((one) => one !== null);

type Written = {
  readonly totalCount: number;
  readonly nodes: readonly { readonly replyTo: Json }[];
};

const onlyWrapsThreadReplies = (raw: {
  readonly state: ReviewState;
  readonly body: string;
  readonly comments: Written | null;
}): boolean =>
  raw.state === "COMMENTED" &&
  raw.body.trim() === "" &&
  raw.comments !== null &&
  raw.comments.nodes.length === raw.comments.totalCount &&
  raw.comments.nodes.every((one) => one.replyTo !== null);

export const review: Decoder<Review | null> = {
  decode: (value, where, refuse) => {
    const raw = shape<{
      readonly id: string;
      readonly author: Author | null;
      readonly authorAssociation: Association;
      readonly state: ReviewState;
      readonly submittedAt: string | null;
      readonly body: string;
      readonly commit: { readonly oid: string } | null;
      readonly comments: Written | null;
    }>({
      id: text,
      author: knownAuthor,
      authorAssociation: association,
      state: reviewState,
      submittedAt: absentOr(text, null),
      body: text,
      commit: absentOr(shape<{ readonly oid: string }>({ oid: text }), null),
      comments: absentOr(
        shape<Written>({
          totalCount: whole,
          nodes: list(
            shape<{ readonly replyTo: Json }>({
              replyTo: absentOr(json, null),
            }),
          ),
        }),
        null,
      ),
    }).decode(value, where, refuse);
    if (onlyWrapsThreadReplies(raw)) return null;
    return {
      id: raw.id,
      by: raw.author,
      association: raw.authorAssociation,
      state: raw.state,
      submittedAt: raw.submittedAt,
      head: raw.commit?.oid ?? null,
      body: raw.body,
    };
  },
};

export const dismissal: Decoder<Dismissal | null> = {
  decode: (value, where, refuse) => {
    const raw = shape<{
      readonly actor: Author | null;
      readonly dismissalMessage: string | null;
      readonly previousReviewState: ReviewState;
      readonly pullRequestCommit: { readonly id: string } | null;
      readonly review: { readonly id: string } | null;
    }>({
      actor: knownAuthor,
      dismissalMessage: absentOr(text, null),
      previousReviewState: reviewState,
      pullRequestCommit: absentOr(
        shape<{ readonly id: string }>({ id: text }),
        null,
      ),
      review: absentOr(shape<{ readonly id: string }>({ id: text }), null),
    }).decode(value, where, refuse);
    return raw.review === null
      ? null
      : {
          review: raw.review.id,
          by: raw.actor,
          was: raw.previousReviewState,
          byPush: raw.pullRequestCommit !== null,
          // This marker can require confirmation, never confer it.
          ...(raw.dismissalMessage?.startsWith(HERE) ? { viaTend: true } : {}),
        };
  },
};

export type WorkflowRun = {
  readonly workflow: string;
  readonly event: string;
  readonly number: number;
};

export type Check =
  | {
      readonly kind: "run";
      readonly name: string;
      readonly status: string;
      readonly conclusion: string | null;
      readonly startedAt: string | null;
      readonly completedAt: string | null;
      readonly by: string | null;
      readonly suite: number | null;
      readonly run: WorkflowRun | null;
      /** Whether GitHub merges only once it passes, or null where it does not say. */
      readonly required: boolean | null;
    }
  | {
      readonly kind: "status";
      readonly context: string;
      readonly state: string;
      readonly by: string | null;
      readonly required: boolean | null;
    };

type RawWorkflowRun = {
  readonly runNumber: number;
  readonly event: string;
  readonly workflow: { readonly id: string } | null;
};

type RawSuite = {
  readonly databaseId: number | null;
  readonly app: { readonly slug: string } | null;
  readonly workflowRun: RawWorkflowRun | null;
};

const rawSuite = shape<RawSuite>({
  databaseId: absentOr(whole, null),
  app: absentOr(shape({ slug: text }), null),
  workflowRun: absentOr(
    shape<RawWorkflowRun>({
      runNumber: whole,
      event: text,
      workflow: absentOr(shape({ id: text }), null),
    }),
    null,
  ),
});

const workflowRunOf = (raw: RawWorkflowRun | null): WorkflowRun | null =>
  raw === null || raw.workflow === null
    ? null
    : { workflow: raw.workflow.id, event: raw.event, number: raw.runNumber };

const check: Decoder<Check> = {
  decode: (value, where, refuse) => {
    const typed = shape<{ readonly __typename: string }>({
      __typename: text,
    }).decode(value, where, refuse);
    if (typed.__typename === "StatusContext") {
      const status = shape<{
        readonly context: string;
        readonly state: string;
        readonly creator: { readonly login: string } | null;
        readonly isRequired: boolean | null;
      }>({
        context: text,
        state: text,
        isRequired: absentOr(flag, null),
        creator: absentOr(shape({ login: text }), null),
      }).decode(value, where, refuse);
      return {
        kind: "status",
        context: status.context,
        state: status.state,
        by: status.creator?.login ?? null,
        required: status.isRequired,
      };
    }
    const run = shape<{
      readonly name: string;
      readonly status: string;
      readonly conclusion: string | null;
      readonly startedAt: string | null;
      readonly completedAt: string | null;
      readonly checkSuite: RawSuite | null;
      readonly isRequired: boolean | null;
    }>({
      name: text,
      status: text,
      conclusion: absentOr(text, null),
      startedAt: absentOr(text, null),
      completedAt: absentOr(text, null),
      checkSuite: absentOr(rawSuite, null),
      isRequired: absentOr(flag, null),
    }).decode(value, where, refuse);
    const suite = run.checkSuite;
    return {
      kind: "run",
      name: run.name,
      status: run.status,
      conclusion: run.conclusion,
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      by: suite?.app?.slug ?? null,
      suite: suite?.databaseId ?? null,
      run: workflowRunOf(suite?.workflowRun ?? null),
      required: run.isRequired,
    };
  },
};

export type Rollup = {
  readonly state: string;
  readonly contexts: {
    readonly cut: boolean;
    readonly after?: string | null;
    readonly total?: number | null;
    readonly checks: readonly Check[];
  } | null;
};

type PageEnd = {
  readonly hasNextPage: boolean;
  readonly endCursor: string | null;
};

export const rollup: Decoder<Rollup> = {
  decode: (value, where, refuse) => {
    const raw = shape<{
      readonly state: string;
      readonly contexts: {
        readonly pageInfo: PageEnd;
        readonly totalCount: number | null;
        readonly nodes: readonly Check[];
      } | null;
    }>({
      state: text,
      contexts: absentOr(
        shape({
          pageInfo: shape<PageEnd>({
            hasNextPage: flag,
            endCursor: absentOr(text, null),
          }),
          totalCount: absentOr(whole, null),
          nodes: list(check),
        }),
        null,
      ),
    }).decode(value, where, refuse);
    if (raw.contexts === null) return { state: raw.state, contexts: null };
    const { pageInfo, totalCount, nodes } = raw.contexts;
    return {
      state: raw.state,
      contexts: {
        cut: pageInfo.hasNextPage,
        after: pageInfo.hasNextPage ? pageInfo.endCursor : null,
        total: totalCount,
        checks: nodes,
      },
    };
  },
};

export type HeadCommit = {
  readonly oid: string | null;
  readonly at: string | null;
  readonly rollup: Rollup | null;
};

export const headCommit: Decoder<HeadCommit> = {
  decode: (value, where, refuse) => {
    const commits = nodes(
      shape<{
        readonly commit: {
          readonly oid: string | null;
          readonly committedDate: string | null;
          readonly statusCheckRollup: Rollup | null;
        };
      }>({
        commit: shape({
          oid: absentOr(text, null),
          committedDate: absentOr(text, null),
          statusCheckRollup: absentOr(rollup, null),
        }),
      }),
    ).decode(value, where, refuse);
    const commit = commits[0]?.commit ?? null;
    return {
      oid: commit?.oid ?? null,
      at: commit?.committedDate ?? null,
      rollup: commit?.statusCheckRollup ?? null,
    };
  },
};

export type RawPull = {
  readonly id: string;
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly url: string;
  readonly author: Author;
  readonly authorAssociation: Association;
  readonly isCrossRepository: boolean;
  readonly labels: readonly { readonly name: string }[];
  readonly headRefOid: string;
  readonly headRefName: string;
  readonly baseRefName: string;
  readonly baseRefOid: string;
  readonly state: keyof typeof PULL_STATES;
  readonly mergedAt: string | null;
  readonly mergedBy: { readonly login: string } | null;
  readonly closedAt: string | null;
  readonly isDraft: boolean;
  readonly mergeable: Mergeable;
  readonly reviewDecision: Decision | null;
  readonly isMergeQueueEnabled: boolean;
  readonly mergeQueueEntry: { readonly position: number } | null;
  readonly autoMergeRequest: Json;
  readonly drafts: Drafts;
  readonly commits: HeadCommit;
  readonly reviewRequests: Requests;
  readonly reviews: Paged<Review | null>;
  readonly timelineItems: Paged<Dismissal | null> | null;
  readonly comments: Paged<Comment>;
  readonly reviewThreads: Paged<RawThread>;
  readonly files: Changed | null;
};

/** What GitHub logged, oldest first; whole is false when it is only the end of the log. */
export type Logged<Entry extends { readonly id: string }> = {
  readonly log: readonly Entry[];
  readonly whole: boolean;
};

/** Kept for readers of older pr.view answers. New looks no longer request the arming history. */
export type Arms = Logged<{ readonly id: string; readonly ends: boolean }>;

/** Each time a pull request was made a draft, or marked ready. */
export type Drafts = Logged<{ readonly id: string; readonly ready: boolean }>;

const NO_LOG: Logged<never> = { log: [], whole: false };

/** What was logged after an entry, or since the start where after is null; null where the log does not reach back to it. */
export const loggedSince = <Entry extends { readonly id: string }>(
  { log, whole }: Logged<Entry>,
  after: string | null,
): readonly Entry[] | null => {
  if (after === null) return whole ? log : null;
  const at = log.findIndex((one) => one.id === after);
  return at < 0 ? null : log.slice(at + 1);
};

const draftsLog: Decoder<Drafts> = {
  decode: (value, where, refuse) => {
    const raw = shape<{
      readonly nodes: readonly {
        readonly __typename: string;
        readonly id: string;
      }[];
      readonly pageInfo: { readonly hasPreviousPage: boolean };
    }>({
      nodes: list(
        shape<{ readonly __typename: string; readonly id: string }>({
          __typename: text,
          id: text,
        }),
      ),
      pageInfo: shape<{ readonly hasPreviousPage: boolean }>({
        hasPreviousPage: flag,
      }),
    }).decode(value, where, refuse);
    return {
      log: raw.nodes.map((one) => ({
        id: one.id,
        ready: one.__typename === "ReadyForReviewEvent",
      })),
      whole: !raw.pageInfo.hasPreviousPage,
    };
  },
};

/** The paths a pull request changes; whole is false when GitHub listed only the first of them. */
export type Changed = {
  readonly paths: readonly string[];
  readonly whole: boolean;
  /** One of them moved, from a path GitHub names only in the full list. */
  readonly moved: boolean;
};

const changedFiles: Decoder<Changed> = {
  decode: (value, where, refuse) => {
    const raw = shape<{
      readonly nodes: readonly {
        readonly path: string;
        readonly changeType: string;
      }[];
      readonly pageInfo: { readonly hasNextPage: boolean };
    }>({
      nodes: list(
        shape<{ readonly path: string; readonly changeType: string }>({
          path: text,
          changeType: text,
        }),
      ),
      pageInfo: shape<{ readonly hasNextPage: boolean }>({ hasNextPage: flag }),
    }).decode(value, where, refuse);
    return {
      paths: raw.nodes.map((one) => one.path),
      whole: !raw.pageInfo.hasNextPage,
      moved: raw.nodes.some((one) => one.changeType === "RENAMED"),
    };
  },
};

export const comment: Decoder<Comment> = {
  decode: (value, where, refuse) => {
    const raw = shape<{
      readonly id: string;
      readonly author: Author;
      readonly authorAssociation: Association;
      readonly body: string;
      readonly createdAt: string | null;
      readonly lastEditedAt: string | null;
    }>({
      id: text,
      author,
      authorAssociation: association,
      body: text,
      createdAt: absentOr(text, null),
      lastEditedAt: absentOr(text, null),
    }).decode(value, where, refuse);
    return {
      id: raw.id,
      by: raw.author,
      association: raw.authorAssociation,
      body: raw.body,
      at: raw.createdAt,
      edited: raw.lastEditedAt,
    };
  },
};

const SEVERITY_BADGE = /\bP([123])(?: Badge|-)/;

export const severityOf = (body: string): Severity | null => {
  const badge = SEVERITY_BADGE.exec(body);
  return badge === null ? null : (`P${badge[1]}` as Severity);
};

type Opening = {
  readonly author: Author;
  readonly authorAssociation: Association;
  readonly body: string;
  readonly pullRequestReview: { readonly state: ReviewState } | null;
};

type Said = { readonly author: Author; readonly body: string };

const replyWords = (reply: Said): readonly string[] => [
  ...`\n\n@${reply.author.login} replied:\n${quoted(reply.body)}`,
];

const unshownWords = (count: number): readonly string[] =>
  count === 0
    ? []
    : [...`\n\n(${count} ${count === 1 ? "reply" : "replies"} not shown)`];

const latestFitting = (
  said: readonly (readonly string[])[],
  room: number,
): readonly (readonly string[])[] => {
  const from = said.findIndex(
    (_, at) =>
      said.slice(at).reduce((used, one) => used + one.length, 0) <= room,
  );
  if (from !== -1) return said.slice(from);
  const latest = said.at(-1);
  return latest === undefined ? [] : [latest.slice(0, room)];
};

const threadWords = (
  opening: string,
  replies: readonly Said[],
  unfetched: number,
): { readonly words: string; readonly cut: boolean } => {
  const start = [...quoted(opening)];
  const said = replies.map(replyWords);
  const whole = start.length + said.reduce((used, one) => used + one.length, 0);
  if (unfetched === 0 && whole <= THREAD_WORDS_AT_MOST)
    return { words: [...start, ...said.flat()].join(""), cut: false };
  const room =
    THREAD_WORDS_AT_MOST -
    Math.min(start.length, THREAD_WORDS_AT_MOST / 2) -
    unshownWords(unfetched + replies.length).length;
  const kept = latestFitting(said, room);
  const gap = unshownWords(unfetched + said.length - kept.length);
  const after = [...gap, ...kept.flat()];
  return {
    words: [
      ...start.slice(0, THREAD_WORDS_AT_MOST - after.length),
      ...after,
    ].join(""),
    cut: true,
  };
};

export const thread: Decoder<RawThread> = {
  decode: (value, where, refuse) => {
    const raw = shape<{
      readonly id: string;
      readonly isResolved: boolean;
      readonly path: string | null;
      readonly line: number | null;
      readonly comments: {
        readonly totalCount: number;
        readonly nodes: readonly Opening[];
      };
      readonly latest: readonly Said[];
    }>({
      id: text,
      isResolved: flag,
      path: absentOr(text, null),
      line: absentOr(whole, null),
      comments: shape<{
        readonly totalCount: number;
        readonly nodes: readonly Opening[];
      }>({
        totalCount: whole,
        nodes: list(
          shape<Opening>({
            author,
            authorAssociation: association,
            body: absentOr(text, ""),
            pullRequestReview: absentOr(
              shape<{ readonly state: ReviewState }>({ state: reviewState }),
              null,
            ),
          }),
        ),
      }),
      latest: nodes(shape<Said>({ author, body: absentOr(text, "") })),
    }).decode(value, where, refuse);
    const opening = raw.comments.nodes[0] ?? null;
    const openedBy = opening?.author ?? authorOf(null);
    const replies =
      raw.latest.length < raw.comments.totalCount
        ? raw.latest
        : raw.latest.slice(1);
    const words = threadWords(
      opening?.body ?? "",
      replies,
      Math.max(0, raw.comments.totalCount - 1 - replies.length),
    );
    return {
      id: raw.id,
      resolved: raw.isResolved,
      openedBy,
      association: opening?.authorAssociation ?? "OTHER",
      openedIn: opening?.pullRequestReview?.state ?? "COMMENTED",
      severity: severityOf(opening?.body ?? ""),
      lastBy: raw.latest.at(-1)?.author ?? openedBy,
      words: words.words,
      wordsCut: words.cut,
      replies: Math.max(0, raw.comments.totalCount - 1),
      path: raw.path,
      line: raw.line,
      said: replies,
    };
  },
};

export type RawHead = Pick<
  RawPull,
  | "title"
  | "reviewDecision"
  | "headRefOid"
  | "headRefName"
  | "baseRefName"
  | "baseRefOid"
  | "state"
  | "isDraft"
  | "mergeable"
  | "isCrossRepository"
  | "isMergeQueueEnabled"
  | "mergeQueueEntry"
  | "commits"
>;

const headFields = {
  title: text,
  reviewDecision: absentOr(words<Decision>(DECISIONS), null),
  headRefOid: text,
  headRefName: text,
  baseRefName: text,
  baseRefOid: text,
  state: words<keyof typeof PULL_STATES>(["OPEN", "CLOSED", "MERGED"]),
  isDraft: flag,
  mergeable: words<Mergeable>(["MERGEABLE", "CONFLICTING", "UNKNOWN"]),
  isCrossRepository: absentOr(flag, false),
  isMergeQueueEnabled: absentOr(flag, false),
  mergeQueueEntry: absentOr(queueEntry, null),
  commits: headCommit,
};

export const rawHead = shape<RawHead>(headFields);

type Org = { readonly login: string | null };

type Reviewer = {
  readonly __typename: string | null;
  readonly login: string | null;
  readonly slug: string | null;
  readonly organization: Org | null;
};

type Asked = { readonly requestedReviewer: Reviewer | null };

type Requests = {
  readonly nodes: readonly Asked[];
  readonly pageInfo: { readonly hasNextPage: boolean } | null;
};

const reviewer = shape<Reviewer>({
  __typename: absentOr(text, null),
  login: absentOr(text, null),
  slug: absentOr(text, null),
  organization: absentOr(shape<Org>({ login: absentOr(text, null) }), null),
});

const askedName = (asked: Reviewer | null): string | null => {
  if (asked === null) return null;
  if (asked.login !== null && asked.login.trim() === "") return null;
  if (asked.login !== null)
    return asked.__typename === "Bot" ? `${asked.login}[bot]` : asked.login;
  const org = asked.organization?.login ?? null;
  return asked.slug === null || org === null ? null : `${org}/${asked.slug}`;
};

const labelPage = shape<{
  readonly nodes: RawPull["labels"];
  readonly pageInfo: Requests["pageInfo"];
}>({
  nodes: list(shape<{ readonly name: string }>({ name: text })),
  pageInfo: absentOr(shape({ hasNextPage: flag }), null),
});

const allLabels: Decoder<RawPull["labels"]> = {
  decode: (value, where, refuse) => {
    const page = labelPage.decode(value, where, refuse);
    return page.pageInfo?.hasNextPage
      ? refuse(
          "GitHub returned only part of the labels. Tend cannot verify whether this is an ADR.",
        )
      : page.nodes;
  },
};

const requests = shape<Requests>({
  nodes: list(shape<Asked>({ requestedReviewer: absentOr(reviewer, null) })),
  pageInfo: absentOr(shape({ hasNextPage: flag }), null),
});

export const rawPull = (discussion: boolean): Decoder<RawPull> =>
  shape<RawPull>({
    ...headFields,
    id: absentOr(text, ""),
    number: whole,
    title: text,
    body: absentOr(text, ""),
    url: text,
    author,
    authorAssociation: association,
    isCrossRepository: absentOr(flag, false),
    labels: absentOr(allLabels, []),
    mergedAt: absentOr(text, null),
    mergedBy: absentOr(
      shape<{ readonly login: string }>({ login: text }),
      null,
    ),
    closedAt: absentOr(text, null),
    autoMergeRequest: absentOr({ decode: (value) => value as Json }, null),
    drafts: absentOr<Drafts>(draftsLog, NO_LOG),
    reviewRequests: requests,
    reviews: paged(review),
    timelineItems: absentOr(paged(dismissal), null),
    comments: discussion
      ? paged(comment)
      : { decode: () => ({ nodes: [], pageInfo: null }) },
    reviewThreads: discussion
      ? paged(thread)
      : { decode: () => ({ nodes: [], pageInfo: null }) },
    files: absentOr(changedFiles, null),
  });

export const compared: Decoder<number> = {
  decode: (value, where, refuse) =>
    shape<{ readonly behind_by: number }>({ behind_by: whole }).decode(
      value,
      where,
      refuse,
    ).behind_by,
};

export const restRuns: Decoder<{
  readonly total: number | null;
  readonly runs: readonly Check[];
}> = {
  decode: (value, where, refuse) => {
    type RestRun = {
      readonly name: string;
      readonly status: string;
      readonly conclusion: string | null;
      readonly started_at: string | null;
      readonly completed_at: string | null;
      readonly app: { readonly slug: string } | null;
      readonly check_suite: { readonly id: number } | null;
    };
    const raw = shape<{
      readonly total_count: number | null;
      readonly check_runs: readonly RestRun[];
    }>({
      total_count: absentOr(whole, null),
      check_runs: absentOr(
        list(
          shape<RestRun>({
            name: text,
            status: text,
            conclusion: absentOr(text, null),
            started_at: absentOr(text, null),
            completed_at: absentOr(text, null),
            app: absentOr(shape({ slug: text }), null),
            check_suite: absentOr(shape({ id: whole }), null),
          }),
        ),
        [],
      ),
    }).decode(value, where, refuse);
    return {
      total: raw.total_count,
      runs: raw.check_runs.map((run): Check => ({
        kind: "run",
        name: run.name,
        status: run.status.toUpperCase(),
        conclusion: run.conclusion?.toUpperCase() ?? null,
        startedAt: run.started_at,
        completedAt: run.completed_at,
        by: run.app?.slug ?? null,
        suite: run.check_suite?.id ?? null,
        run: null,
        required: null,
      })),
    };
  },
};

export const withRuns = (
  kept: Rollup | null,
  runs: readonly Check[],
  runsWhole: boolean,
): Rollup | null => {
  if (kept === null && runs.length === 0 && runsWhole) return kept;
  const cut = !runsWhole || kept?.contexts?.cut === true;
  return {
    state: kept?.state ?? "PENDING",
    contexts: { cut, checks: [...(kept?.contexts?.checks ?? []), ...runs] },
  };
};

const rollupCi = (state: string): Ci => {
  if (state === "SUCCESS") return "green";
  if (state === "FAILURE" || state === "ERROR") return "red";
  return "running";
};

const isComplete = (one: Extract<Check, { kind: "run" }>): boolean =>
  one.status === "COMPLETED" ||
  (one.conclusion !== null &&
    one.completedAt !== null &&
    one.completedAt.length > 0);

const ciOfCheck = (one: Check): Ci => {
  if (one.kind === "status") return rollupCi(one.state);
  if (!isComplete(one)) return "running";
  return one.conclusion === "SUCCESS" ||
    one.conclusion === "NEUTRAL" ||
    one.conclusion === "SKIPPED"
    ? "green"
    : "red";
};

const isSuccess = (one: Check): boolean =>
  one.kind === "status"
    ? one.state === "SUCCESS"
    : isComplete(one) && one.conclusion === "SUCCESS";

const worst = (states: readonly Ci[]): Ci =>
  (["red", "running"] as const).find((bad) => states.includes(bad)) ?? "green";

const nameOf = (one: Check): string =>
  one.kind === "run" ? one.name : one.context;

const lineOf = (run: WorkflowRun): string => `${run.workflow} ${run.event}`;

const withSuiteRuns = (checks: readonly Check[]): readonly Check[] => {
  const runs = new Map(
    checks.flatMap((one) =>
      one.kind === "run" && one.suite !== null && one.run !== null
        ? [[one.suite, one.run] as const]
        : [],
    ),
  );
  return checks.map((one) =>
    one.kind === "run" && one.run === null && one.suite !== null
      ? { ...one, run: runs.get(one.suite) ?? null }
      : one,
  );
};

const runOf = (one: Check): WorkflowRun | null =>
  one.kind === "run" ? one.run : null;

const newestRuns = (checks: readonly Check[]): ReadonlyMap<string, number> => {
  const newest = new Map<string, number>();
  checks.map(runOf).forEach((run) => {
    if (run !== null)
      newest.set(
        lineOf(run),
        Math.max(newest.get(lineOf(run)) ?? 0, run.number),
      );
  });
  return newest;
};

const pullJob = (one: Check): string | null => {
  if (one.kind !== "run" || one.by === null || one.run === null) return null;
  if (
    one.run.event !== "pull_request" &&
    one.run.event !== "pull_request_review"
  )
    return null;
  return JSON.stringify([one.by, one.run.workflow, one.name]);
};

const ofNewestRuns = (checks: readonly Check[]): readonly Check[] => {
  const named = withSuiteRuns(checks);
  const newest = newestRuns(named);
  const current = named.filter(
    (one) =>
      one.kind !== "run" ||
      one.run === null ||
      newest.get(lineOf(one.run)) === one.run.number,
  );
  const jobs = new Map<string, number>();
  for (const one of current) {
    const key = pullJob(one);
    const run = runOf(one);
    if (
      key !== null &&
      run !== null &&
      one.kind === "run" &&
      one.conclusion !== "SKIPPED"
    )
      jobs.set(key, Math.max(jobs.get(key) ?? 0, run.number));
  }
  return current.filter((one) => {
    if (
      one.kind !== "run" ||
      one.run === null ||
      one.conclusion !== "CANCELLED"
    )
      return true;
    const key = pullJob(one);
    return key === null || jobs.get(key) === one.run.number;
  });
};

export const suiteJob = (suite: number, name: string): string =>
  JSON.stringify([suite, name]);

export const supersededCancellations = (
  read: Rollup | null,
): ReadonlySet<string> => {
  const contexts = read?.contexts;
  if (
    !contexts ||
    contexts.cut ||
    (contexts.total != null && contexts.total !== contexts.checks.length)
  )
    return new Set();
  const runs = contexts.checks;
  const current = new Set(ofNewestRuns(runs));
  return new Set(
    runs.flatMap((one) =>
      one.kind === "run" &&
      one.suite !== null &&
      one.run !== null &&
      one.conclusion === "CANCELLED" &&
      !current.has(one)
        ? [suiteJob(one.suite, one.name)]
        : [],
    ),
  );
};

const keyOf = (one: Check): Check | string => {
  if (one.kind === "status")
    return JSON.stringify([one.kind, one.by, one.context]);
  if (one.run !== null || one.suite !== null) return one;
  return JSON.stringify([one.kind, one.by, one.name]);
};

const isNewer = (one: Check, than: Check): boolean => {
  if (one.kind === "status" || than.kind === "status") return true;
  if (one.startedAt === null && !isComplete(one)) return true;
  if (than.startedAt === null && !isComplete(than)) return false;
  const started = (one.startedAt ?? "").localeCompare(than.startedAt ?? "");
  if (started !== 0) return started > 0;
  if (isComplete(one) !== isComplete(than)) return !isComplete(one);
  return (one.completedAt ?? "") >= (than.completedAt ?? "");
};

const latestOf = (checks: readonly Check[]): readonly Check[] => {
  const latest = new Map<Check | string, Check>();
  checks.forEach((one) => {
    const key = keyOf(one);
    const seen = latest.get(key);
    if (seen === undefined || isNewer(one, seen)) latest.set(key, one);
  });
  return [...latest.values()];
};

const namesIn = (latest: readonly Check[], ci: Ci): readonly string[] =>
  [
    ...new Set(latest.filter((one) => ciOfCheck(one) === ci).map(nameOf)),
  ].sort();

const seenOf = (one: Check): CheckSeen => ({
  name: nameOf(one),
  by: one.by,
  ci: ciOfCheck(one),
});

export type RedCheck = { readonly name: string; readonly at: string | null };

export const redChecksOf = (read: Rollup | null): readonly RedCheck[] =>
  read?.contexts == null
    ? []
    : latestOf(ofNewestRuns(read.contexts.checks))
        .filter((one) => ciOfCheck(one) === "red")
        .map((one) => ({
          name: nameOf(one),
          at: one.kind === "run" ? one.completedAt : null,
        }));

// Where GitHub requires none of them it does not say which matter, so every red one counts.
const optionalRedIn = (latest: readonly Check[]): readonly string[] => {
  const failed = namesIn(latest, "red");
  const counts = latest.some(
    (one) => one.required !== false && failed.includes(nameOf(one)),
  );
  return counts || !latest.some((one) => one.required === true) ? [] : failed;
};

export const ciOf = (
  read: Rollup | null,
): {
  readonly ci: Ci | null;
  readonly passed: readonly string[];
  readonly succeeded: readonly string[];
  readonly failed: readonly string[];
  readonly optionalRed: readonly string[];
  readonly checks: readonly CheckSeen[] | null;
} => {
  const none = {
    passed: [],
    succeeded: [],
    failed: [],
    optionalRed: [],
    checks: null,
  };
  if (read === null) return { ci: null, ...none };
  if (
    read.contexts === null ||
    (!read.contexts.cut && read.contexts.checks.length === 0)
  )
    return { ci: rollupCi(read.state), ...none };
  const latest = latestOf(ofNewestRuns(read.contexts.checks));
  if (read.contexts.cut)
    return {
      ci: worst([
        "running",
        ...read.contexts.checks.map(ciOfCheck),
        rollupCi(read.state),
      ]),
      ...none,
      failed: namesIn(latest, "red"),
    };
  const notPassed = new Set(
    latest.filter((one) => ciOfCheck(one) !== "green").map(nameOf),
  );
  const passed = namesIn(latest, "green").filter(
    (name) => !notPassed.has(name),
  );
  return {
    ci: worst(latest.map(ciOfCheck)),
    passed,
    succeeded: passed.filter((name) =>
      latest.every((one) => nameOf(one) !== name || isSuccess(one)),
    ),
    failed: namesIn(latest, "red"),
    optionalRed: optionalRedIn(latest),
    checks: latest.map(seenOf),
  };
};

/** Whether a check still runs, which a red one beside it hides in ci. */
export const checksStillRun = ({ checks }: Pick<PrFacts, "checks">): boolean =>
  checks?.some((one) => one.ci === "running") === true;

export const factsOf = (
  raw: RawPull,
  tend: string | null,
  defaultBranch: string | null,
  behindBase: number | null,
  mergeMethods: readonly MergeMethod[] | null,
): PrFacts => {
  const { ci, passed, succeeded, failed, optionalRed, checks } = ciOf(
    raw.commits.rollup,
  );
  const dismissals =
    raw.timelineItems?.nodes.filter((one): one is Dismissal => one !== null) ??
    [];
  const requested = raw.reviewRequests.nodes.map((asked) =>
    askedName(asked.requestedReviewer),
  );
  return {
    id: raw.id,
    number: raw.number,
    title: raw.title,
    body: raw.body,
    url: raw.url,
    author: raw.author,
    association: raw.authorAssociation,
    fork: raw.isCrossRepository,
    labels: raw.labels.map((label) => label.name),
    head: raw.headRefOid,
    headAt: raw.commits.at,
    headRef: raw.headRefName,
    baseRef: raw.baseRefName,
    baseHead: raw.baseRefOid,
    defaultBranch,
    behindBase,
    state: PULL_STATES[raw.state],
    endedAt: raw.mergedAt ?? raw.closedAt,
    mergedBy: raw.mergedBy?.login ?? null,
    draft: raw.isDraft,
    mergeable: raw.mergeable,
    decision: raw.reviewDecision,
    mergeQueue: raw.isMergeQueueEnabled,
    queuePosition: raw.mergeQueueEntry?.position ?? null,
    autoMerge: raw.autoMergeRequest !== null,
    autoMergeMethod: methodOf(raw.autoMergeRequest),
    arms: NO_LOG,
    drafts: raw.drafts,
    mergeMethods,
    ci,
    passedChecks: passed,
    succeededChecks: succeeded,
    failedChecks: failed,
    optionalRed,
    askedChecks: [],
    approvalChecks: [],
    checks,
    requestedReviewers: requested.filter(
      (name): name is string => name !== null,
    ),
    reviews: reviewsIn(raw.reviews),
    dismissals,
    tend,
    whole:
      tend !== null &&
      isWhole(raw.reviews) &&
      raw.timelineItems !== null &&
      isWhole(raw.timelineItems) &&
      raw.reviewRequests.pageInfo?.hasNextPage !== true &&
      !requested.includes(null),
    comments: raw.comments.nodes,
    threads: raw.reviewThreads.nodes.map(({ said, ...one }) => ({
      ...one,
      tendSaid:
        said.filter((reply) => signedInAs(tend, reply.author)).at(-1)?.body ??
        null,
    })),
    changed: raw.files,
  };
};

const keptAuthor = struct<Author>({ login: text, bot: flag });

const keptAssociation = words<Association>([
  "OWNER",
  "MEMBER",
  "COLLABORATOR",
  "OTHER",
]);

const keptReviewWhole = struct<Review>({
  id: text,
  by: nullable(keptAuthor),
  association: keptAssociation,
  state: reviewState,
  submittedAt: nullable(text),
  head: nullable(text),
  body: text,
});

const keptReview: Decoder<Review> = {
  decode: (value, where, refuse) =>
    keptReviewWhole.decode(
      isRecord(value) ? { submittedAt: null, ...value } : value,
      where,
      refuse,
    ),
};

const severity = words<Severity>(["P1", "P2", "P3"]);

const keptThreadWhole = struct<Thread>({
  id: text,
  resolved: flag,
  openedBy: keptAuthor,
  association: keptAssociation,
  openedIn: reviewState,
  severity: nullable(severity),
  lastBy: keptAuthor,
  words: text,
  wordsCut: flag,
  replies: whole,
  path: nullable(text),
  line: nullable(whole),
  tendSaid: nullable(text),
});

const THREAD_ADDED_SINCE_FIRST: Pick<
  Thread,
  | "words"
  | "wordsCut"
  | "replies"
  | "path"
  | "line"
  | "association"
  | "tendSaid"
> = {
  words: "",
  wordsCut: false,
  replies: 0,
  path: null,
  line: null,
  association: "OTHER",
  tendSaid: null,
};

const COMMENT_ADDED_SINCE_FIRST: Pick<Comment, "association" | "edited"> = {
  association: "OTHER",
  edited: null,
};

const keptComment = filledSince(
  COMMENT_ADDED_SINCE_FIRST,
  struct<Comment>({
    id: text,
    by: keptAuthor,
    association: keptAssociation,
    body: text,
    at: nullable(text),
    edited: nullable(text),
  }),
);

const keptThread: Decoder<Thread> = {
  decode: (value, where, refuse) =>
    keptThreadWhole.decode(
      isRecord(value) ? { ...THREAD_ADDED_SINCE_FIRST, ...value } : value,
      where,
      refuse,
    ),
};

const keptWhole: Decoder<PrFacts> = struct<PrFacts>({
  id: text,
  number: whole,
  title: text,
  body: text,
  url: text,
  author: keptAuthor,
  association: keptAssociation,
  fork: flag,
  labels: list(text),
  head: text,
  headAt: nullable(text),
  headRef: text,
  baseRef: text,
  baseHead: text,
  defaultBranch: nullable(text),
  behindBase: nullable(whole),
  state: words<PullState>(["open", "closed", "merged"]),
  endedAt: nullable(text),
  mergedBy: nullable(text),
  draft: flag,
  mergeable: words<Mergeable>(["MERGEABLE", "CONFLICTING", "UNKNOWN"]),
  decision: nullable(words<Decision>(DECISIONS)),
  mergeQueue: flag,
  queuePosition: nullable(whole),
  autoMerge: flag,
  autoMergeMethod: nullable(words<MergeMethod>(MERGE_METHODS)),
  arms: struct<Arms>({
    log: list(struct<Arms["log"][number]>({ id: text, ends: flag })),
    whole: flag,
  }),
  drafts: struct<Drafts>({
    log: list(struct<Drafts["log"][number]>({ id: text, ready: flag })),
    whole: flag,
  }),
  mergeMethods: nullable(list(words<MergeMethod>(MERGE_METHODS))),
  ci: nullable(words<Ci>(["green", "red", "running"])),
  passedChecks: list(text),
  succeededChecks: list(text),
  failedChecks: list(text),
  optionalRed: list(text),
  askedChecks: list(text),
  approvalChecks: list(text),
  checks: nullable(
    list(
      struct<CheckSeen>({
        name: text,
        by: nullable(text),
        ci: words<Ci>(["green", "red", "running"]),
      }),
    ),
  ),
  requestedReviewers: list(text),
  reviews: list(keptReview),
  dismissals: list(
    filledSince(
      {
        confirmedByPerson: null,
        madeByTend: false,
        unread: [],
        viaTend: false,
        byPush: false,
      },
      struct<Dismissal>({
        review: text,
        by: nullable(keptAuthor),
        was: reviewState,
        byPush: flag,
        confirmedByPerson: nullable(flag),
        madeByTend: flag,
        unread: list(text),
        viaTend: flag,
      }),
    ),
  ),
  tend: nullable(text),
  whole: flag,
  comments: list(keptComment),
  threads: list(keptThread),
  changed: nullable(
    struct<Changed>({ paths: list(text), whole: flag, moved: flag }),
  ),
});

const ADDED_SINCE_FIRST: Pick<
  PrFacts,
  | "body"
  | "behindBase"
  | "decision"
  | "succeededChecks"
  | "failedChecks"
  | "optionalRed"
  | "askedChecks"
  | "approvalChecks"
  | "checks"
  | "autoMergeMethod"
  | "arms"
  | "drafts"
  | "mergeMethods"
  | "endedAt"
  | "mergedBy"
  | "mergeQueue"
  | "changed"
> = {
  changed: null,
  body: "",
  behindBase: null,
  decision: null,
  succeededChecks: [],
  failedChecks: [],
  optionalRed: [],
  askedChecks: [],
  approvalChecks: [],
  checks: null,
  autoMergeMethod: null,
  arms: NO_LOG,
  drafts: NO_LOG,
  mergeMethods: null,
  endedAt: null,
  mergedBy: null,
  mergeQueue: false,
};

// Only for the direct response from the trusted pr.view call.
export const viewFacts: Decoder<PrFacts> = {
  decode: (value, where, refuse) =>
    keptWhole.decode(
      isRecord(value) ? { ...ADDED_SINCE_FIRST, ...value } : value,
      where,
      refuse,
    ),
};

export const mention = (who: Author | null): string =>
  who === null ? "a reviewer GitHub does not name" : `@${who.login}`;

const CUT = `only part of it is shown, at most ${THREAD_WORDS_AT_MOST.toLocaleString("en")} characters: the start of its opening, then how many replies are not shown, then its latest replies whole; the whole thread is on GitHub`;

type Place = {
  readonly where: string;
  readonly words: string;
  readonly cut: boolean;
  readonly to: string;
};

type ReviewKind = "comment-review" | "approval" | "change";

export type ReviewPlaces = { readonly [K in ReviewKind]: string };

export const AT_ANY_HEAD: ReviewPlaces = {
  "comment-review": "a review",
  approval: "the review that approved it",
  change: "a review that requested changes",
};

const isReviewKind = (kind: string): kind is ReviewKind =>
  kind === "comment-review" || kind === "approval" || kind === "change";

const placeOf = (
  facts: PrFacts,
  places: ReviewPlaces,
  kind: string,
  id: string,
): Place | null => {
  if (isReviewKind(kind)) {
    const review = facts.reviews.find((one) => one.id === id);
    if (review !== undefined)
      return {
        where: places[kind],
        words: review.body,
        cut: false,
        to: mention(review.by),
      };
  }
  const comment =
    kind === "comment"
      ? (facts.comments.find((one) => one.id === id) ?? null)
      : null;
  if (comment !== null)
    return {
      where: "the pull request's conversation",
      words: comment.body,
      cut: false,
      to: mention(comment.by),
    };
  const thread =
    kind === "thread"
      ? (facts.threads.find((one) => one.id === id) ?? null)
      : null;
  if (thread === null) return null;
  const to = mention(thread.openedBy);
  if (thread.path === null)
    return {
      where: "a review thread",
      words: thread.words,
      cut: thread.wordsCut,
      to,
    };
  return {
    where:
      thread.line === null ? thread.path : `${thread.path} line ${thread.line}`,
    words: thread.words,
    cut: thread.wordsCut,
    to,
  };
};

export type FindingShown = {
  readonly id: string;
  readonly by: string;
  readonly where: string;
  readonly words: string;
  readonly cut: string | null;
};

export const foundOf = (
  facts: PrFacts,
  places: ReviewPlaces,
  finding: string,
): { readonly to: string; readonly shown: FindingShown } | null => {
  const split = finding.indexOf(":");
  const place = placeOf(
    facts,
    places,
    finding.slice(0, split),
    finding.slice(split + 1),
  );
  return place === null
    ? null
    : {
        to: place.to,
        shown: {
          id: finding,
          by: place.to,
          where: place.where,
          words: place.words,
          cut: place.cut ? CUT : null,
        },
      };
};

export const findingWords = (
  link: string,
  shown: FindingShown,
  extra: readonly string[],
): string =>
  [
    `Pull request: ${link}`,
    ...extra,
    `Written by ${shown.by} in ${shown.where}.`,
    ...(shown.cut === null ? [] : [`Cut: ${shown.cut}`]),
    "",
    shown.words,
  ].join("\n");
