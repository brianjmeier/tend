import { closedPrReason } from "./internal/closed-pr";
import {
	assessPullRequest,
} from "./internal/fix-assessment";
import {
	beginNextFixFold,
	createFixStack,
	cutFixFolds,
	DEFAULT_MAX_FOLDS_PER_PR,
	failStoppedFixFold,
	requeueRunningFixFold,
	requeueStoppedFixFold,
	settleFixFold,
	type FixFold,
	type FixFoldOutcome,
	type FixStack,
} from "./internal/fix-folds";
import {
	addToFixList,
	DEFAULT_REDIAGNOSIS_FLOOR_MS,
	diagnosisCause,
	githubActivityChanged,
	loadFixList,
	mergeFixObservation,
	recordFixAlert,
	recordFixDiagnosis,
	recordProducedHead,
	removeFromFixList,
	saveFixList,
	shouldSuppressFixAlert,
	transitionFingerprint,
	type FixList,
	type FixListEntry,
} from "./internal/fix-list";
import { missingWorkerVerdict } from "./internal/missing-worker";
import {
	decodeReport,
	fixReportContract,
	laneProblem,
	loadFixRuntime,
	saveFixRuntime,
	timestamp,
	viewOf as runtimeViewOf,
	type ActiveWorker,
	type FixReport,
	type FixRuntime,
	type FixingView,
	type InternalLane,
	type StopRequest,
} from "./internal/fix-runtime";
import type { PullRequest } from "./lib/github";
import {
	deterministicSlot,
	managedDefaultBranch,
	type ManagedRepository,
} from "./lib/managed-workspaces";
import type { PullRequestDiagnosis } from "./internal/pull-request-diagnosis";
import { messageOf } from "./lib/errors";
import { FIX_CEILING_MINUTES, FIX_STALL_MINUTES, KIMI_K3, MAX_ACTIVE_FIX_WORKERS } from "./config";
import { handoffBrief } from "./internal/handoff-brief";
import { workBranchOf } from "./internal/work-branch";
import type { DigestPr } from "./internal/review-digest";
import {
	buildPullRequestStacks,
	stackAncestors,
	stackOrder,
	type PullRequestStackPosition,
} from "./internal/pr-stacks";
import type { PrWorkAction } from "./internal/pr-work-rules";

export type { FixLane, FixLastReport, FixingView } from "./internal/fix-runtime";

const runtimes = new Map<string, FixRuntime>();

/** One pass at a time per fix list. The click (`startFixing`) and the loop
 *  (`observeFixing`, pulled forward by the cadence's quicken) share the
 *  runtime below; run at once they both saw a queued lane with no checkout,
 *  both cloned the same slot, and the loser's discard deleted the winner's
 *  checkout under its booting worker (#3129, 2026-08-27). A failed pass
 *  never poisons the next: the chain is kept settled. */
const passes = new Map<string, Promise<unknown>>();
const onePassAtATime = <T>(path: string, pass: () => Promise<T>): Promise<T> => {
	const previous = passes.get(path) ?? Promise.resolve();
	const current = previous.then(pass, pass);
	passes.set(path, current.catch(() => undefined));
	return current;
};

/** The live runtime for a fix list, loaded from disk on first use. The map is
 *  module state on purpose: a fresh module is a fresh daemon, which is how a
 *  restart reloads what it owns rather than trusting memory. */
const runtimeFor = (path: string): FixRuntime => {
	const existing = runtimes.get(path);
	if (existing !== undefined) return existing;
	const persisted = loadFixRuntime(path);
	const created: FixRuntime = {
		lanes: persisted.lanes,
		alerts: persisted.alerts,
		reports: persisted.reports,
		diagnoses: new Map(),
		missingState: new Map(),
	};
	runtimes.set(path, created);
	return created;
};

export { MAX_ACTIVE_FIX_WORKERS } from "./config";
const DIAGNOSIS_FRESHNESS_MS = 5 * 60_000;
const CAPACITY_WAIT_PREFIX = "waiting for worker capacity";

const viewOf = (
	runtime: FixRuntime,
	list: FixList,
	limit: number = MAX_ACTIVE_FIX_WORKERS,
): FixingView => ({
	...runtimeViewOf(runtime, list),
	capacity: {
		active: [...runtime.lanes.values()].filter((lane) => lane.current !== undefined).length,
		limit,
	},
});

type PreparedFixWorkspace = { checkout: string };

type SpawnFixWorkerInput = {
	/** A resumed session must own the new assignment durably before it wakes. */
	beforeResume(worker: { sessionId: string; slot: string }): void;
	pr: number;
	title: string;
	role: "background";
	goal: string;
	checkout: string;
	workspace: { mode: "attached"; cwd: string };
	model: string;
	origin: { kind: "context"; contextId: "prs"; goal: string };
	fold: Pick<FixFold, "id" | "kind" | "label">;
	/** The head the fold was cut at — what Brian's instructions are bound to
	 *  (Y1.3): words given at an older head do not ride a fold at this one. */
	headSha: string;
};

type FixingDependencies = {
	now(): string;
	workspaceRepo: ManagedRepository;
	/** Fix guards authorship against the configured dev, never a baked-in name. */
	devLogin: string;
	readDiagnosis(pr: number): Promise<PullRequestDiagnosis>;
	/** One detail read for a listed PR that vanished from the digest. */
	readPullRequestState(pr: number): Promise<PullRequest["state"]>;
	prepareWorkspace(input: {
		pr: number;
		slot: string;
		repository: ManagedRepository;
		branch: string;
		spareBranch: string;
		isCrossRepository: boolean;
	}): Promise<PreparedFixWorkspace>;
	/** Retraction after a refused preparation. Managed workspaces already
	 * retract temporaries; this additionally makes the ownership promise
	 * explicit at the context seam. */
	discardWorkspace(slot: string): Promise<void>;
	workerAvailable?(pr: number): boolean;
	canReuseCheckout?(pr: number, checkout: string): boolean;
	/** A pressed diagnosis that cut no folds (Y1.1): the press has nothing to
	 *  launch, so words that rode it need another home — the caller's. Named
	 *  reason: what the diagnosis found, or why the cut refused. */
	nothingToLaunch?(pr: number, reason: string): void;
	spawnWorker(input: SpawnFixWorkerInput): Promise<{ sessionId: string; slot: string }>;
	workerState(sessionId: string): Promise<"running" | "returned" | "missing">;
	workerActivityAt(slot: string, since: string): Promise<number>;
	dismissWorker(sessionId: string): Promise<void>;
	verifyReport(input: {
		pr: number;
		pushedSha?: string;
		reportedHeadSha: string;
		threadsAnswered: string[];
	}): Promise<{ headSha: string; ciStatus?: string; threadsAnswered?: string[] }>;
	performAction(input: { pr: number; headSha: string; action: PrWorkAction }): Promise<void>;
	interruptWorker(sessionId: string): Promise<void>;
	/** Deliver the report request, then wake this same stopped session. */
	continueWorker(sessionId: string, body: string): Promise<void>;
};

/** Which queued lanes a pass may hand to a worker. "any" is the switch on;
 *  "none" is the switch off — lanes still get diagnosed and queued, drawn as
 *  waiting, and nothing spawns; `{ pr }` is Brian's own press with the switch
 *  off: his pull request runs, the rest keep waiting. */
type FixLaunches = "any" | "none" | { pr: number };

