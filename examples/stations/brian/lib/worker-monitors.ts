import { exactKeys, isRecord, isStringArray, isTimestamp, opt } from "./decode";
import { keepAll, shelveNothing, listShapeOf } from "./private-list";
import { createPrivateList } from "./worker-roster";
import type { MonitorPrevious, MonitorRun, MonitorStatus } from "./monitor-runtime";


export type MonitorWhen = "change" | "turns-alert" | "every-alert" | "never";

export type MonitorThen =
	| { kind: "mail" }
	| { kind: "act"; action: string; input: Record<string, unknown> }
	| { kind: "wake"; to: string; body: string };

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

export type MonitorResult = { at: string; status: MonitorLast["status"] };

type MonitorBase = {
	id: string;
	sessionId: string;
	name: string;
	description?: string;
	createdAt: string;
	updatedAt: string;
};

export type CheckMonitor = MonitorBase & {
	kind?: "check";
	slot?: string;
	source: string;
	timeoutSeconds: number;
	when: MonitorWhen;
	once: boolean;
	then: MonitorThen;
	enabled: boolean;
	runs: number;
	consecutiveFailures: number;
	paused?: { at: string; reason: string };
	last?: MonitorLast;
	recent?: MonitorResult[];
	alertedAt?: string;
	firedAt?: string;
	act?: MonitorAct;
};

export type MonitorTimer = { at?: string; everyMinutes?: number; dueAt: string };

export type TimerMonitor = MonitorBase & { kind: "timer"; slot?: string; timer: MonitorTimer };

export const PR_REQUIREMENTS = ["new-head", "ci-green-at-head", "bot-approved-at-head"] as const;

export type PrRequirement = (typeof PR_REQUIREMENTS)[number];

export type MonitorPrs = { prs: number[] | "open"; require: PrRequirement[]; firedHeads: Record<string, string>; armedHeads: Record<string, string>; staleHeads: Record<string, string> };

export type PrMonitor = MonitorBase & { kind: "pr"; slot?: string; pr: MonitorPrs; then: MonitorThen };

export type MonitorRecord = CheckMonitor | TimerMonitor | PrMonitor;

export type MonitorOwner = { sessionId: string; slot?: string };

export const isCheckMonitor = (record: MonitorRecord): record is CheckMonitor => record.kind === undefined || record.kind === "check";

export const isOwnedBy = (record: MonitorRecord, owner: MonitorOwner): boolean =>
	owner.slot === undefined ? record.slot === undefined && record.sessionId === owner.sessionId : record.slot === owner.slot;

export interface MonitorStore {
	list(): Promise<MonitorRecord[]>;
	forSlot(slot: string): Promise<MonitorRecord[]>;
	add(record: MonitorRecord): Promise<void>;
	patch(id: string, change: (record: MonitorRecord) => MonitorRecord): Promise<void>;
	patchCheck(id: string, change: (record: CheckMonitor) => CheckMonitor): Promise<void>;
	remove(id: string): Promise<void>;
	removeForSlot(slot: string): Promise<void>;
	mutate<T>(change: (records: MonitorRecord[]) => { records: MonitorRecord[]; result: T }): Promise<T>;
}

export const MONITORS_FILE = "monitors.json";
export const MONITORS_PER_OWNER = 5;
export const MONITOR_NAME_MAX = 40;
export const MONITOR_TIMEOUT_MAX_SECONDS = 60;
export const MONITOR_PAUSE_AFTER = 3;
export const MONITOR_RECENT_KEPT = 8;

const NAME = /^[a-z0-9][a-z0-9-]*$/;
const STATE_ERROR = "The monitors are not private owned state.";
const SHAPE_ERROR = "The monitors file is not valid station state.";

export const validMonitorName = (value: unknown): value is string =>
	typeof value === "string" && value.length >= 1 && value.length <= MONITOR_NAME_MAX && NAME.test(value);

export const isMonitorWhen = (value: unknown): value is MonitorWhen =>
	value === "change" || value === "turns-alert" || value === "every-alert" || value === "never";

