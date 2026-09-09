import {
	decodePullRequest,
	repository as defaultRepository,
	type PullRequest,
} from "../lib/github";
import { isRecord } from "../lib/decode";
import type { ManagedCommandRunner } from "../lib/managed-command";
import {
	isCodeRabbit,
	prWorkRulesFor,
	type PrCommentFact,
	type PrReviewFact,
	type PrWorkRuleMatch,
} from "./pr-work-rules";

/**
 * Everything the babysitter loop knows about one pull request, read as one
 * diagnosis.
 *
 * The list read (github.ts) answers "which pull requests, and is CI green" —
 * a point a call, paid for the whole pile. This read answers the babysitter's
 * deeper question about a single watched pull request: what exactly is wrong,
 * who said so, and what is merely waiting on someone else. It is spent only on
 * pull requests being babysat, on the ticks the cadence lets through, so its
 * nested connections stay cheap where the list read could never afford them.
 *
 * Same discipline as every reader here: `gh` through the managed runner,
 * strict decode, plain objects out, nothing cloned or spawned.
 */

export type ReviewThread = {
	/** Stable GraphQL node id used in worker reports and completion checks. */
	id: string;
	path?: string;
	line?: number;
	/** Codex-style review priority, retained so watched PRs can put P1/P2
	 * findings first without treating the review body as trusted control. */
	priority?: "P0" | "P1" | "P2" | "P3";
	comments: { author: string; body: string }[];
};

export type PullRequestDiagnosis = {
	pullRequest: PullRequest;
	/** The head commit the verdicts below are about: a push changes it, so it
	 *  anchors the fingerprint that decides whether anything is new. */
	headRefOid: string;
	mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
	reviewDecision?: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED";
	/** Who is standing on "changes requested" right now. */
	changesRequestedBy: string[];
	/** The same ordered rule result carried by the market row. */
	workRules: PrWorkRuleMatch[];
	/** Exact current-head push-event time when GitHub's timeline exposes it. */
	exactHeadPushedAt?: string;
	unresolvedThreads: ReviewThread[];
	/** Reviews GitHub is still waiting for — someone else's move, never ours. */
	pendingReviewers: string[];
};

/** Threads and comments are read to a bound, not to exhaustion: a monster
 *  pull request still gets a diagnosis, it just says "the first fifty". */
const THREADS_READ = 50;
const COMMENTS_READ = 4;
const ISSUE_COMMENTS_READ = 100;

const invalidResponse = (): never => {
	throw new Error("GitHub returned an invalid response.");
};

const OID = /^[0-9a-f]{40}$/;
const MERGEABLE = new Set(["MERGEABLE", "CONFLICTING", "UNKNOWN"]);
const DECISIONS = new Set(["APPROVED", "CHANGES_REQUESTED", "REVIEW_REQUIRED"]);
const CODEX_PRIORITY_PREFIX =
	/^(?:\s*\[(P[0-3])\](?:\s|$)|\s*\*\*<sub><sub>!\[(P[0-3]) Badge\])/i;

/** A comment body: free prose, newlines and all — only bounded and stripped
 *  of the control characters that could smuggle terminal writes. */
const bodyText = (value: unknown): string | undefined => {
	if (typeof value !== "string" || value.length > 20_000) return undefined;
	return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, "");
};

const loginOf = (value: unknown): string | undefined => {
	if (!isRecord(value)) return undefined;
	const name = value.login ?? value.name;
	return typeof name === "string" &&
		name.length > 0 &&
		name.length <= 100 &&
		name === name.trim()
		? name
		: undefined;
};

const reviewFrom = (value: unknown): PrReviewFact => {
	if (!isRecord(value)) return invalidResponse();
	const login = loginOf(value.author);
	if (
		login === undefined ||
		typeof value.state !== "string" ||
		typeof value.submittedAt !== "string" ||
		Number.isNaN(Date.parse(value.submittedAt)) ||
		!(value.commit === null || isRecord(value.commit))
	) {
		return invalidResponse();
	}
	const commit = value.commit === null ? null : value.commit.oid;
	if (!(commit === null || (typeof commit === "string" && OID.test(commit)))) {
		return invalidResponse();
	}
	return { login, state: value.state, submittedAt: value.submittedAt, commit };
};

const issueCommentFrom = (value: unknown): PrCommentFact => {
	if (!isRecord(value)) return invalidResponse();
	const body = bodyText(value.body);
	if (
		body === undefined ||
		typeof value.createdAt !== "string" ||
		Number.isNaN(Date.parse(value.createdAt))
	) {
		return invalidResponse();
	}
	return { body, createdAt: value.createdAt };
};