type ObserveInput = {
	fixListPath: string;
	digest: readonly DigestPr[];
	deps: FixingDependencies;
	/** Absent means "any": the pass launches as it always has. */
	launches?: FixLaunches;
	diagnosisFloorMs?: number;
	diagnosisFreshnessMs?: number;
	maxActive?: number;
	maxFolds?: number;
};

const replaceEntry = (list: FixList, entry: FixListEntry): FixList => ({
	...list,
	entries: { ...list.entries, [String(entry.pr)]: entry },
});

const foldAt = (lane: InternalLane, id: string): FixFold => {
	const fold = lane.stack.folds.find((candidate) => candidate.id === id);
	if (fold === undefined) throw new Error("The fix lane lost its running fold.");
	return fold;
};

const withPassIds = (folds: FixFold[], pass: number): FixFold[] =>
	pass === 1
		? folds
		: folds.map((fold) => ({ ...fold, id: `pass-${pass}:${fold.id}` }));

const ciOf = (diagnosis: PullRequestDiagnosis): string =>
	diagnosis.pullRequest.checks.state;

const cacheDiagnosis = (
	runtime: FixRuntime,
	pr: DigestPr,
	diagnosis: PullRequestDiagnosis,
	at: string,
): void => {
	runtime.diagnoses.set(pr.pr, {
		fingerprint: transitionFingerprint(pr),
		observedAt: at,
		diagnosis,
	});
};

const recordDiagnosis = (
	list: FixList,
	entry: FixListEntry,
	pr: DigestPr,
	diagnosis: PullRequestDiagnosis,
	at: string,
): FixList => {
	let next = recordFixDiagnosis(entry, pr, at);
	next = mergeFixObservation(next, {
		observedAt: at,
		source: "loop",
		headSha: diagnosis.headRefOid,
		ciStatus: ciOf(diagnosis),
	});
	return replaceEntry(list, next);
};

const fixGoal = (
	lane: InternalLane,
	fold: FixFold,
	diagnosis: PullRequestDiagnosis,
	repository: string,
): string => {
	const finalFold = lane.stack.folds.every(
		(candidate) => candidate.id === fold.id || candidate.state === "done" || candidate.state === "cancelled",
	) && fold.kind !== "rebase" && fold.kind !== "conflict";
	const threadsById = new Map(diagnosis.unresolvedThreads.map((thread) => [thread.id, thread]));
	const shownThreadIds = fold.threadIds.slice(0, 6);
	const ownedThreads = shownThreadIds.map((id) => {
		const thread = threadsById.get(id);
		if (thread === undefined) return `- ${id}: details unavailable`;
		const root = thread.comments[0];
		const body = root?.body.replace(/\s+/g, " ").slice(0, 140) ?? "no root comment";
		const path = (thread.path ?? "conversation").slice(0, 160);
		const priority = thread.priority === undefined ? "" : `${thread.priority} · `;
		return `- ${thread.id}: ${priority}${path}${thread.line === undefined ? "" : `:${thread.line}`} by @${root?.author ?? "unknown"} — ${body}`;
	});
	if (fold.threadIds.length > shownThreadIds.length) {
		ownedThreads.push(
			`- ${fold.threadIds.length - shownThreadIds.length} additional open threads belong to this fold`,
		);
	}
	return [
		`Fix PR #${lane.pr}: ${lane.title}.`,
		"Use the authoritative `pr-fix-agent` skill in Tend fold mode.",
		"Start with `git status`. Treat every finding as a hypothesis, stay inside this fold, test and typecheck the touched scope, commit and push only this PR branch, and report through `actions.prs.report`.",
		`Fold position: ${finalFold ? "final — run the skill's final-fold hygiene" : "not final — leave final-fold hygiene to Tend's later fold"}.`,
		"When reporting needs-brian, include questions: an array of concise, direct questions for Brian, one decision per item. Include enough context to answer each. Keep completed work and verification in summary; never use the summary as the question.",
		`Scope: ${fold.label}.`,
		`Assigned review-thread IDs (complete list): ${JSON.stringify(fold.threadIds)}. Only these IDs may appear in threadsAnswered; use [] when none were answered. These are thread IDs, not comment or review IDs.`,
		"If actions.prs.report rejects your thread IDs, inspect the existing GitHub replies, correct the report, and submit it again before ending your turn. Do not duplicate replies or hide out-of-scope work: explain it in summary and answer any remaining assigned threads.",
		/* The contract, stated where the worker reads it (B1.a): the schema's
		   descriptions say the same, and the decoder refuses by field. */
		...fixReportContract(lane.pr),
		`Current reasons: ${fold.reasons.join("; ")}.`,
		...(lane.isCrossRepository
			? [`Fork pull request: ${diagnosis.pullRequest.headRefName} → ${diagnosis.pullRequest.baseRefName}.`]
			: []),
		...(fold.pullRequestStack === undefined
			? []
			: [
					`Stack tree: ${fold.pullRequestStack.size} PRs · level ${fold.pullRequestStack.level}.`,
					`This PR depends on #${fold.pullRequestStack.parentPr}. Fetch its branch and rebase onto origin/${fold.pullRequestStack.parentBranch} before making any other repair. Resolve conflicts without changing the stack's intent, then push this PR branch with --force-with-lease and report the rewritten head.`,
				]),
		...(fold.kind === "review"
			? [
					"Open review threads in this fold:",
					...(ownedThreads.length === 0 ? ["- no thread details available"] : ownedThreads),
					"Reply to every addressed thread and report its exact stable ID in `threadsAnswered`. Tend performs reviewer requests and fixed follow-up comments after it verifies the push.",
				]
			: []),
		"",
		handoffBrief({ repository, branch: diagnosis.pullRequest.headRefName }),
	].join("\n");
};

const verificationDisagreement = (
	report: FixReport,
	verified: Awaited<ReturnType<FixingDependencies["verifyReport"]>>,
): string | undefined => {
	if (report.verdict === "fixed" && verified.headSha.toLowerCase() !== report.pushedSha) {
		return `reported fixed, head has not moved to ${report.pushedSha}`;
	}
	if (
		report.ciStatus === "passing" &&
		verified.ciStatus !== undefined &&
		verified.ciStatus.toLowerCase() !== "passing"
	) {
		return `reported CI passing, GitHub reports ${verified.ciStatus}`;
	}
	if (verified.threadsAnswered !== undefined) {
		const answered = new Set(verified.threadsAnswered);
		const missing = report.threadsAnswered.filter((thread) => !answered.has(thread));
		if (missing.length > 0) return `reported answered threads are still outstanding: ${missing.join(", ")}`;
	}
	return undefined;
};

const cancelQueued = (stack: FixStack): FixStack => ({
	folds: stack.folds.map((fold) =>
		fold.state === "queued" ? { ...fold, state: "cancelled" as const } : fold,
	),
});

const STOP_REPORT_REQUEST =
	"Describe the state left in the checkout: commits, pushes, any in-progress rebase or cherry-pick, staged or unstaged changes, and review threads already answered.";

const dismissReturnedWorker = async (
	deps: FixingDependencies,
	sessionId: string,
): Promise<void> => {
	await deps.dismissWorker(sessionId).catch(() => {});
};

/** A lane and its alert leave the runtime together. */
const forgetLane = (runtime: FixRuntime, pr: number): void => {
	runtime.lanes.delete(pr);
	runtime.alerts.delete(pr);
};

/** The fold is settled with its outcome, and the lane wears the state and
 *  the reason it stopped at — the one shape every ending of a lane takes. */
