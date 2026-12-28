import {
  filledSince,
  flag,
  isRecord,
  list,
  nullable,
  text,
  whole,
  type Decoder,
} from "tend";

export type Author = { readonly login: string; readonly bot: boolean };

export type Review = {
  readonly by: Author | null;
  readonly state: string;
  readonly head: string | null;
  readonly submittedAt: string | null;
};

export type Comment = {
  readonly id: string;
  readonly by: Author;
  readonly body: string;
  readonly at: string | null;
};

export type Facts = {
  readonly number: number;
  readonly url: string;
  readonly title: string;
  readonly head: string;
  readonly headRef: string;
  readonly fork: boolean;
  readonly state: string;
  readonly author: Author;
  readonly tend: string | null;
  readonly draft: boolean;
  readonly labels: readonly string[];
  readonly baseRef: string;
  readonly mergeable: string;
  readonly decision: string | null;
  readonly ci: string | null;
  readonly failedChecks: readonly string[];
  readonly requestedReviewers: readonly string[];
  readonly reviews: readonly Review[];
  readonly comments: readonly Comment[];
};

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

const author = shape<Author>({ login: text, bot: flag });

export const facts = shape<Facts>({
  number: whole,
  url: text,
  title: text,
  head: text,
  headRef: text,
  fork: flag,
  state: text,
  author,
  tend: nullable(text),
  draft: flag,
  labels: list(text),
  baseRef: text,
  mergeable: text,
  decision: nullable(text),
  ci: nullable(text),
  failedChecks: list(text),
  requestedReviewers: list(text),
  reviews: list(
    filledSince(
      { submittedAt: null },
      shape<Review>({
        by: nullable(author),
        state: text,
        head: nullable(text),
        submittedAt: nullable(text),
      }),
    ),
  ),
  comments: list(
    filledSince(
      { at: null },
      shape<Comment>({ id: text, by: author, body: text, at: nullable(text) }),
    ),
  ),
});

/** The label leaves it to the person, whose review it waits on. */
export type Labelled = {
  readonly kind: "labelled";
  readonly label: string;
  readonly holds: boolean;
  readonly verdicts: number;
};

export type Intake =
  | { readonly kind: "out" }
  | { readonly kind: "unknown" }
  | { readonly kind: "conflicts"; readonly base: string }
  | { readonly kind: "failing"; readonly checks: readonly string[] }
  | Labelled
  | {
      readonly kind: "review";
      readonly round: number;
      readonly asks: readonly string[];
    };

const OUT: Intake = { kind: "out" };

const REASK = /\bre-?review\b|\banother round\b|\breview again\b/i;

const VERDICTS = ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"];

const loginKey = (login: string): string =>
  login.toLowerCase().replace(/\[bot\]$/, "");

const same = (one: string, other: string): boolean =>
  loginKey(one) === loginKey(other);

export const isBot = (author: Author): boolean =>
  author.bot || author.login.toLowerCase().endsWith("[bot]");

export const byTend = (by: Author | null, tend: string): boolean =>
  by !== null && !isBot(by) && same(by.login, tend);

const mentions = (body: string, login: string): boolean =>
  body
    .toLowerCase()
    .split(/[^a-z0-9@_[\]-]+/)
    .includes(`@${loginKey(login)}`);

export const asksOf = (
  one: Facts,
  owner: string,
  taken: readonly string[],
): readonly string[] =>
  one.comments
    .filter(
      (comment) =>
        same(comment.by.login, one.author.login) &&
        mentions(comment.body, owner) &&
        REASK.test(comment.body) &&
        !taken.includes(comment.id),
    )
    .map((comment) => comment.id);

export const isOurs = (one: Facts, owner: string): boolean =>
  one.state === "open" &&
  !one.draft &&
  !isBot(one.author) &&
  !same(one.author.login, owner);

export const roundAt = (one: Facts): number =>
  one.reviews.filter(
    (review) =>
      one.tend !== null &&
      byTend(review.by, one.tend) &&
      review.state !== "PENDING" &&
      review.head === one.head,
  ).length;

