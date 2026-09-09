import { isRecord } from "../lib/durable-file";
import type { ManagedCommandRunner } from "../lib/managed-command";
import { marketRow, marketRows, type CheckFact, type MarketPullRequest, type ReviewWord } from "./market-rows";
import { decodeDigest, type DigestFetch, type DigestPr, type ReviewDigest } from "./review-digest";

/**
 * The market tier, read from GitHub by Tend itself.
 *
 * Two GraphQL reads a tick. The first is one search over the repository's
 * open pull requests — every field a row needs except the checks — and it
 * costs four points for the whole market because a query is charged by the
 * widths it asks for, not the rows it gets. The second names each pull
 * request's checks with whether GitHub requires it, in batches of aliases,
 * so CI can be judged over the required checks alone (`market-rows.ts`).
 *
 * `generatedAt` is the read's own clock: a stale digest now means GitHub has
 * not answered for that long, not that somebody's cron died. The reader keeps
 * a last-good cache — a failed read draws
 * the cached market marked `fromCache`, and only a first-ever failure reports
 * `ok: false`, because then there is nothing honest to draw.
 */

const PULL_REQUEST_FRAGMENT = `
      number title url isDraft createdAt updatedAt headRefOid headRefName baseRefName isCrossRepository
      mergeable mergeStateStatus
      author { login }
      labels(first: 20) { nodes { name } }
      reviewRequests(first: 20) { nodes { requestedReviewer { __typename ... on User { login } } } }
      latestReviews(first: 30) { nodes { author { login } state submittedAt commit { oid } } }
      latestOpinionatedReviews(first: 30) { nodes { author { login } state submittedAt commit { oid } } }
      commits(last: 1) { nodes { commit { committedDate pushedDate } } }
      statusCheckRollup { state }
      autoMergeRequest { enabledAt }
      mergeQueueEntry { position enqueuedAt }`;

const MARKET_SEARCH_QUERY = `
query TendMarket($search: String!, $after: String) {
  search(query: $search, type: ISSUE, first: 100, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest {${PULL_REQUEST_FRAGMENT}
    } }
  }
}`;

const MARKET_ONE_QUERY = (owner: string, name: string, number: number): string => `
query TendMarketOne {
  repository(owner: "${owner}", name: "${name}") {
    pullRequest(number: ${number}) {${PULL_REQUEST_FRAGMENT}
    }
  }
}`;

/** How many pull requests' checks one aliased query names. */
export const CHECKS_BATCH = 50;

const MARKET_CHECKS_QUERY = (owner: string, name: string, numbers: readonly number[], cursors = new Map<number, string>()): string =>
	`query TendMarketChecks { repository(owner: "${owner}", name: "${name}") { ${numbers
		.map(
			(number) =>
				`pr${number}: pullRequest(number: ${number}) { statusCheckRollup { contexts(first: 100${cursors.has(number) ? `, after: ${JSON.stringify(cursors.get(number))}` : ""}) { pageInfo { hasNextPage endCursor } nodes { __typename ... on CheckRun { name status conclusion isRequired(pullRequestNumber: ${number}) } ... on StatusContext { context state isRequired(pullRequestNumber: ${number}) } } } } }`,
		)
		.join(" ")} } }`;

const invalid = (what: string): never => {
	throw new Error(`GitHub returned an invalid ${what}.`);
};

const CHECK_RUN_FAILING = new Set([
	"ACTION_REQUIRED",
	"CANCELLED",
	"FAILURE",
	"STARTUP_FAILURE",
	"STALE",
	"TIMED_OUT",
]);
const CHECK_RUN_PASSING = new Set(["NEUTRAL", "SKIPPED", "SUCCESS"]);

const stringOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);

const decodeReview = (value: unknown): ReviewWord | null => {
	if (!isRecord(value)) return invalid("review");
	const login = isRecord(value.author) ? value.author.login : null;
	/* A deleted account reviews as nobody; there is no login to wait on. */
	if (typeof login !== "string" || login === "") return null;
	if (typeof value.state !== "string" || typeof value.submittedAt !== "string") return invalid("review");
	return {
		login,
		state: value.state,
		submittedAt: value.submittedAt,
		commit: isRecord(value.commit) ? stringOrNull(value.commit.oid) : null,
	};
};

