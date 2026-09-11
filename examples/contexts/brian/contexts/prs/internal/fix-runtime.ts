import { FIX_FOLD_KINDS, FIX_FOLD_STATES, type FixFoldKind, type FixFoldState } from "./fix-folds";
import { boundedProse, isRecord, loadDurableFileSync, saveDurableFileSync } from "../lib/durable-file";
import type { FixFold, FixStack } from "./fix-folds";
import type { FixAlertBookkeeping, FixList } from "./fix-list";
import type { PullRequest } from "../lib/github";
import type { PullRequestDiagnosis } from "./pull-request-diagnosis";
import { decodePrWorkAction, type PrWorkAction } from "./pr-work-rules";

const SHA = /^[0-9a-f]{40}$/i;
const REPORT_CI = new Set(["passing", "running", "failing", "unknown"]);

/** Every verdict a fix worker may report. The list is the single declaration:
 *  the type is derived from it and `isFixVerdict` tests against it, so a new
 *  verdict cannot be known to one reader and unknown to another. */
export const FIX_VERDICTS = [
	"fixed",
	"already-fixed",
	"skipped",
	"needs-brian",
	"blocked",
	"stopped",
] as const;

type FixVerdict = (typeof FIX_VERDICTS)[number];

export const isFixVerdict = (value: unknown): value is FixVerdict =>
	(FIX_VERDICTS as readonly unknown[]).includes(value);

export type FixReport = {
	pr: number;
	verdict: FixVerdict;
	summary: string;
	questions?: string[];
	observedAt: string;
	headSha: string;
	ciStatus: string;
	pushedSha?: string;
	threadsAnswered: string[];
	followUps: string[];
};

type FixVerification = {
	checkedAt: string;
	headSha: string;
	ciStatus?: string;
	threadsAnswered?: string[];
	agreed: boolean;
	reason?: string;
};

type PublicFold = Pick<
	FixFold,
	"id" | "kind" | "label" | "reviewer" | "threadIndexes" | "state" | "attempt" | "summary"
>;

/** One PR's fixing state as the board draws it. `live` is true only while a
 * fold is actually working; queued, returned, stopped and decision states sit
 * in Yours or Your call instead of masquerading as Fixing. */
/** Every state a fix lane can wear; the decoder trusts only these. */
const FIX_LANE_STATES = [
	"queued",
	"running",
	"reported",
	"complete",
	"failed",
	"needs-brian",
	"disagreement",
	"refused",
	"stopping",
	"stopped",
	"stop-unanswered",
] as const;
type FixLaneState = (typeof FIX_LANE_STATES)[number];

export type FixLane = {
	pr: number;
	title: string;
	branch: string;
	listed: boolean;
	live: boolean;
	region: "fixing" | "yours" | "your-call";
	state: FixLaneState;
	reason?: string;
	checkout?: string;
	sessionId?: string;
	/** Present only while a running fold owns a worker. */
	startedAt?: string;
	attempt?: number;
	stoppedAtFold?: string;
	folds: PublicFold[];
	/** When the folds were last cut from a diagnosis — the fix list's
	 *  `lastDiagnosedAt` — so the board can weigh a fold's facts against the
	 *  row's fresher reads (B2.b). Absent for a lane not yet diagnosed. */
	diagnosedAt?: string;
	report?: FixReport;
	verification?: FixVerification;
};

/** The last report a fix worker made on a PR, kept past the lane that made
 *  it (PR-06): a lane is forgotten when Brian stops an idle watch, retired
 *  when new activity lands on a completed head, and its `report` is cleared
 *  when the next fold spawns — each of those took the desk's only account of
 *  what the worker did with it. The report is a fact about the PR, so it
 *  lives beside the lanes, keyed by PR, until the PR merges or closes or
 *  Brian dismisses it. */
export type FixLastReport = {
	report: FixReport;
	/** The fold the worker stood in when it reported — its label. */
	fold: string;
	/** The worker that reported: the desk's way back to its transcript. */
	sessionId: string;
	/** The head Tend verified the report at — absent until verification. */
	verifiedSha?: string;
};

export type FixingView = {
	lanes: FixLane[];
	listed: number[];
	/** Live scheduler pressure. Optional only for older persisted/test draws. */
	capacity?: { active: number; limit: number };
	/** PR → its last fix report (PR-06). Optional only for older draws. */
	reports?: Record<string, FixLastReport>;
};

