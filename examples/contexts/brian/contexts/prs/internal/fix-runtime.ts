import { FIX_FOLD_KINDS, FIX_FOLD_STATES, type FixFoldKind, type FixFoldState } from "./fix-folds";
import { isRecord, loadDurableFileSync, saveDurableFileSync } from "../lib/durable-file";
import type { FixFold, FixStack } from "./fix-folds";
import type { FixAlertBookkeeping, FixList } from "./fix-list";
import type { PullRequest } from "../lib/github";
import type { PullRequestDiagnosis } from "./pull-request-diagnosis";
import { decodePrWorkAction, type PrWorkAction } from "./pr-work-rules";

const SHA = /^[0-9a-f]{40}$/i;

/** The fix report's contract, declared once (B1.a). The action schema in
 *  `team.context.ts` wears the enum and these rule texts as its descriptions,
 *  the fold brief (`fixGoal`) quotes them with an example, and the decoder
 *  below enforces them — so the rule a worker reads is the rule that refuses
 *  it. Before this the schema said `ciStatus: string` and the runtime said
 *  "must be one of …": 34 accepted against ~62 refused reports on the devbox
 *  (2026-09-09..11), every fix session needing 2–4 tries, and the ones that
 *  ran out of turns returned with no report at all. */
export const FIX_REPORT_CI_STATUSES = ["passing", "running", "failing", "unknown"] as const;
export const FIX_REPORT_SUMMARY_MAX = 2_000;
export const FIX_REPORT_ITEM_MAX = 500;
export const FIX_REPORT_QUESTIONS_MAX = 10;
const OBSERVED_AT_EXAMPLE = "2026-08-27T18:04:00Z";

export const FIX_REPORT_RULES = {
	observedAt: `When you observed the head and CI, as an ISO 8601 date-time such as ${OBSERVED_AT_EXAMPLE}. Required for fix verdicts.`,
	headSha: "The full 40-hex SHA of the branch head you observed (git rev-parse HEAD after your push). Required for fix verdicts; for a review verdict, the head you actually reviewed — the draft pins to it.",
	ciStatus: `CI at that head: exactly one of ${FIX_REPORT_CI_STATUSES.join(", ")} — GitHub's own words (pending, success, in_progress, …) are refused. Required for fix verdicts.`,
	pushedSha: "The full 40-hex SHA you pushed. Required when the verdict is fixed; omit it otherwise.",
	summary: `What you did and how you verified it. A fix verdict's summary is 1–${FIX_REPORT_SUMMARY_MAX} characters — longer is refused, move detail into followUps; a review verdict's is 1–4000.`,
	questions: `For needs-brian fix reports, list each concrete question separately (1–${FIX_REPORT_QUESTIONS_MAX} questions, at most ${FIX_REPORT_ITEM_MAX} characters each). Keep progress and verification details in summary.`,
	threadsAnswered: `Exactly the assigned review-thread IDs (PRRT_…) you replied to, at most ${FIX_REPORT_ITEM_MAX} characters each; [] when none. Fix verdicts only.`,
	followUps: `Work left for later, one item each, at most ${FIX_REPORT_ITEM_MAX} characters. Fix verdicts only.`,
} as const;

/** The brief's statement of the contract: the rules, then one payload that
 *  the decoder accepts as written. */
export const fixReportContract = (pr: number): string[] => [
	"Report contract for actions.prs.report — every field is checked and a refused report names the field:",
	...Object.entries(FIX_REPORT_RULES).map(([field, rule]) => `- ${field}: ${rule}`),
	`Example of an accepted fixed report: ${JSON.stringify({
		pr,
		verdict: "fixed",
		summary: "Fixed the failing unit suite (null guard in the parser); bun test packages/parser 48/48 green locally; pushed.",
		observedAt: OBSERVED_AT_EXAMPLE,
		headSha: "065990ade9a784b9d6ad769824968379f50a5078",
		pushedSha: "065990ade9a784b9d6ad769824968379f50a5078",
		ciStatus: "running",
		threadsAnswered: [],
		followUps: [],
	})}`,
];

