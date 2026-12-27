import {
  decodeWith,
  flag,
  json,
  list,
  stampOf as stamp,
  text,
  whole,
  words,
  type Decoder,
  type Json,
  type Tend,
  type World,
} from "tend";

import { lastLogin, type Asking, type Login } from "./allowance";
import {
  byClock,
  client,
  faultWords,
  looker,
  type Client,
  type Fault,
  type Read,
} from "./client";
import {
  absentOr,
  LIST_QUERY,
  nodes as nodesOf,
  queueEntry,
  sameLogin,
  shape,
  type Mergeable,
  PULL_STATES,
  type PrFacts,
  type PullState,
} from "./facts";
import { pull, type Query } from "./pulls";

const MINUTE_MS = 60_000;

/** How long one listing serves every look. It costs a point for each page. */
export const LISTING_SERVES_MS = MINUTE_MS;

/** How many pages of a hundred a look lists, the last updated first. One past them is read by itself. */
export const LISTED_PAGES = 3;

/** How long a look waits for the listing, which leaves it time to read the pull request without one. */
export const LISTING_STALL_MS = 10_000;

/** How long a full read stands while the listing shows no change, by what could still change unseen. */
export const STANDS_MS = {
  /** Checks run, GitHub works out whether it merges, it is in the merge queue, or a thread on it is open. */
  moving: 10 * MINUTE_MS,
  open: 60 * MINUTE_MS,
  /** A draft owes only a conflict and red checks, and the listing shows both. */
  draft: 6 * 60 * MINUTE_MS,
  /** Merged or closed, where the listing shows each that anything was said on since. */
  ended: 6 * 60 * MINUTE_MS,
} as const;

export const DETAIL_READS_AT_ONCE = 4;
export const DETAIL_STALL_MS = 20_000;
export const DETAILS_DEADLINE_MS = 45_000;

/** One look at one pull request ends inside this, its listing included. */
export const LOOK_STALL_MS = 25_000;

const faulted = <T>(fault: Fault): Read<T> => ({ kind: "fault", fault });

type Row = {
  readonly number: number;
  readonly title: string;
  readonly author: { readonly login: string } | null;
  readonly updatedAt: string;
  readonly isDraft: boolean;
  readonly reviewDecision: string | null;
  readonly headRefOid: string;
  readonly headRefName: string;
  readonly isCrossRepository: boolean;
  readonly baseRefName: string;
  readonly baseRef: { readonly target: { readonly oid: string } | null } | null;
  readonly mergeable: Mergeable;
  readonly mergeQueueEntry: { readonly position: number } | null;
  readonly autoMergeRequest: Json;
  readonly commits: Json;
};

const row = shape<Row>({
  number: whole,
  title: absentOr(text, ""),
  author: absentOr(shape({ login: text }), null),
  updatedAt: text,
  isDraft: absentOr(flag, false),
  reviewDecision: absentOr(text, null),
  headRefOid: text,
  headRefName: absentOr(text, ""),
  isCrossRepository: absentOr(flag, false),
  baseRefName: absentOr(text, ""),
  baseRef: absentOr(
    shape({ target: absentOr(shape({ oid: text }), null) }),
    null,
  ),
  mergeable: absentOr(text as Decoder<Mergeable>, "UNKNOWN"),
  mergeQueueEntry: absentOr(queueEntry, null),
  autoMergeRequest: absentOr(json, null),
  commits: absentOr(json, null),
});

/** One of the merged and closed pull requests something last happened on. */
type Ended = {
  readonly number: number;
  readonly updatedAt: string;
  readonly state: keyof typeof PULL_STATES;
};

type Page = {
  readonly viewer: { readonly login: string } | null;
  readonly repository: {
    readonly defaultBranchRef: { readonly name: string } | null;
    readonly ended: { readonly nodes: readonly Ended[] } | null;
    readonly pullRequests: {
      readonly pageInfo: {
        readonly hasNextPage: boolean;
        readonly endCursor: string | null;
      };
      readonly nodes: readonly Json[];
    };
  };
};