const settleLane = (
	lane: InternalLane,
	fold: { id: string; label: string },
	outcome: FixFoldOutcome,
	state: InternalLane["state"],
	reason: string,
): void => {
	lane.stack = settleFixFold(lane.stack, fold.id, outcome, reason);
	lane.state = state;
	lane.reason = reason;
	lane.stoppedAtFold = fold.label;
	settlePress(lane);
};

/** The lane has settled: Brian's press has nothing left to launch. The lane
 *  itself stays — listed, under Needs you — until he acts or the PR merges. */
const settlePress = (lane: InternalLane): void => {
	delete lane.requestedBy;
};

/** How each worker verdict settles the fold and the lane. */
const VERDICT_SETTLE: Record<"blocked" | "needs-brian" | "stopped", [FixFoldOutcome, InternalLane["state"]]> = {
	blocked: ["failed", "failed"],
	"needs-brian": ["needs-brian", "needs-brian"],
	stopped: ["stopped", "stopped"],
};

const requestLaneStop = async (
	fixListPath: string,
	runtime: FixRuntime,
	lane: InternalLane,
	deps: FixingDependencies,
	request: StopRequest,
): Promise<void> => {
	const current = lane.current;
	if (current === undefined || lane.state !== "running") return;
	const fold = foldAt(lane, current.foldId);
	lane.stopRequest = request;
	/* Stop is the press that ends the press; a timeout's stop is not, so the
	   relaunch it earns still launches while Fixing is off (B1.c). */
	if (request.kind === "user") settlePress(lane);
	try {
		await deps.interruptWorker(current.sessionId);
		lane.stack = settleFixFold(lane.stack, fold.id, "stopped", request.reason);
		lane.state = "stopping";
		lane.reason = "waiting for the stopped worker's worktree report";
		lane.stoppedAtFold = fold.label;
		/* Ownership and the stopped stack land before the revived conversation
		   gets another chance to report or the daemon gets another chance to die. */
		saveFixRuntime(fixListPath, runtime);
		await deps.continueWorker(current.sessionId, STOP_REPORT_REQUEST);
	} catch (error) {
		lane.stack = cancelQueued(lane.stack);
		if (foldAt(lane, fold.id).state === "running") {
			lane.stack = settleFixFold(lane.stack, fold.id, "stopped", "stop report unanswered");
		}
		lane.state = "stop-unanswered";
		lane.reason = `the stopped worker could not be revived to answer (${messageOf(error)}); inspect ${lane.checkout ?? "the recorded clone"}`;
		lane.stoppedAtFold = fold.label;
		saveFixRuntime(fixListPath, runtime);
	}
};

const activityAt = async (
	current: ActiveWorker,
	deps: FixingDependencies,
): Promise<number> => deps.workerActivityAt(current.slot, current.lastActivityAt);

const settleReturnedLane = async (
	runtime: FixRuntime,
	lane: InternalLane,
	deps: FixingDependencies,
): Promise<void> => {
	const current = lane.current;
	if (current === undefined) return;
	const fold = foldAt(lane, current.foldId);
	/* Release assignment ownership, retaining the conversation for follow-ups. */
	const releaseWorker = async (): Promise<void> => {
		lane.current = undefined;
	};

	if (
		lane.stopRequest !== undefined ||
		lane.state === "stopping" ||
		lane.state === "stopped" ||
		lane.state === "stop-unanswered"
	) {
		const request = lane.stopRequest;
		/* Brian's Stop and a cleanup let the worker go. A timeout's stop keeps
		   it (B1.d): the relaunch — and a later Watch — resume this session in
		   its checkout instead of cloning a replacement beside the partial work. */
		if (request?.kind === "user" || request?.kind === "cleanup") {
			await dismissReturnedWorker(deps, current.sessionId);
		}
		lane.current = undefined;
		if (request?.kind === "timeout" && lane.report?.verdict === "stopped") {
			if (fold.attempt < 2) {
				lane.stack = requeueStoppedFixFold(lane.stack, fold.id);
				lane.state = "queued";
				lane.reason = `${request.reason} — resume from the worktree, keep your turn count low`;
				lane.report = undefined;
				lane.stoppedAtFold = undefined;
				lane.stopRequest = undefined;
				return;
			}
			const summary = `${request.reason} after one relaunch`;
			lane.stack = failStoppedFixFold(lane.stack, fold.id, summary);
			lane.state = "failed";
			lane.reason = summary;
			lane.stoppedAtFold = fold.label;
			lane.stopRequest = undefined;
			settlePress(lane);
			return;
		}
		if (lane.report?.verdict === "stopped") {
			lane.state = "stopped";
			lane.reason = lane.report.summary;
		} else {
			lane.state = "stop-unanswered";
			lane.reason = `the stopped worker returned without answering; inspect ${lane.checkout ?? "the recorded clone"}`;
		}
		return;
	}

	if (lane.report === undefined) {
		/* The worker is released, not dismissed (B1.d): the retry below resumes
		   this same session in this same checkout through `spawnWorker`'s
		   previous-conversation path. Dismissing it here archived the session,
		   and the retry cloned a replacement slot beside the "partial work" the
		   reason advertised (#3467's two fix clones, 2026-09-11). Nothing timed
		   out here either — that wording belongs to the timeout stop above. */
		await releaseWorker();
		if (fold.attempt < 2) {
			lane.stack = requeueRunningFixFold(lane.stack, fold.id);
			lane.state = "queued";
			lane.reason = "returned without a report; retrying once — the checkout may contain partial work";
			return;
		}
		settleLane(lane, fold, "failed", "failed", "returned without reporting ×2");
		return;
	}

	const report = lane.report;
	const diagnosis = runtime.diagnoses.get(lane.pr)?.diagnosis;
	if (report.threadsAnswered.length > 0 && fold.threadIds.length === 0 && diagnosis === undefined) {
		settleLane(lane, fold, "failed", "disagreement", "Tend reloaded before it durably recorded this repair's review-thread assignment. The worker's replies may be valid; inspect GitHub, then choose Watch again.");
		await releaseWorker();
		return;
	}
	const indexedThreadIds = fold.threadIndexes.flatMap((index) => {
		const id = diagnosis?.unresolvedThreads[index]?.id;
		return id === undefined ? [] : [id];
	});
	const ownedThreadIds = new Set(
		fold.threadIds.length === 0 ? indexedThreadIds : fold.threadIds,
	);
	const foreignThreadIds = report.threadsAnswered.filter((id) => !ownedThreadIds.has(id));
	if (foreignThreadIds.length > 0) {
		const reported = foreignThreadIds.length === 1
			? "a review thread"
			: `${foreignThreadIds.length} review threads`;
		settleLane(lane, fold, "failed", "disagreement", `The worker replied to ${reported} outside this repair's assignment. Tend paused rather than accepting an uncertain result; inspect GitHub, then choose Watch again.`);
		await releaseWorker();
		return;
	}
	let verified: Awaited<ReturnType<FixingDependencies["verifyReport"]>>;
	try {
		/* The direct pushed-SHA read happens once, here, at completion. The
		   digest is deliberately not consulted: it may still lag the push. */
		verified = await deps.verifyReport({
			pr: lane.pr,
			...(report.pushedSha === undefined ? {} : { pushedSha: report.pushedSha }),
			reportedHeadSha: report.headSha,
			threadsAnswered: report.threadsAnswered,
		});
	} catch (error) {
		const message = messageOf(error);
		settleLane(lane, fold, "failed", "disagreement", `the report could not be verified: ${message}`);
		await releaseWorker();
		return;
	}

	const disagreement = verificationDisagreement(report, verified);
	const checkedAt = deps.now();
	lane.verification = {
		checkedAt,
		headSha: verified.headSha,
		...(verified.ciStatus === undefined ? {} : { ciStatus: verified.ciStatus }),
		...(verified.threadsAnswered === undefined
			? {}
			: { threadsAnswered: [...verified.threadsAnswered] }),
		agreed: disagreement === undefined,
		...(disagreement === undefined ? {} : { reason: disagreement }),
	};
	/* The kept report wears the head it was checked at (PR-06) — the desk
	   prints "verified at <sha>", and a later fold's report replaces it. */
	const kept = runtime.reports.get(lane.pr);
	if (kept !== undefined && kept.report.observedAt === report.observedAt) {
		kept.verifiedSha = verified.headSha.toLowerCase();
	}
	await releaseWorker();

	if (disagreement !== undefined) {
		settleLane(lane, fold, "failed", "disagreement", disagreement);
		return;
	}
	if (report.pushedSha !== undefined) {
		runtime.alerts.set(
			lane.pr,
			recordProducedHead(runtime.alerts.get(lane.pr), report.pushedSha, checkedAt),
		);
	}
	const settle = (VERDICT_SETTLE as Partial<Record<string, [FixFoldOutcome, InternalLane["state"]]>>)[report.verdict];
	if (settle !== undefined) {
		settleLane(lane, fold, settle[0], settle[1], report.summary);
		return;
	}
	if (report.pushedSha !== undefined && fold.afterFix !== undefined) {
		try {
			for (const action of fold.afterFix) {
				await deps.performAction({ pr: lane.pr, headSha: verified.headSha, action });
			}
		} catch (error) {
			settleLane(
				lane,
				fold,
				"failed",
				"failed",
				`the fix was verified but its deterministic GitHub follow-up failed: ${messageOf(error)}`,
			);
			return;
		}
	}

	lane.stack = settleFixFold(lane.stack, fold.id, "done", report.summary);
	lane.reason = undefined;
	const queued = lane.stack.folds.some((candidate) => candidate.state === "queued");
	if (queued) {
		lane.state = "queued";
		return;
	}
	if (fold.kind === "conflict" || fold.kind === "rebase") {
		/* Any branch rewrite is exclusive. Re-read the rewritten branch before
		   cutting CI/reviewer work; until then the row is idle, not Fixing. */
		lane.state = "queued";
		lane.requiresPostRewriteDiagnosis = true;
		return;
	}
	lane.state = "complete";
	settlePress(lane);
};