const REPORT_CI = new Set<string>(FIX_REPORT_CI_STATUSES);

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
	/** Brian's press (Watch/Fix) stands on the lane it created (B1.c/B3): it is
	 *  launch authority for every fold of this lane — the relaunch after a
	 *  no-report return or a timeout included — while autonomous Fixing is
	 *  off, until the lane settles or he presses Stop. The fix-list marker
	 *  (`forceRequestedAt`) only buys the diagnosis; this buys the launches. */
	requestedBy?: "brian";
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
			`The ${noun} timestamp is invalid: got ${JSON.stringify(value)}, expected an ISO 8601 time such as ${OBSERVED_AT_EXAMPLE}.`,
		);
	}
	return value;
};

/** The received value, short enough to sit inside an error message. */
const shown = (value: unknown): string => {
	if (value === undefined) return "nothing";
	const text = JSON.stringify(value) ?? String(value);
	return text.length > 120 ? `${text.slice(0, 117)}…` : text;
};

const isStringList = (value: unknown): value is string[] =>
	Array.isArray(value) && value.every((item) => typeof item === "string");

/** A list field's refusal, or nothing: nonempty text items within the bound. */
const listProblem = (value: unknown, field: string, maximum: number): string | undefined => {
	if (!isStringList(value)) return `${field} must be a list of strings (got ${shown(value)})`;
	const bad = value.findIndex((item) => item.trim().length === 0 || item.length > maximum);
	return bad === -1
		? undefined
		: `${field}[${bad}] must be 1–${maximum} characters (got ${value[bad]!.length})`;
};