const page = shape<Page>({
  viewer: absentOr(shape({ login: text }), null),
  repository: shape({
    defaultBranchRef: absentOr(shape({ name: text }), null),
    ended: absentOr(
      shape({
        nodes: list(
          shape<Ended>({
            number: whole,
            updatedAt: text,
            state: words(["CLOSED", "MERGED"]),
          }),
        ),
      }),
      null,
    ),
    pullRequests: shape({
      pageInfo: shape({ hasNextPage: flag, endCursor: absentOr(text, null) }),
      nodes: list(json),
    }),
  }),
});

type Listing = {
  readonly at: number;
  /** Whether every open pull request is in it: not where there are more than a look lists, or GitHub did not answer in time. */
  readonly whole: boolean;
  readonly viewer: string | null;
  readonly defaultBranch: string | null;
  readonly rows: readonly Row[];
  readonly ended: readonly Ended[] | null;
  /** Why each listed pull request that did not read did not. */
  readonly unread: readonly string[];
};

/** How much of an ended pull request is read: all of it, or only that it ended. */
export type Told = "all" | "open";

const enough = (told: Told, asked: Told): boolean =>
  told === "all" || asked === "open";

/** A full read, and what the listing showed of it when it was made. */
type Kept = {
  readonly history: Told;
  readonly row: Row | null;
  /** When something last happened on it, as the listing had it, once it ended. */
  readonly endedAs: string | null;
  readonly at: number;
  readonly facts: PrFacts;
};

type Keep = {
  readonly listings: Map<string, Listing>;
  readonly facts: Map<string, Kept>;
  readonly reading: Map<string, Promise<Read<unknown>>>;
  /** Moves with each write, so a read that began before one is not kept as if it came after. */
  turn: number;
};

const repositoryKey = ({ owner, repo }: Query): string =>
  `${owner}/${repo}`.toLowerCase();

const pullKey = (query: Query, number: number): string =>
  `${repositoryKey(query)}#${number}`;

const pathsOf = (key: string): readonly string[] => {
  const [repository, number] = key.split("#") as [string, string];
  return ["pulls", "issues"].map(
    (kind) => `/repos/${repository}/${kind}/${number}`,
  );
};

const wroteTo = (
  named: readonly string[],
  key: string,
  { facts }: Kept,
): boolean =>
  named.some(
    (one) =>
      one === facts.id ||
      facts.threads.some((thread) => thread.id === one) ||
      facts.reviews.some((review) => review.id === one) ||
      pathsOf(key).some((path) => `${one.toLowerCase()}/`.includes(`${path}/`)),
  );

const forget = (keep: Keep): void => {
  keep.turn += 1;
  keep.listings.clear();
  keep.reading.clear();
};

const keeps = new WeakMap<Login, Keep>();

const keepOf = (login: Login): Keep => {
  const found = keeps.get(login);
  if (found !== undefined) return found;
  const keep: Keep = {
    listings: new Map(),
    facts: new Map(),
    reading: new Map(),
    turn: 0,
  };
  login.onWrite.push((named) => {
    forget(keep);
    for (const [key, kept] of keep.facts)
      if (wroteTo(named, key, kept)) keep.facts.delete(key);
  });
  keeps.set(login, keep);
  return keep;
};

/** Tend moved a branch with git, which GitHub's client never sees: the next look lists again. */
export const headMoved = (tend: { readonly world: World }): void => {
  const login = lastLogin(tend.world);
  if (login !== null) forget(keepOf(login));
};

type Looking = Pick<Tend, "world" | "signal">;

const cutOff = (fault: Fault, asking: Asking): boolean =>
  fault.kind === "cancelled" ||
  // Its reader waits to leave calls for what is asked for, which this may be.
  (fault.kind === "resting" && asking === "asked");

/** One read in the air serves everyone who wants it meanwhile; when whoever began it was cut off, another reads for itself. */
const inOne = async <T>(
  tend: Looking,
  asking: Asking,
  keep: Keep,
  key: string,
  read: () => Promise<Read<T>>,
): Promise<Read<T>> => {
  const going = keep.reading.get(key) as Promise<Read<T>> | undefined;
  if (going !== undefined) {
    const answered = await going;
    return answered.kind === "fault" &&
      cutOff(answered.fault, asking) &&
      !tend.signal.aborted
      ? inOne(tend, asking, keep, key, read)
      : answered;
  }
  const mine = read().finally(() => {
    if (keep.reading.get(key) === mine) keep.reading.delete(key);
  });
  keep.reading.set(key, mine);
  return mine;
};