const prepareLane = async (
	lane: InternalLane,
	diagnosis: PullRequestDiagnosis,
	deps: FixingDependencies,
): Promise<boolean> => {
	// Queued work may outlive its cached open diagnosis or a branch's deletion.
	const closed = closedPrReason(lane.pr, await deps.readPullRequestState(lane.pr));
	if (closed !== null) {
		lane.state = "refused";
		lane.reason = closed;
		lane.stack = cancelQueued(lane.stack);
		return false;
	}
	if (lane.checkout !== undefined && (deps.canReuseCheckout?.(lane.pr, lane.checkout) ?? true)) return true;
	const slot = deterministicSlot(`tend-prs-fixing\n${deps.workspaceRepo}\n${lane.pr}`);
	const branch = workBranchOf(diagnosis.pullRequest);
	try {
		const prepared = await deps.prepareWorkspace({
			pr: lane.pr,
			slot,
			repository: deps.workspaceRepo,
			branch,
			spareBranch: managedDefaultBranch(deps.workspaceRepo),
			isCrossRepository: diagnosis.pullRequest.isCrossRepository,
		});
		lane.branch = branch;
		lane.checkout = prepared.checkout;
		return true;
	} catch (error) {
		try {
			await deps.discardWorkspace(slot);
		} catch {
			/* The refusal below remains honest and carries no checkout path. */
		}
		lane.state = "refused";
		lane.reason = `workspace preparation refused cleanly: ${messageOf(error)}`;
		lane.stack = cancelQueued(lane.stack);
		return false;
	}
};

const spawnNext = async (
	fixListPath: string,
	runtime: FixRuntime,
	lane: InternalLane,
	diagnosis: PullRequestDiagnosis,
	deps: FixingDependencies,
): Promise<boolean> => {
	if (deps.workerAvailable?.(lane.pr) === false) {
		lane.reason = "waiting for this PR's existing session to finish";
		return false;
	}
	const begun = beginNextFixFold(lane.stack);
	if (begun.fold === null) return false;
	if (!(await prepareLane(lane, diagnosis, deps))) return false;
	lane.stack = begun.stack;
	const fold = begun.fold;
	/* A queued fold persisted by the pre-ID runtime can still acquire stable
	 * ownership before its worker starts. A legacy fold that was already live
	 * at reload is handled explicitly when its report returns. */
	if (fold.kind === "review" && fold.threadIds.length === 0 && fold.threadIndexes.length > 0) {
		fold.threadIds = fold.threadIndexes.flatMap((index) => {
			const id = diagnosis.unresolvedThreads[index]?.id;
			return id === undefined ? [] : [id];
		});
	}
	const relaunch = fold.attempt > 1
		? "\n\nPrior attempt did not finish; the checkout may contain partial work."
		: "";
	const goal = `${fixGoal(lane, fold, diagnosis, deps.workspaceRepo)}${relaunch}`;
	const startedAt = timestamp(deps.now(), "fix worker start");
	let worker: { sessionId: string; slot: string };
	try {
		const originGoal = `Fix PR #${lane.pr} · ${fold.label}`;
		worker = await deps.spawnWorker({
			beforeResume: (resumed) => {
				lane.current = { ...resumed, foldId: fold.id, startedAt, lastActivityAt: startedAt };
				lane.report = undefined;
				lane.verification = undefined;
				lane.state = "running";
				lane.stopRequest = undefined;
				saveFixRuntime(fixListPath, runtime);
			},
			pr: lane.pr,
			title: lane.title,
			role: "background",
			goal,
			checkout: lane.checkout!,
			workspace: { mode: "attached", cwd: lane.checkout! },
			model: KIMI_K3,
			origin: { kind: "context", contextId: "prs", goal: originGoal },
			fold: { id: fold.id, kind: fold.kind, label: fold.label },
			headSha: diagnosis.headRefOid,
		});
	} catch (error) {
		if (lane.current !== undefined) {
			/* Sending may have succeeded even if wake failed. Keep ownership and
			 * let normal worker observation settle it; never start a second writer. */
			lane.reason = `session continuation could not be confirmed: ${messageOf(error)}`;
			saveFixRuntime(fixListPath, runtime);
			return true;
		}
		lane.stack = settleFixFold(
			lane.stack,
			fold.id,
			"failed",
			`worker launch failed: ${messageOf(error)}`,
		);
		lane.state = "failed";
		lane.reason = foldAt(lane, fold.id).summary;
		lane.stoppedAtFold = fold.label;
		return false;
	}
	lane.current = {
		sessionId: worker.sessionId,
		slot: worker.slot,
		foldId: fold.id,
		startedAt,
		lastActivityAt: startedAt,
	};
	lane.report = undefined;
	lane.verification = undefined;
	lane.state = "running";
	lane.reason = undefined;
	lane.stopRequest = undefined;
	const previousAlert = runtime.alerts.get(lane.pr);
	runtime.alerts.set(
		lane.pr,
		recordFixAlert(previousAlert, diagnosis.headRefOid.toLowerCase(), startedAt),
	);
	/* The worker exists now; persist its ownership before returning to any
	   scheduling code that could observe an empty in-memory slot. */
	try {
		saveFixRuntime(fixListPath, runtime);
	} catch (error) {
		await deps.interruptWorker(worker.sessionId).catch(() => {});
		if (previousAlert === undefined) runtime.alerts.delete(lane.pr);
		else runtime.alerts.set(lane.pr, previousAlert);
		lane.current = undefined;
		lane.stack = settleFixFold(lane.stack, fold.id, "failed", "worker ownership could not be persisted");
		lane.state = "failed";
		lane.reason = "worker ownership could not be persisted";
		lane.stoppedAtFold = fold.label;
		throw error;
	}
	return true;
};