export type ActiveWorker = {
	sessionId: string;
	slot: string;
	foldId: string;
	startedAt: string;
	lastActivityAt: string;
	missingSince?: string;
};

export type StopRequest = {
	kind: "user" | "timeout" | "cleanup";
	reason: string;
};

export type InternalLane = {
	pr: number;
	title: string;
	branch: string;
	isCrossRepository: boolean;
	stack: FixStack;
	state: FixLane["state"];
	reason?: string;
	checkout?: string;
	current?: ActiveWorker;
	report?: FixReport;
	verification?: FixVerification;
	stoppedAtFold?: string;
	pass: number;
	requiresPostRewriteDiagnosis: boolean;
	stopRequest?: StopRequest;
};

type CachedDiagnosis = {
	fingerprint: string;
	observedAt: string;
	diagnosis: PullRequestDiagnosis;
};

export type FixRuntime = {
	lanes: Map<number, InternalLane>;
	alerts: Map<number, FixAlertBookkeeping>;
	/** PR → its last report, outliving the lane (PR-06). */
	reports: Map<number, FixLastReport>;
	diagnoses: Map<number, CachedDiagnosis>;
	/** A disappeared-but-open PR is read once until it reappears. */
	missingState: Map<number, PullRequest["state"]>;
};

export const timestamp = (value: string, noun: string): string => {
	if (Number.isNaN(Date.parse(value))) {
		throw new Error(
			`The ${noun} timestamp is invalid: got ${JSON.stringify(value)}, expected an ISO 8601 time such as 2026-08-27T18:04:00Z.`,
		);
	}
	return value;
};

const stringList = (value: unknown, noun: string): string[] => {
	if (value === undefined) return [];
	if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
		throw new Error(`The ${noun} must be a list of strings.`);
	}
	return value.map((item) => boundedProse(item, noun, 500));
};

const shown = (value: unknown): string =>
	value === undefined ? "nothing" : JSON.stringify(value);

/** Every way a fix report can be wrong, named at once: the reporter is a
 *  worker at the end of its pass, and a bare "invalid" sent it guessing. */
const fixReportProblems = (report: Record<string, unknown>): string[] => {
	const problems: string[] = [];
	if (typeof report.pr !== "number" || !Number.isSafeInteger(report.pr) || report.pr < 1) {
		problems.push(`pr must be the pull request number (got ${shown(report.pr)})`);
	}
	if (!isFixVerdict(report.verdict)) {
		problems.push(
			`verdict must be one of ${FIX_VERDICTS.join(", ")} (got ${shown(report.verdict)})`,
		);
	}
	if (typeof report.headSha !== "string" || !SHA.test(report.headSha)) {
		problems.push(
			`headSha must be the full 40-hex SHA of the branch head you observed (got ${shown(report.headSha)})`,
		);
	}
	if (typeof report.ciStatus !== "string" || !REPORT_CI.has(report.ciStatus.toLowerCase())) {
		problems.push(
			`ciStatus must be one of ${[...REPORT_CI].join(", ")} (got ${shown(report.ciStatus)})`,
		);
	}
	if (
		report.pushedSha !== undefined &&
		(typeof report.pushedSha !== "string" || !SHA.test(report.pushedSha))
	) {
		problems.push(
			`pushedSha, when present, must be the full 40-hex SHA you pushed (got ${shown(report.pushedSha)})`,
		);
	}
	if (report.verdict === "fixed" && report.pushedSha === undefined) {
		problems.push("a fixed report must name pushedSha for direct verification");
	}
	if (report.questions !== undefined && (!Array.isArray(report.questions) || report.questions.length === 0 || report.questions.length > 10 || report.questions.some((question) => typeof question !== "string" || question.trim() === "" || question.length > 500))) {
		problems.push("questions must contain 1–10 nonempty questions of at most 500 characters each");
	}
	return problems;
};

