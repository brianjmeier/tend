import { exactKeys, isRecord, isStringArray, isTimestamp, opt } from "./decode";
import { createPrivateList } from "./worker-roster";
import type { MonitorPrevious, MonitorRun, MonitorStatus } from "./monitor-runtime";

/**
 * The monitors a Worker keeps: private, atomic, validated state beside the
 * roster (docs/worker-monitors.md).
 *
 * A monitor is a Worker's own small check, compiled at add time and run by
 * the Workers loop while the Worker may be resting. This file is the record
 * and its store; the loop's runner and the actions' gate read it. A corrupt
 * file refuses with its own sentence so the loop can say so once and go on.
 */

export type MonitorNotify = "change" | "alert" | "never";

export type MonitorLast = {
	at: string;
	status: MonitorStatus | "error";
	summary: string;
	durationMs: number;
	data?: unknown;
	log?: string[];
};

export type MonitorRecord = {
	id: string;
	/** The owning Worker's roster slot — its durable identity. */
	slot: string;
	/** The owning session: the mail target, refreshed from the roster each
	 *  tick when the slot re-adopted a session. */
	sessionId: string;
	name: string;
	/** What it watches, in the agent's words. */
	description?: string;
	source: string;
	timeoutSeconds: number;
	notify: MonitorNotify;
	enabled: boolean;
	createdAt: string;
	updatedAt: string;
	runs: number;
	consecutiveFailures: number;
	/** Auto-paused after three consecutive errors; enabling again clears it. */
	paused?: { at: string; reason: string };
	last?: MonitorLast;
};

export interface MonitorStore {
	list(): Promise<MonitorRecord[]>;
	forSlot(slot: string): Promise<MonitorRecord[]>;
	/** Refuses a sixth monitor or a duplicate name for the slot. */
	add(record: MonitorRecord): Promise<void>;
	/** Rewrite one record in place. An unknown id changes nothing. */
	patch(id: string, change: (record: MonitorRecord) => MonitorRecord): Promise<void>;
	remove(id: string): Promise<void>;
	removeForSlot(slot: string): Promise<void>;
	mutate<T>(change: (records: MonitorRecord[]) => { records: MonitorRecord[]; result: T }): Promise<T>;
}

export const MONITORS_FILE = "monitors.json";
export const MONITORS_PER_WORKER = 5;
export const MONITOR_NAME_MAX = 40;
export const MONITOR_TIMEOUT_DEFAULT_SECONDS = 20;
export const MONITOR_TIMEOUT_MAX_SECONDS = 60;
export const MONITOR_PAUSE_AFTER = 3;

const NAME = /^[a-z0-9][a-z0-9-]*$/;
const STATE_ERROR = "The Workers monitors are not private owned state.";
const SHAPE_ERROR = "The Workers monitors file is not valid Workers state.";

export const validMonitorName = (value: unknown): value is string =>
	typeof value === "string" && value.length >= 1 && value.length <= MONITOR_NAME_MAX && NAME.test(value);

export const isMonitorNotify = (value: unknown): value is MonitorNotify =>
	value === "change" || value === "alert" || value === "never";

/** The sentence a crowded or duplicated add refuses with, or null. Read
 *  before the dry run and again inside the atomic add. */
export const refusalToAdd = (
	records: readonly MonitorRecord[],
	slot: string,
	name: string,
): string | null => {
	const own = records.filter((record) => record.slot === slot);
	if (own.length >= MONITORS_PER_WORKER) {
		return `This Worker already has ${MONITORS_PER_WORKER} monitors; remove one with actions.workers.removeMonitor before adding another.`;
	}
	if (own.some((record) => record.name === name)) return `This Worker already has a monitor named ${name}.`;
	return null;
};

/** The last run as the next one sees it. */
export const previousOf = (record: Pick<MonitorRecord, "last">): MonitorPrevious | undefined =>
	record.last === undefined
		? undefined
		: {
				status: record.last.status,
				summary: record.last.summary,
				...opt("data", record.last.data),
				at: record.last.at,
			};

/** A run as the record keeps it: the report's status and summary, its data
 *  when it carried any, its log when it wrote one. */
export const lastOf = (at: string, { report, log, durationMs }: MonitorRun): MonitorLast => ({
	at,
	status: report.status,
	summary: report.summary,
	durationMs,
	...opt("data", report.data),
	...(log.length === 0 ? {} : { log }),
});

