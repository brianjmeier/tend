import {
  decodeWith,
  flag,
  GITHUB,
  githubRepositoryOf,
  list,
  refusal,
  text,
  whole,
  type Decoder,
  type Json,
  type Outcome,
  type Tend,
} from "tend";

import {
  byClock,
  client,
  delayedRead,
  faultWords,
  isGone,
  isSignInFault,
  looker,
  refusingOf,
  type Client,
  type Fault,
  type Read,
  type Resting,
} from "../github/client";
import {
  absentOr,
  CHECKS,
  CHECKS_ANYWHERE,
  headCommit,
  redChecksOf,
  rollup,
  shape,
  suiteJob,
  supersededCancellations,
  type HeadCommit,
  type PrFacts,
  type PullState,
  type Rollup,
} from "../github/facts";
import { look, type How } from "../github/looks";
import { allChecks, pull, type History } from "../github/pulls";
import { withSettledChecks } from "./checks";
import { withDismissals } from "./dismissals";

export type PrRef = {
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
};

export type Refused = {
  readonly kind: "refused";
  readonly missingPull: boolean;
  readonly refusing: "invalid" | "unreachable" | "gone" | "denied" | Resting;
  readonly why: string;
};

export const SETTLED: Outcome = { kind: "settled" };

export const failedOf = (
  refused: Pick<Refused, "refusing" | "why">,
): Outcome => ({
  kind: "failed",
  refusal: refusal(refused.refusing, refused.why),
});

export type Found =
  { readonly kind: "found"; readonly facts: PrFacts } | Refused;

export const FIND_LIMIT = 100;
export const PAGE_BYTES = 40_000;
export const LOG_LINES = 200;
export const JOB_LINES = 500;
export const MOST_FILE_PAGES = 30;
const FILES_PER_PAGE = 100;

const encoder = new TextEncoder();

const bytesOf = (value: string): number => encoder.encode(value).length;

export const faultRefusal = (fault: Fault): Refused => ({
  kind: "refused",
  missingPull: false,
  refusing: refusingOf(fault),
  why: faultWords(fault),
});

export const missing = (ref: PrRef): Refused => ({
  kind: "refused",
  missingPull: true,
  refusing: "gone",
  why: `${ref.owner}/${ref.repo} has no pull request #${ref.number}`,
});

export const notOpen = (
  ref: PrRef,
  state: PullState,
  so: string,
): Refused | null =>
  state === "open"
    ? null
    : {
        kind: "refused",
        missingPull: false,
        refusing: "gone",
        why: `#${ref.number} is ${state}, so ${so}`,
      };

type Missing = "repository" | "pull request" | "neither";

const missingOf = (fault: Fault): Missing => {
  if (!isGone(fault)) return "neither";
  if (fault.kind !== "graphql") return "pull request";
  const at = fault.path.join(".");
  if (at === "repository") return "repository";
  return at === "repository.pullRequest" ? "pull request" : "neither";
};

export const isMissing = (fault: Fault): boolean =>
  missingOf(fault) !== "neither";

export const isMissingRepository = (fault: Fault): boolean =>
  missingOf(fault) === "repository";

export const unseenRepository = (ref: {
  readonly owner: string;
  readonly repo: string;
}): string =>
  `GitHub has no repository ${ref.owner}/${ref.repo} that the sign-in of the machine this runs on can see`;

export const missingRefusal = (ref: PrRef, fault: Fault): Refused | null => {
  const what = missingOf(fault);
  if (what === "repository")
    return {
      kind: "refused",
      missingPull: false,
      refusing: "gone",
      why: unseenRepository(ref),
    };
  return what === "pull request" ? missing(ref) : null;
};

export const readRefusal = (ref: PrRef, fault: Fault): Refused =>
  missingRefusal(ref, fault) ?? faultRefusal(fault);

export const repositoryIn = (address: string): string | null => {
  const found = githubRepositoryOf(GITHUB, address);
  return found === null ? null : `${found.owner}/${found.name}`;
};