type Pages = Pick<Listing, "whole" | "viewer" | "defaultBranch" | "ended"> & {
  readonly nodes: readonly Json[];
};

const NO_PAGES: Pages = {
  whole: false,
  viewer: null,
  defaultBranch: null,
  ended: null,
  nodes: [],
};

/** How much is listed: every page, or as many as a look has time for. */
type Extent = "every page" | "a look's";

// Nothing more can be read either, or whoever asked is gone.
const endsTheLook = ({ kind }: Fault): boolean =>
  kind === "resting" ||
  kind === "cancelled" ||
  kind === "no-sign-in" ||
  kind === "sign-in-refused";

const pagesOf = async (
  tend: Looking,
  github: Client,
  query: Query,
  extent: Extent,
): Promise<Read<Pages>> => {
  const clock = tend.world.clock;
  const by = clock.now() + LISTING_STALL_MS;
  let so: Pages = NO_PAGES;
  let after: string | null = null;
  for (let pages = 0; ; pages += 1) {
    if (extent === "a look's" && (pages === LISTED_PAGES || clock.now() >= by))
      return { kind: "read", value: so };
    const variables: Json = { owner: query.owner, name: query.repo, after };
    const data: Read<Json> =
      extent === "every page"
        ? await github.graphql(LIST_QUERY, variables)
        : await github.within(by - clock.now(), (bounded) =>
            bounded.graphql(LIST_QUERY, variables),
          );
    const read: Read<Page> =
      data.kind === "fault" ? data : decodedPage(query, data.value);
    if (read.kind === "fault")
      return extent === "every page" || endsTheLook(read.fault)
        ? read
        : { kind: "read", value: so };
    const { viewer, repository }: Page = read.value;
    const { pageInfo, nodes }: Page["repository"]["pullRequests"] =
      repository.pullRequests;
    const next: string | null = pageInfo.endCursor;
    const whole = !pageInfo.hasNextPage || next === null || next === after;
    so = {
      whole,
      viewer: viewer?.login ?? null,
      defaultBranch: repository.defaultBranchRef?.name ?? null,
      ended: repository.ended?.nodes ?? null,
      nodes: [...so.nodes, ...nodes],
    };
    if (whole) return { kind: "read", value: so };
    after = next;
  }
};

const decodedPage = (query: Query, value: Json): Read<Page> => {
  const read = decodeWith(page, value);
  return read.kind === "decoded"
    ? { kind: "read", value: read.value }
    : faulted({
        kind: "decode",
        why: `no open pull requests listed for ${query.owner}/${query.repo}: ${read.why}`,
      });
};

const listedNow = async (
  tend: Looking,
  github: Client,
  keep: Keep,
  query: Query,
  extent: Extent,
): Promise<Read<Listing>> => {
  const at = tend.world.clock.now();
  const turn = keep.turn;
  const read = await pagesOf(tend, github, query, extent);
  if (read.kind === "fault") return read;
  const { nodes, ...told } = read.value;
  const rows: Row[] = [];
  const unread: string[] = [];
  for (const node of nodes) {
    const one = decodeWith(row, node);
    if (one.kind === "decoded") rows.push(one.value);
    else unread.push(one.why);
  }
  const key = repositoryKey(query);
  const open = new Set(rows.map((one) => pullKey(query, one.number)));
  for (const [each, kept] of keep.facts)
    if (
      each.startsWith(`${key}#`) &&
      !open.has(each) &&
      at - kept.at >= STANDS_MS.ended
    )
      keep.facts.delete(each);
  const listing = { ...told, at, rows, unread };
  if (keep.turn === turn) keep.listings.set(key, listing);
  return { kind: "read", value: listing };
};