export const decodeReport = (value: unknown): FixReport => {
	if (!isRecord(value)) {
		throw new Error(`The fix report must be an object (got ${shown(value)}).`);
	}
	const report = value;
	const problems = fixReportProblems(report);
	if (problems.length > 0) {
		throw new Error(`The fix report is invalid: ${problems.join("; ")}.`);
	}
	/* Narrowing only — every failure above already named itself. */
	if (
		typeof report.pr !== "number" ||
		!isFixVerdict(report.verdict) ||
		typeof report.headSha !== "string" ||
		typeof report.ciStatus !== "string" ||
		!(report.pushedSha === undefined || typeof report.pushedSha === "string")
	) {
		throw new Error("The fix report is invalid.");
	}
	return {
		pr: report.pr,
		verdict: report.verdict as FixVerdict,
		summary: boundedProse(report.summary, "fix report summary", 2_000),
		observedAt: timestamp(
			boundedProse(report.observedAt, "worker observation", 100),
			"worker observation",
		),
		headSha: report.headSha.toLowerCase(),
		ciStatus: report.ciStatus.toLowerCase(),
		...(report.pushedSha === undefined ? {} : { pushedSha: report.pushedSha.toLowerCase() }),
		...(report.questions === undefined ? {} : { questions: stringList(report.questions, "questions") }),
		threadsAnswered: stringList(report.threadsAnswered, "threads answered"),
		followUps: stringList(report.followUps, "follow ups"),
	};
};

type PersistedFixRuntime = {
	version: 1;
	lanes: Record<string, InternalLane>;
	alerts?: Record<string, FixAlertBookkeeping>;
	/** Absent in files written before PR-06: no report is remembered. */
	reports?: Record<string, FixLastReport>;
};

const FIX_RUNTIME_STATES = new Set<FixLaneState>(FIX_LANE_STATES);
const FOLD_STATES = new Set<FixFoldState>(FIX_FOLD_STATES);
const FOLD_KINDS = new Set<FixFoldKind>(FIX_FOLD_KINDS);


const onlyKeys = (value: Record<string, unknown>, allowed: readonly string[]): boolean =>
	Object.keys(value).every((key) => allowed.includes(key));

const invalidRuntime = (): never => {
	throw new Error("The fix runtime is invalid.");
};

const decodeFold = (value: unknown): FixFold => {
	if (
		!isRecord(value) ||
		!onlyKeys(value, [
			"id",
			"kind",
			"label",
			"reasons",
			"reviewer",
			"threadIndexes",
			"threadIds",
			"afterFix",
			"state",
			"attempt",
			"summary",
			"pullRequestStack",
		]) ||
		typeof value.id !== "string" ||
		value.id.length === 0 ||
		typeof value.kind !== "string" ||
		!FOLD_KINDS.has(value.kind as FixFold["kind"]) ||
		typeof value.label !== "string" ||
		value.label.length === 0 ||
		!Array.isArray(value.reasons) ||
		!value.reasons.every((reason) => typeof reason === "string") ||
		!(value.reviewer === undefined || typeof value.reviewer === "string") ||
		!Array.isArray(value.threadIndexes) ||
		!value.threadIndexes.every(
			(index) => typeof index === "number" && Number.isSafeInteger(index) && index >= 0,
		) ||
		!(
			value.threadIds === undefined ||
			(Array.isArray(value.threadIds) &&
				value.threadIds.every(
					(id) => typeof id === "string" && id.length > 0 && id.length <= 200,
				))
		) ||
		typeof value.state !== "string" ||
		!FOLD_STATES.has(value.state as FixFold["state"]) ||
		typeof value.attempt !== "number" ||
		!Number.isSafeInteger(value.attempt) ||
		value.attempt < 0 ||
		!(value.summary === undefined || typeof value.summary === "string")
	) {
		return invalidRuntime();
	}
	const pullRequestStack = value.pullRequestStack;
	let afterFix: PrWorkAction[] | undefined;
	if (value.afterFix !== undefined) {
		if (!Array.isArray(value.afterFix)) return invalidRuntime();
		afterFix = value.afterFix.map(decodePrWorkAction).filter((action): action is PrWorkAction => action !== undefined);
		if (afterFix.length !== value.afterFix.length) return invalidRuntime();
	}
	if (
		pullRequestStack !== undefined &&
		(!isRecord(pullRequestStack) ||
			!onlyKeys(pullRequestStack, ["parentPr", "parentBranch", "position", "level", "size"]) ||
			typeof pullRequestStack.parentPr !== "number" ||
			!Number.isSafeInteger(pullRequestStack.parentPr) ||
			pullRequestStack.parentPr < 1 ||
			typeof pullRequestStack.parentBranch !== "string" ||
			pullRequestStack.parentBranch.length === 0 ||
			typeof pullRequestStack.position !== "number" ||
			!Number.isSafeInteger(pullRequestStack.position) ||
			pullRequestStack.position < 2 ||
			typeof pullRequestStack.level !== "number" ||
			!Number.isSafeInteger(pullRequestStack.level) ||
			pullRequestStack.level < 1 ||
			typeof pullRequestStack.size !== "number" ||
			!Number.isSafeInteger(pullRequestStack.size) ||
			pullRequestStack.size < pullRequestStack.position)
	) {
		return invalidRuntime();
	}
	if ((value.kind === "rebase") !== (pullRequestStack !== undefined)) return invalidRuntime();
	return {
		id: value.id,
		kind: value.kind as FixFold["kind"],
		label: value.label,
		reasons: [...value.reasons] as string[],
		...(value.reviewer === undefined ? {} : { reviewer: value.reviewer }),
		threadIndexes: [...value.threadIndexes] as number[],
		/* Older persisted folds predate durable IDs. Keeping them readable lets
		 * queued work acquire IDs at launch and gives live legacy work a clear
		 * recovery message instead of corrupting the whole runtime. */
		threadIds: value.threadIds === undefined ? [] : [...value.threadIds] as string[],
		...(afterFix === undefined ? {} : { afterFix }),
		state: value.state as FixFold["state"],
		attempt: value.attempt,
		...(value.summary === undefined ? {} : { summary: value.summary }),
		...(pullRequestStack === undefined
			? {}
			: {
					pullRequestStack: {
						parentPr: pullRequestStack.parentPr as number,
						parentBranch: pullRequestStack.parentBranch as string,
						position: pullRequestStack.position as number,
						level: pullRequestStack.level as number,
						size: pullRequestStack.size as number,
					},
				}),
	};
};