const freshCachedDiagnosis = (
	runtime: FixRuntime,
	pr: DigestPr,
	now: number,
	freshnessMs: number,
): PullRequestDiagnosis | undefined => {
	const cached = runtime.diagnoses.get(pr.pr);
	if (
		cached === undefined ||
		cached.fingerprint !== transitionFingerprint(pr) ||
		now - Date.parse(cached.observedAt) >= freshnessMs
	) {
		return undefined;
	}
	return cached.diagnosis;
};

const stackFoldFor = (
	pr: DigestPr,
	position: PullRequestStackPosition | undefined,
): NonNullable<Parameters<typeof cutFixFolds>[1]>["pullRequestStack"] => {
	if (position === undefined || position.parentPr === null || pr.baseRefName === undefined) {
		return undefined;
	}
	return {
		parentPr: position.parentPr,
		parentBranch: pr.baseRefName,
		position: position.index + 1,
		level: position.level,
		size: position.size,
	};
};

const stackMembers = (pressed: DigestPr, digest: readonly DigestPr[]): DigestPr[] => {
	const rows = [
		...digest.filter((candidate) => candidate.pr !== pressed.pr),
		pressed,
	];
	const topology = buildPullRequestStacks(rows);
	const position = topology.byPr.get(pressed.pr);
	if (position === undefined) return [pressed];
	const byPr = new Map(rows.map((candidate) => [candidate.pr, candidate]));
	return position.prs.flatMap((pr) => {
		const member = byPr.get(pr);
		return member === undefined ? [] : [member];
	});
};

const performDeterministicRules = async (
	diagnosis: PullRequestDiagnosis,
	deps: FixingDependencies,
): Promise<void> => {
	for (const match of diagnosis.workRules) {
		if (match.disposition !== "deterministic" || match.action === undefined) continue;
		await deps.performAction({
			pr: diagnosis.pullRequest.number,
			headSha: diagnosis.headRefOid,
			action: match.action,
		});
	}
};

/** Called by the `prs` loop on every due tick. It observes, reconciles and
 * schedules deterministically; only the bounded fold itself is an LLM. */