const listing = async (
  tend: Looking,
  asking: Asking,
  github: Client,
  keep: Keep,
  query: Query,
  extent: Extent,
): Promise<Read<Listing>> => {
  const key = repositoryKey(query);
  const kept = keep.listings.get(key);
  const age = kept === undefined ? null : tend.world.clock.now() - kept.at;
  return kept !== undefined &&
    age !== null &&
    age >= 0 &&
    age < LISTING_SERVES_MS &&
    (kept.whole || extent === "a look's")
    ? { kind: "read", value: kept }
    : inOne(tend, asking, keep, `${key} ${extent}`, () =>
        listedNow(tend, github, keep, query, extent),
      );
};

const isStacked = (one: Row, defaultBranch: string | null): boolean =>
  defaultBranch !== null && one.baseRefName !== defaultBranch;

type Listed = {
  readonly state: string;
  /** How many checks stand in each state, which tells that one changed while they all come to the same. */
  readonly counts: Json;
};

const listedChecks = nodesOf(
  shape({
    commit: shape({
      statusCheckRollup: absentOr(
        shape<{ readonly state: string; readonly contexts: Json }>({
          state: text,
          contexts: absentOr(json, null),
        }),
        null,
      ),
    }),
  }),
);

const checksIn = ({ commits }: Row): Listed | null => {
  const read = decodeWith(listedChecks, commits);
  const rollup =
    read.kind === "decoded" ? read.value[0]?.commit.statusCheckRollup : null;
  return rollup == null
    ? null
    : { state: rollup.state, counts: rollup.contexts };
};

const checksRun = (one: Row): boolean => {
  const state = checksIn(one)?.state;
  return state === "PENDING" || state === "EXPECTED";
};

// One that failed reads red while others still run, and the listing holds only what they come to together.
const checksEnded = ({ ci, checks }: PrFacts): boolean => {
  if (ci === "running") return false;
  if (ci !== "red") return true;
  return checks !== null && checks.every((one) => one.ci !== "running");
};

const standsFor = (now: Row, facts: PrFacts, stacked: boolean): number => {
  if (
    facts.mergeable === "UNKNOWN" ||
    !checksEnded(facts) ||
    now.mergeQueueEntry !== null ||
    checksRun(now)
  )
    return STANDS_MS.moving;
  // Two red checks that trade places leave every count as it was.
  if (now.isDraft)
    return stacked || facts.ci === "red" ? STANDS_MS.open : STANDS_MS.draft;
  return facts.threads.some((one) => !one.resolved)
    ? STANDS_MS.moving
    : STANDS_MS.open;
};

// What GitHub works out again after its base moved reads UNKNOWN for a moment. Until it says otherwise, the last answer stands.
const mergesAsRead = (now: Row, facts: PrFacts): boolean =>
  now.mergeable === "UNKNOWN" || now.mergeable === facts.mergeable;

// The base's own commit counts only for a pull request stacked on another branch, which owes a rebase whenever that moves. For the default branch it would count every landing as a change to every pull request.
const readsAs = (one: Row, defaultBranch: string | null): string =>
  JSON.stringify([
    one.updatedAt,
    one.title,
    one.isDraft,
    one.reviewDecision,
    one.headRefOid,
    one.baseRefName,
    isStacked(one, defaultBranch) ? (one.baseRef?.target?.oid ?? null) : null,
    one.mergeQueueEntry,
    one.autoMergeRequest,
    checksIn(one)?.state ?? null,
  ]);

// Which of them is red matters once all have ended. While they run, each that ends would cost a full read.
const checksAsRead = (kept: Kept, before: Row, now: Row): boolean =>
  kept.facts.ci !== "red" ||
  !checksEnded(kept.facts) ||
  JSON.stringify(checksIn(before)?.counts) ===
    JSON.stringify(checksIn(now)?.counts);

const endedAs = (shown: Listing, number: number): string | null =>
  shown.ended?.find((one) => one.number === number)?.updatedAt ?? null;

// One the listing does not hold any more was pushed out by others that changed later, so nothing happened on it.
const endedStands = (kept: Kept, shown: Listing, age: number): boolean => {
  if (shown.ended === null || age >= STANDS_MS.ended) return false;
  const now = endedAs(shown, kept.facts.number);
  return now === null || now === kept.endedAs;
};