const nodesOf = (value: unknown, what: string): unknown[] => {
	if (value === null || value === undefined) return [];
	if (!isRecord(value) || !Array.isArray(value.nodes)) return invalid(what);
	return value.nodes;
};

/** One search/pullRequest node, without its checks. */
const decodePullRequestNode = (
	value: unknown,
): Omit<MarketPullRequest, "checks"> | null => {
	if (!isRecord(value)) return invalid("pull request");
	/* The search may hand back a non-pull-request node with no fields at all. */
	if (Object.keys(value).length === 0) return null;
	if (
		typeof value.number !== "number" ||
		!Number.isSafeInteger(value.number) ||
		value.number < 1 ||
		typeof value.title !== "string" ||
		typeof value.url !== "string" ||
		typeof value.isDraft !== "boolean" ||
		typeof value.createdAt !== "string" ||
		typeof value.headRefOid !== "string" ||
		typeof value.headRefName !== "string" ||
		typeof value.baseRefName !== "string" ||
		typeof value.isCrossRepository !== "boolean"
	) {
		return invalid("pull request");
	}
	const authorLogin = isRecord(value.author) ? value.author.login : null;
	const commit = nodesOf(value.commits, "commit list")[0];
	const head = isRecord(commit) && isRecord(commit.commit) ? commit.commit : null;
	const queue = value.mergeQueueEntry;
	if (
		value.autoMergeRequest !== null &&
		value.autoMergeRequest !== undefined &&
		!isRecord(value.autoMergeRequest)
	) {
		return invalid("auto-merge request");
	}
	return {
		number: value.number,
		title: value.title,
		url: value.url,
		author: typeof authorLogin === "string" && authorLogin !== "" ? authorLogin : "unknown",
		isDraft: value.isDraft,
		createdAt: value.createdAt,
		headSha: value.headRefOid,
		...(typeof value.updatedAt === "string" ? { updatedAt: value.updatedAt } : {}),
		headRefName: value.headRefName,
		baseRefName: value.baseRefName,
		isCrossRepository: value.isCrossRepository,
		mergeable: stringOrNull(value.mergeable),
		mergeStateStatus: stringOrNull(value.mergeStateStatus),
		labels: nodesOf(value.labels, "label list")
			.map((label) => (isRecord(label) && typeof label.name === "string" ? label.name : ""))
			.filter((name) => name !== ""),
		requestedReviewers: nodesOf(value.reviewRequests, "review requests")
			.map((request) => {
				const reviewer = isRecord(request) ? request.requestedReviewer : null;
				return isRecord(reviewer) && typeof reviewer.login === "string" ? reviewer.login : "";
			})
			.filter((login) => login !== ""),
		latestReviews: nodesOf(value.latestReviews, "review list")
			.map(decodeReview)
			.filter((review): review is ReviewWord => review !== null),
		latestDecisions: nodesOf(value.latestOpinionatedReviews, "review list")
			.map(decodeReview)
			.filter((review): review is ReviewWord => review !== null),
		headCommittedAt: head === null ? null : stringOrNull(head.committedDate),
		headPushedAt: head === null ? null : stringOrNull(head.pushedDate),
		rollupState: isRecord(value.statusCheckRollup) ? stringOrNull(value.statusCheckRollup.state) : null,
		autoMerge: isRecord(value.autoMergeRequest),
		mergeQueue:
			queue === null || queue === undefined
				? null
				: isRecord(queue)
					? {
							position: typeof queue.position === "number" ? queue.position : null,
							enqueuedAt: typeof queue.enqueuedAt === "string" ? queue.enqueuedAt : null,
						}
					: invalid("merge queue entry"),
	};
};

/** One check context node, reduced to a fact. */
export const decodeCheck = (value: unknown): CheckFact => {
	if (!isRecord(value)) return invalid("check");
	const required = value.isRequired === true;
	if (value.__typename === "StatusContext") {
		if (typeof value.context !== "string") return invalid("check");
		const state = typeof value.state === "string" ? value.state : "";
		return {
			name: value.context,
			required,
			state:
				state === "SUCCESS"
					? "passing"
					: state === "FAILURE" || state === "ERROR"
						? "failing"
						: "pending",
		};
	}
	if (typeof value.name !== "string") return invalid("check");
	const conclusion = typeof value.conclusion === "string" ? value.conclusion : "";
	const completed = value.status === "COMPLETED";
	return {
		name: value.name,
		required,
		state: CHECK_RUN_FAILING.has(conclusion)
			? "failing"
			: completed && CHECK_RUN_PASSING.has(conclusion)
				? "passing"
				: "pending",
	};
};

