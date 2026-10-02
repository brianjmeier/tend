import { boundedLine, isRecord } from "./decode";

/**
 * The GitHub vocabulary the stations share: a pull request's checks read
 * strictly off a GraphQL answer — one name is one check at its worst state,
 * or GitHub's own rolled-up verdict. Nothing here runs `gh`; the prs station
 * reads its facts through its own query.
 */

export type CheckSummary = {
	state: "passing" | "running" | "failing";
	failing: string[];
	/** How many checks were named and how many of them passed, are still
	 *  running or were skipped — "12 of 13 green" beside the failing one.
	 *  Present only when the read listed every check (`checksFrom`); a
	 *  rolled-up state carries no counts. */
	total?: number;
	passed?: number;
	pending?: number;
	skipped?: number;
};

/**
 * One check's own state. GitHub reports a run per matrix job and per attempt,
 * all under the same name, so a name is only as good as its worst run: a green
 * re-run never clears the failure beside it.
 */
export type CheckState = "skipped" | "passing" | "pending" | "failing";

const CHECK_SEVERITY: Record<CheckState, number> = {
	skipped: 0,
	passing: 1,
	pending: 2,
	failing: 3,
};

const CHECK_RUN_STATUSES = new Set([
	"COMPLETED",
	"EXPECTED",
	"IN_PROGRESS",
	"PENDING",
	"QUEUED",
	"REQUESTED",
	"WAITING",
]);
/* A completed run's conclusion, as our state reads it. */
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
/* A status context's state, as our state reads it. */
const STATUS_CONTEXT_STATE_OF: Readonly<Record<string, CheckState>> = {
	ERROR: "failing",
	FAILURE: "failing",
	EXPECTED: "pending",
	PENDING: "pending",
	SUCCESS: "passing",
};

const checkRunStateOf = (check: Record<string, unknown>): { name: string; state: CheckState } | undefined => {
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
		return state === undefined ? undefined : { name: check.name, state };
	}
	if (check.conclusion !== null && check.conclusion !== "") return undefined;
	return { name: check.name, state: "pending" };
};

const statusContextStateOf = (check: Record<string, unknown>): { name: string; state: CheckState } | undefined => {
	if (!boundedLine(check.context, 200) || typeof check.state !== "string") return undefined;
	const state = STATUS_CONTEXT_STATE_OF[check.state];
	return state === undefined ? undefined : { name: check.context, state };
};

/** A check-run or status-station node's own state, read strictly — or
 *  nothing when the node is not one GitHub could have sent. */
export const checkStateOf = (
	check: unknown,
): { name: string; state: CheckState } | undefined => {
	if (!isRecord(check)) return undefined;
	if (check.__typename === "CheckRun") return checkRunStateOf(check);
	if (check.__typename === "StatusContext") return statusContextStateOf(check);
	return undefined;
};

/** Name → its worst state, in first-seen order: one name is one check, no
 *  matter how many runs GitHub filed under it. */
export const worstByName = (
	checks: readonly { name: string; state: CheckState }[],
): Map<string, CheckState> => {
	const worst = new Map<string, CheckState>();
	for (const { name, state } of checks) {
		const seen = worst.get(name);
		if (seen === undefined || CHECK_SEVERITY[state] > CHECK_SEVERITY[seen]) {
			worst.set(name, state);
		}
	}
	return worst;
};

/** The summary's state over every name's worst: failing if any fails, running while any is pending, else passing — a skipped check among them. */
const stateOf = (worst: ReadonlyMap<string, CheckState>): CheckSummary["state"] => {
	const states = [...worst.values()];
	if (states.includes("failing")) return "failing";
	return states.includes("pending") ? "running" : "passing";
};

export const checksFrom = (value: unknown): Required<CheckSummary> | undefined => {
	if (!Array.isArray(value)) return undefined;
	const read = value.map(checkStateOf);
	const states = read.flatMap((check) => (check === undefined ? [] : [check]));
	if (states.length !== read.length) return undefined;
	const worst = worstByName(states);
	const failing = [...worst]
		.filter(([, state]) => state === "failing")
		.map(([name]) => name);
	/* One name, one check: the counts are over the worst state per name, the
	   same reading the failing list is. */
	const countOf = (counted: CheckState) => [...worst.values()].filter((state) => state === counted).length;
	return { state: stateOf(worst), failing, total: worst.size, passed: countOf("passing"), pending: countOf("pending"), skipped: countOf("skipped") };
};

/* GitHub's own verdict over all of a pull request's checks, the one field the
   list read pays for. No rollup means no checks — the current green. */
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