/** Every way a fix report can be wrong, named at once with the field and
 *  what arrived: the reporter is a worker at the end of its pass, and a bare
 *  "invalid" — or a refusal per field per retry — sent it guessing (B1.a). */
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
	if (typeof report.summary !== "string" || report.summary.trim().length === 0) {
		problems.push(`summary must be 1–${FIX_REPORT_SUMMARY_MAX} characters of text (got ${shown(report.summary)})`);
	} else if (report.summary.trim().length > FIX_REPORT_SUMMARY_MAX) {
		problems.push(
			`summary must be at most ${FIX_REPORT_SUMMARY_MAX} characters (got ${report.summary.trim().length}); move detail into followUps`,
		);
	}
	if (
		typeof report.observedAt !== "string" ||
		report.observedAt.trim().length === 0 ||
		report.observedAt.length > 100 ||
		Number.isNaN(Date.parse(report.observedAt))
	) {
		problems.push(
			`observedAt must be an ISO 8601 date-time such as ${OBSERVED_AT_EXAMPLE} (got ${shown(report.observedAt)})`,
		);
	}
	if (typeof report.headSha !== "string" || !SHA.test(report.headSha)) {
		problems.push(
			`headSha must be the full 40-hex SHA of the branch head you observed (got ${shown(report.headSha)})`,
		);
	}
	if (typeof report.ciStatus !== "string" || !REPORT_CI.has(report.ciStatus.toLowerCase())) {
		problems.push(
			`ciStatus must be one of ${FIX_REPORT_CI_STATUSES.join(", ")} (got ${shown(report.ciStatus)})`,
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
	if (
		report.questions !== undefined &&
		(!isStringList(report.questions) ||
			report.questions.length === 0 ||
			report.questions.length > FIX_REPORT_QUESTIONS_MAX ||
			report.questions.some((question) => question.trim() === "" || question.length > FIX_REPORT_ITEM_MAX))
	) {
		problems.push(
			`questions must contain 1–${FIX_REPORT_QUESTIONS_MAX} nonempty questions of at most ${FIX_REPORT_ITEM_MAX} characters each (got ${shown(report.questions)})`,
		);
	}
	for (const field of ["threadsAnswered", "followUps"] as const) {
		if (report[field] === undefined) continue;
		const problem = listProblem(report[field], field, FIX_REPORT_ITEM_MAX);
		if (problem !== undefined) problems.push(problem);
	}
	return problems;
};

const trimmedList = (value: unknown): string[] =>
	isStringList(value) ? value.map((item) => item.trim()) : [];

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
		typeof report.summary !== "string" ||
		typeof report.observedAt !== "string" ||
		typeof report.headSha !== "string" ||
		typeof report.ciStatus !== "string" ||
		!(report.pushedSha === undefined || typeof report.pushedSha === "string")
	) {
		throw new Error("The fix report is invalid.");
	}
	return {
		pr: report.pr,
		verdict: report.verdict,
		summary: report.summary.trim(),
		observedAt: report.observedAt.trim(),
		headSha: report.headSha.toLowerCase(),
		ciStatus: report.ciStatus.toLowerCase(),
		...(report.pushedSha === undefined ? {} : { pushedSha: report.pushedSha.toLowerCase() }),
		...(report.questions === undefined ? {} : { questions: trimmedList(report.questions) }),
		threadsAnswered: trimmedList(report.threadsAnswered),
		followUps: trimmedList(report.followUps),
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
const STOP_KINDS = new Set<StopRequest["kind"]>(["user", "timeout", "cleanup"]);

/* ---- The runtime decoder ------------------------------------------------
   Every refusal names where in the file (`lanes.3394.current.foldId`) and
   why. Until 2026-09-09 it threw the bare "The fix runtime is invalid." —
   the message PR 3394's worker read nine times in a row while a lane it did
   not own poisoned the file for every PR (B1.b) — and nobody could say which
   field. The decoder is one set of typed readers over a `where` path; the
   predicates are the ones the or-chains used to hold, one per line. */

/** A named refusal: the path into the runtime and the reason. */
export class FixRuntimeDecodeError extends Error {
	constructor(
		readonly where: string,
		readonly why: string,
	) {
		super(`The fix runtime is invalid at ${where}: ${why}.`);
		this.name = "FixRuntimeDecodeError";
	}
}

const invalid = (where: string, why: string): never => {
	throw new FixRuntimeDecodeError(where, why);
};

const record = (value: unknown, where: string, keys: readonly string[]): Record<string, unknown> => {
	if (!isRecord(value)) return invalid(where, `must be an object (got ${shown(value)})`);
	const unknown = Object.keys(value).filter((key) => !keys.includes(key));
	if (unknown.length > 0) {
		return invalid(where, `carries unknown key${unknown.length === 1 ? "" : "s"} ${unknown.join(", ")}`);
	}
	return value;
};

const text = (
	value: unknown,
	where: string,
	bounds: { nonEmpty?: boolean; max?: number } = {},
): string => {
	if (typeof value !== "string") return invalid(where, `must be text (got ${shown(value)})`);
	if (bounds.nonEmpty === true && value.length === 0) return invalid(where, "must not be empty");
	if (bounds.max !== undefined && value.length > bounds.max) {
		return invalid(where, `must be at most ${bounds.max} characters (got ${value.length})`);
	}
	return value;
};

const optional = <T>(value: unknown, decode: (value: unknown) => T): T | undefined =>
	value === undefined ? undefined : decode(value);

const oneOf = <T extends string>(value: unknown, members: ReadonlySet<T>, where: string): T => {
	if (typeof value !== "string" || !members.has(value as T)) {
		return invalid(where, `must be one of ${[...members].join(", ")} (got ${shown(value)})`);
	}
	return value as T;
};

const isoTime = (value: unknown, where: string): string => {
	if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
		return invalid(where, `must be an ISO 8601 time (got ${shown(value)})`);
	}
	return value;
};

const sha = (value: unknown, where: string): string => {
	if (typeof value !== "string" || !SHA.test(value)) {
		return invalid(where, `must be a 40-hex SHA (got ${shown(value)})`);
	}
	return value.toLowerCase();
};

const integer = (value: unknown, where: string, minimum: number): number => {
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum) {
		return invalid(where, `must be an integer of at least ${minimum} (got ${shown(value)})`);
	}
	return value;
};

const bool = (value: unknown, where: string): boolean => {
	if (typeof value !== "boolean") return invalid(where, `must be true or false (got ${shown(value)})`);
	return value;
};

const list = <T>(value: unknown, where: string, item: (entry: unknown, at: string) => T): T[] => {
	if (!Array.isArray(value)) return invalid(where, `must be a list (got ${shown(value)})`);
	return value.map((entry, index) => item(entry, `${where}[${index}]`));
};

