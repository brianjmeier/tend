import { boundedLine, isRecord } from "./decode";


export type CheckSummary = {
	state: "passing" | "running" | "failing";
	failing: string[];
	total?: number;
	passed?: number;
	pending?: number;
	skipped?: number;
};

export type CheckState = "skipped" | "passing" | "pending" | "failing";

const CHECK_RUN_STATUSES = new Set([
	"COMPLETED",
	"EXPECTED",
	"IN_PROGRESS",
	"PENDING",
	"QUEUED",
	"REQUESTED",
	"WAITING",
]);
const CONCLUSION_STATE_OF: Readonly<Record<string, CheckState>> = {
	ACTION_REQUIRED: "failing",
	CANCELLED: "failing",
	FAILURE: "failing",
	STARTUP_FAILURE: "failing",
	STALE: "failing",
	TIMED_OUT: "failing",
	NEUTRAL: "passing",
	SKIPPED: "skipped",
	SUCCESS: "passing",
};
const STATUS_CONTEXT_STATE_OF: Readonly<Record<string, CheckState>> = {
	ERROR: "failing",
	FAILURE: "failing",
	EXPECTED: "pending",
	PENDING: "pending",
	SUCCESS: "passing",
};

export type CheckRead = { name: string; state: CheckState; at: number };

const STILL_RUNNING_AT = Number.MAX_SAFE_INTEGER;

export const runAtOf = (check: { status?: unknown; startedAt?: unknown }): number => {
	if (typeof check.status === "string" && check.status !== "COMPLETED") return STILL_RUNNING_AT;
	const at = typeof check.startedAt === "string" ? Date.parse(check.startedAt) : Number.NaN;
	return Number.isFinite(at) ? at : 0;
};

const checkRunStateOf = (check: Record<string, unknown>): CheckRead | undefined => {
	if (
		!boundedLine(check.name, 200) ||
		typeof check.status !== "string" ||
		!CHECK_RUN_STATUSES.has(check.status) ||
		!(check.conclusion === null || typeof check.conclusion === "string")
	) {
		return undefined;
	}
	if (check.status === "COMPLETED") {
		const state = typeof check.conclusion === "string" ? CONCLUSION_STATE_OF[check.conclusion] : undefined;
		return state === undefined ? undefined : { name: check.name, state, at: runAtOf(check) };
	}
	if (check.conclusion !== null && check.conclusion !== "") return undefined;
	return { name: check.name, state: "pending", at: runAtOf(check) };
};

const statusContextStateOf = (check: Record<string, unknown>): CheckRead | undefined => {
	if (!boundedLine(check.context, 200) || typeof check.state !== "string") return undefined;
	const state = STATUS_CONTEXT_STATE_OF[check.state];
	return state === undefined ? undefined : { name: check.context, state, at: runAtOf(check) };
};

export const checkStateOf = (check: unknown): CheckRead | undefined => {
	if (!isRecord(check)) return undefined;
	if (check.__typename === "CheckRun") return checkRunStateOf(check);
	if (check.__typename === "StatusContext") return statusContextStateOf(check);
	return undefined;
};

export const latestByName = <T extends { name: string; at: number }>(checks: readonly T[]): T[] =>
	[...new Map([...checks].sort((a, b) => a.at - b.at).map((check) => [check.name, check])).values()];

const stateOf = (states: readonly CheckState[]): CheckSummary["state"] => {
	if (states.includes("failing")) return "failing";
	return states.includes("pending") ? "running" : "passing";
};

export const checksFrom = (value: unknown): Required<CheckSummary> | undefined => {
	if (!Array.isArray(value)) return undefined;
	const read = value.map(checkStateOf);
	const states = read.flatMap((check) => (check === undefined ? [] : [check]));
	if (states.length !== read.length) return undefined;
	const latest = latestByName(states);
	const failing = latest.filter((check) => check.state === "failing").map((check) => check.name);
	const countOf = (counted: CheckState) => latest.filter((check) => check.state === counted).length;
	return { state: stateOf(latest.map((check) => check.state)), failing, total: latest.length, passed: countOf("passing"), pending: countOf("pending"), skipped: countOf("skipped") };
};

const ROLLUP_STATE_OF: Readonly<Record<string, CheckSummary["state"]>> = {
	ERROR: "failing",
	FAILURE: "failing",
	EXPECTED: "running",
	PENDING: "running",
	SUCCESS: "passing",
};

export const rollupSummary = (value: unknown): CheckSummary | undefined => {
	if (value === null) return { state: "passing", failing: [] };
	if (!isRecord(value) || typeof value.state !== "string") return undefined;
	const state = ROLLUP_STATE_OF[value.state];
	return state === undefined ? undefined : { state, failing: [] };
};
