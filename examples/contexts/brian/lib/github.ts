import { boundedLine, CONTROLS, isRecord, isTimestamp } from "./decode";
import {
	runJson,
	type ManagedCommandOptions,
	type ManagedCommandRunner,
} from "./managed-command";

/**
 * The GitHub facts Brian's reactive contexts draw.
 *
 * These readers observe and nothing more: they run `gh` through the managed
 * command runner, decode strictly, and hand back plain objects. Nothing here
 * clones, spawns, or starts work — a context loop may call them on its cadence,
 * and only an explicit user action turns one of these objects into a session.
 *
 * The list read the babysitter once ran here now lives in the prs context's
 * own market feed; what stays is the vocabulary every GitHub reader shares —
 * a pull request, its checks, the repository's coordinates, a paginated read —
 * and the point read behind every call to action.
 */

export const repository = "example-org/monorepo";

export type CheckSummary = {
	state: "passing" | "running" | "failing";
	failing: string[];
	/** How many checks were named and how many of them passed — "12 of 13
	 *  green" beside the failing one. Present only when the read listed every
	 *  check (`checksFrom`); a rolled-up state carries no counts. */
	total?: number;
	passed?: number;
};

export type PullRequest = {
	number: number;
	title: string;
	url: string;
	state: "OPEN" | "CLOSED" | "MERGED";
	headRefName: string;
	baseRefName: string;
	isCrossRepository: boolean;
	isDraft: boolean;
	checks: CheckSummary;
	/** When GitHub says the pull request was opened — the age Brian works by.
	 *  Absent only when the answer carried no timestamp at all. */
	createdAt?: string;
};

const CHECK_RUN_STATUSES = new Set([
	"COMPLETED",
	"EXPECTED",
	"IN_PROGRESS",
	"PENDING",
	"QUEUED",
	"REQUESTED",
	"WAITING",
]);
export const CHECK_RUN_FAILING = new Set([
	"ACTION_REQUIRED",
	"CANCELLED",
	"FAILURE",
	"STARTUP_FAILURE",
	"STALE",
	"TIMED_OUT",
]);
export const CHECK_RUN_PASSING = new Set(["NEUTRAL", "SKIPPED", "SUCCESS"]);
const STATUS_CONTEXT_STATES = new Set([
	"ERROR",
	"EXPECTED",
	"FAILURE",
	"PENDING",
	"SUCCESS",
]);

const PULL_REQUEST_FIELDS =
	"number,title,url,state,headRefName,baseRefName,isCrossRepository,isDraft,createdAt,statusCheckRollup";

export const CHECK_CONTEXT_NODES = `contexts(first: 100) {
  nodes {
    __typename
    ... on CheckRun { name status conclusion }
    ... on StatusContext { context state }
  }
  pageInfo { hasNextPage endCursor }
}`;

export const invalidResponse = (): never => {
	throw new Error("GitHub returned an invalid response.");
};

/** `owner/name`, as GitHub spells a repository, lowercased — or nothing when
 *  the string is not one. */
export const repositoryCoordinates = (
	repositoryName: string,
): { owner: string; name: string } | undefined => {
	const match = repositoryName.match(
		/^([A-Za-z0-9](?:[A-Za-z0-9_.-]{0,99}))\/([A-Za-z0-9_.-]{1,100})$/,
	);
	if (match === null || match[2]!.endsWith(".git")) return undefined;
	return { owner: match[1]!.toLowerCase(), name: match[2]!.toLowerCase() };
};

const isPullRequestUrl = (
	value: unknown,
	number: number,
	repositoryName: string,
): value is string => {
	if (typeof value !== "string" || value.length > 256 || value !== value.trim()) {
		return false;
	}
	const configured = repositoryCoordinates(repositoryName);
	if (configured === undefined) return false;
	const canonical = `https://github.com/${configured.owner}/${configured.name}/pull/${number}`;
	try {
		const url = new URL(value);
		return (
			value === canonical &&
			url.protocol === "https:" &&
			url.hostname === "github.com" &&
			url.port === "" &&
			url.username === "" &&
			url.password === "" &&
			url.search === "" &&
			url.hash === ""
		);
	} catch {
		return false;
	}
};

const isPullRequestState = (value: unknown): value is PullRequest["state"] =>
	value === "OPEN" || value === "CLOSED" || value === "MERGED";

