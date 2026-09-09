/** The serializable contract shared by PR rule evaluation, persistence and views. */

export const CODERABBIT_REREVIEW_COMMENT = "@coderabbitai I pushed, please re-review";
export const ALAN_REREVIEW_COMMENT = "@reviewer-alpha re-review";
export const CODERABBIT_REREVIEW_AFTER_MS = 60 * 60_000;

export const NON_CODE_FIXABLE_CHECKS: readonly string[] = [
	"adr approval",
	"semantic change gate",
	"coderabbit",
	"opencode",
	"[code]smith",
	"dependabot",
];

export type PrReviewFact = {
	login: string;
	state: string;
	submittedAt: string;
	commit: string | null;
};

export type PrCommentFact = {
	body: string;
	createdAt: string;
};

export type PrWorkAction =
	| { kind: "comment"; body: string }
	| { kind: "request-review"; reviewers: string[] };

export type PrWorkRuleId =
	| "coderabbit-changes"
	| "human-changes"
	| "merge-conflict"
	| "ci-failing"
	| "ci-pending"
	| "coderabbit-pending"
	| "codex-findings";

export type PrWorkRuleMatch = {
	id: PrWorkRuleId;
	label: string;
	disposition: "worker" | "deterministic" | "waiting";
	/** The single-writer fold that owns branch-changing work. */
	fold?: "conflict" | "ci" | "review";
	/** A mutation Tend can execute without asking an LLM to remember it. */
	action?: PrWorkAction;
	/** Fixed mutations that follow a successfully verified worker push. */
	afterFix?: PrWorkAction[];
};

export type PrWorkFacts = {
	headSha: string;
	mergeable: string | null;
	mergeStateStatus: string | null;
	ciStatus: "green" | "pending" | "failing";
	ciFailures: readonly string[];
	requestedReviewers: readonly string[];
	latestReviews: readonly PrReviewFact[];
	latestDecisions: readonly PrReviewFact[];
	/** The current head's push event time, never the commit author/commit time. */
	exactHeadPushedAt?: string;
	issueComments?: readonly PrCommentFact[];
	codexPriorityFindings?: number;
};

export const isCodeRabbit = (login: string): boolean => {
	const normalized = login.toLowerCase();
	return normalized === "coderabbitai" || normalized === "coderabbitai[bot]";
};

export const isBot = (login: string): boolean => {
	const normalized = login.toLowerCase();
	return (
		isCodeRabbit(normalized) ||
		normalized.endsWith("[bot]") ||
		normalized === "chatgpt-codex-connector" ||
		normalized === "copilot-pull-request-reviewer" ||
		normalized === "github-actions[bot]"
	);
};

export const isNonCodeFixableCheck = (
	name: string,
	checks: readonly string[] = NON_CODE_FIXABLE_CHECKS,
): boolean => checks.some((check) => name.toLowerCase().includes(check.toLowerCase()));
