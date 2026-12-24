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
  client,
  delayedRead,
  faultWords,
  isGone,
  isSignInFault,
  type Client,
  type Fault,
  type Read,
} from "../github/client";
import {
  absentOr,
  CHECKS,
  headCommit,
  shape,
  suiteJob,
  supersededCancellations,
  type HeadCommit,
  type PrFacts,
  type PullState,
} from "../github/facts";
import { allChecks, pull, type History } from "../github/pulls";
import { withDismissals } from "./dismissals";

export type PrRef = {
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
};

export type Refused = {
  readonly kind: "refused";
  readonly missingPull: boolean;
  readonly refusing: "invalid" | "unreachable" | "gone" | "denied";
  readonly why: string;
};

export const checkoutOf = (tend: Tend): string | null => {
  if (tend.caller.kind !== "tendy") return null;
  const tendy = tend.caller.who.tendy;
  return (
    tend.roster().entries.find((entry) => entry.id === tendy)?.worktree ?? null
  );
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
const MOST_FILE_PAGES = 30;
const FILES_PER_PAGE = 100;

const encoder = new TextEncoder();

const bytesOf = (value: string): number => encoder.encode(value).length;

export const faultRefusal = (fault: Fault): Refused => ({
  kind: "refused",
  missingPull: false,
  refusing: isSignInFault(fault) ? "invalid" : "unreachable",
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
    ? { kind: "found", facts: await withDismissals(tend, ref, found.facts) }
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

// A delayed observation never stands in for facts at a write.
export const forLook = async (
  tend: Tend,
  ref: PrRef,
  history: History,
): Promise<Found | { kind: "delayed" }> => {
  const read = await readPull(client(tend), ref, history);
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
    nodes { ... on PullRequest { number title url author { login } isDraft headRefName baseRefName headRefOid updatedAt labels(first: 20) { nodes { name } } } }
  }
}`;

export type Row = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly author: string;
  readonly draft: boolean;
  readonly headRef: string;
  readonly baseRef: string;
  readonly head: string;
  readonly labels: readonly string[];
  readonly updatedAt: string;
};

type RawRow = Omit<
  Row,
  "author" | "draft" | "headRef" | "baseRef" | "head" | "labels"
> & {
  readonly author: { readonly login: string } | null;
  readonly isDraft: boolean;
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
  const data = await client(tend).within(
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

type File = {
  readonly path: string;
  readonly status: string;
  readonly additions: number;
  readonly deletions: number;
  readonly patch: string | null;
};

const file: Decoder<File> = {
  decode: (value, where, refuse) => {
    const raw = shape<{
      readonly filename: string;
      readonly status: string;
      readonly additions: number;
      readonly deletions: number;
      readonly patch: string | null;
    }>({
      filename: text,
      status: text,
      additions: whole,
      deletions: whole,
      patch: absentOr(text, null),
    }).decode(value, where, refuse);
    return {
      path: raw.filename,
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
  const chunks = files.flatMap(({ patch, ...one }): Chunk[] => {
    if (patch === null) return [{ ...one, patch: NO_PATCH, part: null }];
    const pieces = piecesOf(patch, PAGE_BYTES);
    return pieces.map((piece, at) => ({
      ...one,
      patch: piece,
      part: pieces.length === 1 ? null : `${at + 1} of ${pieces.length}`,
    }));
  });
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
          read.value.files.map((one) => ({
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

export const tailOf = (raw: string, run: Run): CheckLog => {
  const all = raw.replace(TERMINAL_ESCAPE, "").replace(/\n+$/, "").split("\n");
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

export type LogsAnswer =
  | {
      readonly kind: "found";
      readonly head: string;
      readonly checks: readonly CheckLog[];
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

const logOf = async (
  github: Client,
  ref: PrRef,
  run: Run,
  within: number,
): Promise<Logged> => {
  const raw = await github.within(within, (bounded) =>
    bounded.restText(`${repoPath(ref)}/actions/jobs/${run.id}/logs`),
  );
  if (raw.kind === "fault" && isSignInFault(raw.fault))
    return faultRefusal(raw.fault);
  if (raw.kind === "fault" && isMissing(raw.fault))
    return logged(
      noLog(
        run,
        `GitHub keeps no log for ${run.name}: it is not a GitHub Actions job, or its log expired${elsewhere(run)}`,
      ),
    );
  if (raw.kind === "fault")
    return logged(noLog(run, `${faultWords(raw.fault)}${elsewhere(run)}`));
  return logged(tailOf(raw.value, run));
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
  const checks: CheckLog[] = [];
  for (const run of failed) {
    const one =
      clock.now() >= until
        ? logged(unreadInTime(run))
        : await logOf(github, ref, run, left());
    if (one.kind === "refused") return one;
    checks.push(one.log);
  }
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