/**
 * One check's own state. GitHub reports a run per matrix job and per attempt,
 * all under the same name, so a name is only as good as its worst run: a green
 * re-run never clears the failure beside it.
 */
export type CheckState = "passing" | "pending" | "failing";

const CHECK_SEVERITY: Record<CheckState, number> = {
	passing: 0,
	pending: 1,
	failing: 2,
};

/** A check-run or status-context node's own state, read strictly — or
 *  nothing when the node is not one GitHub could have sent. */
export const checkStateOf = (
	check: unknown,
): { name: string; state: CheckState } | undefined => {
	if (!isRecord(check)) return undefined;
	if (check.__typename === "CheckRun") {
		if (
			!boundedLine(check.name, 200) ||
			typeof check.status !== "string" ||
			!CHECK_RUN_STATUSES.has(check.status) ||
			!(check.conclusion === null || typeof check.conclusion === "string")
		) {
			return undefined;
		}
		if (check.status === "COMPLETED") {
			if (
				typeof check.conclusion !== "string" ||
				!(CHECK_RUN_FAILING.has(check.conclusion) || CHECK_RUN_PASSING.has(check.conclusion))
			) {
				return undefined;
			}
			return {
				name: check.name,
				state: CHECK_RUN_FAILING.has(check.conclusion) ? "failing" : "passing",
			};
		}
		if (check.conclusion !== null) return undefined;
		return { name: check.name, state: "pending" };
	}
	if (check.__typename === "StatusContext") {
		if (
			!boundedLine(check.context, 200) ||
			typeof check.state !== "string" ||
			!STATUS_CONTEXT_STATES.has(check.state)
		) {
			return undefined;
		}
		return {
			name: check.context,
			state:
				check.state === "ERROR" || check.state === "FAILURE"
					? "failing"
					: check.state === "EXPECTED" || check.state === "PENDING"
						? "pending"
						: "passing",
		};
	}
	return undefined;
};

/** Name → its worst state, in first-seen order: one name is one check, no
 *  matter how many runs GitHub filed under it. */
export const worstByName = (
	checks: readonly { name: string; state: CheckState }[],
): Map<string, CheckState> => {
	const worst = new Map<string, CheckState>();
	for (const { name, state } of checks) {
		const seen = worst.get(name);
		if (seen === undefined || CHECK_SEVERITY[state] > CHECK_SEVERITY[seen]) {
			worst.set(name, state);
		}
	}
	return worst;
};

export const checksFrom = (value: unknown): CheckSummary | undefined => {
	if (!Array.isArray(value)) return undefined;
	const states: { name: string; state: CheckState }[] = [];
	for (const check of value) {
		const read = checkStateOf(check);
		if (read === undefined) return undefined;
		states.push(read);
	}
	const worst = worstByName(states);
	const failing = [...worst]
		.filter(([, state]) => state === "failing")
		.map(([name]) => name);
	const running = [...worst.values()].includes("pending");
	/* One name, one check: the counts are over the worst state per name, the
	   same reading the failing list is. */
	const counts = { total: worst.size, passed: [...worst.values()].filter((state) => state === "passing").length };
	return failing.length > 0
		? { state: "failing", failing, ...counts }
		: running
			? { state: "running", failing: [], ...counts }
			: { state: "passing", failing: [], ...counts };
};

export const decodePullRequest = (
	value: unknown,
	repositoryName = repository,
): PullRequest | undefined => {
	if (!isRecord(value)) return undefined;
	const checks = checksFrom(value.statusCheckRollup);
	/* The timestamp is the one optional fact here: `gh` answers carry it, and
	   an answer that omits it still describes a pull request. A malformed one
	   is refused like everything else. */
	const createdAt =
		value.createdAt === undefined || value.createdAt === null
			? undefined
			: isTimestamp(value.createdAt)
				? value.createdAt
				: null;
	if (
		createdAt === null ||
		typeof value.number !== "number" ||
		!Number.isSafeInteger(value.number) ||
		value.number < 1 ||
		!boundedLine(value.title, 500) ||
		!isPullRequestUrl(value.url, value.number, repositoryName) ||
		!isPullRequestState(value.state) ||
		!boundedLine(value.headRefName, 255) ||
		!boundedLine(value.baseRefName, 255) ||
		typeof value.isCrossRepository !== "boolean" ||
		typeof value.isDraft !== "boolean" ||
		checks === undefined
	) {
		return undefined;
	}
	return {
		number: value.number,
		title: value.title,
		url: value.url,
		state: value.state,
		headRefName: value.headRefName,
		baseRefName: value.baseRefName,
		isCrossRepository: value.isCrossRepository,
		isDraft: value.isDraft,
		checks,
		...(createdAt === undefined ? {} : { createdAt }),
	};
};