const threadFrom = (value: unknown): ReviewThread | null | undefined => {
	if (!isRecord(value)) return undefined;
	if (value.isResolved !== false) return null;
	if (typeof value.id !== "string" || value.id.length === 0 || value.id.length > 200) return undefined;
	const comments = isRecord(value.comments) ? value.comments.nodes : undefined;
	if (!Array.isArray(comments)) return undefined;
	const decoded: ReviewThread["comments"] = [];
	for (const comment of comments) {
		if (!isRecord(comment)) return undefined;
		const body = bodyText(comment.body);
		if (body === undefined) return undefined;
		decoded.push({ author: loginOf(comment.author) ?? "unknown", body });
	}
	const priorityMatch = CODEX_PRIORITY_PREFIX.exec(decoded[0]?.body ?? "");
	const priority = (priorityMatch?.[1] ?? priorityMatch?.[2])?.toUpperCase();
	return {
		id: value.id,
		...(typeof value.path === "string" && value.path.length <= 1_024
			? { path: value.path }
			: {}),
		...(typeof value.line === "number" && Number.isSafeInteger(value.line)
			? { line: value.line }
			: {}),
		...(priority === "P0" || priority === "P1" || priority === "P2" || priority === "P3"
			? { priority }
			: {}),
		comments: decoded,
	};
};

const DIAGNOSIS_QUERY = (owner: string, name: string, number: number): string => `
query TendPullRequestDiagnosis { repository(owner: "${owner}", name: "${name}") {
  pullRequest(number: ${number}) {
    number title url state headRefName baseRefName isCrossRepository isDraft createdAt
    headRefOid
    mergeable
    reviewDecision
    statusCheckRollup { contexts(first: 100) {
      nodes {
        __typename
        ... on CheckRun { name status conclusion }
        ... on StatusContext { context state }
      }
      pageInfo { hasNextPage endCursor }
    } }
    latestReviews(first: 30) { nodes { state submittedAt commit { oid } author { login } } }
    latestOpinionatedReviews(first: 30) { nodes { state submittedAt commit { oid } author { login } } }
    comments(last: ${ISSUE_COMMENTS_READ}) { nodes { body createdAt } }
    reviewThreads(first: ${THREADS_READ}) { nodes {
      id isResolved path line
      comments(last: ${COMMENTS_READ}) { nodes { author { login } body } }
    } }
    reviewRequests(first: 20) { nodes { requestedReviewer {
      __typename
      ... on User { login }
      ... on Team { name }
      ... on Mannequin { login }
    } } }
  }
} }`;

const configured = (
	repositoryName: string,
): { owner: string; name: string } => {
	const match = repositoryName.match(
		/^([A-Za-z0-9](?:[A-Za-z0-9_.-]{0,99}))\/([A-Za-z0-9_.-]{1,100})$/,
	);
	if (match === null || match[2]!.endsWith(".git")) return invalidResponse();
	return { owner: match[1]!, name: match[2]! };
};

/** REST's timeline is the push clock. `Commit.pushedDate` is deprecated and
 * commit dates describe the commit object, not when this PR head moved. */
export const exactHeadPushAt = async (
	runner: ManagedCommandRunner,
	repositoryName: string,
	number: number,
	headSha: string,
): Promise<string | undefined> => {
	const result = await runner.run([
		"gh",
		"api",
		"--paginate",
		"--slurp",
		`repos/${repositoryName}/issues/${number}/timeline?per_page=100`,
	]);
	/* This enrichment only grants a comment action. Failure therefore fails
	   closed without suppressing independent conflict/CI/review work. */
	if (result.exitCode !== 0) return undefined;
	let parsed: unknown;
	try {
		parsed = JSON.parse(result.stdout) as unknown;
	} catch {
		return undefined;
	}
	if (!Array.isArray(parsed)) return undefined;
	const events = parsed.flatMap((page) => (Array.isArray(page) ? page : []));
	const times = events.flatMap((event) => {
		if (
			!isRecord(event) ||
			(event.event !== "head_ref_pushed" && event.event !== "head_ref_force_pushed") ||
			typeof event.commit_id !== "string" ||
			event.commit_id.toLowerCase() !== headSha.toLowerCase() ||
			typeof event.created_at !== "string" ||
			Number.isNaN(Date.parse(event.created_at))
		) {
			return [];
		}
		return [event.created_at];
	});
	return times.sort().at(-1);
};