export const refusalToAdd = (
	records: readonly MonitorRecord[],
	owner: MonitorOwner,
	name: string,
): string | null => {
	const own = records.filter((record) => isOwnedBy(record, owner));
	if (own.length >= MONITORS_PER_OWNER) {
		return `You already hold ${MONITORS_PER_OWNER} monitors; remove one with removeMonitor before adding another.`;
	}
	if (own.some((record) => record.name === name)) return `You already hold a monitor named ${name}.`;
	return null;
};

export const previousOf = (record: Pick<CheckMonitor, "last">): MonitorPrevious | undefined =>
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

export const withResult = <Held extends Pick<CheckMonitor, "recent" | "alertedAt">>(record: Held, last: MonitorLast): Held => ({
	...record,
	recent: [...(record.recent ?? []), { at: last.at, status: last.status }].slice(-MONITOR_RECENT_KEPT),
	...(last.status === "alert" ? { alertedAt: last.at } : {}),
});

export type MonitorThenInput = { kind: string; action?: string; input?: string; to?: string; body?: string };

const THEN_SHAPE =
	'then is { kind: "mail" }, { kind: "act", action, input } or { kind: "wake", to, body }: action is an operation you may call (actions.<station>.<action>); input is its input as JSON object text; to is the session id to wake and body the mail it gets.';

const WAKE_NOT_ACT =
	'then.act runs an action (actions.<station>.<action>), and sessions.send is not one: to wake another session, use then: { kind: "wake", to, body }.';

const parsedOf = (json: string): unknown => {
	try {
		return JSON.parse(json);
	} catch {
		throw new Error(`then.input is not JSON. ${THEN_SHAPE}`);
	}
};

const actionInputOf = (json: string): Record<string, unknown> => {
	const parsed = parsedOf(json);
	if (!isRecord(parsed)) throw new Error(`then.input is not a JSON object. ${THEN_SHAPE}`);
	return parsed;
};

export const monitorThenOf = (then: MonitorThenInput): MonitorThen => {
	const { kind, action, input, to, body } = then;
	if (kind === "mail" && action === undefined && input === undefined && to === undefined && body === undefined) return { kind: "mail" };
	if (kind === "act" && action === "sessions.send") throw new Error(WAKE_NOT_ACT);
	if (kind === "act" && typeof action === "string" && typeof input === "string" && to === undefined && body === undefined) return { kind: "act", action, input: actionInputOf(input) };
	if (kind === "wake" && typeof to === "string" && to.length > 0 && typeof body === "string" && body.length > 0 && action === undefined && input === undefined) return { kind: "wake", to, body };
	throw new Error(THEN_SHAPE);
};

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

const exactRecent = (value: unknown): MonitorResult[] => {
	if (!Array.isArray(value) || value.length > MONITOR_RECENT_KEPT) return shape();
	return value.map((entry) => {
		const result = exactly(entry, ["at", "status"]);
		if (result.status !== "ok" && result.status !== "alert" && result.status !== "error") return shape();
		return { at: stamp(result.at), status: result.status };
	});
};

