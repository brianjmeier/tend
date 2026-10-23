import { checkStateOf, worstByName, type CheckState } from "./lib/github";
import { isRecord } from "./lib/decode";
import { messageOf } from "./lib/errors";
import type { ManagedCommandRunner } from "./lib/managed-command";

export const PAGE_BYTES = 40_000;
export const LOG_LINES = 200;
const LIST_SIZE = 100;
const THREAD_LIST_SIZE = 50;
const SOURCE = "prs.reads";

export const VIEW_SECTIONS = ["body", "checks", "threads", "comments", "reviews", "timeline", "files"] as const;
export type ViewSection = (typeof VIEW_SECTIONS)[number];
const DEFAULT_SECTIONS: readonly ViewSection[] = ["body", "checks", "threads"];
type ListSection = Exclude<ViewSection, "body">;

export const FIND_STATES = ["open", "merged", "closed", "all"] as const;
export type FindState = (typeof FIND_STATES)[number];
export type Ci = "passing" | "failing" | "pending" | "none";

export type FindInput = { repo?: string; author?: string; state?: string; head?: string; base?: string; text?: string; commit?: string; limit?: number; after?: string };
export type ViewInput = { repo?: string; pr: number; include?: readonly string[]; after?: string; page?: number };
export type DiffInput = { repo?: string; pr: number; files?: readonly string[]; nameOnly?: boolean; page?: number };
export type LogsInput = { repo?: string; pr: number; check: string; lines?: number; page?: number };

export class ReadRefused extends Error {}

const field = (value: unknown, ...path: string[]): unknown => path.reduce<unknown>((at, key) => (isRecord(at) ? at[key] : undefined), value);
const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
const count = (value: unknown): number => (typeof value === "number" ? value : 0);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const login = (value: unknown): string | null => text(field(value, "login"));
const encoder = new TextEncoder();
const byteLength = (value: string): number => encoder.encode(value).length;
const plainWord = (value: string | null): string | null => (value === null ? null : value.toLowerCase().replace(/_/g, " "));
const sortedBy = <T,>(items: readonly T[], key: (item: T) => number): T[] => [...items].sort((a, b) => key(a) - key(b));

type Repository = { owner: string; name: string; full: string };

const piecesOf = (body: string, limit: number): string[] => {
	const pieces: string[] = [];
	let piece = "";
	let size = 0;
	const flush = () => {
		if (piece !== "") pieces.push(piece);
		piece = "";
		size = 0;
	};
	for (const line of body.split(/(?<=\n)/)) {
		const bytes = byteLength(line);
		if (size + bytes <= limit) {
			piece += line;
			size += bytes;
			continue;
		}
		flush();
		let rest = line;
		while (byteLength(rest) > limit) {
			let cut = Math.min(rest.length, limit);
			while (byteLength(rest.slice(0, cut)) > limit) cut = Math.floor(cut * 0.9);
			pieces.push(rest.slice(0, cut));
			rest = rest.slice(cut);
		}
		piece = rest;
		size = byteLength(rest);
	}
	flush();
	return pieces.length === 0 ? [""] : pieces;
};

const pageOf = (pages: number, page: number | undefined): number => {
	const asked = page ?? 1;
	if (!Number.isInteger(asked) || asked < 1) throw new ReadRefused(`page counts from 1; ${asked} is not a page. Leave page out for the first one.`);
	if (asked > pages) throw new ReadRefused(`page ${asked} is past the last page, ${pages}. Ask for page ${pages} or lower.`);
	return asked;
};

export const pagedText = (body: string, page: number | undefined, limit = PAGE_BYTES) => {
	const pieces = piecesOf(body, limit);
	const at = pageOf(pieces.length, page);
	return { text: pieces[at - 1]!, page: at, pages: pieces.length };
};

const graphqlArgv = (query: string, strings: Record<string, string | undefined>, numbers: Record<string, number>): string[] => [
	"gh", "api", "graphql", "-f", `query=${query}`,
	...Object.entries(strings).flatMap(([key, value]) => (value === undefined ? [] : ["-f", `${key}=${value}`])),
	...Object.entries(numbers).flatMap(([key, value]) => ["-F", `${key}=${value}`]),
];