const shape = (): never => {
	throw new Error(SHAPE_ERROR);
};

const text = (value: unknown): string => (typeof value !== "string" || value.length === 0 ? shape() : value);
const stamp = (value: unknown): string => (isTimestamp(value) ? value : shape());
const count = (value: unknown): number =>
	typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 ? shape() : value;
const flag = (value: unknown): boolean => (typeof value !== "boolean" ? shape() : value);

const exactly = (
	value: unknown,
	required: readonly string[],
	optional: readonly string[] = [],
): Record<string, unknown> => (isRecord(value) && exactKeys(value, required, optional) ? value : shape());

const exactLast = (value: unknown): MonitorLast => {
	const record = exactly(value, ["at", "status", "summary", "durationMs"], ["data", "log"]);
	if (record.status !== "ok" && record.status !== "alert" && record.status !== "error") return shape();
	const last: MonitorLast = {
		at: stamp(record.at),
		status: record.status,
		summary: typeof record.summary === "string" ? record.summary : shape(),
		durationMs: count(record.durationMs),
	};
	if (record.data !== undefined) last.data = record.data;
	if (record.log !== undefined) last.log = isStringArray(record.log) ? record.log : shape();
	return last;
};

const exactMonitor = (value: unknown): MonitorRecord => {
	const record = exactly(
		value,
		["id", "slot", "sessionId", "name", "source", "timeoutSeconds", "notify", "enabled", "createdAt", "updatedAt", "runs", "consecutiveFailures"],
		["description", "paused", "last"],
	);
	if (!validMonitorName(record.name) || !isMonitorNotify(record.notify)) return shape();
	const timeoutSeconds = count(record.timeoutSeconds);
	if (timeoutSeconds < 1 || timeoutSeconds > MONITOR_TIMEOUT_MAX_SECONDS) return shape();
	const monitor: MonitorRecord = {
		id: text(record.id),
		slot: text(record.slot),
		sessionId: text(record.sessionId),
		name: record.name,
		source: text(record.source),
		timeoutSeconds,
		notify: record.notify,
		enabled: flag(record.enabled),
		createdAt: stamp(record.createdAt),
		updatedAt: stamp(record.updatedAt),
		runs: count(record.runs),
		consecutiveFailures: count(record.consecutiveFailures),
	};
	if (record.description !== undefined) monitor.description = text(record.description);
	if (record.paused !== undefined) {
		const paused = exactly(record.paused, ["at", "reason"]);
		monitor.paused = { at: stamp(paused.at), reason: text(paused.reason) };
	}
	if (record.last !== undefined) monitor.last = exactLast(record.last);
	return monitor;
};

const exactMonitors = (value: unknown): MonitorRecord[] => {
	const record = exactly(value, ["version", "monitors"]);
	if (record.version !== 1 || !Array.isArray(record.monitors)) return shape();
	const monitors = record.monitors.map(exactMonitor);
	if (new Set(monitors.map((monitor) => monitor.id)).size !== monitors.length) return shape();
	return monitors;
};

/** The store over `<root>/monitors.json`, `root` the roster's own. */
export const createMonitorStore = ({ root }: { root: string }): MonitorStore => {
	const list = createPrivateList({
		root,
		name: MONITORS_FILE,
		key: "monitors",
		decode: exactMonitors,
		item: exactMonitor,
		stateError: STATE_ERROR,
		shapeError: SHAPE_ERROR,
	});
	const mutate: MonitorStore["mutate"] = (change) =>
		list.mutate((records) => {
			const { records: next, result } = change(records);
			return { items: next, result };
		});
	return {
		list: list.read,
		forSlot: async (slot) => (await list.read()).filter((record) => record.slot === slot),
		add: (record) =>
			mutate((records) => {
				const refusal = refusalToAdd(records, record.slot, record.name);
				if (refusal !== null) throw new Error(refusal);
				return { records: [...records, record], result: undefined };
			}),
		patch: (id, change) =>
			mutate((records) => ({
				records: records.map((record) => (record.id === id ? change(record) : record)),
				result: undefined,
			})),
		remove: (id) =>
			mutate((records) => ({ records: records.filter((record) => record.id !== id), result: undefined })),
		removeForSlot: (slot) =>
			mutate((records) => ({ records: records.filter((record) => record.slot !== slot), result: undefined })),
		mutate,
	};
};
