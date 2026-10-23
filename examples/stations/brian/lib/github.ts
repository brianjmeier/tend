import { boundedLine, isRecord } from "./decode";
import { runChecked, type ManagedCommandRunner } from "./managed-command";


export type CheckSummary = {
	state: "passing" | "running" | "failing";
	failing: string[];
	total?: number;
	passed?: number;
	pending?: number;
	skipped?: number;
};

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

export const checkStateOf = (
	check: unknown,
): { name: string; state: CheckState } | undefined => {
	if (!isRecord(check)) return undefined;
	if (check.__typename === "CheckRun") return checkRunStateOf(check);
	if (check.__typename === "StatusContext") return statusContextStateOf(check);
	return undefined;
};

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
	const countOf = (counted: CheckState) => [...worst.values()].filter((state) => state === counted).length;
	return { state: stateOf(worst), failing, total: worst.size, passed: countOf("passing"), pending: countOf("pending"), skipped: countOf("skipped") };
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

export type PullRequestState = "OPEN" | "MERGED" | "CLOSED";

const PULL_REQUEST_STATES: ReadonlySet<string> = new Set<PullRequestState>(["OPEN", "MERGED", "CLOSED"]);

export const pullRequestStateOf = async (runner: ManagedCommandRunner, repository: string, ref: string): Promise<PullRequestState> => {
	const parsed: unknown = JSON.parse(await runChecked(runner, ["gh", "pr", "view", ref, "--repo", repository, "--json", "state"]));
	if (!isRecord(parsed) || typeof parsed.state !== "string" || !PULL_REQUEST_STATES.has(parsed.state)) {
		throw new Error(`GitHub answered pull request ${ref} in ${repository} without a known state.`);
	}
	return parsed.state as PullRequestState;
};
