import type { PullRequestDiagnosis } from "./pull-request-diagnosis";
import { NON_CODE_FIXABLE_CHECKS, isNonCodeFixableCheck } from "./pr-work-rules";

/**
 * What "wrong" means for a babysat pull request.
 *
 * The daemon watches so the agent doesn't have to, and this module is the
 * watching's judgment, pure and testable: which of a diagnosis's facts are
 * ours to act on, which are someone else's move, and the fingerprint that
 * decides whether anything actually changed since the last pass.
 *
 * Ours to act on — a wake:
 *   - CI failing on a check that isn't classified as non-code-fixable
 *   - a merge conflict with the base branch
 *   - a review standing on "changes requested"
 *   - an unresolved P1/P2 finding from Codex
 *
 * Someone else's move — shown, never waking:
 *   - non-code-fixable checks (human approval gates and bot status checks):
 *     their red means a person or a bot is still deciding, not that our
 *     branch is broken
 *   - reviews GitHub is still waiting for
 *   - CI that is merely running
 *   - other unresolved threads by themselves: only a formal "changes
 *     requested" or a Codex P1/P2 wakes the agent; the rest ride along in
 *     every briefing so a woken pass works them too
 *
 * A check name not on the non-code-fixable list that fails DOES wake — once per state,
 * because the fingerprint only changes when the facts do. An agent woken for
 * a non-code-fixable check this list should have named reports "nothing on
 * our side" and goes back to rest; the cure is adding the name to the list.
 */

/** Substring matches, case-insensitive, against the failing check's name.
 *  Seeded from the checks Brian's monorepo pull requests actually wear. */
type BabysitAssessment = {
	/** The wake reasons, as sentences a card chip or a briefing can wear. */
	actionable: string[];
	/** Someone else's move, in the same voice — context, never a wake. */
	waiting: string[];
	/** Changes exactly when the actionable facts do. */
	fingerprint: string;
};

const isCodexPriorityFinding = (
	thread: PullRequestDiagnosis["unresolvedThreads"][number],
): boolean => {
	const author = thread.comments[0]?.author.toLowerCase() ?? "";
	return (
		(author === "chatgpt-codex-connector" || author.includes("codex")) &&
		(thread.priority === "P1" || thread.priority === "P2")
	);
};

export const assessPullRequest = (
	diagnosis: PullRequestDiagnosis,
	nonCodeFixableChecks: readonly string[] = NON_CODE_FIXABLE_CHECKS,
): BabysitAssessment => {
	const { pullRequest } = diagnosis;
	const failing = pullRequest.checks.failing;
	const nonFixable = failing.filter((name) => isNonCodeFixableCheck(name, nonCodeFixableChecks));
	const failures = failing.filter((name) => !isNonCodeFixableCheck(name, nonCodeFixableChecks));
	const conflicting = diagnosis.mergeable === "CONFLICTING";
	const codexPriorityFindings = diagnosis.unresolvedThreads.filter(isCodexPriorityFinding);
	const otherThreads = diagnosis.unresolvedThreads.length - codexPriorityFindings.length;

	const actionable = [
		...(failures.length > 0 ? [`CI failing: ${failures.join(", ")}`] : []),
		...(conflicting
			? [`merge conflict with ${pullRequest.baseRefName}`]
			: []),
		...(diagnosis.changesRequestedBy.length > 0
			? [`changes requested by ${diagnosis.changesRequestedBy.join(", ")}`]
			: []),
		...(codexPriorityFindings.length > 0
			? [
					`${codexPriorityFindings.length} unresolved Codex P1/P2 ${
						codexPriorityFindings.length === 1 ? "finding" : "findings"
					}`,
				]
			: []),
	];

	const waiting = [
		...nonFixable.map((name) => `waiting on ${name}`),
		...(pullRequest.checks.state === "running" ? ["CI running"] : []),
		...(diagnosis.pendingReviewers.length > 0
			? [`review pending: ${diagnosis.pendingReviewers.join(", ")}`]
			: []),
		...(diagnosis.reviewDecision === "REVIEW_REQUIRED" &&
		diagnosis.changesRequestedBy.length === 0
			? ["waiting on a required review"]
			: []),
		...(otherThreads > 0
			? [
					`${otherThreads} unresolved thread${
						otherThreads === 1 ? "" : "s"
					}`,
				]
			: []),
	];

	/* The head anchors it: the same red checks on a NEW head are new facts —
	   the push may not have cured them — while everything merely waiting is
	   left out, so someone else's slow gate never re-wakes a finished pass. */
	const fingerprint = JSON.stringify([
		diagnosis.headRefOid,
		[...failures].sort(),
		conflicting,
		[...diagnosis.changesRequestedBy].sort(),
		codexPriorityFindings.map((thread) => [
			thread.priority,
			thread.path ?? null,
			thread.line ?? null,
			thread.comments[0]?.author ?? null,
			thread.comments[0]?.body ?? null,
		]),
	]);

	return { actionable, waiting, fingerprint };
};
