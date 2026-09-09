import type { PullRequestDiagnosis, ReviewThread } from "./pull-request-diagnosis";
import {
	isNonCodeFixableCheck,
	NON_CODE_FIXABLE_CHECKS,
	type PrWorkAction,
} from "./pr-work-rules";

/**
 * A writable branch has one writer. These folds are therefore a queue, never
 * a fan-out: conflict/rebase first and by itself, then one CI fold, then one
 * review fold owning every outstanding thread on the PR (Brian's ruling,
 * 2026-08-27: one review for all comments — a fold per reviewer ran ChatGPT
 * and CodeRabbit as two sequential workers over the same branch).
 */

export const DEFAULT_MAX_FOLDS_PER_PR = 12;

export const FIX_FOLD_KINDS = ["rebase", "conflict", "ci", "review"] as const;
export type FixFoldKind = (typeof FIX_FOLD_KINDS)[number];
export const FIX_FOLD_STATES = [
	"queued",
	"running",
	"done",
	"failed",
	"stopped",
	"needs-brian",
	"cancelled",
] as const;
export type FixFoldState = (typeof FIX_FOLD_STATES)[number];

export type FixFold = {
	id: string;
	kind: FixFoldKind;
	label: string;
	reasons: string[];
	/** Kept for lanes persisted when folds were cut per reviewer. */
	reviewer?: string;
	/** Indexes into the diagnosis's unresolvedThreads. The one review fold
	 * uses them only to find the thread details shown in its worker prompt. */
	threadIndexes: number[];
	/** Stable GitHub node IDs are the durable ownership authority. Unlike
	 * indexes, they still name the same threads after a Tend reload. */
	threadIds: string[];
	/** GitHub mutations declared by the rules whose branch work this fold
	 * owns. Tend runs them only after the worker result is verified. */
	afterFix?: PrWorkAction[];
	state: FixFoldState;
	attempt: number;
	summary?: string;
	/** Only a PR-stack rebase carries this. Keeping the dependency on the fold
	 * makes a restarted worker's contract self-contained even if the feed has
	 * moved on before Tend reloads its runtime. */
	pullRequestStack?: {
		parentPr: number;
		parentBranch: string;
		position: number;
		level: number;
		size: number;
	};
};

export type FixStack = { folds: FixFold[] };

const reviewerFor = (thread: ReviewThread): string =>
	thread.comments[0]?.author.trim() || "unknown";

const codexPriority = (thread: ReviewThread): boolean => {
	const author = reviewerFor(thread).toLowerCase();
	return (
		(author === "chatgpt-codex-connector" || author.includes("codex")) &&
		(thread.priority === "P1" || thread.priority === "P2")
	);
};

const plural = (count: number, one: string, many = `${one}s`): string =>
	`${count} ${count === 1 ? one : many}`;

const afterFixActions = (diagnosis: PullRequestDiagnosis): PrWorkAction[] => {
	const comments = new Set<string>();
	const reviewers = new Map<string, string>();
	for (const action of diagnosis.workRules.flatMap((match) => match.afterFix ?? [])) {
		if (action.kind === "comment") comments.add(action.body);
		else for (const login of action.reviewers) reviewers.set(login.toLowerCase(), login);
	}
	return [
		...(reviewers.size === 0
			? []
			: [{ kind: "request-review" as const, reviewers: [...reviewers.values()].sort() }]),
		...[...comments].map((body) => ({ kind: "comment" as const, body })),
	];
};

/** Cut the diagnosis into a deterministic, non-overlapping stack. A conflict
 * is exclusive because its fold rewrites the branch; the next diagnosis cuts
 * the work that remains at the rewritten head. */