type MonitorPolicy = Pick<CheckMonitor, "when" | "once" | "then">;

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
	if (isRecord(value) && value.kind === "wake") {
		const wake = exactly(value, ["kind", "to", "body"]);
		return { kind: "wake", to: text(wake.to), body: text(wake.body) };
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

const BASE_KEYS = ["id", "sessionId", "name", "createdAt", "updatedAt"] as const;

const baseOf = (record: Record<string, unknown>): MonitorBase => {
	if (!validMonitorName(record.name)) return shape();
	return {
		id: text(record.id),
		sessionId: text(record.sessionId),
		name: record.name,
		...(record.description === undefined ? {} : { description: text(record.description) }),
		createdAt: stamp(record.createdAt),
		updatedAt: stamp(record.updatedAt),
	};
};

const slotOf = (record: Record<string, unknown>): { slot?: string } => (record.slot === undefined ? {} : { slot: text(record.slot) });

const minutes = (value: unknown): number => (count(value) < 1 ? shape() : count(value));

const exactTimer = (value: unknown): MonitorTimer => {
	const timer = exactly(value, ["dueAt"], ["at", "everyMinutes"]);
	if (timer.at === undefined && timer.everyMinutes === undefined) return shape();
	return {
		...(timer.at === undefined ? {} : { at: stamp(timer.at) }),
		...(timer.everyMinutes === undefined ? {} : { everyMinutes: minutes(timer.everyMinutes) }),
		dueAt: stamp(timer.dueAt),
	};
};

const isPrNumber = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

const isRequirement = (value: unknown): value is PrRequirement => PR_REQUIREMENTS.some((requirement) => requirement === value);

const headsOf = (value: unknown): Record<string, string> =>
	isRecord(value) ? Object.fromEntries(Object.entries(value).map(([pr, head]) => [pr, text(head)])) : shape();

const exactPrs = (value: unknown): MonitorPrs => {
	const watched = exactly(value, ["prs", "require", "firedHeads"], ["armedHeads", "staleHeads"]);
	const prs = watched.prs === "open" ? "open" : Array.isArray(watched.prs) && watched.prs.every(isPrNumber) ? watched.prs : shape();
	const require = Array.isArray(watched.require) && watched.require.length > 0 && watched.require.every(isRequirement) ? watched.require : shape();
	return { prs, require, firedHeads: headsOf(watched.firedHeads), armedHeads: headsOf(watched.armedHeads ?? {}), staleHeads: headsOf(watched.staleHeads ?? {}) };
};

const exactTimerMonitor = (value: unknown): TimerMonitor => {
	const record = exactly(value, ["kind", ...BASE_KEYS, "timer"], ["slot", "description"]);
	return { ...baseOf(record), kind: "timer", ...slotOf(record), timer: exactTimer(record.timer) };
};

const exactPrMonitor = (value: unknown): PrMonitor => {
	const record = exactly(value, ["kind", ...BASE_KEYS, "pr", "then"], ["slot", "description"]);
	return { ...baseOf(record), kind: "pr", ...slotOf(record), pr: exactPrs(record.pr), then: exactThen(record.then) };
};

const exactMonitor = (value: unknown): MonitorRecord => {
	if (isRecord(value) && value.kind === "timer") return exactTimerMonitor(value);
	if (isRecord(value) && value.kind === "pr") return exactPrMonitor(value);
	return exactCheckMonitor(value);
};

const exactCheckMonitor = (value: unknown): CheckMonitor => {
	const kind = policyKind(value);
	const record = exactly(
		value,
		["id", "sessionId", "name", "source", "timeoutSeconds", ...POLICY_KEYS[kind], "enabled", "createdAt", "updatedAt", "runs", "consecutiveFailures"],
		["kind", "slot", "description", "paused", "last", "recent", "alertedAt", "firedAt", "act"],
	);
	if (record.kind !== undefined && record.kind !== "check") return shape();
	if (!validMonitorName(record.name)) return shape();
	const timeoutSeconds = count(record.timeoutSeconds);
	if (timeoutSeconds < 1 || timeoutSeconds > MONITOR_TIMEOUT_MAX_SECONDS) return shape();
	const monitor: CheckMonitor = {
		...(record.kind === undefined ? {} : { kind: "check" as const }),
		id: text(record.id),
		...slotOf(record),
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
	if (record.recent !== undefined) monitor.recent = exactRecent(record.recent);
	if (record.alertedAt !== undefined) monitor.alertedAt = stamp(record.alertedAt);
	if (record.firedAt !== undefined) monitor.firedAt = stamp(record.firedAt);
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
		warn: (line) => console.warn(line),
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
				const refusal = refusalToAdd(records, record, record.name);
				if (refusal !== null) throw new Error(refusal);
				return { records: [...records, record], result: undefined };
			}),
		patch: (id, change) =>
			mutate((records) => ({
				records: records.map((record) => (record.id === id ? change(record) : record)),
				result: undefined,
			})),
		patchCheck: (id, change) =>
			mutate((records) => ({
				records: records.map((record) => (record.id === id && isCheckMonitor(record) ? change(record) : record)),
				result: undefined,
			})),
		remove: (id) =>
			mutate((records) => ({ records: records.filter((record) => record.id !== id), result: undefined })),
		removeForSlot: (slot) =>
			mutate((records) => ({ records: records.filter((record) => record.slot !== slot), result: undefined })),
		mutate,
	};
};