const isSince = (at: string | null, verdict: Review | undefined): boolean =>
  verdict === undefined ||
  verdict.submittedAt === null ||
  at === null ||
  Date.parse(at) > Date.parse(verdict.submittedAt);

/** `leaves` is the label that leaves this pull request to the person, or null. */
export const intakeOf = (
  one: Facts,
  taken: readonly string[],
  leaves: string | null,
): Intake => {
  const owner = one.tend;
  if (owner === null || !isOurs(one, owner)) return OUT;
  const reviews = one.reviews.filter(
    (review) => byTend(review.by, owner) && review.state !== "PENDING",
  );
  const round = roundAt(one);
  const verdicts = reviews.filter((review) => VERDICTS.includes(review.state));
  const last = verdicts.at(-1);
  const standing = last?.state === "CHANGES_REQUESTED";
  const requested = one.requestedReviewers.some((login) =>
    byTend({ login, bot: false }, owner),
  );
  if (leaves !== null) {
    // A round that took an ask may never have ended, so only a verdict since closes one.
    const open = asksOf(one, owner, []);
    const asked =
      requested ||
      one.comments.some(({ id, at }) => open.includes(id) && isSince(at, last));
    return asked || (standing && last.head !== one.head)
      ? {
          kind: "labelled",
          label: leaves,
          holds: standing,
          verdicts: verdicts.filter((review) => review.head === one.head)
            .length,
        }
      : OUT;
  }
  const asks = asksOf(one, owner, taken);
  const asked = asks.length > 0 || requested;
  if (
    !asked &&
    (round > 0 || (one.decision !== "REVIEW_REQUIRED" && !standing))
  )
    return OUT;
  if (one.mergeable === "CONFLICTING")
    return { kind: "conflicts", base: one.baseRef };
  if (one.mergeable !== "MERGEABLE") return { kind: "unknown" };
  if (one.ci === "red") return { kind: "failing", checks: one.failedChecks };
  return { kind: "review", round, asks };
};

/** Keeps only the parts of a pull request's facts that intake and the board read, so the snapshot stays small and older builds still read it. */
export const compactFacts = (one: Facts): Facts => {
  const owner = one.tend;
  const base = {
    number: one.number,
    url: one.url,
    title: one.title,
    head: one.head,
    headRef: one.headRef,
    fork: one.fork,
    state: one.state,
    author: { login: one.author.login, bot: one.author.bot },
    tend: owner,
    draft: one.draft,
    labels: one.labels,
    baseRef: one.baseRef,
    mergeable: one.mergeable,
    decision: one.decision,
    ci: one.ci,
    failedChecks: one.ci === "red" ? one.failedChecks : [],
  };
  if (owner === null)
    return {
      ...base,
      requestedReviewers: [],
      reviews: [],
      comments: [],
    };
  const canonicalAsk = `@${loginKey(owner)} re-review`;
  return {
    ...base,
    requestedReviewers: one.requestedReviewers.some((login) =>
      byTend({ login, bot: false }, owner),
    )
      ? [owner]
      : [],
    reviews: one.reviews.flatMap((review) =>
      byTend(review.by, owner) &&
      review.state !== "PENDING" &&
      (review.head === one.head || VERDICTS.includes(review.state))
        ? [
            {
              by:
                review.by === null
                  ? null
                  : { login: review.by.login, bot: review.by.bot },
              state: review.state,
              head: review.head,
              submittedAt: review.submittedAt,
            },
          ]
        : [],
    ),
    comments: one.comments.flatMap((comment) =>
      same(comment.by.login, one.author.login) &&
      mentions(comment.body, owner) &&
      REASK.test(comment.body)
        ? [
            {
              id: comment.id,
              by: { login: comment.by.login, bot: comment.by.bot },
              body: canonicalAsk,
              at: comment.at,
            },
          ]
        : [],
    ),
  };
};