/** One `gh` call and its JSON answer: a body that is not JSON is GitHub's
 *  invalid response, a non-zero exit is gh's own sentence. */
export const runGitHub = async (
	runner: ManagedCommandRunner,
	argv: readonly string[],
	options?: ManagedCommandOptions,
): Promise<unknown> => {
	try {
		return await runJson(runner, argv, options);
	} catch (error) {
		if (error instanceof Error && error.message.endsWith("returned an invalid response.")) {
			return invalidResponse();
		}
		throw error;
	}
};

/** A GraphQL cursor as the API hands one back, or the refusal. */
const cursorFrom = (value: unknown): string | null => {
	if (value === null) return null;
	if (
		typeof value !== "string" ||
		value.length === 0 ||
		value.length > 4_096 ||
		CONTROLS.test(value)
	) {
		return invalidResponse();
	}
	return value;
};

/**
 * Every page of one cursor-paginated GraphQL read, to exhaustion inside a
 * fixed bound. `page` decodes one answer into its rows and its page info; a
 * cursor seen twice, or a next page promised without a cursor or without
 * rows, is refused rather than looped on.
 */
export const paginate = async <Row>(
	runner: ManagedCommandRunner,
	argvFor: (after: string | null) => readonly string[],
	page: (parsed: unknown) => {
		rows: Row[];
		pageInfo: { hasNextPage: unknown; endCursor: unknown };
	},
	limit = 1_000,
): Promise<Row[]> => {
	const rows: Row[] = [];
	const seen = new Set<string>();
	let after: string | null = null;
	for (let index = 0; index < limit; index += 1) {
		const decoded = page(await runGitHub(runner, argvFor(after), { source: "github.paginate" }));
		rows.push(...decoded.rows);
		if (typeof decoded.pageInfo.hasNextPage !== "boolean") return invalidResponse();
		const endCursor = cursorFrom(decoded.pageInfo.endCursor);
		if (!decoded.pageInfo.hasNextPage) return rows;
		if (endCursor === null || decoded.rows.length === 0 || seen.has(endCursor)) {
			return invalidResponse();
		}
		seen.add(endCursor);
		after = endCursor;
	}
	return invalidResponse();
};

/* GitHub's own verdict over all of a pull request's checks, the one field the
   list read pays for. No rollup means no checks — the current green. */
const ROLLUP_STATES = new Set(["ERROR", "EXPECTED", "FAILURE", "PENDING", "SUCCESS"]);

export const rollupSummary = (value: unknown): CheckSummary | undefined => {
	if (value === null) return { state: "passing", failing: [] };
	if (
		!isRecord(value) ||
		typeof value.state !== "string" ||
		!ROLLUP_STATES.has(value.state)
	) {
		return undefined;
	}
	return value.state === "FAILURE" || value.state === "ERROR"
		? { state: "failing", failing: [] }
		: value.state === "SUCCESS"
			? { state: "passing", failing: [] }
			: { state: "running", failing: [] };
};

/** The point-read behind every call to action: one pull request, read now. */
export const pullRequestByNumber = async (
	number: number,
	runner: ManagedCommandRunner,
	repositoryName = repository,
): Promise<PullRequest> => {
	if (!Number.isSafeInteger(number) || number < 1) {
		throw new Error("The pull request number is invalid.");
	}
	const parsed = await runGitHub(runner, [
		"gh",
		"pr",
		"view",
		String(number),
		"--repo",
		repositoryName,
		"--json",
		PULL_REQUEST_FIELDS,
	], { source: "github.pull-request-by-number" });
	const pullRequest = decodePullRequest(parsed, repositoryName);
	if (pullRequest === undefined || pullRequest.number !== number) {
		return invalidResponse();
	}
	return pullRequest;
};