const stands = (
  kept: Kept,
  now: Row | null,
  shown: Listing,
  at: number,
): boolean => {
  const age = at - kept.at;
  if (now === null && kept.facts.state !== "open")
    return endedStands(kept, shown, age);
  // Past what is listed, only its own read says how it stands.
  if (now === null)
    return !shown.whole && kept.row === null && age < LISTING_SERVES_MS;
  return (
    kept.row !== null &&
    kept.facts.state === "open" &&
    age < standsFor(now, kept.facts, isStacked(now, shown.defaultBranch)) &&
    mergesAsRead(now, kept.facts) &&
    checksAsRead(kept, kept.row, now) &&
    readsAs(kept.row, shown.defaultBranch) === readsAs(now, shown.defaultBranch)
  );
};

/** How a look reads: how much of one that ended, no earlier than a time where it is about to act on it, and as Tend's own look or as something asked for, which may use the last calls. */
export type How = {
  readonly history: Told;
  readonly since: number;
  readonly asking: Asking;
};

type Seen = {
  readonly facts: PrFacts | null;
  readonly readAt: number;
  readonly history: Told;
};

const seen = async (
  tend: Looking,
  github: Client,
  keep: Keep,
  query: Query,
  number: number,
  shown: Listing,
  how: How,
): Promise<Read<Seen>> => {
  const { history, since, asking } = how;
  const key = pullKey(query, number);
  const now = shown.rows.find((one) => one.number === number) ?? null;
  const kept = keep.facts.get(key);
  if (
    kept !== undefined &&
    enough(kept.history, history) &&
    (since > 0
      ? kept.at >= since
      : stands(kept, now, shown, tend.world.clock.now()))
  )
    return {
      kind: "read",
      value: {
        facts: kept.facts,
        readAt: now === null ? kept.at : Math.max(shown.at, kept.at),
        history: kept.history,
      },
    };
  const read = await inOne(
    tend,
    asking,
    keep,
    key,
    async (): Promise<Read<Seen>> => {
      const at = tend.world.clock.now();
      const turn = keep.turn;
      const answered = await pull(github, query, number, history);
      if (answered.kind === "fault") return answered;
      const facts = answered.value;
      const told = facts?.state === "open" ? "all" : history;
      if (facts === null) keep.facts.delete(key);
      else if (keep.turn === turn)
        keep.facts.set(key, {
          history: told,
          row: now,
          endedAs: endedAs(shown, number),
          at,
          facts,
        });
      return { kind: "read", value: { facts, readAt: at, history: told } };
    },
  );
  return read.kind === "fault" || enough(read.value.history, history)
    ? read
    : seen(tend, github, keep, query, number, shown, how);
};

const within = <T>(
  tend: Looking,
  asking: Asking,
  read: (github: Client, keep: Keep) => Promise<Read<T>>,
): Promise<Read<T>> =>
  looker(tend, asking).within(LOOK_STALL_MS, async (github) => {
    const login = await github.login();
    return login.kind === "fault" ? login : read(github, keepOf(login.value));
  });

/** What Tend's own looks read of one pull request: the listing they share, and a full read only where it shows a change, holds no word of it, or the last full read no longer stands. Never for a write, which reads GitHub itself. */
export const look = (
  tend: Looking,
  query: Query,
  number: number,
  how: How,
): Promise<Read<PrFacts | null>> =>
  within(tend, how.asking, async (github, keep) => {
    const shown = await listing(
      tend,
      how.asking,
      github,
      keep,
      query,
      "a look's",
    );
    if (shown.kind === "fault") return shown;
    const read = await seen(
      tend,
      github,
      keep,
      query,
      number,
      shown.value,
      how,
    );
    return read.kind === "fault"
      ? read
      : { kind: "read", value: read.value.facts };
  });

export type OpenPull = {
  readonly headRef: string;
  readonly fork: boolean;
  readonly number: number;
  readonly title: string;
  readonly draft: boolean;
  readonly head: string;
  /** Whether the login Tend reads GitHub as opened it. */
  readonly ours: boolean;
};