const decodeFold = (value: unknown, at: string): FixFold => {
	const v = record(value, at, [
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
	]);
	const id = text(v.id, `${at}.id`, { nonEmpty: true });
	/* From here the path names the fold, not just its index. */
	const where = `${at} (${id})`;
	const kind = oneOf(v.kind, FOLD_KINDS, `${where}.kind`);
	const label = text(v.label, `${where}.label`, { nonEmpty: true });
	const reasons = list(v.reasons, `${where}.reasons`, (reason, path) => text(reason, path));
	const reviewer = optional(v.reviewer, (raw) => text(raw, `${where}.reviewer`));
	const threadIndexes = list(v.threadIndexes, `${where}.threadIndexes`, (index, path) => integer(index, path, 0));
	/* Older persisted folds predate durable IDs. Keeping them readable lets
	 * queued work acquire IDs at launch and gives live legacy work a clear
	 * recovery message instead of corrupting the whole runtime. */
	const threadIds =
		v.threadIds === undefined
			? []
			: list(v.threadIds, `${where}.threadIds`, (raw, path) => text(raw, path, { nonEmpty: true, max: 200 }));
	const afterFix = optional(v.afterFix, (raw) =>
		list(raw, `${where}.afterFix`, (action, path): PrWorkAction => {
			const decoded = decodePrWorkAction(action);
			return decoded === undefined ? invalid(path, `is not a known PR work action (got ${shown(action)})`) : decoded;
		}),
	);
	const state = oneOf(v.state, FOLD_STATES, `${where}.state`);
	const attempt = integer(v.attempt, `${where}.attempt`, 0);
	const summary = optional(v.summary, (raw) => text(raw, `${where}.summary`));
	const pullRequestStack = optional(v.pullRequestStack, (raw) => {
		const at = `${where}.pullRequestStack`;
		const s = record(raw, at, ["parentPr", "parentBranch", "position", "level", "size"]);
		const position = integer(s.position, `${at}.position`, 2);
		return {
			parentPr: integer(s.parentPr, `${at}.parentPr`, 1),
			parentBranch: text(s.parentBranch, `${at}.parentBranch`, { nonEmpty: true }),
			position,
			level: integer(s.level, `${at}.level`, 1),
			size: integer(s.size, `${at}.size`, position),
		};
	});
	if ((kind === "rebase") !== (pullRequestStack !== undefined)) {
		invalid(
			`${where}.pullRequestStack`,
			kind === "rebase" ? "a rebase fold must name its stack position" : `only a rebase fold carries a stack position (kind ${kind})`,
		);
	}
	return {
		id,
		kind,
		label,
		reasons,
		...(reviewer === undefined ? {} : { reviewer }),
		threadIndexes,
		threadIds,
		...(afterFix === undefined ? {} : { afterFix }),
		state,
		attempt,
		...(summary === undefined ? {} : { summary }),
		...(pullRequestStack === undefined ? {} : { pullRequestStack }),
	};
};

const decodeStack = (value: unknown, where: string): FixStack => {
	const v = record(value, where, ["folds"]);
	const folds = list(v.folds, `${where}.folds`, decodeFold);
	const seen = new Set<string>();
	for (const fold of folds) {
		if (seen.has(fold.id)) invalid(`${where}.folds`, `fold id ${fold.id} appears twice`);
		seen.add(fold.id);
	}
	const running = folds.filter((fold) => fold.state === "running");
	if (running.length > 1) {
		invalid(`${where}.folds`, `${running.length} folds are running at once (${running.map((fold) => fold.id).join(", ")})`);
	}
	return { folds };
};

const decodeActiveWorker = (value: unknown, where: string): ActiveWorker => {
	const v = record(value, where, ["sessionId", "slot", "foldId", "startedAt", "lastActivityAt", "missingSince"]);
	const missingSince = optional(v.missingSince, (raw) => isoTime(raw, `${where}.missingSince`));
	return {
		sessionId: text(v.sessionId, `${where}.sessionId`, { nonEmpty: true }),
		slot: text(v.slot, `${where}.slot`, { nonEmpty: true }),
		foldId: text(v.foldId, `${where}.foldId`, { nonEmpty: true }),
		startedAt: isoTime(v.startedAt, `${where}.startedAt`),
		lastActivityAt: isoTime(v.lastActivityAt, `${where}.lastActivityAt`),
		...(missingSince === undefined ? {} : { missingSince }),
	};
};