const CHECK_NODE = `__typename
	... on CheckRun { databaseId name status conclusion detailsUrl }
	... on StatusContext { context state targetUrl }`;

const ROW = `fragment Row on PullRequest {
	repository { nameWithOwner }
	number title state isDraft baseRefName headRefName headRefOid updatedAt reviewDecision
	reviewThreads(first: ${LIST_SIZE}) { totalCount nodes { isResolved } }
	commits(last: 1) { nodes { commit { oid statusCheckRollup { contexts(first: ${LIST_SIZE}) { nodes { ${CHECK_NODE} } } } } } }
}`;

const SEVERITY: Readonly<Record<CheckState, number>> = { failing: 0, pending: 1, passing: 2, skipped: 3 };

const ciOf = (states: readonly { name: string; state: CheckState }[]): Ci => {
	const worst = [...worstByName(states).values()];
	if (worst.length === 0) return "none";
	if (worst.includes("failing")) return "failing";
	return worst.includes("pending") ? "pending" : "passing";
};

const headCommitOf = (pr: unknown): unknown => list(field(pr, "commits", "nodes")).map((node) => field(node, "commit")).find((commit) => text(field(commit, "oid")) === text(field(pr, "headRefOid")));
const contextsOf = (pr: unknown): unknown => field(headCommitOf(pr), "statusCheckRollup", "contexts");
const knownStates = (nodes: readonly unknown[]) => nodes.flatMap((node) => {
	const state = checkStateOf(node);
	return state === undefined ? [] : [state];
});

const unresolvedOf = (pr: unknown): number | string => {
	const threads = field(pr, "reviewThreads");
	const nodes = list(field(threads, "nodes"));
	const unresolved = nodes.filter((thread) => field(thread, "isResolved") === false).length;
	const total = count(field(threads, "totalCount"));
	return nodes.length >= total ? unresolved : `at least ${unresolved}: only ${nodes.length} of ${total} threads were counted; view the pull request with include ["threads"] for all of them`;
};

export type FindRow = { number: number; title: string; state: string; draft: boolean; base: string; head: string; headSha: string; ci: Ci; reviewDecision: string; unresolvedThreads: number | string; updatedAt: string };

const rowOf = (pr: unknown): FindRow => ({
	number: count(field(pr, "number")),
	title: text(field(pr, "title")) ?? "",
	state: text(field(pr, "state")) ?? "UNKNOWN",
	draft: field(pr, "isDraft") === true,
	base: text(field(pr, "baseRefName")) ?? "",
	head: text(field(pr, "headRefName")) ?? "",
	headSha: text(field(pr, "headRefOid")) ?? "",
	ci: ciOf(knownStates(list(field(contextsOf(pr), "nodes")))),
	reviewDecision: plainWord(text(field(pr, "reviewDecision"))) ?? "none yet",
	unresolvedThreads: unresolvedOf(pr),
	updatedAt: text(field(pr, "updatedAt")) ?? "",
});

const STATE_QUALIFIER: Readonly<Record<FindState, string>> = { open: "is:open", merged: "is:merged", closed: "is:closed is:unmerged", all: "" };
const STATE_MATCHES: Readonly<Record<FindState, (state: string) => boolean>> = {
	open: (state) => state === "OPEN",
	merged: (state) => state === "MERGED",
	closed: (state) => state === "CLOSED",
	all: () => true,
};
const isFindState = (value: string): value is FindState => (FIND_STATES as readonly string[]).includes(value);
const isSection = (value: string): value is ViewSection => (VIEW_SECTIONS as readonly string[]).includes(value);