export const repoPath = (ref: {
  readonly owner: string;
  readonly repo: string;
}): string =>
  `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;

export const READ_STALL_MS = 25_000;

const readPull = (github: Client, ref: PrRef, history: History) =>
  github.within(READ_STALL_MS, (bounded) =>
    pull(bounded, ref, ref.number, history),
  );

const asRead = (ref: PrRef, read: Read<PrFacts | null>): Found => {
  if (read.kind === "fault") return readRefusal(ref, read.fault);
  return read.value === null
    ? missing(ref)
    : { kind: "found", facts: read.value };
};

const foundOf = async (
  tend: Tend,
  ref: PrRef,
  read: Read<PrFacts | null>,
): Promise<Found> => {
  const found = asRead(ref, read);
  return found.kind === "found"
    ? {
        kind: "found",
        facts: await withSettledChecks(
          tend,
          ref,
          await withDismissals(tend, ref, found.facts),
        ),
      }
    : found;
};

export const discussion = async (github: Client, ref: PrRef): Promise<Found> =>
  asRead(ref, await readPull(github, ref, "all"));

export const fresh = async (
  tend: Tend,
  ref: PrRef,
  history: History,
  github: Client = client(tend),
): Promise<Found> => foundOf(tend, ref, await readPull(github, ref, history));

/** How a look that only tells or shows reads. */
export const TELLING: How = { history: "all", since: 0, asking: "look" };

// What Tend reads by its own clock: the listing every look shares, and a full read only of what changed. It never stands in for facts at a write.
export const forLook = async (
  tend: Tend,
  ref: PrRef,
  how: How,
): Promise<Found | { kind: "delayed" }> => {
  const read = await look(tend, ref, ref.number, how);
  return read.kind === "fault" && delayedRead(tend, read.fault)
    ? { kind: "delayed" }
    : foundOf(tend, ref, read);
};

export type Filters = {
  readonly author: string | null;
  readonly head: string | null;
  readonly base: string | null;
  readonly label: string | null;
};

const SEARCH = `
query($q: String!, $first: Int!) {
  rateLimit { cost remaining resetAt }
  search(query: $q, type: ISSUE, first: $first) {
    issueCount
    nodes { ... on PullRequest { number title url author { login } isDraft isCrossRepository headRefName baseRefName headRefOid updatedAt labels(first: 20) { nodes { name } } } }
  }
}`;

export type Row = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly author: string;
  readonly draft: boolean;
  readonly fork: boolean;
  readonly headRef: string;
  readonly baseRef: string;
  readonly head: string;
  readonly labels: readonly string[];
  readonly updatedAt: string;
};

type RawRow = Omit<
  Row,
  "author" | "draft" | "fork" | "headRef" | "baseRef" | "head" | "labels"
> & {
  readonly author: { readonly login: string } | null;
  readonly isDraft: boolean;
  readonly isCrossRepository: boolean;
  readonly headRefName: string;
  readonly baseRefName: string;
  readonly headRefOid: string;
  readonly labels: {
    readonly nodes: readonly { readonly name: string }[];
  } | null;
};

const rawRow = shape<RawRow>({
  number: whole,
  title: text,
  url: text,
  author: absentOr(shape({ login: text }), null),
  isDraft: flag,
  isCrossRepository: absentOr(flag, false),
  headRefName: text,
  baseRefName: text,
  headRefOid: text,
  updatedAt: text,
  labels: absentOr(
    shape({ nodes: list(shape<{ readonly name: string }>({ name: text })) }),
    null,
  ),
});

const searched = shape<{
  readonly search: {
    readonly issueCount: number;
    readonly nodes: readonly RawRow[];
  };
}>({ search: shape({ issueCount: whole, nodes: list(rawRow) }) });

const PLAIN_NAME = /^[A-Za-z0-9_.-]+$/;

const PLAIN_TERM = /^[^\s"]+$/;

const termRefusal = (
  filters: Filters,
  ref: { readonly owner: string; readonly repo: string },
): string | null => {
  if (!PLAIN_NAME.test(ref.owner) || !PLAIN_NAME.test(ref.repo))
    return `${ref.owner}/${ref.repo} is not a GitHub repository name`;
  const loose = (["author", "head", "base"] as const).find(
    (field) =>
      filters[field] !== null && !PLAIN_TERM.test(filters[field] ?? ""),
  );
  if (loose !== undefined)
    return `${loose} must be one GitHub name, without spaces or quotes`;
  if (
    filters.label !== null &&
    (filters.label === "" || filters.label.includes('"'))
  )
    return "label must be a label's name, without quotes";
  return null;
};

const searchOf = (
  filters: Filters,
  ref: { readonly owner: string; readonly repo: string },
): string =>
  [
    `repo:${ref.owner}/${ref.repo}`,
    "is:pr",
    "is:open",
    ...(filters.author === null ? [] : [`author:${filters.author}`]),
    ...(filters.head === null ? [] : [`head:${filters.head}`]),
    ...(filters.base === null ? [] : [`base:${filters.base}`]),
    ...(filters.label === null ? [] : [`label:"${filters.label}"`]),
  ].join(" ");

export type FindAnswer =
  | {
      readonly kind: "found";
      readonly rows: readonly Row[];
      readonly shown: number;
      readonly total: number;
      readonly cut: string | null;
    }
  | { readonly kind: "delayed" }
  | Refused;

export const find = async (
  tend: Tend,
  ref: { readonly owner: string; readonly repo: string },
  filters: Filters,
): Promise<FindAnswer> => {
  const refusal = termRefusal(filters, ref);
  if (refusal !== null)
    return {
      kind: "refused",
      missingPull: false,
      refusing: "invalid",
      why: refusal,
    };
  const github = byClock(tend) ? looker(tend, "look") : client(tend);
  const data = await github.within(
    tend.madeBy.kind === "listener" ? 12_000 : READ_STALL_MS,
    (bounded) =>
      bounded.graphql(SEARCH, { q: searchOf(filters, ref), first: FIND_LIMIT }),
  );
  if (data.kind === "fault")
    return delayedRead(tend, data.fault)
      ? { kind: "delayed" }
      : faultRefusal(data.fault);
  const read = decodeWith(searched, data.value);
  if (read.kind === "refused")
    return faultRefusal({ kind: "decode", why: read.why });
  const rows = read.value.search.nodes.map((raw): Row => ({
    number: raw.number,
    title: raw.title,
    url: raw.url,
    author: raw.author?.login ?? "ghost",
    draft: raw.isDraft,
    fork: raw.isCrossRepository,
    headRef: raw.headRefName,
    baseRef: raw.baseRefName,
    head: raw.headRefOid,
    labels: raw.labels?.nodes.map((label) => label.name) ?? [],
    updatedAt: raw.updatedAt,
  }));
  const total = read.value.search.issueCount;
  const cut =
    total > rows.length
      ? `${total - rows.length} more open pull requests match: narrow the search by author, head, base or label to read them`
      : null;
  return { kind: "found", rows, shown: rows.length, total, cut };
};

export type File = {
  readonly path: string;
  /** Where it was before this change moved it, or null where it did not. */
  readonly was: string | null;
  readonly id: string;
  readonly status: string;
  readonly additions: number;
  readonly deletions: number;
  readonly patch: string | null;
};

const file: Decoder<File> = {
  decode: (value, where, refuse) => {
    const raw = shape<{
      readonly filename: string;
      readonly previous_filename: string | null;
      readonly sha: string | null;
      readonly status: string;
      readonly additions: number;
      readonly deletions: number;
      readonly patch: string | null;
    }>({
      filename: text,
      previous_filename: absentOr(text, null),
      sha: absentOr(text, null),
      status: text,
      additions: whole,
      deletions: whole,
      patch: absentOr(text, null),
    }).decode(value, where, refuse);
    return {
      path: raw.filename,
      was: raw.previous_filename,
      id: `${raw.sha ?? raw.filename}${raw.status === "removed" ? ":removed" : ""}`,
      status: raw.status,
      additions: raw.additions,
      deletions: raw.deletions,
      patch: raw.patch,
    };
  },
};

const filesRead = async (
  github: Client,
  ref: PrRef,
  page: number,
  so: readonly File[],
  wanted: Set<string> | "all",
): Promise<
  Read<{ readonly files: readonly File[]; readonly cut: boolean }>
> => {
  const read = await github.rest(
    "GET",
    `${repoPath(ref)}/pulls/${ref.number}/files?per_page=${FILES_PER_PAGE}&page=${page}`,
    null,
  );
  if (read.kind === "fault") return read;
  const listed = decodeWith(list(file), read.value);
  if (listed.kind === "refused")
    return { kind: "fault", fault: { kind: "decode", why: listed.why } };
  const files = [
    ...so,
    ...listed.value.filter(
      (one) => wanted === "all" || wanted.delete(one.path),
    ),
  ];
  if (
    (wanted !== "all" && wanted.size === 0) ||
    listed.value.length < FILES_PER_PAGE
  )
    return { kind: "read", value: { files, cut: false } };
  if (page >= MOST_FILE_PAGES)
    return { kind: "read", value: { files, cut: true } };
  return filesRead(github, ref, page + 1, files, wanted);
};

export const listFiles = (
  github: Client,
  ref: PrRef,
  wanted: ReadonlySet<string> | "all",
) => filesRead(github, ref, 1, [], wanted === "all" ? "all" : new Set(wanted));

export const piecesOf = (body: string, limit: number): readonly string[] => {
  if (bytesOf(body) <= limit) return [body];
  const pieces: string[] = [];
  const buffer = new Uint8Array(limit);
  let rest = body;
  while (rest.length > 0) {
    const { read } = encoder.encodeInto(rest, buffer);
    const fits = read || (rest.codePointAt(0)! > 0xffff ? 2 : 1);
    const line = rest.slice(0, fits).lastIndexOf("\n") + 1;
    const end = fits === rest.length || line === 0 ? fits : line;
    pieces.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  return pieces;
};

const NO_PATCH =
  "GitHub sends no patch for this file: it is binary, renamed without changes, or too large to show.";

export type Chunk = {
  readonly path: string;
  readonly status: string;
  readonly additions: number;
  readonly deletions: number;
  readonly patch: string;
  readonly part: string | null;
};

const pagesOf = (files: readonly File[]): readonly (readonly Chunk[])[] => {
  const chunks = files.flatMap(
    ({ patch, id: _id, was: _was, ...one }): Chunk[] => {
      if (patch === null) return [{ ...one, patch: NO_PATCH, part: null }];
      const pieces = piecesOf(patch, PAGE_BYTES);
      return pieces.map((piece, at) => ({
        ...one,
        patch: piece,
        part: pieces.length === 1 ? null : `${at + 1} of ${pieces.length}`,
      }));
    },
  );
  return chunks.reduce<{ readonly pages: Chunk[][]; size: number }>(
    (packed, chunk) => {
      const bytes = bytesOf(chunk.patch);
      const last = packed.pages.at(-1);
      if (
        last !== undefined &&
        (last.length === 0 || packed.size + bytes <= PAGE_BYTES)
      ) {
        last.push(chunk);
        packed.size += bytes;
      } else {
        packed.pages.push([chunk]);
        packed.size = bytes;
      }
      return packed;
    },
    { pages: [[]], size: 0 },
  ).pages;
};

export type DiffAnswer =
  | {
      readonly kind: "found";
      readonly page: number;
      readonly pages: number;
      readonly files: readonly Chunk[];
      readonly remaining: readonly string[];
      readonly next: Json;
      readonly cut: string | null;
    }
  | Refused;

export type DiffScope =
  | { readonly kind: "all" }
  | { readonly kind: "some"; readonly paths: readonly string[] };

export const diff = async (
  tend: Tend,
  ref: PrRef,
  page: number,
  scope: DiffScope,
): Promise<DiffAnswer> => {
  if (!Number.isInteger(page) || page < 1)
    return {
      kind: "refused",
      missingPull: false,
      refusing: "invalid",
      why: `page counts from 1; ${page} is not a page`,
    };
  const read = await client(tend).within(READ_STALL_MS, (bounded) =>
    filesRead(
      bounded,
      ref,
      1,
      [],
      scope.kind === "all" ? "all" : new Set(scope.paths),
    ),
  );
  if (read.kind === "fault") return readRefusal(ref, read.fault);
  const pages =
    scope.kind === "all"
      ? pagesOf(read.value.files)
      : [
          read.value.files.map(({ id: _id, was: _was, ...one }) => ({
            ...one,
            patch: one.patch ?? NO_PATCH,
            part: null,
          })),
        ];
  if (page > pages.length)
    return {
      kind: "refused",
      missingPull: false,
      refusing: "invalid",
      why: `page ${page} is past the last page, ${pages.length}`,
    };
  const remaining = [
    ...new Set(
      pages
        .slice(page)
        .flat()
        .map((chunk) => chunk.path),
    ),
  ];
  const more = page < pages.length;
  const listCut = read.value.cut
    ? `GitHub lists at most ${MOST_FILE_PAGES * FILES_PER_PAGE} files of a pull request, so files past those are not in this diff`
    : null;
  const pageCut = more
    ? `${remaining.length} files are on later pages: call pr.diff with next as the input`
    : null;
  const cut = [pageCut, listCut]
    .filter((said): said is string => said !== null)
    .join(". ");
  return {
    kind: "found",
    page,
    pages: pages.length,
    files: pages[page - 1] ?? [],
    remaining,
    next: more
      ? {
          owner: ref.owner,
          repo: ref.repo,
          number: ref.number,
          page: page + 1,
          scope,
        }
      : null,
    cut: cut === "" ? null : cut,
  };
};

type Run = {
  readonly id: number;
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly url: string | null;
};

const runs = shape<{
  readonly total_count: number;
  readonly check_runs: readonly {
    readonly id: number;
    readonly name: string;
    readonly status: string;
    readonly conclusion: string | null;
    readonly html_url: string | null;
    readonly check_suite: { readonly id: number } | null;
  }[];
}>({
  total_count: whole,
  check_runs: list(
    shape({
      id: whole,
      name: text,
      status: text,
      conclusion: absentOr(text, null),
      html_url: absentOr(text, null),
      check_suite: absentOr(shape({ id: whole }), null),
    }),
  ),
});

const PASSING = ["success", "neutral", "skipped"];

const failing = (run: Run): boolean =>
  run.status === "completed" && !PASSING.includes(run.conclusion ?? "");

const ERROR_MARK = /##\[error\]/;

const TERMINAL_ESCAPE =
  /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[()#][0-9A-Za-z]|[@-Z\\-_])/g;

export type CheckLog = {
  readonly check: string;
  readonly conclusion: string | null;
  readonly url: string | null;
  readonly log: string | null;
  readonly fromLine: number;
  readonly toLine: number;
  readonly ofLines: number;
  readonly cut: string | null;
};

const elsewhere = (run: Run): string =>
  run.url === null ? "" : `: read it at ${run.url}`;

const linesOf = (raw: string): readonly string[] => {
  const plain = raw.replace(TERMINAL_ESCAPE, "").replace(/\n+$/, "");
  return plain.trim() === "" ? [] : plain.split("\n");
};

export const tailOf = (all: readonly string[], run: Run): CheckLog => {
  const lastError = all.reduce(
    (at, line, index) => (ERROR_MARK.test(line) ? index : at),
    -1,
  );
  const lines = lastError < 0 ? all : all.slice(0, lastError + 1);
  const from = Math.max(0, lines.length - LOG_LINES);
  const cut =
    from > 0
      ? `lines 1 to ${from} of ${lines.length} are not shown${elsewhere(run)}`
      : null;
  return {
    check: run.name,
    conclusion: run.conclusion,
    url: run.url,
    log: lines.slice(from).join("\n"),
    fromLine: from + 1,
    toLine: lines.length,
    ofLines: lines.length,
    cut,
  };
};

const noLog = (run: Run, why: string): CheckLog => ({
  check: run.name,
  conclusion: run.conclusion,
  url: run.url,
  log: null,
  fromLine: 0,
  toLine: 0,
  ofLines: 0,
  cut: why,
});

export type FailedOn = {
  readonly branch: string;
  readonly pull: number | null;
  readonly commit: string;
  readonly at: string | null;
};

export type Elsewhere =
  | {
      readonly kind: "failed";
      readonly looked: string;
      readonly on: readonly FailedOn[];
    }
  | { readonly kind: "none"; readonly looked: string }
  | { readonly kind: "unread"; readonly why: string };

export type FailingCheck = CheckLog & { readonly failedElsewhere: Elsewhere };

export type LogsAnswer =
  | {
      readonly kind: "found";
      readonly head: string;
      readonly checks: readonly FailingCheck[];
      readonly cut: string | null;
    }
  | Refused;

const HEAD_QUERY = `
query($owner: String!, $name: String!, $number: Int!) {
  rateLimit { cost remaining resetAt }
  repository(owner: $owner, name: $name) { pullRequest(number: $number) {
    headRefOid
    commits(last: 1) { nodes { commit { oid statusCheckRollup { state contexts(first: 100) { ${CHECKS} } } } } }
  } }
}`;

const headAnswer = shape<{
  readonly repository: {
    readonly pullRequest: {
      readonly headRefOid: string;
      readonly commits: HeadCommit | null;
    } | null;
  };
}>({
  repository: shape({
    pullRequest: absentOr(
      shape({ headRefOid: text, commits: absentOr(headCommit, null) }),
      null,
    ),
  }),
});

const headOf = async (
  github: Client,
  ref: PrRef,
  within: number,
): Promise<
  | {
      readonly kind: "head";
      readonly head: string;
      readonly superseded: ReadonlySet<string>;
    }
  | Refused
> => {
  const variables = { owner: ref.owner, name: ref.repo, number: ref.number };
  const read = await github.within<{
    head: string;
    superseded: ReadonlySet<string>;
  } | null>(within, async (bounded) => {
    const raw = await bounded.graphql(HEAD_QUERY, variables);
    if (raw.kind === "fault") return raw;
    const answered = decodeWith(headAnswer, raw.value);
    if (answered.kind === "refused")
      return { kind: "fault", fault: { kind: "decode", why: answered.why } };
    const pull = answered.value.repository.pullRequest;
    if (pull === null) return { kind: "read", value: null };
    const { headRefOid, commits } = pull;
    if (commits?.oid !== headRefOid)
      return {
        kind: "read",
        value: { head: headRefOid, superseded: new Set() },
      };
    const checks = await allChecks(bounded, variables, { headRefOid, commits });
    if (checks.kind === "fault") return checks;
    return {
      kind: "read",
      value: {
        head: headRefOid,
        superseded: supersededCancellations(checks.value),
      },
    };
  });
  if (read.kind === "fault") return readRefusal(ref, read.fault);
  return read.value === null ? missing(ref) : { kind: "head", ...read.value };
};

export const LOGS_WITHIN_MS = 30_000;

const unreadInTime = (run: Run): CheckLog =>
  noLog(
    run,
    `its log was not read: the logs before it took the time pr.logs has${elsewhere(run)}`,
  );

type Logged = { readonly kind: "log"; readonly log: CheckLog } | Refused;

const logged = (log: CheckLog): Logged => ({ kind: "log", log });

type Repository = { readonly owner: string; readonly repo: string };

type Fetched =
  | { readonly kind: "lines"; readonly lines: readonly string[] }
  | {
      readonly kind: "unread";
      readonly refusing: Refused["refusing"];
      readonly why: string;
    }
  | Refused;

const fetchedLog = async (
  github: Client,
  repository: Repository,
  id: number,
  name: string,
  within: number,
): Promise<Fetched> => {
  const raw = await github.within(within, (bounded) =>
    bounded.restText(`${repoPath(repository)}/actions/jobs/${id}/logs`),
  );
  if (raw.kind === "fault" && isSignInFault(raw.fault))
    return faultRefusal(raw.fault);
  if (raw.kind === "fault" && isMissing(raw.fault))
    return {
      kind: "unread",
      refusing: "gone",
      why: `GitHub keeps no log for ${name}: it is not a GitHub Actions job, or its log expired`,
    };
  if (raw.kind === "fault")
    return {
      kind: "unread",
      refusing: refusingOf(raw.fault),
      why: faultWords(raw.fault),
    };
  const lines = linesOf(raw.value);
  return lines.length === 0
    ? {
        kind: "unread",
        refusing: "gone",
        why: `GitHub answered the log of ${name} empty`,
      }
    : { kind: "lines", lines };
};

const logOf = async (
  github: Client,
  ref: PrRef,
  run: Run,
  within: number,
): Promise<Logged> => {
  const read = await fetchedLog(github, ref, run.id, run.name, within);
  if (read.kind === "refused") return read;
  return logged(
    read.kind === "unread"
      ? noLog(run, `${read.why}${elsewhere(run)}`)
      : tailOf(read.lines, run),
  );
};

export const ELSEWHERE_COMMITS = 10;
export const ELSEWHERE_PULLS = 20;

const LATELY_QUERY = `
query($owner: String!, $name: String!, $commits: Int!, $pulls: Int!) {
  rateLimit { cost remaining resetAt }
  repository(owner: $owner, name: $name) {
    defaultBranchRef { name target { ... on Commit { history(first: $commits) { nodes { oid committedDate statusCheckRollup { state contexts(first: 100) { ${CHECKS_ANYWHERE} } } } } } } }
    pullRequests(states: OPEN, first: $pulls, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes {
      number headRefName
      commits(last: 1) { nodes { commit { oid committedDate statusCheckRollup { state contexts(first: 100) { ${CHECKS_ANYWHERE} } } } } }
    } }
  }
}`;

type Ran = {
  readonly oid: string;
  readonly committedDate: string | null;
  readonly statusCheckRollup: Rollup | null;
};

const ran = shape<Ran>({
  oid: text,
  committedDate: absentOr(text, null),
  statusCheckRollup: absentOr(rollup, null),
});

const lately = shape<{
  readonly repository: {
    readonly defaultBranchRef: {
      readonly name: string;
      readonly target: {
        readonly history: { readonly nodes: readonly Ran[] } | null;
      } | null;
    } | null;
    readonly pullRequests: {
      readonly nodes: readonly {
        readonly number: number;
        readonly headRefName: string;
        readonly commits: HeadCommit;
      }[];
    };
  };
}>({
  repository: shape({
    defaultBranchRef: absentOr(
      shape({
        name: text,
        target: absentOr(
          shape({
            history: absentOr(shape({ nodes: list(ran) }), null),
          }),
          null,
        ),
      }),
      null,
    ),
    pullRequests: shape({
      nodes: list(
        shape({ number: whole, headRefName: text, commits: headCommit }),
      ),
    }),
  }),
});

type Seen = {
  readonly on: Omit<FailedOn, "at">;
  readonly committed: string | null;
  readonly rollup: Rollup | null;
};

const failedLately = async (
  github: Client,
  ref: PrRef,
  within: number,
): Promise<
  | {
      readonly kind: "seen";
      readonly looked: string;
      readonly seen: readonly Seen[];
    }
  | { readonly kind: "unread"; readonly why: string }
> => {
  const read = await github.within(within, async (bounded) => {
    const raw = await bounded.graphql(LATELY_QUERY, {
      owner: ref.owner,
      name: ref.repo,
      commits: ELSEWHERE_COMMITS,
      pulls: ELSEWHERE_PULLS,
    });
    if (raw.kind === "fault") return raw;
    const answered = decodeWith(lately, raw.value);
    return answered.kind === "refused"
      ? { kind: "fault", fault: { kind: "decode", why: answered.why } }
      : { kind: "read", value: answered.value.repository };
  });
  if (read.kind === "fault")
    return { kind: "unread", why: faultWords(read.fault) };
  const branch = read.value.defaultBranchRef;
  const commits =
    branch === null
      ? []
      : (branch.target?.history?.nodes ?? []).map((commit): Seen => ({
          on: { branch: branch.name, pull: null, commit: commit.oid },
          committed: commit.committedDate,
          rollup: commit.statusCheckRollup,
        }));
  const pulls = read.value.pullRequests.nodes.flatMap((other): Seen[] =>
    other.number === ref.number || other.commits.oid === null
      ? []
      : [
          {
            on: {
              branch: other.headRefName,
              pull: other.number,
              commit: other.commits.oid,
            },
            committed: other.commits.at,
            rollup: other.commits.rollup,
          },
        ],
  );
  const looked = [
    ...(branch === null
      ? []
      : [`the last ${commits.length} commits of ${branch.name}`]),
    `the heads of the ${pulls.length} other open pull requests updated last`,
  ].join(" and ");
  return { kind: "seen", looked, seen: [...commits, ...pulls] };
};

const elsewhereOf = (
  found: Awaited<ReturnType<typeof failedLately>>,
  check: string,
): Elsewhere => {
  if (found.kind === "unread") return found;
  const on = found.seen.flatMap((one): FailedOn[] => {
    const red = redChecksOf(one.rollup).find((run) => run.name === check);
    return red === undefined
      ? []
      : [{ ...one.on, at: red.at ?? one.committed }];
  });
  return on.length === 0
    ? { kind: "none", looked: found.looked }
    : { kind: "failed", looked: found.looked, on };
};

export const logs = async (tend: Tend, ref: PrRef): Promise<LogsAnswer> => {
  const github = client(tend);
  const clock = tend.world.clock;
  const until =
    clock.now() + (tend.madeBy.kind === "listener" ? 12_000 : LOGS_WITHIN_MS);
  const left = () => Math.min(READ_STALL_MS, until - clock.now());
  const found = await headOf(github, ref, left());
  if (found.kind !== "head") return found;
  const head = found.head;
  if (left() <= 0) return faultRefusal({ kind: "timeout" });
  const read = await github.within(left(), (bounded) =>
    bounded.rest(
      "GET",
      `${repoPath(ref)}/commits/${encodeURIComponent(head)}/check-runs?per_page=100`,
      null,
    ),
  );
  if (read.kind === "fault") return faultRefusal(read.fault);
  const listed = decodeWith(runs, read.value);
  if (listed.kind === "refused")
    return faultRefusal({ kind: "decode", why: listed.why });
  const failed = listed.value.check_runs
    .filter(
      (run) =>
        run.conclusion !== "cancelled" ||
        run.check_suite === null ||
        !found.superseded.has(suiteJob(run.check_suite.id, run.name)),
    )
    .map((run): Run => ({
      id: run.id,
      name: run.name,
      status: run.status,
      conclusion: run.conclusion,
      url: run.html_url,
    }))
    .filter(failing);
  const elsewhere =
    failed.length === 0 ? null : failedLately(github, ref, left());
  const tails: CheckLog[] = [];
  for (const run of failed) {
    const one =
      clock.now() >= until
        ? logged(unreadInTime(run))
        : await logOf(github, ref, run, left());
    if (one.kind === "refused") return one;
    tails.push(one.log);
  }
  const looked = elsewhere === null ? null : await elsewhere;
  const checks =
    looked === null
      ? []
      : tails.map((one): FailingCheck => ({
          ...one,
          failedElsewhere: elsewhereOf(looked, one.check),
        }));
  const unread = listed.value.total_count - listed.value.check_runs.length;
  return {
    kind: "found",
    head,
    checks,
    cut:
      unread > 0
        ? `${unread} more checks ran at the head than GitHub listed: the ones past the first 100 are not read`
        : null,
  };
};

export type LogLines =
  | { readonly kind: "range"; readonly from: number; readonly to: number }
  | {
      readonly kind: "matching";
      readonly words: readonly string[];
      readonly around: number;
    };

type Part = {
  readonly fromLine: number;
  readonly toLine: number;
  readonly log: string;
};

export type JobLog =
  | (Part & {
      readonly kind: "range";
      readonly job: number;
      readonly ofLines: number;
      readonly cut: string | null;
    })
  | {
      readonly kind: "matching";
      readonly job: number;
      readonly ofLines: number;
      readonly matched: number;
      readonly parts: readonly Part[];
      readonly cut: string | null;
    }
  | Refused;

export const invalid = (why: string): Refused => ({
  kind: "refused",
  missingPull: false,
  refusing: "invalid",
  why,
});

const JOB_PATH =
  /^\/([^/]+)\/([^/]+)\/(?:actions\/runs\/\d+\/job|runs)\/(\d+)\/?$/;

const jobIdIn = (
  repository: Repository,
  job: number | string,
): { readonly kind: "id"; readonly id: number } | Refused => {
  const named = `${repository.owner}/${repository.repo}`;
  if (typeof job === "number")
    return job > 0 ? { kind: "id", id: job } : invalid(`${job} is no job's id`);
  const link = URL.parse(job);
  const found =
    link !== null && link.origin === GITHUB.web
      ? JOB_PATH.exec(link.pathname)
      : null;
  if (found === null)
    return invalid(
      `job is a job's id or its link, as ${GITHUB.web}/${named}/actions/runs/<run>/job/<job>; ${job} is neither`,
    );
  const [, owner, repo, id] = found;
  return `${owner}/${repo}`.toLowerCase() === named.toLowerCase()
    ? { kind: "id", id: Number(id) }
    : invalid(`${job} is a job of ${owner}/${repo}, not ${named}`);
};