export const cutFixFolds = (
	diagnosis: PullRequestDiagnosis,
	options: {
		nonCodeFixableChecks?: readonly string[];
		maxFolds?: number;
		/** A dependent PR rewrites onto its parent before Tend diagnoses any
		 * other work. The post-rewrite diagnosis deliberately omits this option,
		 * so the rebase cannot cut itself forever. */
		pullRequestStack?: {
			parentPr: number;
			parentBranch: string;
			position: number;
			level: number;
			size: number;
		};
	} = {},
): FixFold[] => {
	const maximum = options.maxFolds ?? DEFAULT_MAX_FOLDS_PER_PR;
	const afterFix = afterFixActions(diagnosis);
	if (!Number.isSafeInteger(maximum) || maximum < 1) {
		throw new Error("The maximum folds per pull request is invalid.");
	}
	if (options.pullRequestStack !== undefined) {
		const stack = options.pullRequestStack;
		return [
			{
				id: `stack-rebase:${stack.parentPr}`,
				kind: "rebase",
				label: `Stack rebase · #${stack.parentPr}`,
				reasons: [
					`PR stack tree level ${stack.level} of ${stack.size} PRs`,
					`depends on #${stack.parentPr} (${stack.parentBranch})`,
				],
				threadIndexes: [],
				threadIds: [],
				state: "queued",
				attempt: 0,
				...(afterFix.length === 0 ? {} : { afterFix }),
				pullRequestStack: { ...stack },
			},
		];
	}

	if (diagnosis.mergeable === "CONFLICTING") {
		return [
			{
				id: "conflict",
				kind: "conflict",
				label: `Rebase · ${diagnosis.pullRequest.baseRefName}`,
				reasons: [`merge conflict with ${diagnosis.pullRequest.baseRefName}`],
				threadIndexes: [],
				threadIds: [],
				state: "queued",
				attempt: 0,
				...(afterFix.length === 0 ? {} : { afterFix }),
			},
		];
	}

	const folds: FixFold[] = [];
	const nonCodeFixableChecks = options.nonCodeFixableChecks ?? NON_CODE_FIXABLE_CHECKS;
	const failures = diagnosis.pullRequest.checks.failing.filter(
		(name) => !isNonCodeFixableCheck(name, nonCodeFixableChecks),
	);
	if (failures.length > 0) {
		folds.push({
			id: "ci",
			kind: "ci",
			label: `CI · ${plural(failures.length, "failing suite")}`,
			reasons: failures,
			threadIndexes: [],
			threadIds: [],
			state: "queued",
			attempt: 0,
		});
	}

	/* One review fold for the whole PR: every unresolved thread plus every
	   formal changes-requested reviewer, who is actionable even when GitHub
	   exposes no open thread. Reviewers are named on the fold so the label
	   says whose comments it answers. */
	const reviewers = new Set<string>();
	for (const reviewer of diagnosis.changesRequestedBy) reviewers.add(reviewer);
	for (const thread of diagnosis.unresolvedThreads) reviewers.add(reviewerFor(thread));
	if (reviewers.size > 0) {
		const named = [...new Map([...reviewers].map((name) => [name.toLowerCase(), name])).values()].sort(
			(left, right) => left.toLowerCase().localeCompare(right.toLowerCase()),
		);
		/* A single writer still owns every thread. Codex P1/P2 findings lead the
		   same fold so they cannot be buried behind lower-priority discussion. */
		const ownedThreads = diagnosis.unresolvedThreads
			.map((thread, index) => ({ thread, index }))
			.sort((left, right) => Number(codexPriority(right.thread)) - Number(codexPriority(left.thread)));
		const threadIndexes = ownedThreads.map(({ index }) => index);
		const threadIds = ownedThreads.map(({ thread }) => thread.id);
		const codexPriorities = diagnosis.unresolvedThreads.filter(codexPriority).length;
		folds.push({
			id: "review",
			kind: "review",
			label: `Review · ${named.map((name) => `@${name}`).join(", ")} · ${plural(threadIndexes.length, "thread")}`,
			reasons: [
				...(codexPriorities === 0
					? []
					: [`${codexPriorities} unresolved Codex P1/P2 ${codexPriorities === 1 ? "finding" : "findings"}`]),
				`changes and threads from ${named.map((name) => `@${name}`).join(", ")}`,
			],
			threadIndexes,
			threadIds,
			state: "queued",
			attempt: 0,
		});
	}
	/* A fixed follow-up belongs to the last writer: an earlier fold may push
	   again, which would immediately stale a comment or re-review request. */
	const finalFold = folds.at(-1);
	if (finalFold !== undefined && afterFix.length > 0) finalFold.afterFix = afterFix;

	if (folds.length > maximum) {
		throw new Error(
			`The diagnosis cuts ${folds.length} folds, above the configured maximum of ${maximum}; refusing to drop or overlap thread ownership.`,
		);
	}
	return folds;
};