/** The checks of every pull request one batch answered, by number. */
const decodeChecksBatch = (value: unknown, numbers: readonly number[], next: Map<number, string>): Map<number, CheckFact[]> => {
	if (!isRecord(value) || !isRecord(value.data) || !isRecord(value.data.repository)) {
		return invalid("checks answer");
	}
	const answers = value.data.repository;
	const checks = new Map<number, CheckFact[]>();
	for (const number of numbers) {
		const node = answers[`pr${number}`];
		/* A pull request closed between the two reads answers null: no checks
		   is the truth of a row that is about to leave the market anyway. */
		if (node === null || node === undefined) {
			checks.set(number, []);
			continue;
		}
		if (!isRecord(node)) return invalid("checks answer");
		const rollup = node.statusCheckRollup;
		if (rollup === null || rollup === undefined) {
			checks.set(number, []);
			continue;
		}
		if (!isRecord(rollup) || !isRecord(rollup.contexts)) return invalid("checks answer");
		const contexts = rollup.contexts;
		if (!Array.isArray(contexts.nodes) || !isRecord(contexts.pageInfo)) return invalid("checks answer");
		if (contexts.pageInfo.hasNextPage === true) {
			const cursor = cursorOf(contexts.pageInfo.endCursor);
			if (cursor === null) return invalid("checks pagination cursor");
			next.set(number, cursor);
		} else if (contexts.pageInfo.hasNextPage !== false) return invalid("checks page info");
		checks.set(number, contexts.nodes.map(decodeCheck));
	}
	return checks;
};

const cursorOf = (value: unknown): string | null => {
	if (value === null || value === undefined) return null;
	if (typeof value !== "string" || value === "" || value.length > 4_096) return invalid("cursor");
	return value;
};

const owned = (repository: string): { owner: string; name: string } => {
	const match = /^([A-Za-z0-9][A-Za-z0-9_.-]{0,99})\/([A-Za-z0-9_.-]{1,100})$/.exec(repository);
	if (match === null) throw new Error(`The repository "${repository}" is not owner/name.`);
	return { owner: match[1]!, name: match[2]! };
};

export type MarketFeed = {
	/** The whole market, cached last-good. */
	read(): Promise<DigestFetch>;
	/** One pull request, read now — the row a user pressed. Throws. */
	readOne(number: number): Promise<DigestPr>;
};