const askedRefusal = (lines: LogLines): string | null => {
  if (lines.kind === "range")
    return lines.from >= 1 && lines.to >= lines.from
      ? null
      : "a range runs from line 1 or later to a line no earlier than from";
  return lines.words.length > 0 &&
    lines.words.every((word) => word.trim() !== "")
    ? null
    : "words holds at least one word, none of them empty";
};

const partOf = (
  lines: readonly string[],
  start: number,
  end: number,
): Part => ({
  fromLine: start + 1,
  toLine: end + 1,
  log: lines.slice(start, end + 1).join("\n"),
});

const rangeIn = (
  lines: readonly string[],
  job: number,
  from: number,
  to: number,
): JobLog => {
  if (from > lines.length)
    return invalid(
      `the log of job ${job} has ${lines.length} lines, so line ${from} is past its end`,
    );
  const asked = Math.min(to, lines.length);
  const last = Math.min(asked, from + JOB_LINES - 1);
  return {
    kind: "range",
    job,
    ofLines: lines.length,
    ...partOf(lines, from - 1, last - 1),
    cut:
      last < asked
        ? `lines ${last + 1} to ${asked} are not shown: read them with a range from line ${last + 1}`
        : null,
  };
};

const matchingIn = (
  lines: readonly string[],
  job: number,
  words: readonly string[],
  around: number,
): JobLog => {
  const needles = words.map((word) => word.toLowerCase());
  const hits = lines.flatMap((line, at) => {
    const lower = line.toLowerCase();
    return needles.some((needle) => lower.includes(needle)) ? [at] : [];
  });
  const windows = hits.reduce<[number, number][]>((merged, at) => {
    const start = Math.max(0, at - around);
    const end = Math.min(lines.length - 1, at + around);
    const last = merged.at(-1);
    if (last !== undefined && start <= last[1] + 1) last[1] = end;
    else merged.push([start, end]);
    return merged;
  }, []);
  const parts: Part[] = [];
  let room = JOB_LINES;
  for (const [start, end] of windows) {
    if (room === 0) break;
    const last = Math.min(end, start + room - 1);
    parts.push(partOf(lines, start, last));
    room -= last - start + 1;
  }
  const after = parts.at(-1)?.toLine ?? 0;
  const unshown = hits.filter((at) => at >= after).length;
  return {
    kind: "matching",
    job,
    ofLines: lines.length,
    matched: hits.length,
    parts,
    cut:
      unshown > 0
        ? `${unshown} of the ${hits.length} matching lines, from line ${after + 1} on, are not shown: narrow the words, or read a range from line ${after + 1}`
        : null,
  };
};

export const jobLog = async (
  tend: Tend,
  repository: Repository,
  job: number | string,
  lines: LogLines,
): Promise<JobLog> => {
  const asked = askedRefusal(lines);
  if (asked !== null) return invalid(asked);
  const found = jobIdIn(repository, job);
  if (found.kind === "refused") return found;
  const read = await fetchedLog(
    client(tend),
    repository,
    found.id,
    `job ${found.id}`,
    READ_STALL_MS,
  );
  if (read.kind === "refused") return read;
  if (read.kind === "unread")
    return {
      kind: "refused",
      missingPull: false,
      refusing: read.refusing,
      why: read.why,
    };
  return lines.kind === "range"
    ? rangeIn(read.lines, found.id, lines.from, lines.to)
    : matchingIn(read.lines, found.id, lines.words, lines.around);
};