export const createFixStack = (folds: readonly FixFold[]): FixStack => ({
	folds: folds.map((fold) => ({
		...fold,
		reasons: [...fold.reasons],
		threadIndexes: [...fold.threadIndexes],
		threadIds: [...fold.threadIds],
		...(fold.afterFix === undefined
			? {}
			: {
					afterFix: fold.afterFix.map((action) =>
						action.kind === "comment"
							? { ...action }
							: { ...action, reviewers: [...action.reviewers] },
					),
				}),
		...(fold.pullRequestStack === undefined
			? {}
			: { pullRequestStack: { ...fold.pullRequestStack } }),
	})),
});

/** Start exactly the first fold whose predecessors all completed. */
export const beginNextFixFold = (
	stack: FixStack,
): { stack: FixStack; fold: FixFold | null } => {
	if (stack.folds.some((fold) => fold.state === "running")) {
		return { stack, fold: null };
	}
	const index = stack.folds.findIndex((fold) => fold.state === "queued");
	if (index < 0 || stack.folds.slice(0, index).some((fold) => fold.state !== "done")) {
		return { stack, fold: null };
	}
	const folds = stack.folds.map((fold, candidate) =>
		candidate === index ? { ...fold, state: "running" as const, attempt: fold.attempt + 1 } : fold,
	);
	return { stack: { folds }, fold: folds[index]! };
};

export type FixFoldOutcome = "done" | "failed" | "stopped" | "needs-brian";

/** Finish the live fold. Anything but success cancels every queued successor:
 * no later worker runs on a branch an earlier worker left uncertain. */
export const settleFixFold = (
	stack: FixStack,
	id: string,
	outcome: FixFoldOutcome,
	summary: string,
): FixStack => {
	const index = stack.folds.findIndex((fold) => fold.id === id);
	if (index < 0 || stack.folds[index]!.state !== "running") {
		throw new Error("Only the running fold can be settled.");
	}
	return {
		folds: stack.folds.map((fold, candidate) => {
			if (candidate === index) return { ...fold, state: outcome, summary };
			if (candidate > index && outcome !== "done" && fold.state === "queued") {
				return { ...fold, state: "cancelled" as const };
			}
			return fold;
		}),
	};
};

/** A no-report return gets one fresh bounded session over the same checkout.
 * The completed attempt remains in the fold's attempt counter. */
export const requeueRunningFixFold = (stack: FixStack, id: string): FixStack => ({
	folds: stack.folds.map((fold) => {
		if (fold.id !== id) return fold;
		if (fold.state !== "running") throw new Error("Only the running fold can be requeued.");
		return { ...fold, state: "queued" as const };
	}),
});

/** Relaunch the fold that a timeout stopped, without reopening any successor
 * cancelled when the worker lost branch ownership. */
export const requeueStoppedFixFold = (stack: FixStack, id: string): FixStack => ({
	folds: stack.folds.map((fold) => {
		if (fold.id !== id) return fold;
		if (fold.state !== "stopped") {
			throw new Error("Only a stopped fold can be requeued after a timeout.");
		}
		const { summary, ...requeued } = fold;
		void summary;
		return { ...requeued, state: "queued" as const };
	}),
});

/** Exhausting the timeout retry turns that same stopped fold into the failed
 * stack head; cancelled successors remain cancelled. */
export const failStoppedFixFold = (
	stack: FixStack,
	id: string,
	summary: string,
): FixStack => ({
	folds: stack.folds.map((fold) => {
		if (fold.id !== id) return fold;
		if (fold.state !== "stopped") {
			throw new Error("Only a stopped fold can fail after a timeout.");
		}
		return { ...fold, state: "failed" as const, summary };
	}),
});
