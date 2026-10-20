import { exactKeys, isRecord, isStringArray, isTimestamp, opt } from "./decode";
import { keepAll, shelveNothing, listShapeOf } from "./private-list";
import { createPrivateList } from "./worker-roster";
import type { MonitorPrevious, MonitorRun, MonitorStatus } from "./monitor-runtime";


export type MonitorWhen = "change" | "turns-alert" | "every-alert" | "never";

export type MonitorThen =
	| { kind: "mail" }
	| { kind: "act"; action: string; input: Record<string, unknown> };

export type MonitorAct =
	| { state: "acting"; at: string }
	| { state: "acted"; at: string; outcome: "ran" | "refused" | "unknown"; summary: string };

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
	slot: string;
	sessionId: string;
	name: string;
	description?: string;
	source: string;
	timeoutSeconds: number;
	when: MonitorWhen;
	once: boolean;
	then: MonitorThen;
	enabled: boolean;
	createdAt: string;
	updatedAt: string;
	runs: number;
	consecutiveFailures: number;
	paused?: { at: string; reason: string };
	last?: MonitorLast;
	act?: MonitorAct;
};

export interface MonitorStore {
	list(): Promise<MonitorRecord[]>;
	forSlot(slot: string): Promise<MonitorRecord[]>;
	add(record: MonitorRecord): Promise<void>;
	patch(id: string, change: (record: MonitorRecord) => MonitorRecord): Promise<void>;
	remove(id: string): Promise<void>;
	removeForSlot(slot: string): Promise<void>;
	mutate<T>(change: (records: MonitorRecord[]) => { records: MonitorRecord[]; result: T }): Promise<T>;
}

export const MONITORS_FILE = "monitors.json";
export const MONITORS_PER_WORKER = 5;
export const MONITOR_NAME_MAX = 40;
export const MONITOR_TIMEOUT_MAX_SECONDS = 60;
export const MONITOR_PAUSE_AFTER = 3;

const NAME = /^[a-z0-9][a-z0-9-]*$/;
const STATE_ERROR = "The Workers monitors are not private owned state.";
const SHAPE_ERROR = "The Workers monitors file is not valid Workers state.";

export const validMonitorName = (value: unknown): value is string =>
	typeof value === "string" && value.length >= 1 && value.length <= MONITOR_NAME_MAX && NAME.test(value);

export const isMonitorWhen = (value: unknown): value is MonitorWhen =>
	value === "change" || value === "turns-alert" || value === "every-alert" || value === "never";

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

export const previousOf = (record: Pick<MonitorRecord, "last">): MonitorPrevious | undefined =>
	record.last === undefined
		? undefined
		: {
				status: record.last.status,
				summary: record.last.summary,
				...opt("data", record.last.data),
				at: record.last.at,
			};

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

type MonitorPolicy = Pick<MonitorRecord, "when" | "once" | "then">;

const WHEN_OF_NOTIFY: Readonly<Record<string, MonitorWhen>> = { change: "change", alert: "every-alert", never: "never" };

const mailPolicyOf = (notify: unknown): MonitorPolicy => {
	const when = typeof notify === "string" && Object.hasOwn(WHEN_OF_NOTIFY, notify) ? WHEN_OF_NOTIFY[notify]! : shape();
	return { when, once: false, then: { kind: "mail" } };
};

const exactThen = (value: unknown): MonitorThen => {
	if (isRecord(value) && value.kind === "mail") {
		exactly(value, ["kind"]);
		return { kind: "mail" };
	}
	const act = exactly(value, ["kind", "action", "input"]);
	if (act.kind !== "act" || !isRecord(act.input)) return shape();
	return { kind: "act", action: text(act.action), input: act.input };
};

const policyOfThen = (value: unknown): MonitorPolicy => {
	if (isRecord(value) && value.kind === "mail") return mailPolicyOf(exactly(value, ["kind", "notify"]).notify);
	const act = exactly(value, ["kind", "action", "input", "fires"]);
	if (act.kind !== "act" || !isRecord(act.input) || (act.fires !== "once" && act.fires !== "on-each-alert")) return shape();
	return { when: "turns-alert", once: act.fires === "once", then: { kind: "act", action: text(act.action), input: act.input } };
};

const POLICY_KEYS = { current: ["when", "once", "then"], acting: ["then"], notifying: ["notify"] } as const;

const policyKind = (value: unknown): keyof typeof POLICY_KEYS => {
	if (isRecord(value) && value.when !== undefined) return "current";
	return isRecord(value) && value.then !== undefined ? "acting" : "notifying";
};

const policyOfStored = (record: Record<string, unknown>, kind: keyof typeof POLICY_KEYS): MonitorPolicy => {
	if (kind === "notifying") return mailPolicyOf(record.notify);
	if (kind === "acting") return policyOfThen(record.then);
	return { when: isMonitorWhen(record.when) ? record.when : shape(), once: flag(record.once), then: exactThen(record.then) };
};

const exactAct = (value: unknown): MonitorAct => {
	if (isRecord(value) && value.state === "acting") return { state: "acting", at: stamp(exactly(value, ["state", "at"]).at) };
	const acted = exactly(value, ["state", "at", "outcome", "summary"]);
	if (acted.state !== "acted" || (acted.outcome !== "ran" && acted.outcome !== "refused" && acted.outcome !== "unknown")) return shape();
	return { state: "acted", at: stamp(acted.at), outcome: acted.outcome, summary: typeof acted.summary === "string" ? acted.summary : shape() };
};

const exactMonitor = (value: unknown): MonitorRecord => {
	const kind = policyKind(value);
	const record = exactly(
		value,
		["id", "slot", "sessionId", "name", "source", "timeoutSeconds", ...POLICY_KEYS[kind], "enabled", "createdAt", "updatedAt", "runs", "consecutiveFailures"],
		["description", "paused", "last", "act"],
	);
	if (!validMonitorName(record.name)) return shape();
	const timeoutSeconds = count(record.timeoutSeconds);
	if (timeoutSeconds < 1 || timeoutSeconds > MONITOR_TIMEOUT_MAX_SECONDS) return shape();
	const monitor: MonitorRecord = {
		id: text(record.id),
		slot: text(record.slot),
		sessionId: text(record.sessionId),
		name: record.name,
		source: text(record.source),
		timeoutSeconds,
		...policyOfStored(record, kind),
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
	if (record.act !== undefined) monitor.act = exactAct(record.act);
	return monitor;
};

const exactMonitors = listShapeOf("monitors", exactMonitor, (monitor) => monitor.id, SHAPE_ERROR);

export const createMonitorStore = ({ root }: { root: string }): MonitorStore => {
	const list = createPrivateList({
		root,
		name: MONITORS_FILE,
		key: "monitors",
		decode: exactMonitors,
		item: exactMonitor,
		shrink: keepAll,
		shelve: shelveNothing,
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