const observePass = async (input: ObserveInput): Promise<FixingView> => {
	const runtime = runtimeFor(input.fixListPath);
	let list = loadFixList(input.fixListPath);
	const byPr = new Map(input.digest.map((pr) => [pr.pr, pr]));
	const nowIso = input.deps.now();
	const now = Date.parse(timestamp(nowIso, "fixing loop"));
	const floorMs = input.diagnosisFloorMs ?? DEFAULT_REDIAGNOSIS_FLOOR_MS;
	const freshnessMs = input.diagnosisFreshnessMs ?? DIAGNOSIS_FRESHNESS_MS;
	const maxFolds = input.maxFolds ?? DEFAULT_MAX_FOLDS_PER_PR;
	const maxActive = input.maxActive ?? MAX_ACTIVE_FIX_WORKERS;
	const pullRequestStacks = buildPullRequestStacks(input.digest);
	/* A Watch press is durable launch authority even while autonomous Fixing
	   is off. Keep the set across recordDiagnosis, which consumes the force
	   marker once GitHub has answered. */
	const forcedLaunches = new Set(
		Object.values(list.entries)
			.filter((entry) => entry.forceRequestedAt !== undefined)
			.map((entry) => entry.pr),
	);
	const launches = input.launches ?? "any";
	const pressedStack =
		typeof launches === "object" ? pullRequestStacks.byPr.get(launches.pr) : undefined;
	/* A lane Brian pressed into being launches every fold — the relaunch after
	   a no-report return or a timeout included — until it settles or he
	   presses Stop (B1.c): the fix-list marker is consumed by the first
	   diagnosis, so the lane carries the press durably. */
	const mayLaunch = (pr: number): boolean =>
		forcedLaunches.has(pr) ||
		runtime.lanes.get(pr)?.requestedBy === "brian" ||
		(launches === "any"
			? true
			: launches === "none"
				? false
				: launches.pr === pr || pressedStack?.prs.includes(pr) === true);
	const githubActivityTransitions = new Set(
		Object.values(list.entries)
			.filter((entry) => {
				const pr = byPr.get(entry.pr);
				return pr !== undefined && githubActivityChanged(entry, pr);
			})
			.map((entry) => entry.pr),
	);

	/* Reconcile both durable watches and retained stop/report lanes. Unwatch
	   removes the list entry before its lane settles, so the list alone cannot
	   discover that a retained PR subsequently merged. An OPEN answer is only
	   valid for this observation; retry while the PR remains absent. */
	const trackedPrs = new Set([
		...Object.values(list.entries).map((entry) => entry.pr),
		...runtime.lanes.keys(),
		/* A kept report is tracked the same way: it goes when the PR does. */
		...runtime.reports.keys(),
	]);
	for (const pr of trackedPrs) {
		if (byPr.has(pr)) {
			runtime.missingState.delete(pr);
			continue;
		}
		let state = runtime.missingState.get(pr);
		if (state === undefined || state === "OPEN") {
			state = await input.deps.readPullRequestState(pr);
			runtime.missingState.set(pr, state);
		}
		if (state === "MERGED" || state === "CLOSED") {
			list = removeFromFixList(list, pr);
			if (runtime.lanes.get(pr)?.current === undefined) forgetLane(runtime, pr);
			runtime.reports.delete(pr);
		}
	}

	/* Returned work is judged before any new writer starts. */
	for (const lane of runtime.lanes.values()) {
		if (lane.current === undefined) continue;
		const current = lane.current;
		const state = await input.deps.workerState(current.sessionId);
		const presence = missingWorkerVerdict(state !== "missing", current.missingSince, now);
		if (presence.kind === "missing") {
			if (current.missingSince !== presence.missingSince) {
				current.missingSince = presence.missingSince;
				saveFixRuntime(input.fixListPath, runtime);
			}
			continue;
		}
		if (presence.kind === "crashed") {
			await settleReturnedLane(runtime, lane, input.deps);
			saveFixRuntime(input.fixListPath, runtime);
			continue;
		}
		if (current.missingSince !== undefined) {
			delete current.missingSince;
			saveFixRuntime(input.fixListPath, runtime);
		}
		if (state === "returned") {
			await settleReturnedLane(runtime, lane, input.deps);
			saveFixRuntime(input.fixListPath, runtime);
			continue;
		}
		if (lane.stopRequest?.kind === "user" && lane.state === "running") {
			await requestLaneStop(input.fixListPath, runtime, lane, input.deps, lane.stopRequest);
			continue;
		}
		/* A revived stopped worker owns a reporting conversation, not branch
		   work. It still counts against the cap, but it is not timed out twice. */
		if (lane.state !== "running") continue;
		if (list.entries[String(lane.pr)] === undefined) {
			await requestLaneStop(input.fixListPath, runtime, lane, input.deps, {
				kind: "cleanup",
				reason: "the pull request left the durable fix list",
			});
			continue;
		}

		const observedActivity = await activityAt(current, input.deps);
		const lastActivity = Math.max(Date.parse(current.lastActivityAt), observedActivity);
		current.lastActivityAt = new Date(lastActivity).toISOString();
		const age = now - Date.parse(current.startedAt);
		const quiet = now - lastActivity;
		if (age > FIX_CEILING_MINUTES * 60_000) {
			await requestLaneStop(input.fixListPath, runtime, lane, input.deps, {
				kind: "timeout",
				reason: `exceeded the ${FIX_CEILING_MINUTES}m ceiling`,
			});
			continue;
		}
		if (quiet > FIX_STALL_MINUTES * 60_000) {
			await requestLaneStop(input.fixListPath, runtime, lane, input.deps, {
				kind: "timeout",
				reason: `stalled for ${Math.round(quiet / 60_000)}m`,
			});
		}
	}

	/* Watch again acknowledges a terminal/stopped pass without making the
	   button wait for dismissal. The expensive cleanup happens here, then the
	   forced diagnosis below creates the replacement. */
	for (const pr of forcedLaunches) {
		const lane = runtime.lanes.get(pr);
		if (lane === undefined || lane.state === "running") continue;
		if (lane.current !== undefined) await dismissReturnedWorker(input.deps, lane.current.sessionId);
		forgetLane(runtime, pr);
	}

	/* A completed pass is only a statement about the GitHub activity it saw.
	   New review/check activity on the same head retires that terminal lane so
	   the transition path can diagnose current source truth. Decision and
	   failure lanes remain for Brian to acknowledge explicitly. */
	for (const pr of githubActivityTransitions) {
		const lane = runtime.lanes.get(pr);
		if (lane?.state === "complete" && lane.current === undefined) {
			runtime.lanes.delete(pr);
		}
	}

	/* A persisted lane with no durable watch and no remaining reporter is stale
	   ownership. Explicit Stop rows remain visible while the PR is open. A confirmed
	   closure retires them after any current reporter has settled. */
	for (const [pr, lane] of runtime.lanes) {
		if (
			list.entries[String(pr)] === undefined &&
			lane.current === undefined &&
			(lane.stopRequest?.kind !== "user" ||
				runtime.missingState.get(pr) === "MERGED" ||
				runtime.missingState.get(pr) === "CLOSED")
		) {
			forgetLane(runtime, pr);
		}
	}

	/* The exclusive conflict fold gets a fresh diagnosis of the rewritten
	   branch before any later fold is cut. */
	for (const lane of runtime.lanes.values()) {
		if (!lane.requiresPostRewriteDiagnosis || lane.current !== undefined) continue;
		const pr = byPr.get(lane.pr);
		const entry = list.entries[String(lane.pr)];
		if (pr === undefined || entry === undefined) continue;
		const diagnosis = await input.deps.readDiagnosis(lane.pr);
		cacheDiagnosis(runtime, pr, diagnosis, nowIso);
		list = recordDiagnosis(list, entry, pr, diagnosis, nowIso);
		lane.requiresPostRewriteDiagnosis = false;
		lane.pass += 1;
		const assessment = assessPullRequest(diagnosis);
		const remainingFoldBudget = maxFolds - lane.stack.folds.length;
		let nextFolds: FixFold[] = [];
		if (assessment.actionable.length > 0) {
			if (remainingFoldBudget < 1) {
				lane.state = "refused";
				lane.reason = `the fix already used the configured maximum of ${maxFolds} folds`;
				continue;
			}
			try {
				nextFolds = withPassIds(
					cutFixFolds(diagnosis, { maxFolds: remainingFoldBudget }),
					lane.pass,
				);
			} catch (error) {
				lane.state = "refused";
				lane.reason = messageOf(error);
				continue;
			}
		}
		if (nextFolds.length === 0) {
			if (mayLaunch(lane.pr)) await performDeterministicRules(diagnosis, input.deps);
			lane.state = "complete";
			continue;
		}
		lane.stack = {
			folds: [...lane.stack.folds, ...createFixStack(nextFolds).folds],
		};
		lane.state = "queued";
	}

	/* Transition fast path plus the independent slow floor. Terminal rows stay
	   until Brian reads/acts on them; Fix again acknowledges and clears them. */
	for (const entry of Object.values(list.entries).sort((a, b) => a.pr - b.pr)) {
		const pr = byPr.get(entry.pr);
		if (pr === undefined || runtime.lanes.has(entry.pr)) continue;
		const cause = diagnosisCause(entry, pr, now, floorMs);
		if (cause === null) continue;
		if (
			cause !== "forced" &&
			!githubActivityTransitions.has(entry.pr) &&
			shouldSuppressFixAlert(runtime.alerts.get(entry.pr), pr, now)
		) {
			continue;
		}
		const cached =
			cause === "forced"
				? freshCachedDiagnosis(runtime, pr, now, freshnessMs)
				: undefined;
		const diagnosis = cached ?? (await input.deps.readDiagnosis(entry.pr));
		cacheDiagnosis(runtime, pr, diagnosis, nowIso);
		list = recordDiagnosis(list, list.entries[String(entry.pr)]!, pr, diagnosis, nowIso);
		if (diagnosis.pullRequest.state === "MERGED" || diagnosis.pullRequest.state === "CLOSED") {
			list = removeFromFixList(list, entry.pr);
			continue;
		}
		const assessment = assessPullRequest(diagnosis);
		const pullRequestStack = stackFoldFor(pr, pullRequestStacks.byPr.get(pr.pr));
		/* A dependent branch must still be rebased after its parent, even when
		   its current GitHub snapshot has no red CI or review work. */
		if (assessment.actionable.length === 0 && pullRequestStack === undefined) {
			if (mayLaunch(entry.pr)) await performDeterministicRules(diagnosis, input.deps);
			if (cause === "forced") input.deps.nothingToLaunch?.(entry.pr, "nothing to fix at this head");
			continue;
		}
		/* The richer read confirmed that the new GitHub activity is ours to act
		   on. Retire same-head settling attribution durably so a lane queued while
		   Fixing is off launches as soon as the switch is enabled. */
		if (githubActivityTransitions.has(entry.pr)) runtime.alerts.delete(entry.pr);
		let folds: FixFold[];
		try {
			folds = cutFixFolds(diagnosis, {
				maxFolds,
				...(pullRequestStack === undefined ? {} : { pullRequestStack }),
			});
		} catch (error) {
			runtime.lanes.set(entry.pr, {
				pr: entry.pr,
				title: entry.title,
				branch: workBranchOf(diagnosis.pullRequest),
				isCrossRepository: diagnosis.pullRequest.isCrossRepository,
				stack: createFixStack([]),
				state: "refused",
				reason: messageOf(error),
				pass: 1,
				requiresPostRewriteDiagnosis: false,
			});
			if (cause === "forced") input.deps.nothingToLaunch?.(entry.pr, `the fix was refused: ${messageOf(error)}`);
			continue;
		}
		if (folds.length === 0) {
			if (cause === "forced") input.deps.nothingToLaunch?.(entry.pr, "no fold to cut at this head");
			continue;
		}
		/* Diagnosed under Brian's authority — the Watch marker, or the pressed
		   PR/stack of a Fix with the switch off — the lane keeps that authority. */
		const pressed = cause === "forced" || (launches !== "any" && mayLaunch(entry.pr));
		runtime.lanes.set(entry.pr, {
			pr: entry.pr,
			title: entry.title,
			branch: workBranchOf(diagnosis.pullRequest),
			isCrossRepository: diagnosis.pullRequest.isCrossRepository,
			stack: createFixStack(folds),
			state: "queued",
			pass: 1,
			requiresPostRewriteDiagnosis: false,
			...(pressed ? { requestedBy: "brian" as const } : {}),
		});
	}

	/* Count every still-present worker session conservatively, including a
	   stopped worker revived only to report, then fill at most three slots. */
	/* Persist the queue before delegation. The session id is added immediately
	   after each successful spawn. */
	saveFixRuntime(input.fixListPath, runtime);
	let active = [...runtime.lanes.values()].filter((lane) => lane.current !== undefined).length;
	const activeStacks = new Set(
		[...runtime.lanes.values()].flatMap((lane) => {
			if (lane.current === undefined) return [];
			const stack = pullRequestStacks.byPr.get(lane.pr);
			return stack === undefined ? [] : [stack.id];
		}),
	);
	const candidates = stackOrder(
		[...runtime.lanes.values()].sort((a, b) => a.pr - b.pr),
		pullRequestStacks,
	);
	for (const lane of candidates) {
		if (lane.state !== "queued" || lane.current !== undefined || lane.requiresPostRewriteDiagnosis) {
			continue;
		}
		if (!mayLaunch(lane.pr)) continue;
		if (lane.reason?.startsWith(CAPACITY_WAIT_PREFIX) === true) lane.reason = undefined;
		if (active >= maxActive) {
			if (lane.reason === undefined) {
				lane.reason = `${CAPACITY_WAIT_PREFIX} (${active}/${maxActive} workers active)`;
			}
			continue;
		}
		const stack = pullRequestStacks.byPr.get(lane.pr);
		if (stack !== undefined) {
			const predecessor = stackAncestors(lane.pr, pullRequestStacks)
				.map((pr) => runtime.lanes.get(pr))
				.find((candidate) => candidate !== undefined && candidate.state !== "complete");
			if (predecessor !== undefined) {
				/* Stacks go in order (Brian's ruling, 2026-09-11): a child waits on
				   a failed parent as on a running one, but says so — "waiting for
				   #3394 (failed)" is a stall Brian can read, not a silent one. */
				const live = predecessor.state === "queued" || predecessor.state === "running" || predecessor.state === "reported";
				lane.reason = `waiting for PR #${predecessor.pr} earlier in this stack${live ? "" : ` (${predecessor.state})`}`;
				continue;
			}
			if (activeStacks.has(stack.id)) {
				lane.reason = "waiting for the active PR in this stack";
				continue;
			}
		}
		const pr = byPr.get(lane.pr);
		const entry = list.entries[String(lane.pr)];
		if (pr === undefined || entry === undefined) continue;
		const nextFold = lane.stack.folds.find((fold) => fold.state === "queued");
		const retryingSameFold = nextFold !== undefined && nextFold.attempt > 0;
		const continuingFreshRewrite =
			lane.pass > 1 && nextFold?.id.startsWith(`pass-${lane.pass}:`) === true;
		if (
			!retryingSameFold &&
			!continuingFreshRewrite &&
			!githubActivityTransitions.has(lane.pr) &&
			shouldSuppressFixAlert(runtime.alerts.get(lane.pr), pr, now)
		) {
			continue;
		}
		let diagnosis = freshCachedDiagnosis(runtime, pr, now, freshnessMs);
		if (diagnosis === undefined) {
			diagnosis = await input.deps.readDiagnosis(lane.pr);
			cacheDiagnosis(runtime, pr, diagnosis, nowIso);
			list = recordDiagnosis(list, entry, pr, diagnosis, nowIso);
		}
		if (await spawnNext(input.fixListPath, runtime, lane, diagnosis, input.deps)) {
			active += 1;
			if (stack !== undefined) activeStacks.add(stack.id);
		}
	}

	saveFixList(input.fixListPath, list);
	saveFixRuntime(input.fixListPath, runtime);
	return viewOf(runtimeFor(input.fixListPath), list, maxActive);
};