const decodeVerification = (value: unknown, where: string): FixVerification => {
	const v = record(value, where, ["checkedAt", "headSha", "ciStatus", "threadsAnswered", "agreed", "reason"]);
	const ciStatus = optional(v.ciStatus, (raw) => text(raw, `${where}.ciStatus`));
	const threadsAnswered = optional(v.threadsAnswered, (raw) =>
		list(raw, `${where}.threadsAnswered`, (thread, path) => text(thread, path)),
	);
	const reason = optional(v.reason, (raw) => text(raw, `${where}.reason`));
	return {
		checkedAt: isoTime(v.checkedAt, `${where}.checkedAt`),
		headSha: sha(v.headSha, `${where}.headSha`),
		...(ciStatus === undefined ? {} : { ciStatus }),
		...(threadsAnswered === undefined ? {} : { threadsAnswered }),
		agreed: bool(v.agreed, `${where}.agreed`),
		...(reason === undefined ? {} : { reason }),
	};
};

const decodeStopRequest = (value: unknown, where: string): StopRequest => {
	const v = record(value, where, ["kind", "reason"]);
	return {
		kind: oneOf(v.kind, STOP_KINDS, `${where}.kind`),
		reason: text(v.reason, `${where}.reason`, { nonEmpty: true }),
	};
};

const decodePersistedReport = (value: unknown, where: string): FixReport => {
	record(value, where, [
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
	]);
	try {
		return decodeReport(value);
	} catch (error) {
		return invalid(where, error instanceof Error ? error.message : String(error));
	}
};

const decodeAlertRecord = (value: unknown, where: string): { at: string; headSha: string } => {
	const v = record(value, where, ["at", "headSha"]);
	return { at: isoTime(v.at, `${where}.at`), headSha: sha(v.headSha, `${where}.headSha`) };
};

const decodeAlertBookkeeping = (value: unknown, where: string): FixAlertBookkeeping => {
	const v = record(value, where, ["lastAlert", "producedHead"]);
	if (v.lastAlert === undefined && v.producedHead === undefined) {
		invalid(where, "must carry lastAlert or producedHead");
	}
	const lastAlert = optional(v.lastAlert, (raw) => decodeAlertRecord(raw, `${where}.lastAlert`));
	const producedHead = optional(v.producedHead, (raw) => decodeAlertRecord(raw, `${where}.producedHead`));
	return {
		...(lastAlert === undefined ? {} : { lastAlert }),
		...(producedHead === undefined ? {} : { producedHead }),
	};
};

const decodeLastReport = (value: unknown, where: string): FixLastReport => {
	const v = record(value, where, ["report", "fold", "sessionId", "verifiedSha"]);
	const verifiedSha = optional(v.verifiedSha, (raw) => sha(raw, `${where}.verifiedSha`));
	return {
		report: decodePersistedReport(v.report, `${where}.report`),
		fold: text(v.fold, `${where}.fold`, { nonEmpty: true }),
		sessionId: text(v.sessionId, `${where}.sessionId`, { nonEmpty: true }),
		...(verifiedSha === undefined ? {} : { verifiedSha }),
	};
};