export const createMarketFeed = (options: {
	/** The BUDGETED runner: a rest is a thrown clock, never a spawned gh. */
	runner: ManagedCommandRunner;
	/** owner/name of the repository whose market this is. */
	repository: string;
	now?: () => number;
}): MarketFeed => {
	const now = options.now ?? (() => Date.now());
	const { owner, name } = owned(options.repository);
	let lastGood: { digest: ReviewDigest; fetchedAt: string } | undefined;

	const graphql = async (
		query: string,
		fields: Record<string, string>,
		source: string,
	): Promise<unknown> => {
		const argv = ["gh", "api", "graphql", "--raw-field", `query=${query}`];
		for (const [key, value] of Object.entries(fields)) argv.push("--field", `${key}=${value}`);
		const result = await options.runner.run(argv, { source });
		if (result.exitCode !== 0) {
			throw new Error(`gh exited with status ${result.exitCode}. ${result.stderr.trim()}`);
		}
		let parsed: unknown;
		try {
			parsed = JSON.parse(result.stdout);
		} catch {
			return invalid("answer");
		}
		if (isRecord(parsed) && Array.isArray(parsed.errors) && parsed.errors.length > 0) {
			const first = parsed.errors[0];
			throw new Error(
				`GitHub refused the query: ${isRecord(first) && typeof first.message === "string" ? first.message : "unknown error"}`,
			);
		}
		return parsed;
	};

	const checksFor = async (numbers: readonly number[]): Promise<Map<number, CheckFact[]>> => {
		const checks = new Map<number, CheckFact[]>();
		for (let at = 0; at < numbers.length; at += CHECKS_BATCH) {
			let batch = numbers.slice(at, at + CHECKS_BATCH);
			let cursors = new Map<number, string>();
			const seen = new Map<number, Set<string>>();
			while (batch.length > 0) {
				const answered = await graphql(MARKET_CHECKS_QUERY(owner, name, batch, cursors), {}, "prs.market.checks");
				const next = new Map<number, string>();
				for (const [number, facts] of decodeChecksBatch(answered, batch, next)) checks.set(number, [...(checks.get(number) ?? []), ...facts]);
				for (const [number, cursor] of next) {
					const prior = seen.get(number) ?? new Set<string>();
					if (prior.has(cursor)) return invalid("checks pagination cursor (repeated)");
					prior.add(cursor);
					seen.set(number, prior);
				}
				cursors = next;
				batch = [...next.keys()];
			}
		}
		return checks;
	};

	const readMarket = async (): Promise<ReviewDigest> => {
		const heads: Omit<MarketPullRequest, "checks">[] = [];
		const seen = new Set<string>();
		let after: string | null = null;
		for (let page = 0; page < 1_000; page += 1) {
			const answered = await graphql(
				MARKET_SEARCH_QUERY,
				{
					search: `repo:${options.repository} is:pr is:open`,
					...(after === null ? {} : { after }),
				},
				"prs.market.search",
			);
			if (!isRecord(answered) || !isRecord(answered.data) || !isRecord(answered.data.search)) {
				return invalid("market page");
			}
			const search = answered.data.search;
			if (!Array.isArray(search.nodes) || !isRecord(search.pageInfo)) return invalid("market page");
			for (const node of search.nodes) {
				const decoded = decodePullRequestNode(node);
				if (decoded !== null) heads.push(decoded);
			}
			if (search.pageInfo.hasNextPage !== true) break;
			const cursor = cursorOf(search.pageInfo.endCursor);
			if (cursor === null || seen.has(cursor)) return invalid("market page");
			seen.add(cursor);
			after = cursor;
		}
		const numbers = heads.map((head) => head.number);
		if (new Set(numbers).size !== numbers.length) return invalid("market page (duplicate rows)");
		const checks = numbers.length === 0 ? new Map<number, CheckFact[]>() : await checksFor(numbers);
		const at = now();
		const { rows, counts } = marketRows(
			heads.map((head) => ({ ...head, checks: checks.get(head.number) ?? [] })),
			at,
		);
		return decodeDigest({ generatedAt: new Date(at).toISOString(), counts, prs: rows });
	};

	return {
		read: async () => {
			try {
				const digest = await readMarket();
				const fetchedAt = digest.generatedAt;
				lastGood = { digest, fetchedAt };
				return { ok: true, digest, fromCache: false, fetchedAt };
			} catch (error) {
				/* The catch IS the contract: a resting budget or a dead network
				   draws the cached market with a stale chip, never an undrawn
				   board and never a rethrow. */
				if (lastGood !== undefined) {
					return { ok: true, digest: lastGood.digest, fromCache: true, fetchedAt: lastGood.fetchedAt };
				}
				return { ok: false, error: error instanceof Error ? error.message : String(error) };
			}
		},
		readOne: async (number) => {
			const answered = await graphql(
				MARKET_ONE_QUERY(owner, name, number),
				{},
				"prs.market.one",
			);
			if (!isRecord(answered) || !isRecord(answered.data) || !isRecord(answered.data.repository)) {
				return invalid("pull request answer");
			}
			const node = answered.data.repository.pullRequest;
			if (node === null || node === undefined) {
				throw new Error(`Pull request #${number} is not on GitHub.`);
			}
			const head = decodePullRequestNode(node);
			if (head === null) return invalid("pull request answer");
			const checks = (await checksFor([number])).get(number) ?? [];
			const at = now();
			const row = marketRow({ ...head, checks }, at);
			const decoded = decodeDigest({ generatedAt: new Date(at).toISOString(), counts: {}, prs: [row] }).prs[0];
			if (decoded === undefined) return invalid("pull request answer");
			return decoded;
		},
	};
};