/** The user-facing Fix CTA. New PRs join the durable list; Fix on a listed,
 * idle PR acknowledges its previous result and runs a pass now. */
const startPass = async (
	input: ObserveInput & { pr: DigestPr },
): Promise<FixingView> => {
	const runtime = runtimeFor(input.fixListPath);
	const existing = runtime.lanes.get(input.pr.pr);
	if (existing?.current !== undefined) {
		if (existing.state === "running") {
			throw new Error(`Pull request #${input.pr.pr} already has a live fix fold.`);
		}
		/* Stopped, but its worker is still being asked to describe the
		   worktree (or never could be). Brian pressing Fix is the answer to
		   that question: let the worker go and run a fresh pass. */
		await dismissReturnedWorker(input.deps, existing.current.sessionId);
		existing.current = undefined;
	}
	let list = loadFixList(input.fixListPath);
	for (const member of stackMembers(input.pr, input.digest)) {
		list = addToFixList(list, member, input.deps.now(), input.deps.devLogin);
	}
	saveFixList(input.fixListPath, list);
	/* Brian plainly saw a terminal row when he pressed Fix again. */
	if (existing !== undefined && existing.current === undefined) {
		forgetLane(runtime, input.pr.pr);
		saveFixRuntime(input.fixListPath, runtime);
	}
	return observePass(input);
};

/** The fast Watch CTA: persist intent and return the new view. The next
 * thirty-second context observation performs diagnosis, checkout preparation
 * and delegation, preserving the press as launch authority across restarts. */
const queueStartPass = async (
	input: Pick<ObserveInput, "fixListPath" | "deps" | "digest"> & { pr: DigestPr },
): Promise<FixingView> => {
	const runtime = runtimeFor(input.fixListPath);
	const requestedAt = input.deps.now();
	const existing = runtime.lanes.get(input.pr.pr);
	if (existing?.current !== undefined && existing.state === "running") {
		throw new Error(`Pull request #${input.pr.pr} already has a live fix fold.`);
	}
	let list = loadFixList(input.fixListPath);
	for (const member of stackMembers(input.pr, input.digest)) {
		list = addToFixList(list, member, requestedAt, input.deps.devLogin);
		const entry = list.entries[String(member.pr)]!;
		list = {
			...list,
			entries: {
				...list.entries,
				[String(member.pr)]: { ...entry, forceRequestedAt: requestedAt },
			},
		};
	}
	saveFixList(input.fixListPath, list);
	return viewOf(runtime, list);
};

/** Stop fixing removes the durable watch immediately. If a fold is live it is
 * interrupted first, its successors are cancelled, and only then is that
 * same worker asked and revived to describe the worktree it left behind. */
const stopPass = async (input: {
	fixListPath: string;
	pr: number;
	deps: FixingDependencies;
}): Promise<FixingView> => {
	const runtime = runtimeFor(input.fixListPath);
	let list = removeFromFixList(loadFixList(input.fixListPath), input.pr);
	saveFixList(input.fixListPath, list);
	const lane = runtime.lanes.get(input.pr);
	if (lane === undefined) return viewOf(runtimeFor(input.fixListPath), list);
	const current = lane.current;
	if (current === undefined) {
		forgetLane(runtime, input.pr);
		saveFixRuntime(input.fixListPath, runtime);
		return viewOf(runtimeFor(input.fixListPath), list);
	}
	await requestLaneStop(input.fixListPath, runtime, lane, input.deps, {
		kind: "user",
		reason: "stopped by Brian",
	});
	saveFixRuntime(input.fixListPath, runtime);
	return viewOf(runtimeFor(input.fixListPath), list);
};