export const pullRequestDiagnosis = async (
	number: number,
	runner: ManagedCommandRunner,
	repositoryName = defaultRepository,
): Promise<PullRequestDiagnosis> => {
	if (!Number.isSafeInteger(number) || number < 1) {
		throw new Error("The pull request number is invalid.");
	}
	const where = configured(repositoryName);
	const result = await runner.run([
		"gh",
		"api",
		"graphql",
		"--raw-field",
		`query=${DIAGNOSIS_QUERY(where.owner, where.name, number)}`,
	], { source: "prs.pull-request-diagnosis" });
	if (result.exitCode !== 0) {
		const detail = result.stderr.trim();
		throw new Error(
			`gh exited with status ${result.exitCode}.${detail.length === 0 ? "" : ` ${detail}`}`,
		);
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(result.stdout) as unknown;
	} catch {
		return invalidResponse();
	}
	if (
		!isRecord(parsed) ||
		Object.hasOwn(parsed, "errors") ||
		!isRecord(parsed.data) ||
		!isRecord(parsed.data.repository) ||
		!isRecord(parsed.data.repository.pullRequest)
	) {
		return invalidResponse();
	}
	const node = parsed.data.repository.pullRequest;

	/* The shared facts ride the shared decoder: the rollup's context nodes are
	   handed over as the check list, exactly the namedFailures arrangement. */
	let checks: unknown[] = [];
	if (node.statusCheckRollup !== null) {
		if (
			!isRecord(node.statusCheckRollup) ||
			!isRecord(node.statusCheckRollup.contexts) ||
			!Array.isArray(node.statusCheckRollup.contexts.nodes)
		) {
			return invalidResponse();
		}
		checks = node.statusCheckRollup.contexts.nodes;
	}
	const pullRequest = decodePullRequest(
		{ ...node, statusCheckRollup: checks },
		repositoryName,
	);
	if (pullRequest === undefined || pullRequest.number !== number) {
		return invalidResponse();
	}

	if (typeof node.headRefOid !== "string" || !OID.test(node.headRefOid)) {
		return invalidResponse();
	}
	const headRefOid = node.headRefOid;
	if (typeof node.mergeable !== "string" || !MERGEABLE.has(node.mergeable)) {
		return invalidResponse();
	}
	if (
		node.reviewDecision !== null &&
		(typeof node.reviewDecision !== "string" || !DECISIONS.has(node.reviewDecision))
	) {
		return invalidResponse();
	}

	const reviewNodes = isRecord(node.latestReviews) ? node.latestReviews.nodes : undefined;
	const decisionNodes = isRecord(node.latestOpinionatedReviews)
		? node.latestOpinionatedReviews.nodes
		: undefined;
	if (!Array.isArray(reviewNodes) || !Array.isArray(decisionNodes)) return invalidResponse();
	const reviews = reviewNodes.map(reviewFrom);
	const decisions = decisionNodes.map(reviewFrom);
	const changesRequestedBy = [
		...new Set(
			decisions
				.filter(
					(review) =>
						review.state === "CHANGES_REQUESTED" &&
						review.commit?.toLowerCase() === headRefOid.toLowerCase(),
				)
				.map((review) => review.login),
		),
	];

	const threads = isRecord(node.reviewThreads) ? node.reviewThreads.nodes : undefined;
	if (!Array.isArray(threads)) return invalidResponse();
	const unresolvedThreads = threads.flatMap((thread) => {
		const decoded = threadFrom(thread);
		if (decoded === undefined) return invalidResponse();
		return decoded === null ? [] : [decoded];
	});

	const requests = isRecord(node.reviewRequests) ? node.reviewRequests.nodes : undefined;
	if (!Array.isArray(requests)) return invalidResponse();
	const pendingReviewers = requests.flatMap((request) => {
		if (!isRecord(request)) return invalidResponse();
		const reviewer = loginOf(request.requestedReviewer);
		return reviewer === undefined ? [] : [reviewer];
	});

	const commentNodes = isRecord(node.comments) ? node.comments.nodes : undefined;
	if (!Array.isArray(commentNodes)) return invalidResponse();
	const issueComments = commentNodes.map(issueCommentFrom);
	const codeRabbitAtHead = reviews.some(
		(review) =>
			isCodeRabbit(review.login) &&
			review.commit?.toLowerCase() === headRefOid.toLowerCase(),
	);
	const exactHeadPushedAt = codeRabbitAtHead
		? undefined
		: await exactHeadPushAt(runner, repositoryName, number, headRefOid);
	const codexPriorityFindings = unresolvedThreads.filter((thread) => {
		const author = thread.comments[0]?.author.toLowerCase() ?? "";
		return (
			(author === "chatgpt-codex-connector" || author.includes("codex")) &&
			(thread.priority === "P1" || thread.priority === "P2")
		);
	}).length;
	const workRules = prWorkRulesFor(
		{
			headSha: headRefOid,
			mergeable: node.mergeable,
			mergeStateStatus: null,
			ciStatus:
				pullRequest.checks.state === "passing"
					? "green"
					: pullRequest.checks.state === "running"
						? "pending"
						: "failing",
			ciFailures: pullRequest.checks.failing,
			requestedReviewers: pendingReviewers,
			latestReviews: reviews,
			latestDecisions: decisions,
			...(exactHeadPushedAt === undefined ? {} : { exactHeadPushedAt }),
			issueComments,
			codexPriorityFindings,
		},
		Date.now(),
	);

	return {
		pullRequest,
		headRefOid,
		mergeable: node.mergeable as PullRequestDiagnosis["mergeable"],
		...(node.reviewDecision === null
			? {}
			: { reviewDecision: node.reviewDecision as NonNullable<PullRequestDiagnosis["reviewDecision"]> }),
		changesRequestedBy,
		workRules,
		...(exactHeadPushedAt === undefined ? {} : { exactHeadPushedAt }),
		unresolvedThreads,
		pendingReviewers,
	};
};
