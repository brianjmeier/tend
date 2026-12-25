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

import { lastLogin, type Login } from "./allowance";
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

/** How long one listing serves every look, for each hundred pull requests it holds: it costs a point for each hundred. */
export const LISTING_SERVES_MS = MINUTE_MS;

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
  readonly pages: number;
  readonly viewer: string | null;
  readonly defaultBranch: string | null;
  readonly rows: readonly Row[];
  readonly ended: readonly Ended[] | null;
  /** Why each listed pull request that did not read did not. */
  readonly unread: readonly string[];
};

/** How much of an ended pull request is read: all of it, or only that it ended. */
export type Told = "all" | "open";

/** A full read, and what the listing showed of it when it was made. */
const enough = (told: Told, asked: Told): boolean =>
  told === "all" || asked === "open";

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

/** One read in the air serves everyone who wants it meanwhile; when whoever began it was cut off, another reads for itself. */
const inOne = async <T>(
  tend: Looking,
  keep: Keep,
  key: string,
  read: () => Promise<Read<T>>,
): Promise<Read<T>> => {
  const going = keep.reading.get(key) as Promise<Read<T>> | undefined;
  if (going !== undefined) {
    const answered = await going;
    return answered.kind === "fault" &&
      answered.fault.kind === "cancelled" &&
      !tend.signal.aborted
      ? inOne(tend, keep, key, read)
      : answered;
  }
  const mine = read().finally(() => {
    if (keep.reading.get(key) === mine) keep.reading.delete(key);
  });
  keep.reading.set(key, mine);
  return mine;
};

type Pages = Omit<Listing, "at" | "rows" | "unread"> & {
  readonly nodes: readonly Json[];
};

const pagesFrom = async (
  github: Client,
  query: Query,
  after: string | null,
  so: Pages,
): Promise<Read<Pages>> => {
  const data = await github.graphql(LIST_QUERY, {
    owner: query.owner,
    name: query.repo,
    after,
  });
  if (data.kind === "fault") return data;
  const read = decodeWith(page, data.value);
  if (read.kind === "refused")
    return faulted({
      kind: "decode",
      why: `no open pull requests listed for ${query.owner}/${query.repo}: ${read.why}`,
    });
  const { viewer, repository } = read.value;
  const { pageInfo, nodes } = repository.pullRequests;
  const all: Pages = {
    viewer: viewer?.login ?? null,
    defaultBranch: repository.defaultBranchRef?.name ?? null,
    ended: repository.ended?.nodes ?? null,
    pages: so.pages + 1,
    nodes: [...so.nodes, ...nodes],
  };
  const next = pageInfo.endCursor;
  if (!pageInfo.hasNextPage || next === null || next === after)
    return { kind: "read", value: all };
  return pagesFrom(github, query, next, all);
};

const listedNow = async (
  tend: Looking,
  github: Client,
  keep: Keep,
  query: Query,
): Promise<Read<Listing>> => {
  const at = tend.world.clock.now();
  const turn = keep.turn;
  const read = await pagesFrom(github, query, null, {
    viewer: null,
    defaultBranch: null,
    ended: null,
    pages: 0,
    nodes: [],
  });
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
  github: Client,
  keep: Keep,
  query: Query,
): Promise<Read<Listing>> => {
  const key = repositoryKey(query);
  const kept = keep.listings.get(key);
  const age = kept === undefined ? null : tend.world.clock.now() - kept.at;
  return kept !== undefined &&
    age !== null &&
    age >= 0 &&
    age < LISTING_SERVES_MS * Math.max(kept.pages, 1)
    ? { kind: "read", value: kept }
    : inOne(tend, keep, key, () => listedNow(tend, github, keep, query));
};

const isStacked = (one: Row, defaultBranch: string | null): boolean =>
  defaultBranch !== null && one.baseRefName !== defaultBranch;

const checksRun = (one: Row): boolean =>
  /"state":"(?:PENDING|EXPECTED)"/.test(JSON.stringify(one.commits));