/** Whether a pull request is open, closed or merged, where the listing every look shares says so, or null where that does not hold it. */
export const stateOf = (
  tend: Looking,
  query: Query,
  number: number,
  asking: Asking,
): Promise<Read<PullState | null>> =>
  within(tend, asking, async (github, keep) => {
    const shown = await listing(tend, asking, github, keep, query, "a look's");
    if (shown.kind === "fault") return shown;
    const { rows, ended } = shown.value;
    if (rows.some((one) => one.number === number))
      return { kind: "read", value: "open" };
    const over = ended?.find((one) => one.number === number);
    return {
      kind: "read",
      value: over === undefined ? null : PULL_STATES[over.state],
    };
  });

/** The open pull requests of a repository, from the listing every look shares, and whether those are all of them. */
export const openPullsOf = (
  tend: Looking,
  query: Query,
): Promise<
  Read<{ readonly whole: boolean; readonly pulls: readonly OpenPull[] }>
> =>
  within(tend, "look", async (github, keep) => {
    const shown = await listing(tend, "look", github, keep, query, "a look's");
    if (shown.kind === "fault") return shown;
    const { rows, viewer, whole } = shown.value;
    const pulls = rows.map((one) => ({
      number: one.number,
      title: one.title,
      draft: one.isDraft,
      head: one.headRefOid,
      headRef: one.headRefName,
      fork: one.isCrossRepository,
      ours:
        viewer !== null &&
        one.author !== null &&
        sameLogin(one.author.login, viewer),
    }));
    return { kind: "read", value: { whole, pulls } };
  });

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

const failedItem = (number: number, fault: Fault): Item => ({
  item: "failed",
  number,
  fault,
  why: faultWords(fault),
});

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

const LEFT_BY_EARLIER_BUILDS = ["facts:", "detail:", "budget"] as const;

export const readPulls = async (
  tend: Tend,
  query: Query,
): Promise<Read<Pass>> => {
  const earlier = (await tend.store.keys()).filter((key) =>
    LEFT_BY_EARLIER_BUILDS.some((prefix) => key.startsWith(prefix)),
  );
  await Promise.all(earlier.map((key) => tend.store.remove(key)));
  const clock = tend.world.clock;
  const asking: Asking = byClock(tend) ? "look" : "asked";
  const github = asking === "look" ? looker(tend, asking) : client(tend);
  const by = clock.now() + DETAILS_DEADLINE_MS;
  const login = await github.login();
  if (login.kind === "fault") return login;
  const keep = keepOf(login.value);
  const open = await github.within(DETAILS_DEADLINE_MS, (bounded) =>
    asking === "look"
      ? listing(tend, asking, bounded, keep, query, "every page")
      : listedNow(tend, bounded, keep, query, "every page"),
  );
  if (open.kind === "fault") return open;
  const shown = open.value;
  const items = await inFours(shown.rows, async ({ number }) => {
    const left = Math.min(by - clock.now(), DETAIL_STALL_MS);
    const read: Read<Seen> =
      left <= 0
        ? faulted({ kind: "timeout" })
        : await github.within(left, (bounded) =>
            seen(tend, bounded, keep, query, number, shown, {
              history: "all",
              since: 0,
              asking,
            }),
          );
    if (read.kind === "read")
      return read.value.facts === null
        ? null
        : ({
            item: "read",
            facts: read.value.facts,
            readAt: stamp(read.value.readAt),
          } as const);
    const last = keep.facts.get(pullKey(query, number));
    return last === undefined
      ? failedItem(number, read.fault)
      : ({
          item: "read",
          facts: last.facts,
          readAt: stamp(last.at),
        } as const);
  });
  if (github.signInRefused())
    return faulted({ kind: "sign-in-refused", status: 401 });
  if (tend.signal.aborted) return faulted({ kind: "cancelled" });
  return {
    kind: "read",
    value: {
      items: [
        ...items.filter((item): item is Item => item !== null),
        ...shown.unread.map((why) => failedItem(0, { kind: "decode", why })),
      ],
      spent: github.spent(),
    },
  };
};