const decodeStack = (value: unknown): FixStack => {
	if (!isRecord(value) || !onlyKeys(value, ["folds"]) || !Array.isArray(value.folds)) {
		return invalidRuntime();
	}
	const folds = value.folds.map(decodeFold);
	if (
		new Set(folds.map((fold) => fold.id)).size !== folds.length ||
		folds.filter((fold) => fold.state === "running").length > 1
	) {
		return invalidRuntime();
	}
	return { folds };
};

const decodeActiveWorker = (value: unknown): ActiveWorker => {
	if (
		!isRecord(value) ||
		!onlyKeys(value, ["sessionId", "slot", "foldId", "startedAt", "lastActivityAt", "missingSince"]) ||
		typeof value.sessionId !== "string" ||
		value.sessionId.length === 0 ||
		typeof value.slot !== "string" ||
		value.slot.length === 0 ||
		typeof value.foldId !== "string" ||
		value.foldId.length === 0 ||
		typeof value.startedAt !== "string" ||
		Number.isNaN(Date.parse(value.startedAt)) ||
		typeof value.lastActivityAt !== "string" ||
		Number.isNaN(Date.parse(value.lastActivityAt)) ||
		!(
			value.missingSince === undefined ||
			(typeof value.missingSince === "string" && !Number.isNaN(Date.parse(value.missingSince)))
		)
	) {
		return invalidRuntime();
	}
	return {
		sessionId: value.sessionId,
		slot: value.slot,
		foldId: value.foldId,
		startedAt: value.startedAt,
		lastActivityAt: value.lastActivityAt,
		...(value.missingSince === undefined ? {} : { missingSince: value.missingSince }),
	};
};

const decodeVerification = (value: unknown): FixVerification => {
	if (
		!isRecord(value) ||
		!onlyKeys(value, ["checkedAt", "headSha", "ciStatus", "threadsAnswered", "agreed", "reason"]) ||
		typeof value.checkedAt !== "string" ||
		Number.isNaN(Date.parse(value.checkedAt)) ||
		typeof value.headSha !== "string" ||
		!SHA.test(value.headSha) ||
		!(value.ciStatus === undefined || typeof value.ciStatus === "string") ||
		!(value.threadsAnswered === undefined || Array.isArray(value.threadsAnswered)) ||
		(Array.isArray(value.threadsAnswered) &&
			!value.threadsAnswered.every((thread) => typeof thread === "string")) ||
		typeof value.agreed !== "boolean" ||
		!(value.reason === undefined || typeof value.reason === "string")
	) {
		return invalidRuntime();
	}
	return {
		checkedAt: value.checkedAt,
		headSha: value.headSha.toLowerCase(),
		...(value.ciStatus === undefined ? {} : { ciStatus: value.ciStatus }),
		...(value.threadsAnswered === undefined
			? {}
			: { threadsAnswered: [...value.threadsAnswered] as string[] }),
		agreed: value.agreed,
		...(value.reason === undefined ? {} : { reason: value.reason }),
	};
};