const standsFor = (now: Row, facts: PrFacts, stacked: boolean): number => {
  if (
    facts.mergeable === "UNKNOWN" ||
    facts.ci === "running" ||
    now.mergeQueueEntry !== null ||
    checksRun(now)
  )
    return STANDS_MS.moving;
  if (now.isDraft) return stacked ? STANDS_MS.open : STANDS_MS.draft;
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
    one.commits,
  ]);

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
  if (now === null)
    return kept.facts.state !== "open" && endedStands(kept, shown, age);
  return (
    kept.row !== null &&
    kept.facts.state === "open" &&
    age < standsFor(now, kept.facts, isStacked(now, shown.defaultBranch)) &&
    mergesAsRead(now, kept.facts) &&
    readsAs(kept.row, shown.defaultBranch) === readsAs(now, shown.defaultBranch)
  );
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
  history: Told,
  since = 0,
): Promise<Read<Seen>> => {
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
  const read = await inOne(tend, keep, key, async (): Promise<Read<Seen>> => {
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
  });
  return read.kind === "fault" || enough(read.value.history, history)
    ? read
    : seen(tend, github, keep, query, number, shown, history, since);
};

const within = <T>(
  tend: Looking,
  read: (github: Client, keep: Keep) => Promise<Read<T>>,
): Promise<Read<T>> =>
  looker(tend).within(LOOK_STALL_MS, async (github) => {
    const login = await github.login();
    return login.kind === "fault" ? login : read(github, keepOf(login.value));
  });

/** What Tend's own looks read of one pull request: the listing they share, and a full read only where it shows a change or the last full read no longer stands. Never for a write, which reads GitHub itself. */
export const look = (
  tend: Looking,
  query: Query,
  number: number,
  history: Told,
  /** Read no earlier than this, for a look about to act on it. */
  since = 0,
): Promise<Read<PrFacts | null>> =>
  within(tend, async (github, keep) => {
    const shown = await listing(tend, github, keep, query);
    if (shown.kind === "fault") return shown;
    const read = await seen(
      tend,
      github,
      keep,
      query,
      number,
      shown.value,
      history,
      since,
    );
    return read.kind === "fault"
      ? read
      : { kind: "read", value: read.value.facts };
  });

export type OpenPull = {
  readonly number: number;
  readonly title: string;
  readonly draft: boolean;
  readonly head: string;
  /** Whether the login Tend reads GitHub as opened it. */
  readonly ours: boolean;
};

/** Whether a pull request is open, closed or merged, where the listing every look shares says so, or null where it is older than what that holds. */
export const stateOf = (
  tend: Looking,
  query: Query,
  number: number,
): Promise<Read<PullState | null>> =>
  within(tend, async (github, keep) => {
    const shown = await listing(tend, github, keep, query);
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

/** Every open pull request of a repository, from the listing every look shares. */
export const openPullsOf = (
  tend: Looking,
  query: Query,
): Promise<Read<readonly OpenPull[]>> =>
  within(tend, async (github, keep) => {
    const shown = await listing(tend, github, keep, query);
    if (shown.kind === "fault") return shown;
    const { rows, viewer } = shown.value;
    return {
      kind: "read",
      value: rows.map((one) => ({
        number: one.number,
        title: one.title,
        draft: one.isDraft,
        head: one.headRefOid,
        ours:
          viewer !== null &&
          one.author !== null &&
          sameLogin(one.author.login, viewer),
      })),
    };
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
  const github = byClock(tend) ? looker(tend) : client(tend);
  const by = clock.now() + DETAILS_DEADLINE_MS;
  const login = await github.login();
  if (login.kind === "fault") return login;
  const keep = keepOf(login.value);
  const open = await github.within(DETAILS_DEADLINE_MS, (bounded) =>
    byClock(tend)
      ? listing(tend, bounded, keep, query)
      : listedNow(tend, bounded, keep, query),
  );
  if (open.kind === "fault") return open;
  const shown = open.value;
  const items = await inFours(shown.rows, async ({ number }) => {
    const left = Math.min(by - clock.now(), DETAIL_STALL_MS);
    const read: Read<Seen> =
      left <= 0
        ? faulted({ kind: "timeout" })
        : await github.within(left, (bounded) =>
            seen(tend, bounded, keep, query, number, shown, "all"),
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