/** The fast Unwatch CTA: remove durable watch authority and record the stop
 * request. The observation loop performs interrupt/send/revive, so remote
 * session latency never holds the button open. */
const queueStopPass = async (input: {
	fixListPath: string;
	pr: number;
	deps: FixingDependencies;
}): Promise<FixingView> => {
	const runtime = runtimeFor(input.fixListPath);
	const list = removeFromFixList(loadFixList(input.fixListPath), input.pr);
	saveFixList(input.fixListPath, list);
	const lane = runtime.lanes.get(input.pr);
	if (lane === undefined) return viewOf(runtime, list);
	if (lane.current === undefined) {
		forgetLane(runtime, input.pr);
		saveFixRuntime(input.fixListPath, runtime);
		return viewOf(runtime, list);
	}
	lane.stopRequest = { kind: "user", reason: "stopped by Brian" };
	lane.reason = "stop requested; the next observation will collect the worktree report";
	saveFixRuntime(input.fixListPath, runtime);
	return viewOf(runtime, list);
};

/** The fix half of `report`. Caller identity is wire truth: only the session
 * recorded on this lane may report for its PR. Ownership survives Stop's list
 * removal so a clean stopped report cannot be misread as a crashed attempt. */
const recordPass = async (input: {
	fixListPath: string;
	report: unknown;
	caller: { kind: "user" } | { kind: "agent"; sessionId: string };
}): Promise<FixingView> => {
	if (input.caller.kind !== "agent") {
		throw new Error("Only a fix worker may report a fix pass.");
	}
	const report = decodeReport(input.report);
	const runtime = runtimeFor(input.fixListPath);
	const lane = runtime.lanes.get(report.pr);
	const current = lane?.current;
	if (lane === undefined || current === undefined || current.sessionId !== input.caller.sessionId) {
		throw new Error(`That lane does not own pull request #${report.pr}.`);
	}
	/* Reject while the caller can still repair its report, before accepting
	 * completion or publishing the observation to the durable watch. */
	const fold = foldAt(lane, current.foldId);
	const diagnosis = runtime.diagnoses.get(lane.pr)?.diagnosis;
	const ownedThreadIds = fold.threadIds.length > 0
		? fold.threadIds
		: fold.threadIndexes.flatMap((index) => {
			const id = diagnosis?.unresolvedThreads[index]?.id;
			return id === undefined ? [] : [id];
		});
	const foreignThreadIds = report.threadsAnswered.filter((id) => !ownedThreadIds.includes(id));
	if (foreignThreadIds.length > 0) {
		throw new Error(
			`Report not accepted: threadsAnswered contains IDs outside this repair's saved assignment: ${JSON.stringify(foreignThreadIds)}. ` +
			`Assigned review-thread IDs: ${JSON.stringify(ownedThreadIds)}. ` +
			"Inspect existing GitHub replies and use the exact assigned thread IDs, not comment or review IDs. Answer any remaining assigned threads without duplicating replies. Resubmit actions.prs.report with only assigned IDs whose replies you verified (or [] if none); explain any out-of-scope replies or unavailable assignment in summary. Do not end your turn until the corrected report is accepted.",
		);
	}
	/* The lane the report would leave behind, rehearsed on a copy before the
	   runtime learns of it (B1.b): a shape the file refuses is refused here,
	   by name, and memory never diverges from disk — the divergence that kept
	   PR 3394's report in memory and "invalid" to its worker nine times. */
	const next: InternalLane = { ...lane, report, reason: report.summary };
	if (report.verdict === "stopped") {
		next.state = "stopped";
		/* An unprompted stop settles its fold here — a prompted one already
		   did at request time. A running fold with no worker is one shape
		   the runtime decoder refuses. */
		if (fold.state === "running") {
			next.stack = settleFixFold(lane.stack, fold.id, "stopped", report.summary);
			next.stoppedAtFold = fold.label;
		}
	} else {
		next.state = "reported";
	}
	const problem = laneProblem(next);
	if (problem !== undefined) {
		throw new Error(`Report not accepted: it would leave PR #${report.pr}'s fix lane unreadable — ${problem}`);
	}
	runtime.lanes.set(report.pr, next);
	/* Kept past the lane (PR-06): the fold it stood in and the worker that
	   wrote it, verified-at filled in when the return is judged. */
	runtime.reports.set(report.pr, { report, fold: fold.label, sessionId: current.sessionId });
	saveFixRuntime(input.fixListPath, runtime);

	let list = loadFixList(input.fixListPath);
	const entry = list.entries[String(report.pr)];
	if (entry !== undefined) {
		list = replaceEntry(
			list,
			mergeFixObservation(entry, {
				observedAt: report.observedAt,
				source: "worker",
				headSha: report.headSha,
				ciStatus: report.ciStatus,
				...(report.pushedSha === undefined ? {} : { pushedSha: report.pushedSha }),
				threadsAnswered: [...report.threadsAnswered],
			}),
		);
		saveFixList(input.fixListPath, list);
	}
	return viewOf(runtimeFor(input.fixListPath), list);
};

/** The four entry points, each one serialized pass over its fix list. */
export const observeFixing = (input: ObserveInput): Promise<FixingView> =>
	onePassAtATime(input.fixListPath, () => observePass(input));
export const startFixing = (input: Parameters<typeof startPass>[0]): Promise<FixingView> =>
	onePassAtATime(input.fixListPath, () => startPass(input));
export const queueFixing = (input: Parameters<typeof queueStartPass>[0]): Promise<FixingView> =>
	onePassAtATime(input.fixListPath, () => queueStartPass(input));
export const stopFixing = (input: Parameters<typeof stopPass>[0]): Promise<FixingView> =>
	onePassAtATime(input.fixListPath, () => stopPass(input));
export const queueStopFixing = (input: Parameters<typeof queueStopPass>[0]): Promise<FixingView> =>
	onePassAtATime(input.fixListPath, () => queueStopPass(input));
export const recordFixReport = (input: Parameters<typeof recordPass>[0]): Promise<FixingView> =>
	onePassAtATime(input.fixListPath, () => recordPass(input));

/** Finished PRs have no reporting continuation or future launch authority. */
export const retireFixing = (input: { fixListPath: string; pr: number }): Promise<FixingView> =>
	onePassAtATime(input.fixListPath, async () => {
		const runtime = runtimeFor(input.fixListPath);
		const list = removeFromFixList(loadFixList(input.fixListPath), input.pr);
		forgetLane(runtime, input.pr);
		runtime.reports.delete(input.pr);
		saveFixList(input.fixListPath, list);
		saveFixRuntime(input.fixListPath, runtime);
		return viewOf(runtime, list);
	});

/** Brian's dismissal of a kept report (PR-06): the one way it leaves the
 *  desk short of the PR merging. The lane, if any, is untouched. */
export const dismissFixReport = (input: { fixListPath: string; pr: number }): Promise<FixingView> =>
	onePassAtATime(input.fixListPath, async () => {
		const runtime = runtimeFor(input.fixListPath);
		if (runtime.reports.delete(input.pr)) saveFixRuntime(input.fixListPath, runtime);
		return viewOf(runtime, loadFixList(input.fixListPath));
	});