const decodeStopRequest = (value: unknown): StopRequest => {
	if (
		!isRecord(value) ||
		!onlyKeys(value, ["kind", "reason"]) ||
		(value.kind !== "user" && value.kind !== "timeout" && value.kind !== "cleanup") ||
		typeof value.reason !== "string" ||
		value.reason.length === 0
	) {
		return invalidRuntime();
	}
	return { kind: value.kind, reason: value.reason };
};

const decodePersistedReport = (value: unknown): FixReport => {
	if (
		!isRecord(value) ||
		!onlyKeys(value, [
			"pr",
			"verdict",
			"summary",
			"observedAt",
			"headSha",
			"ciStatus",
			"pushedSha",
			"threadsAnswered",
			"followUps",
			"questions",
		])
	) {
		return invalidRuntime();
	}
	return decodeReport(value);
};

const decodeAlertRecord = (value: unknown): { at: string; headSha: string } => {
	if (
		!isRecord(value) ||
		!onlyKeys(value, ["at", "headSha"]) ||
		typeof value.at !== "string" ||
		Number.isNaN(Date.parse(value.at)) ||
		typeof value.headSha !== "string" ||
		!SHA.test(value.headSha)
	) {
		return invalidRuntime();
	}
	return { at: value.at, headSha: value.headSha.toLowerCase() };
};

const decodeAlertBookkeeping = (value: unknown): FixAlertBookkeeping => {
	if (
		!isRecord(value) ||
		!onlyKeys(value, ["lastAlert", "producedHead"]) ||
		(value.lastAlert === undefined && value.producedHead === undefined)
	) {
		return invalidRuntime();
	}
	return {
		...(value.lastAlert === undefined
			? {}
			: { lastAlert: decodeAlertRecord(value.lastAlert) }),
		...(value.producedHead === undefined
			? {}
			: { producedHead: decodeAlertRecord(value.producedHead) }),
	};
};

const decodeLastReport = (value: unknown): FixLastReport => {
	if (
		!isRecord(value) ||
		!onlyKeys(value, ["report", "fold", "sessionId", "verifiedSha"]) ||
		typeof value.fold !== "string" ||
		value.fold.length === 0 ||
		typeof value.sessionId !== "string" ||
		value.sessionId.length === 0 ||
		!(value.verifiedSha === undefined || (typeof value.verifiedSha === "string" && SHA.test(value.verifiedSha)))
	) {
		return invalidRuntime();
	}
	return {
		report: decodePersistedReport(value.report),
		fold: value.fold,
		sessionId: value.sessionId,
		...(value.verifiedSha === undefined ? {} : { verifiedSha: value.verifiedSha.toLowerCase() }),
	};
};