const decodeLane = (value: unknown, where: string): InternalLane => {
	const v = record(value, where, [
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
		"requestedBy",
	]);
	const pr = integer(v.pr, `${where}.pr`, 1);
	const title = text(v.title, `${where}.title`);
	const branch = text(v.branch, `${where}.branch`);
	const isCrossRepository = bool(v.isCrossRepository, `${where}.isCrossRepository`);
	const state = oneOf(v.state, FIX_RUNTIME_STATES, `${where}.state`);
	const reason = optional(v.reason, (raw) => text(raw, `${where}.reason`));
	const checkout = optional(v.checkout, (raw) => text(raw, `${where}.checkout`));
	const stoppedAtFold = optional(v.stoppedAtFold, (raw) => text(raw, `${where}.stoppedAtFold`));
	const pass = integer(v.pass, `${where}.pass`, 1);
	const requiresPostRewriteDiagnosis =
		v.requiresPostRewriteDiagnosis === undefined
			? bool(v.requiresPostConflictDiagnosis, `${where}.requiresPostRewriteDiagnosis`)
			: bool(v.requiresPostRewriteDiagnosis, `${where}.requiresPostRewriteDiagnosis`);
	const stack = decodeStack(v.stack, `${where}.stack`);
	const current = optional(v.current, (raw) => decodeActiveWorker(raw, `${where}.current`));
	if (current !== undefined) {
		const owned = stack.folds.find((fold) => fold.id === current.foldId);
		if (owned === undefined) {
			invalid(`${where}.current.foldId`, `names fold ${current.foldId}, which is not in the stack`);
		} else if (owned.state !== "running" && owned.state !== "stopped") {
			invalid(
				`${where}.current.foldId`,
				`names fold ${owned.id} in state ${owned.state}; a worker owns only a running or stopped fold`,
			);
		}
		if (checkout === undefined) invalid(`${where}.checkout`, "must name the clone while a worker owns the lane");
	} else {
		const running = stack.folds.find((fold) => fold.state === "running");
		if (running !== undefined) {
			invalid(`${where}.current`, `fold ${running.id} is running but no worker owns the lane`);
		}
	}
	if (state === "running" && current === undefined) {
		invalid(`${where}.current`, "must name the worker while the lane state is running");
	}
	const report = optional(v.report, (raw) => decodePersistedReport(raw, `${where}.report`));
	const verification = optional(v.verification, (raw) => decodeVerification(raw, `${where}.verification`));
	const stopRequest = optional(v.stopRequest, (raw) => decodeStopRequest(raw, `${where}.stopRequest`));
	const requestedBy = optional(v.requestedBy, (raw) => oneOf(raw, new Set(["brian"] as const), `${where}.requestedBy`));
	return {
		pr,
		title,
		branch,
		isCrossRepository,
		stack,
		state,
		...(reason === undefined ? {} : { reason }),
		...(checkout === undefined ? {} : { checkout }),
		...(current === undefined ? {} : { current }),
		...(report === undefined ? {} : { report }),
		...(verification === undefined ? {} : { verification }),
		...(stoppedAtFold === undefined ? {} : { stoppedAtFold }),
		pass,
		requiresPostRewriteDiagnosis,
		...(stopRequest === undefined ? {} : { stopRequest }),
		...(requestedBy === undefined ? {} : { requestedBy }),
	};
};

const QUARANTINE_PREFIX = "Tend could not read this lane's saved fix state";

/** One unreadable lane becomes a failed lane that says why, keeping only
 *  what identifies it (B1.b). It sits in Yours like any other failed lane
 *  until Brian presses Watch, which diagnoses the PR afresh; every other
 *  lane's work and every other worker's report go on. Before this, one bad
 *  lane object refused the whole file — nine "invalid" answers to PR 3394's
 *  valid report while 3402/3407/3431 waited behind it for two days. */
const quarantinedLane = (pr: number, raw: unknown, error: unknown): InternalLane => {
	const v = isRecord(raw) ? raw : {};
	/* The lane keeps no folds, so it cannot keep the worker either: a session
	   the unreadable record still names is left running on its own (Y1.4) —
	   the reason names it, so it can be stopped from Workers instead of
	   vanishing with the lane. */
	const worker = isRecord(v.current) && typeof v.current.sessionId === "string" ? v.current.sessionId : undefined;
	return {
		pr,
		title: typeof v.title === "string" ? v.title : `PR #${pr}`,
		branch: typeof v.branch === "string" ? v.branch : "",
		isCrossRepository: v.isCrossRepository === true,
		stack: { folds: [] },
		state: "failed",
		reason: `${QUARANTINE_PREFIX} — ${error instanceof Error ? error.message : String(error)}${worker === undefined ? "" : ` Its worker ${worker} may still be running on its own; stop it from Workers.`} Press Watch to diagnose the PR afresh.`,
		...(typeof v.checkout === "string" ? { checkout: v.checkout } : {}),
		pass: 1,
		requiresPostRewriteDiagnosis: false,
	};
};

/** The whole file. A lane that cannot be read is quarantined and reported
 *  through `quarantined`; the envelope, the alerts and the kept reports stay
 *  strict — they are Tend's own bookkeeping, and a refusal there names its
 *  path. */
