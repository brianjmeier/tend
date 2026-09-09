import {
	ALAN_REREVIEW_COMMENT,
	CODERABBIT_REREVIEW_AFTER_MS,
	CODERABBIT_REREVIEW_COMMENT,
	isBot,
	isCodeRabbit,
	isNonCodeFixableCheck,
	type PrReviewFact,
	type PrWorkAction,
	type PrWorkFacts,
	type PrWorkRuleId,
	type PrWorkRuleMatch,
} from "./pr-work-rule-model";

/**
 * One ordered rulebook for authored-PR work.
 *
 * GitHub facts enter once and every consumer receives the same serializable
 * matches. The registry contains no I/O; mutation and worker execution stay
 * separate and therefore testable.
 */

const atHead = (facts: PrWorkFacts, review: PrReviewFact): boolean =>
	review.commit?.toLowerCase() === facts.headSha.toLowerCase();

const uniqueLogins = (logins: readonly string[]): string[] =>
	[...new Map(logins.map((login) => [login.toLowerCase(), login])).values()].sort((left, right) =>
		left.toLowerCase().localeCompare(right.toLowerCase()),
	);

type PrWorkRuleResult = Omit<PrWorkRuleMatch, "id">;

const rule = <Id extends PrWorkRuleId>(
	id: Id,
	evaluate: (facts: PrWorkFacts, now: number) => PrWorkRuleResult | null,
) => ({
	id,
	match: (facts: PrWorkFacts, now: number): PrWorkRuleMatch | null => {
		const result = evaluate(facts, now);
		return result === null ? null : { id, ...result };
	},
});

const codeRabbitChangesRule = rule("coderabbit-changes", (facts) => {
	const requested = facts.latestDecisions.some(
		(review) =>
			isCodeRabbit(review.login) &&
			atHead(facts, review) &&
			review.state === "CHANGES_REQUESTED",
	);
	return requested
		? {
				label: "CR requested changes",
				disposition: "worker",
				fold: "review",
				afterFix: [{ kind: "comment", body: CODERABBIT_REREVIEW_COMMENT }],
			}
		: null;
});

const humanChangesRule = rule("human-changes", (facts) => {
	const reviewers = uniqueLogins(
		facts.latestDecisions
			.filter(
				(review) =>
					review.state === "CHANGES_REQUESTED" && atHead(facts, review) && !isBot(review.login),
			)
			.map((review) => review.login),
	);
	if (reviewers.length === 0) return null;

	const requested = new Set(facts.requestedReviewers.map((login) => login.toLowerCase()));
	const reRequested = reviewers.filter((login) => requested.has(login.toLowerCase()));
	const afterFix: PrWorkAction[] = [{ kind: "request-review", reviewers }];
	if (reviewers.some((login) => login.toLowerCase() === "reviewer-alpha")) {
		afterFix.push({ kind: "comment", body: ALAN_REREVIEW_COMMENT });
	}
	return {
		label: `changes req. by ${reviewers.join(", ")}${
			reRequested.length > 0
				? ` · ↺ re-requested (${reRequested.join(", ")}), CR stands`
				: ""
		}`,
		disposition: "worker",
		fold: "review",
		afterFix,
	};
});

const mergeConflictRule = rule("merge-conflict", (facts) =>
	facts.mergeable === "CONFLICTING" || facts.mergeStateStatus === "DIRTY"
		? {
				label: "conflict",
				disposition: "worker",
				fold: "conflict",
			}
		: null,
);

const ciFailingRule = rule("ci-failing", (facts) => {
	if (facts.ciStatus !== "failing") return null;
	const fixable = facts.ciFailures.filter((name) => !isNonCodeFixableCheck(name));
	const onlyNonFixable = facts.ciFailures.length > 0 && fixable.length === 0;
	return {
		label: "CI ✗",
		disposition: onlyNonFixable ? "waiting" : "worker",
		...(onlyNonFixable ? {} : { fold: "ci" as const }),
	};
});

const ciPendingRule = rule("ci-pending", (facts) =>
	facts.ciStatus === "pending"
		? { label: "CI pending", disposition: "waiting" }
		: null,
);

const codeRabbitPendingRule = rule("coderabbit-pending", (facts, now) => {
	const approvedOrRequested = facts.latestDecisions.some(
		(review) =>
			isCodeRabbit(review.login) &&
			atHead(facts, review) &&
			(review.state === "APPROVED" || review.state === "CHANGES_REQUESTED"),
	);
	if (approvedOrRequested) return null;

	const reviewedAtHead = facts.latestReviews.some(
		(review) => isCodeRabbit(review.login) && atHead(facts, review),
	);
	const fixesAwaitingReReview = facts.latestDecisions.some(
		(review) =>
			isCodeRabbit(review.login) &&
			review.state === "CHANGES_REQUESTED" &&
			!atHead(facts, review),
	);
	const pushedAt = facts.exactHeadPushedAt === undefined
		? Number.NaN
		: Date.parse(facts.exactHeadPushedAt);
	const alreadyAsked =
		Number.isFinite(pushedAt) &&
		(facts.issueComments ?? []).some(
			(comment) =>
				comment.body.trim() === CODERABBIT_REREVIEW_COMMENT &&
				Date.parse(comment.createdAt) >= pushedAt,
		);
	const due =
		!reviewedAtHead &&
		!alreadyAsked &&
		Number.isFinite(pushedAt) &&
		(fixesAwaitingReReview || now - pushedAt >= CODERABBIT_REREVIEW_AFTER_MS);
	return due
		? {
				label: "CR pending",
				disposition: "deterministic",
				action: { kind: "comment", body: CODERABBIT_REREVIEW_COMMENT },
				afterFix: [{ kind: "comment", body: CODERABBIT_REREVIEW_COMMENT }],
			}
		: { label: "CR pending", disposition: "waiting" };
});

const codexFindingsRule = rule("codex-findings", (facts) => {
	const count = facts.codexPriorityFindings ?? 0;
	return count === 0
		? null
		: {
				label: `${count} unresolved Codex P1/P2 ${count === 1 ? "finding" : "findings"}`,
				disposition: "worker",
				fold: "review",
			};
});

/** Public to make rule order and completeness reviewable in one place. */
export const PR_WORK_RULES = [
	codeRabbitChangesRule,
	humanChangesRule,
	mergeConflictRule,
	ciFailingRule,
	ciPendingRule,
	codeRabbitPendingRule,
	codexFindingsRule,
] as const;

export const prWorkRulesFor = (facts: PrWorkFacts, now: number): PrWorkRuleMatch[] =>
	PR_WORK_RULES.flatMap((candidate) => {
		const matched = candidate.match(facts, now);
		return matched === null ? [] : [matched];
	});