const decodeLane = (value: unknown): InternalLane => {
	if (
		!isRecord(value) ||
		!onlyKeys(value, [
			"pr",
			"title",
			"branch",
			"isCrossRepository",
			"stack",
			"state",
			"reason",
			"checkout",
			"current",
			"report",
			"verification",
			"stoppedAtFold",
			"pass",
			"requiresPostRewriteDiagnosis",
			/* Legacy v1 name: conflict used to be the only branch rewrite. */
			"requiresPostConflictDiagnosis",
			"stopRequest",
		]) ||
		typeof value.pr !== "number" ||
		!Number.isSafeInteger(value.pr) ||
		value.pr < 1 ||
		typeof value.title !== "string" ||
		typeof value.branch !== "string" ||
		typeof value.isCrossRepository !== "boolean" ||
		typeof value.state !== "string" ||
		!FIX_RUNTIME_STATES.has(value.state as FixLane["state"]) ||
		!(value.reason === undefined || typeof value.reason === "string") ||
		!(value.checkout === undefined || typeof value.checkout === "string") ||
		!(value.stoppedAtFold === undefined || typeof value.stoppedAtFold === "string") ||
		typeof value.pass !== "number" ||
		!Number.isSafeInteger(value.pass) ||
		value.pass < 1 ||
		!(
			typeof value.requiresPostRewriteDiagnosis === "boolean" ||
			(value.requiresPostRewriteDiagnosis === undefined &&
				typeof value.requiresPostConflictDiagnosis === "boolean")
		)
	) {
		return invalidRuntime();
	}
	const stack = decodeStack(value.stack);
	const current = value.current === undefined ? undefined : decodeActiveWorker(value.current);
	if (current !== undefined) {
		const owned = stack.folds.find((fold) => fold.id === current.foldId);
		if (owned === undefined || (owned.state !== "running" && owned.state !== "stopped")) {
			return invalidRuntime();
		}
		if (value.checkout === undefined) return invalidRuntime();
	} else if (stack.folds.some((fold) => fold.state === "running")) {
		return invalidRuntime();
	}
	if (value.state === "running" && current === undefined) return invalidRuntime();
	return {
		pr: value.pr,
		title: value.title,
		branch: value.branch,
		isCrossRepository: value.isCrossRepository,
		stack,
		state: value.state as FixLane["state"],
		...(value.reason === undefined ? {} : { reason: value.reason }),
		...(value.checkout === undefined ? {} : { checkout: value.checkout }),
		...(current === undefined ? {} : { current }),
		...(value.report === undefined ? {} : { report: decodePersistedReport(value.report) }),
		...(value.verification === undefined
			? {}
			: { verification: decodeVerification(value.verification) }),
		...(value.stoppedAtFold === undefined ? {} : { stoppedAtFold: value.stoppedAtFold }),
		pass: value.pass,
		requiresPostRewriteDiagnosis:
			typeof value.requiresPostRewriteDiagnosis === "boolean"
				? value.requiresPostRewriteDiagnosis
				: (value.requiresPostConflictDiagnosis as boolean),
		...(value.stopRequest === undefined
			? {}
			: { stopRequest: decodeStopRequest(value.stopRequest) }),
	};
};

const decodeFixRuntime = (value: unknown): PersistedFixRuntime => {
	if (
		!isRecord(value) ||
		!onlyKeys(value, ["version", "lanes", "alerts", "reports"]) ||
		value.version !== 1 ||
		!isRecord(value.lanes) ||
		!(value.alerts === undefined || isRecord(value.alerts)) ||
		!(value.reports === undefined || isRecord(value.reports))
	) {
		return invalidRuntime();
	}
	const lanes: Record<string, InternalLane> = {};
	for (const [key, raw] of Object.entries(value.lanes)) {
		const lane = decodeLane(raw);
		if (key !== String(lane.pr)) return invalidRuntime();
		lanes[key] = lane;
	}
	const alerts: Record<string, FixAlertBookkeeping> = {};
	for (const [key, raw] of Object.entries(value.alerts ?? {})) {
		if (!/^\d+$/.test(key)) return invalidRuntime();
		alerts[key] = decodeAlertBookkeeping(raw);
	}
	/* A report's key is the PR it names — one file, one truth (PR-06). */
	const reports: Record<string, FixLastReport> = {};
	for (const [key, raw] of Object.entries(value.reports ?? {})) {
		const kept = decodeLastReport(raw);
		if (key !== String(kept.report.pr)) return invalidRuntime();
		reports[key] = kept;
	}
	return {
		version: 1,
		lanes,
		...(Object.keys(alerts).length === 0 ? {} : { alerts }),
		...(Object.keys(reports).length === 0 ? {} : { reports }),
	};
};

const runtimePath = (fixListPath: string): string => `${fixListPath}.runtime.json`;

export const loadFixRuntime = (
	fixListPath: string,
): Pick<FixRuntime, "lanes" | "alerts" | "reports"> => {
	const loaded = loadDurableFileSync(runtimePath(fixListPath), {
		decode: decodeFixRuntime,
		missing: (): PersistedFixRuntime => ({ version: 1, lanes: {} }),
	});
	if (!loaded.ok) {
		if (loaded.phase === "read") throw loaded.cause;
		if (loaded.cause instanceof Error && loaded.cause.message === "The fix runtime is invalid.") {
			throw loaded.cause;
		}
		return invalidRuntime();
	}
	return {
		lanes: new Map(
			Object.values(loaded.value.lanes).map((lane) => [lane.pr, lane] as const),
		),
		alerts: new Map(
			Object.entries(loaded.value.alerts ?? {}).map(([pr, alert]) => [Number(pr), alert]),
		),
		/* Absent → none: a file from before PR-06 remembers no report. */
		reports: new Map(
			Object.entries(loaded.value.reports ?? {}).map(([pr, kept]) => [Number(pr), kept]),
		),
	};
};