const decodeFixRuntime = (
	value: unknown,
	quarantined?: (pr: number, lane: InternalLane) => void,
): PersistedFixRuntime => {
	const v = record(value, "runtime", ["version", "lanes", "alerts", "reports"]);
	if (v.version !== 1) invalid("runtime.version", `must be 1 (got ${shown(v.version)})`);
	if (!isRecord(v.lanes)) invalid("runtime.lanes", `must be an object keyed by PR (got ${shown(v.lanes)})`);
	const lanes: Record<string, InternalLane> = {};
	for (const [key, raw] of Object.entries(v.lanes as Record<string, unknown>)) {
		if (!/^\d+$/.test(key)) invalid(`lanes.${key}`, "must be keyed by the PR number");
		try {
			const lane = decodeLane(raw, `lanes.${key}`);
			if (key !== String(lane.pr)) {
				invalid(`lanes.${key}.pr`, `is ${lane.pr}; the key and the lane must name one PR`);
			}
			lanes[key] = lane;
		} catch (error) {
			if (!(error instanceof FixRuntimeDecodeError)) throw error;
			const lane = quarantinedLane(Number(key), raw, error);
			quarantined?.(lane.pr, lane);
			lanes[key] = lane;
		}
	}
	const alerts: Record<string, FixAlertBookkeeping> = {};
	if (!(v.alerts === undefined || isRecord(v.alerts))) {
		invalid("runtime.alerts", `must be an object keyed by PR (got ${shown(v.alerts)})`);
	}
	for (const [key, raw] of Object.entries((v.alerts ?? {}) as Record<string, unknown>)) {
		if (!/^\d+$/.test(key)) invalid(`alerts.${key}`, "must be keyed by the PR number");
		alerts[key] = decodeAlertBookkeeping(raw, `alerts.${key}`);
	}
	/* A report's key is the PR it names — one file, one truth (PR-06). */
	const reports: Record<string, FixLastReport> = {};
	if (!(v.reports === undefined || isRecord(v.reports))) {
		invalid("runtime.reports", `must be an object keyed by PR (got ${shown(v.reports)})`);
	}
	for (const [key, raw] of Object.entries((v.reports ?? {}) as Record<string, unknown>)) {
		const kept = decodeLastReport(raw, `reports.${key}`);
		if (key !== String(kept.report.pr)) {
			invalid(`reports.${key}.report.pr`, `is ${kept.report.pr}; the key and the report must name one PR`);
		}
		reports[key] = kept;
	}
	return {
		version: 1,
		lanes,
		...(Object.keys(alerts).length === 0 ? {} : { alerts }),
		...(Object.keys(reports).length === 0 ? {} : { reports }),
	};
};

/** One lane's persisted shape, rehearsed on a copy: the named refusal, or
 *  nothing. `recordPass` asks before it lets the runtime learn of a report,
 *  so memory never holds a lane the file would refuse (B1.b). */
export const laneProblem = (lane: InternalLane): string | undefined => {
	try {
		decodeLane(JSON.parse(JSON.stringify(lane)), `lanes.${lane.pr}`);
		return undefined;
	} catch (error) {
		return error instanceof Error ? error.message : String(error);
	}
};

const runtimePath = (fixListPath: string): string => `${fixListPath}.runtime.json`;

export const loadFixRuntime = (
	fixListPath: string,
): Pick<FixRuntime, "lanes" | "alerts" | "reports"> => {
	const loaded = loadDurableFileSync(runtimePath(fixListPath), {
		decode: (value) => decodeFixRuntime(value),
		missing: (): PersistedFixRuntime => ({ version: 1, lanes: {} }),
	});
	/* A file that cannot be read or whose envelope is wrong stays a refusal —
	   naming its path — rather than a silent empty runtime over live lanes. */
	if (!loaded.ok) throw loaded.cause;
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

/** Write the runtime as the loader will read it. A lane memory holds in a
 *  shape the file refuses is quarantined on the way out and written back
 *  into memory, so the two never diverge — the divergence is what kept PR
 *  3394's report in memory, off disk, and "invalid" to its worker (B1.b). */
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
	const decoded = decodeFixRuntime({ version: 1, lanes, alerts, reports }, (pr, lane) => {
		runtime.lanes.set(pr, lane);
	});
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
	/* A failed or refused lane is Brian's call too (his ruling, 2026-09-11:
	   #3394 "went back to not watching and stopped, like nothing happened").
	   A lane that fails or times out never leaves the watched state quietly:
	   it stays listed, files under Needs you wearing its reason, and only
	   Unwatch/Stop or the merge removes it. */
	if (
		lane.state === "needs-brian" ||
		lane.state === "disagreement" ||
		lane.state === "failed" ||
		lane.state === "refused" ||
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