const QUALIFIER = /(^|\s)-?[a-z][a-z-]*:/i;
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const BRANCH = /^[^\s"':]+$/;

const searchTermsOf = (input: FindInput) => {
	if (input.text !== undefined && QUALIFIER.test(input.text)) throw new ReadRefused("text is plain words; use the author, state, head, base or commit inputs instead of qualifiers");
	if (input.author !== undefined && input.author !== "me" && !LOGIN.test(input.author)) throw new ReadRefused(`author ${JSON.stringify(input.author)} is not a GitHub login. Pass a login, or "me" for the person gh is signed in as.`);
	for (const [name, value] of [["head", input.head], ["base", input.base]] as const) {
		if (value !== undefined && !BRANCH.test(value)) throw new ReadRefused(`${name} ${JSON.stringify(value)} is not a branch name: a branch name has no spaces, quotes or colons.`);
	}
	return [
		input.author === undefined ? "" : `author:${input.author === "me" ? "@me" : input.author}`,
		input.head === undefined ? "" : `head:"${input.head}"`,
		input.base === undefined ? "" : `base:"${input.base}"`,
		input.text ?? "",
	];
};

type Check = { name: string; state: CheckState; conclusion: string | null; url: string | null; commit: string; kind: "GitHub Actions job" | "external status"; jobId: number | null };

const checkOf = (node: unknown, commit: string): Check | null => {
	const read = checkStateOf(node);
	if (read === undefined) return null;
	const isRun = field(node, "__typename") === "CheckRun";
	return {
		name: read.name,
		state: read.state,
		conclusion: plainWord(isRun ? text(field(node, "conclusion")) ?? text(field(node, "status")) : text(field(node, "state"))),
		url: text(field(node, isRun ? "detailsUrl" : "targetUrl")),
		commit,
		kind: isRun ? "GitHub Actions job" : "external status",
		jobId: isRun ? count(field(node, "databaseId")) : null,
	};
};

const SECTION_QUERY: Readonly<Record<ListSection, string>> = {
	checks: `commits(last: 1) { nodes { commit { oid statusCheckRollup { contexts(first: ${LIST_SIZE}, after: $after) { totalCount pageInfo { hasNextPage endCursor } nodes { ${CHECK_NODE} } } } } } }`,
	threads: `reviewThreads(first: ${THREAD_LIST_SIZE}, after: $after) { totalCount pageInfo { hasNextPage endCursor } nodes { id isResolved isOutdated path line originalLine comments(first: ${LIST_SIZE}) { totalCount nodes { databaseId author { login } body createdAt } } } }`,
	comments: `comments(first: ${LIST_SIZE}, after: $after) { totalCount pageInfo { hasNextPage endCursor } nodes { databaseId id author { login } body createdAt } }`,
	reviews: `reviews(first: ${LIST_SIZE}, after: $after) { totalCount pageInfo { hasNextPage endCursor } nodes { databaseId id state author { login } body submittedAt } }`,
	timeline: `timelineItems(first: ${LIST_SIZE}, after: $after, itemTypes: [MERGED_EVENT, CLOSED_EVENT, REOPENED_EVENT, PULL_REQUEST_REVIEW, READY_FOR_REVIEW_EVENT, CONVERT_TO_DRAFT_EVENT, REVIEW_REQUESTED_EVENT]) { filteredCount pageInfo { hasNextPage endCursor } nodes { __typename
		... on MergedEvent { createdAt actor { login } }
		... on ClosedEvent { createdAt actor { login } }
		... on ReopenedEvent { createdAt actor { login } }
		... on ReadyForReviewEvent { createdAt actor { login } }
		... on ConvertToDraftEvent { createdAt actor { login } }
		... on ReviewRequestedEvent { createdAt actor { login } }
		... on PullRequestReview { state submittedAt author { login } } } }`,
	files: `files(first: ${LIST_SIZE}, after: $after) { totalCount pageInfo { hasNextPage endCursor } nodes { path additions deletions } }`,
};

const SECTION_FIELD: Readonly<Record<ListSection, (pr: unknown) => unknown>> = {
	checks: contextsOf,
	threads: (pr) => field(pr, "reviewThreads"),
	comments: (pr) => field(pr, "comments"),
	reviews: (pr) => field(pr, "reviews"),
	timeline: (pr) => field(pr, "timelineItems"),
	files: (pr) => field(pr, "files"),
};

const EVENT_OF: Readonly<Record<string, string>> = {
	MergedEvent: "merged",
	ClosedEvent: "closed",
	ReopenedEvent: "reopened",
	ReadyForReviewEvent: "marked ready for review",
	ConvertToDraftEvent: "converted to draft",
	ReviewRequestedEvent: "review requested",
};

const ITEM_OF: Readonly<Record<Exclude<ListSection, "checks">, (node: unknown) => unknown>> = {
	threads: (thread) => {
		const comments = field(thread, "comments");
		const nodes = list(field(comments, "nodes"));
		const total = count(field(comments, "totalCount"));
		const line = field(thread, "line") ?? field(thread, "originalLine");
		return {
			threadId: text(field(thread, "id")),
			resolved: field(thread, "isResolved") === true,
			outdated: field(thread, "isOutdated") === true,
			at: `${text(field(thread, "path")) ?? ""}${typeof line === "number" ? `:${line}` : ""}`,
			comments: nodes.map((comment) => ({ commentId: count(field(comment, "databaseId")), author: login(field(comment, "author")), body: text(field(comment, "body")) ?? "", createdAt: text(field(comment, "createdAt")) })),
			...(total > nodes.length ? { commentsNotShown: `${total - nodes.length} later comments are not shown; read them on GitHub at this thread` } : {}),
		};
	},
	comments: (comment) => ({ commentId: count(field(comment, "databaseId")), nodeId: text(field(comment, "id")), author: login(field(comment, "author")), body: text(field(comment, "body")) ?? "", createdAt: text(field(comment, "createdAt")) }),
	reviews: (review) => ({ reviewId: count(field(review, "databaseId")), nodeId: text(field(review, "id")), state: text(field(review, "state")), author: login(field(review, "author")), body: text(field(review, "body")) ?? "", submittedAt: text(field(review, "submittedAt")) }),
	timeline: (item) => {
		const kind = text(field(item, "__typename")) ?? "";
		const isReview = kind === "PullRequestReview";
		return {
			event: isReview ? `reviewed: ${plainWord(text(field(item, "state"))) ?? "unknown"}` : EVENT_OF[kind] ?? kind,
			by: login(field(item, isReview ? "author" : "actor")),
			at: text(field(item, isReview ? "submittedAt" : "createdAt")),
		};
	},
	files: (file) => ({ path: text(field(file, "path")), additions: count(field(file, "additions")), deletions: count(field(file, "deletions")) }),
};

const listedOf = <T,>(connection: unknown, items: T[], section: ListSection, pr: number, repo: string) => {
	const total = Math.max(count(field(connection, section === "timeline" ? "filteredCount" : "totalCount")), items.length);
	const cursor = text(field(connection, "pageInfo", "endCursor"));
	const more = field(connection, "pageInfo", "hasNextPage") === true && cursor !== null;
	return {
		items, shown: items.length, total,
		next: more ? { repo, pr, include: [section], after: cursor } : null,
		...(more ? { more: `${total - items.length} more not shown: call actions.prs.view with next as the input` } : {}),
	};
};

type DiffFile = { path: string; status: string; additions: number; deletions: number; patch: string | null };

const globMatches = (patterns: readonly string[] | undefined) => {
	if (patterns === undefined || patterns.length === 0) return () => true;
	const globs = patterns.map((pattern) => new Bun.Glob(pattern));
	return (path: string) => globs.some((glob) => glob.match(path));
};

const NO_PATCH = "GitHub sends no patch for this file: it is binary, renamed without changes, or too large to show.";
const ERROR_MARK = /##\[error\]/;
const lastIndexWhere = <T,>(items: readonly T[], matches: (item: T) => boolean): number => {
	for (let index = items.length - 1; index >= 0; index -= 1) if (matches(items[index]!)) return index;
	return -1;
};

const RATE_LIMITED = /rate limit/i;
const TRANSIENT = /timed out|\b(502|503|504)\b|Bad Gateway|Service Unavailable|Gateway Time-?out|unexpected EOF|connection reset|i\/o timeout|TLS handshake timeout|dial tcp|no such host|temporarily unavailable|Something went wrong while executing your query/i;
const SIGNED_OUT = /gh auth login|Bad credentials|HTTP 401|not logged in|authentication required|requires authentication/i;
const NO_PR = /Could not resolve to a PullRequest/i;
const NO_REPOSITORY = /Could not resolve to a Repository/i;
const NOT_FOUND = /Not Found|HTTP 404/i;
const SPAWN = /ENOENT|EACCES|posix_spawn|spawn|executable/i;

export const prReads = ({ runner, repository, managed }: { runner: ManagedCommandRunner; repository: string; managed: readonly string[] }) => {
	const repositories = [...new Set([repository, ...managed])];
	const managedLine = `The repositories this station manages: ${repositories.join(", ")}.`;

	const repositoryOf = (repo: string | undefined): Repository => {
		const full = repo ?? repository;
		const match = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(full);
		if (match === null || !repositories.includes(full)) throw new ReadRefused(`${JSON.stringify(full)} is not a repository this station manages. ${managedLine} Pass one of them as repo, or leave repo out for ${repository}.`);
		return { owner: match[1]!, name: match[2]!, full };
	};

	const plainly = (error: unknown, about: string): Error => {
		if (error instanceof ReadRefused) return error;
		const said = messageOf(error);
		if (RATE_LIMITED.test(said) || /resting/i.test(said)) {
			const until = /until ([^.]+)\./.exec(said)?.[1];
			return new ReadRefused(`GitHub's rate limit is spent, so ${about} was not read. ${until === undefined ? "Retry in a few minutes." : `Retry after ${until}.`}`);
		}
		if (SIGNED_OUT.test(said)) return new ReadRefused(`gh is not signed in on the machine the PRs station runs on, so ${about} was not read. Ask the person to run \`gh auth login\` there, then retry.`);
		if (NO_REPOSITORY.test(said)) return new ReadRefused(`GitHub has no repository by that name, so ${about} was not read. ${managedLine}`);
		if (NO_PR.test(said) || NOT_FOUND.test(said)) return new ReadRefused(`GitHub found no ${about}. Check the pull request number; actions.prs.find lists the pull requests there. ${managedLine}`);
		if (TRANSIENT.test(said)) return new ReadRefused(`GitHub did not answer for ${about}, even after the station tried again. It is safe to retry this read.`);
		if (SPAWN.test(said)) return new ReadRefused(`gh could not start on the machine the PRs station runs on, so ${about} was not read. Check that gh is installed there; then it is safe to retry.`);
		return new ReadRefused(`GitHub refused to read ${about}: ${said.split("\n")[0]!.replace(/^gh exited with status \d+\.\s*/, "").slice(0, 200)} Check the inputs; it is safe to retry.`);
	};

	const call = async (argv: string[], about: string): Promise<string> => {
		let result: Awaited<ReturnType<ManagedCommandRunner["run"]>>;
		try { result = await runner.run(argv, { source: SOURCE }); }
		catch (error) { throw plainly(error, about); }
		if (result.exitCode !== 0) throw plainly(new Error(`${result.stderr}\n${result.stdout}`), about);
		return result.stdout;
	};

	const json = async (argv: string[], about: string): Promise<unknown> => {
		const out = await call(argv, about);
		let parsed: unknown;
		try { parsed = JSON.parse(out); }
		catch { throw new ReadRefused(`GitHub's answer for ${about} was not readable. It is safe to retry.`); }
		const errors = list(field(parsed, "errors"));
		if (errors.length > 0) throw plainly(new Error(errors.map((error) => text(field(error, "message")) ?? "unknown").join("; ")), about);
		return parsed;
	};

	const viewQuery = (sections: readonly ViewSection[]) => {
		const lists = sections.filter((section): section is ListSection => section !== "body");
		const declared = lists.length > 0 ? ", $after: String" : "";
		const parts = [sections.includes("body") ? "body" : "", ...lists.map((section) => SECTION_QUERY[section])].filter((part) => part !== "").join("\n");
		return `query PrView($owner: String!, $name: String!, $number: Int!${declared}) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { number title state isDraft url baseRefName headRefName headRefOid\n${parts} } } }`;
	};

	const readPr = async (repo: Repository, pr: number, sections: readonly ViewSection[], after: string | undefined): Promise<unknown> => {
		const about = `pull request #${pr} in ${repo.full}`;
		const answer = await json(graphqlArgv(viewQuery(sections), { owner: repo.owner, name: repo.name, after }, { number: pr }), about);
		const read = field(answer, "data", "repository", "pullRequest");
		if (!isRecord(read)) throw plainly(new Error("Could not resolve to a PullRequest"), about);
		return read;
	};

	const checksOf = (pr: unknown) => {
		const commit = text(field(pr, "headRefOid")) ?? "";
		const rows = list(field(contextsOf(pr), "nodes")).flatMap((node) => {
			const check = checkOf(node, commit);
			return check === null ? [] : [check];
		});
		return { summary: ciOf(rows), rows: sortedBy(rows, (row) => SEVERITY[row.state]) };
	};

	const findByCommit = async (repo: Repository, commit: string, state: FindState, limit: number) => {
		const pulls = list(await json(["gh", "api", `repos/${repo.full}/commits/${encodeURIComponent(commit)}/pulls?per_page=${LIST_SIZE}`], `commit ${commit} in ${repo.full}`));
		const numbers = pulls.map((pull) => count(field(pull, "number"))).filter((number) => number > 0);
		if (numbers.length === 0) return { repo: repo.full, items: [], shown: 0, total: 0, next: null };
		const query = `query PrRows($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${numbers.map((number) => `pr${number}: pullRequest(number: ${number}) { ...Row }`).join(" ")} } }\n${ROW}`;
		const read = field(await json(graphqlArgv(query, { owner: repo.owner, name: repo.name }, {}), `the pull requests holding commit ${commit}`), "data", "repository");
		const rows = numbers.map((number) => rowOf(field(read, `pr${number}`))).filter((row) => STATE_MATCHES[state](row.state));
		const shown = rows.slice(0, limit);
		const more = shown.length < rows.length;
		return {
			repo: repo.full, items: shown, shown: shown.length, total: rows.length,
			next: more ? { repo: repo.full, commit, state, limit: rows.length } : null,
			...(more ? { more: `${rows.length - shown.length} more not shown: call actions.prs.find with next as the input` } : {}),
		};
	};

	const find = async (input: FindInput) => {
		const repo = repositoryOf(input.repo);
		const limit = Math.min(Math.max(Math.floor(input.limit ?? 30), 1), LIST_SIZE);
		const state = input.state ?? (input.commit === undefined ? "open" : "all");
		if (!isFindState(state)) throw new ReadRefused(`state ${JSON.stringify(state)} is not one of: ${FIND_STATES.join(", ")}.`);
		const asked = searchTermsOf(input);
		if (input.commit !== undefined) return findByCommit(repo, input.commit, state, limit);
		const terms = [`repo:${repo.full}`, "is:pr", STATE_QUALIFIER[state], ...asked].filter((term) => term !== "");
		const query = `query PrFind($q: String!, $first: Int!, $after: String) { search(query: $q, type: ISSUE, first: $first, after: $after) { issueCount pageInfo { hasNextPage endCursor } nodes { ...Row } } }\n${ROW}`;
		const search = field(await json(graphqlArgv(query, { q: terms.join(" "), after: input.after }, { first: limit }), `the pull requests in ${repo.full}`), "data", "search");
		const nodes = list(field(search, "nodes")).filter(isRecord);
		const items = nodes.filter((node) => text(field(node, "repository", "nameWithOwner")) === repo.full).map(rowOf);
		const total = Math.max(count(field(search, "issueCount")) - (nodes.length - items.length), items.length);
		const cursor = text(field(search, "pageInfo", "endCursor"));
		const more = field(search, "pageInfo", "hasNextPage") === true && cursor !== null;
		return {
			repo: repo.full, items, shown: items.length, total,
			next: more ? { ...input, repo: repo.full, after: cursor } : null,
			...(more ? { more: `${total - items.length} more not shown here: call actions.prs.find with next as the input` } : {}),
		};
	};

	const sectionsOf = (include: readonly string[] | undefined): ViewSection[] => {
		if (include === undefined || include.length === 0) return [...DEFAULT_SECTIONS];
		const unknown = include.filter((section) => !isSection(section));
		if (unknown.length > 0) throw new ReadRefused(`include holds ${unknown.map((section) => JSON.stringify(section)).join(", ")}, which view does not know. The valid ones: ${VIEW_SECTIONS.join(", ")}.`);
		return [...new Set(include as readonly ViewSection[])];
	};

	const view = async (input: ViewInput) => {
		const repo = repositoryOf(input.repo);
		const sections = sectionsOf(input.include);
		if (input.after !== undefined && (sections.length !== 1 || sections[0] === "body")) throw new ReadRefused("after continues one list: pass include with exactly that list, as the answer's next does.");
		const pr = await readPr(repo, input.pr, sections, input.after);
		const answer: Record<string, unknown> = {
			repo: repo.full, number: field(pr, "number"), title: field(pr, "title"), state: field(pr, "state"), draft: field(pr, "isDraft") === true,
			url: field(pr, "url"), base: field(pr, "baseRefName"), head: field(pr, "headRefName"), headSha: field(pr, "headRefOid"),
		};
		for (const section of sections) {
			if (section === "body") {
				const body = pagedText(text(field(pr, "body")) ?? "", input.page);
				const more = body.page < body.pages;
				answer.body = { ...body, next: more ? { repo: repo.full, pr: input.pr, include: ["body"], page: body.page + 1 } : null, ...(more ? { more: "The body goes on: call actions.prs.view with next as the input" } : {}) };
				continue;
			}
			const connection = SECTION_FIELD[section](pr);
			if (section === "checks") {
				const { summary, rows } = checksOf(pr);
				answer.checks = { summary, ...listedOf(connection, rows.map(({ jobId: _jobId, ...row }) => row), "checks", input.pr, repo.full) };
				continue;
			}
			answer[section] = listedOf(connection, list(field(connection, "nodes")).map(ITEM_OF[section]), section, input.pr, repo.full);
		}
		return answer;
	};

	const diffFiles = async (repo: Repository, pr: number): Promise<DiffFile[]> => {
		const out = await call(["gh", "api", "--paginate", `repos/${repo.full}/pulls/${pr}/files?per_page=${LIST_SIZE}`, "--jq", ".[] | @json"], `pull request #${pr} in ${repo.full}`);
		return out.split("\n").filter((line) => line.trim() !== "").map((line) => {
			const file: unknown = JSON.parse(line);
			return { path: text(field(file, "filename")) ?? "", status: text(field(file, "status")) ?? "", additions: count(field(file, "additions")), deletions: count(field(file, "deletions")), patch: text(field(file, "patch")) };
		});
	};

	const diff = async (input: DiffInput) => {
		const limit = PAGE_BYTES;
		const repo = repositoryOf(input.repo);
		const matches = globMatches(input.files);
		const files = (await diffFiles(repo, input.pr)).filter((file) => matches(file.path));
		if (input.nameOnly === true) return { repo: repo.full, pr: input.pr, items: files.map(({ patch: _patch, ...file }) => file), shown: files.length, total: files.length, next: null };
		type Chunk = { path: string; status: string; additions: number; deletions: number; patch: string; part: string | null };
		const chunks: Chunk[] = files.flatMap(({ patch, ...file }) => {
			if (patch === null) return [{ ...file, patch: NO_PATCH, part: null }];
			const pieces = piecesOf(patch, limit);
			return pieces.map((piece, index) => ({ ...file, patch: piece, part: pieces.length === 1 ? null : `${index + 1} of ${pieces.length}` }));
		});
		const pages: Chunk[][] = [];
		let current: Chunk[] = [];
		let size = 0;
		for (const chunk of chunks) {
			const bytes = byteLength(chunk.patch);
			if (current.length > 0 && size + bytes > limit) {
				pages.push(current);
				current = [];
				size = 0;
			}
			current.push(chunk);
			size += bytes;
		}
		pages.push(current);
		const page = pageOf(pages.length, input.page);
		const remaining = [...new Set(pages.slice(page).flat().map((chunk) => chunk.path))];
		const more = page < pages.length;
		return {
			repo: repo.full, pr: input.pr, page, pages: pages.length, totalFiles: files.length,
			files: pages[page - 1]!.map(({ part, ...chunk }) => (part === null ? chunk : { ...chunk, part })),
			remaining,
			next: more ? { repo: repo.full, pr: input.pr, ...(input.files === undefined ? {} : { files: input.files }), page: page + 1 } : null,
			...(more ? { more: `${remaining.length} files are on later pages: call actions.prs.diff with next as the input` } : {}),
		};
	};

	const headCheck = async (repo: Repository, pr: number, name: string): Promise<Check> => {
		const seen: string[] = [];
		const found: Check[] = [];
		let after: string | undefined;
		for (;;) {
			const read = await readPr(repo, pr, ["checks"], after);
			const { rows } = checksOf(read);
			seen.push(...rows.map((row) => row.name));
			found.push(...rows.filter((row) => row.name === name));
			const connection = contextsOf(read);
			const cursor = text(field(connection, "pageInfo", "endCursor"));
			if (field(connection, "pageInfo", "hasNextPage") !== true || cursor === null) break;
			after = cursor;
		}
		const check = sortedBy(found, (row) => SEVERITY[row.state])[0];
		if (check === undefined) {
			const names = [...new Set(seen)];
			throw new ReadRefused(`#${pr}'s head commit has no check named ${JSON.stringify(name)}. ${names.length === 0 ? "It has no checks at all." : `Its checks: ${names.join(", ")}.`}`);
		}
		return check;
	};

	const logs = async (input: LogsInput) => {
		const repo = repositoryOf(input.repo);
		const check = await headCheck(repo, input.pr, input.check);
		const about = { repo: repo.full, pr: input.pr, check: check.name, state: check.state, conclusion: check.conclusion, commit: check.commit, url: check.url };
		const elsewhere = check.url === null ? "" : ` Read it at ${check.url}.`;
		if (check.kind === "external status") return { ...about, log: null, why: `No log: ${check.name} is an external status, not a GitHub Actions job, so GitHub keeps no log for it.${elsewhere}` };
		const what = `the log of ${check.name} on #${input.pr}`;
		const job = await runner.run(["gh", "api", `repos/${repo.full}/actions/jobs/${check.jobId}`], { source: SOURCE }).catch((error: unknown) => { throw plainly(error, what); });
		if (job.exitCode !== 0) {
			if (!NOT_FOUND.test(`${job.stderr}\n${job.stdout}`)) throw plainly(new Error(`${job.stderr}\n${job.stdout}`), what);
			return { ...about, log: null, why: `No log: ${check.name} did not run in GitHub Actions, so GitHub keeps no log for it.${elsewhere}` };
		}
		let steps: unknown[];
		try { steps = list(field(JSON.parse(job.stdout), "steps")); }
		catch { throw new ReadRefused(`GitHub's answer for ${what} was not readable. It is safe to retry.`); }
		const step = text(field(steps.find((candidate) => field(candidate, "conclusion") === "failure"), "name"));
		const raw = await runner.run(["gh", "api", `repos/${repo.full}/actions/jobs/${check.jobId}/logs`], { source: SOURCE }).catch((error: unknown) => { throw plainly(error, what); });
		if (raw.exitCode !== 0) {
			if (!NOT_FOUND.test(`${raw.stderr}\n${raw.stdout}`)) throw plainly(new Error(`${raw.stderr}\n${raw.stdout}`), what);
			return { ...about, step, log: null, why: `No log: GitHub has no log for ${check.name}; it expired, the job never ran a step, or it has not written one yet.${elsewhere}` };
		}
		const all = raw.stdout.replace(/\n+$/, "").split("\n");
		const lastError = lastIndexWhere(all, (line) => ERROR_MARK.test(line));
		const lines = lastError < 0 ? all : all.slice(0, lastError + 1);
		const size = Math.max(1, Math.floor(input.lines ?? LOG_LINES));
		const pages = Math.max(1, Math.ceil(lines.length / size));
		const page = pageOf(pages, input.page);
		const end = lines.length - (page - 1) * size;
		const start = Math.max(0, end - size);
		const more = page < pages;
		return {
			...about, step,
			log: lines.slice(start, end).join("\n"), fromLine: start + 1, toLine: end, ofLines: lines.length,
			page, pages,
			next: more ? { repo: repo.full, pr: input.pr, check: check.name, ...(input.lines === undefined ? {} : { lines: input.lines }), page: page + 1 } : null,
			...(more ? { more: `Earlier lines 1–${start} are on later pages: call actions.prs.checkLogs with next as the input` } : {}),
		};
	};

	const guarded = <I, O>(read: (input: I) => Promise<O>) => async (input: I): Promise<O> => {
		try { return await read(input); }
		catch (error) { throw plainly(error, "the pull request"); }
	};

	return { find: guarded(find), view: guarded(view), diff: guarded(diff), logs: guarded(logs), repositories };
};

export type PrReads = ReturnType<typeof prReads>;