export const saveFixRuntime = (fixListPath: string, runtime: FixRuntime): void => {
	const lanes = Object.fromEntries(
		[...runtime.lanes.entries()].map(([pr, lane]) => [String(pr), lane]),
	);
	const alerts = Object.fromEntries(
		[...runtime.alerts.entries()].map(([pr, alert]) => [String(pr), alert]),
	);
	const reports = Object.fromEntries(
		[...runtime.reports.entries()].map(([pr, kept]) => [String(pr), kept]),
	);
	const decoded = decodeFixRuntime({ version: 1, lanes, alerts, reports });
	saveDurableFileSync(runtimePath(fixListPath), decoded);
};

const LEGACY_THREAD_OWNERSHIP_REASON = "reported thread IDs were not owned by this fold:";
const displayReason = (reason: string): string =>
	reason.startsWith(LEGACY_THREAD_OWNERSHIP_REASON)
		? "Tend could not verify this repair's saved review-thread assignment. The worker's replies may be valid; inspect GitHub, then choose Watch again."
		: reason;

const publicFold = (fold: FixFold): PublicFold => ({
	id: fold.id,
	kind: fold.kind,
	label: fold.label,
	...(fold.reviewer === undefined ? {} : { reviewer: fold.reviewer }),
	threadIndexes: [...fold.threadIndexes],
	state: fold.state,
	attempt: fold.attempt,
	...(fold.summary === undefined ? {} : { summary: displayReason(fold.summary) }),
});

const regionFor = (lane: InternalLane): FixLane["region"] => {
	if (lane.state === "running") return "fixing";
	if (
		lane.state === "needs-brian" ||
		lane.state === "disagreement" ||
		lane.state === "stopping" ||
		lane.state === "stop-unanswered"
	) {
		return "your-call";
	}
	return "yours";
};

/** The drawable view of a fix runtime. Pure: the caller owns the runtime, so
 *  this module never reaches for live state it does not hold. */
export const viewOf = (runtime: FixRuntime, list: FixList): FixingView => {
	const listed = Object.values(list.entries)
		.map((entry) => entry.pr)
		.sort((left, right) => left - right);
	const listedSet = new Set(listed);
	const lanes = [...runtime.lanes.values()]
		.sort((left, right) => left.pr - right.pr)
		.map((lane): FixLane => ({
			pr: lane.pr,
			title: lane.title,
			branch: lane.branch,
			listed: listedSet.has(lane.pr),
			/* A report-responder revived after Stop is alive but owns no branch
			   work. "Fixing" remains the actual fold, not the conversation. */
			live: lane.state === "running",
			region: regionFor(lane),
			state: lane.state,
			...(lane.reason === undefined ? {} : { reason: displayReason(lane.reason) }),
			...(lane.checkout === undefined ? {} : { checkout: lane.checkout }),
			...(lane.current === undefined
				? {}
				: {
						sessionId: lane.current.sessionId,
						startedAt: lane.current.startedAt,
						attempt:
							lane.stack.folds.find((fold) => fold.id === lane.current!.foldId)?.attempt ?? 1,
					}),
			...(lane.stoppedAtFold === undefined ? {} : { stoppedAtFold: lane.stoppedAtFold }),
			folds: lane.stack.folds.map(publicFold),
			...(list.entries[String(lane.pr)]?.lastDiagnosedAt === undefined
				? {}
				: { diagnosedAt: list.entries[String(lane.pr)]!.lastDiagnosedAt }),
			...(lane.report === undefined ? {} : { report: structuredClone(lane.report) }),
			...(lane.verification === undefined
				? {}
				: { verification: structuredClone(lane.verification) }),
		}));
	const reports = Object.fromEntries(
		[...runtime.reports.entries()]
			.sort(([left], [right]) => left - right)
			.map(([pr, kept]) => [String(pr), structuredClone(kept)]),
	);
	return { lanes, listed, reports };
};
