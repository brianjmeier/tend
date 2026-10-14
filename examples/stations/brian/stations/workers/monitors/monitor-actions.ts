import type { ActionCheckAnswer } from "tend";
import type { Caller } from "../lib/caller";
import { omit, opt } from "../lib/decode";
import { isLive, isTriggered, workspaceCwdOf, type MonitorRunner, type MonitorTend } from "./monitor-runner";
import { compileMonitor, type MonitorReport } from "../lib/monitor-runtime";
import {
	isMonitorWhen,
	lastOf,
	MONITOR_TIMEOUT_MAX_SECONDS,
	refusalToAdd,
	validMonitorName,
	type MonitorRecord,
	type MonitorStore,
	type MonitorThen,
	type MonitorWhen,
} from "../lib/worker-monitors";
import type { RosterEntry, WorkerRoster } from "../lib/worker-roster";


export type MonitorCheck = (owner: string, operation: string, input: Record<string, unknown>) => Promise<ActionCheckAnswer>;

export type MonitorThenInput = { kind: string; action?: string; input?: string };

export type MonitorPolicyInput = { when: string; once: boolean; then: MonitorThenInput };

export type AddMonitorInput = MonitorPolicyInput & {
	name: string;
	description?: string;
	source: string;
	timeoutSeconds: number;
};

export type AddMonitorResult = { monitorId: string; name: string; first: MonitorReport; wouldAct: boolean };

export type MonitorView = Omit<MonitorRecord, "source"> & { source?: string };

export const ONLY_ROSTERED = "Only a rostered Worker can add a monitor.";
export const ANOTHER_WORKERS = "That monitor belongs to another Worker.";

export interface MonitorActions {
	add(tend: MonitorTend, input: AddMonitorInput, caller: Caller, stop: AbortSignal): Promise<AddMonitorResult>;
	list(input: { workerId?: string; includeSource?: boolean }, caller: Caller): Promise<{ monitors: MonitorView[] }>;
	set(input: { monitorId: string; enabled: boolean }, caller: Caller): Promise<MonitorView>;
	remove(input: { monitorId: string }, caller: Caller): Promise<{ removed: string }>;
	dismissed(sessionId: string): Promise<void>;
}

const view = (record: MonitorRecord, includeSource: boolean): MonitorView =>
	includeSource ? record : omit(record, "source");

const nameOf = (input: Pick<AddMonitorInput, "name">): string => {
	if (!validMonitorName(input.name)) {
		throw new Error("A monitor name is 1–40 characters of lowercase letters, digits and hyphens, starting with a letter or digit.");
	}
	return input.name;
};

const timeoutSecondsOf = (input: Pick<AddMonitorInput, "timeoutSeconds">): number => {
	const { timeoutSeconds } = input;
	if (!Number.isSafeInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > MONITOR_TIMEOUT_MAX_SECONDS) {
		throw new Error(`timeoutSeconds is a whole number from 1 to ${MONITOR_TIMEOUT_MAX_SECONDS}.`);
	}
	return timeoutSeconds;
};

const THEN_SHAPE =
	'then is { kind: "mail" } or { kind: "act", action, input }: action is an operation you may call (actions.<station>.<action>); input is its input as JSON object text.';

const WHEN_SHAPE = 'when is "change", "turns-alert", "every-alert" or "never": on a status change, when the check turns to alert, on every alert, or never.';

const ONCE_SHAPE = "once is true or false: true turns the monitor off after it first fires.";

const parsedOf = (text: string): unknown => {
	try {
		return JSON.parse(text);
	} catch {
		throw new Error(`then.input is not JSON. ${THEN_SHAPE}`);
	}
};

const actionInputOf = (text: string): Record<string, unknown> => {
	const parsed = parsedOf(text);
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error(`then.input is not a JSON object. ${THEN_SHAPE}`);
	return parsed as Record<string, unknown>;
};

const thenOf = (then: MonitorThenInput): MonitorThen => {
	if (then.kind === "mail" && then.action === undefined && then.input === undefined) return { kind: "mail" };
	if (then.kind === "act" && typeof then.action === "string" && typeof then.input === "string") return { kind: "act", action: then.action, input: actionInputOf(then.input) };
	throw new Error(THEN_SHAPE);
};

const whenOf = (input: Pick<MonitorPolicyInput, "when">): MonitorWhen => {
	if (!isMonitorWhen(input.when)) throw new Error(WHEN_SHAPE);
	return input.when;
};

const onceOf = (input: Pick<MonitorPolicyInput, "once">): boolean => {
	if (typeof input.once !== "boolean") throw new Error(ONCE_SHAPE);
	return input.once;
};

export const createMonitorActions = ({
	store,
	roster,
	runner,
	checkerFor,
	now,
	createId,
}: {
	store: MonitorStore;
	roster: Pick<WorkerRoster, "entries">;
	runner: Pick<MonitorRunner, "attempt">;
	checkerFor(tend: MonitorTend): MonitorCheck;
	now: () => string;
	createId: () => string;
}): MonitorActions => {
	const entryOf = async (caller: Caller, refusal: string): Promise<RosterEntry | undefined> => {
		if (caller.kind === "user") return undefined;
		const entry = (await roster.entries()).find(
			(candidate) => candidate.sessionId === caller.sessionId && isLive(candidate),
		);
		if (entry === undefined) throw new Error(refusal);
		return entry;
	};

	const owned = async (monitorId: string, caller: Caller): Promise<MonitorRecord> => {
		const entry = await entryOf(caller, "Only a rostered Worker can touch a monitor.");
		const record = (await store.list()).find((candidate) => candidate.id === monitorId);
		if (record === undefined) throw new Error(`No monitor ${monitorId}.`);
		if (entry !== undefined && record.slot !== entry.slot) throw new Error(ANOTHER_WORKERS);
		return record;
	};

	return {
		add: async (tend, input, caller, stop) => {
			const entry = await entryOf(caller, ONLY_ROSTERED);
			if (entry === undefined || entry.sessionId === undefined) throw new Error(ONLY_ROSTERED);
			const name = nameOf(input);
			const timeoutSeconds = timeoutSecondsOf(input);
			const when = whenOf(input);
			const once = onceOf(input);
			const then = thenOf(input.then);
			const refusal = refusalToAdd(await store.list(), entry.slot, name);
			if (refusal !== null) throw new Error(refusal);
			if (then.kind === "act") {
				const answer = await checkerFor(tend)(entry.sessionId, then.action, then.input);
				if (!answer.ok) throw new Error(`A monitor acts only through an action you may call now; ${then.action} would be refused: ${answer.refusal}`);
			}
			const checker = compileMonitor(input.source);
			const first = await runner.attempt(tend, checker, {
				timeoutMs: timeoutSeconds * 1_000,
				previous: undefined,
				cwd: workspaceCwdOf(entry),
				stop,
			});
			const at = now();
			const record: MonitorRecord = {
				id: createId(),
				slot: entry.slot,
				sessionId: entry.sessionId,
				name,
				...opt("description", input.description),
				source: input.source,
				timeoutSeconds,
				when,
				once,
				then,
				enabled: true,
				createdAt: at,
				updatedAt: at,
				runs: 1,
				consecutiveFailures: 0,
				last: lastOf(at, first),
			};
			await store.add(record);
			return {
				monitorId: record.id,
				name: record.name,
				first: first.report,
				wouldAct: then.kind === "act" && isTriggered(record, first.report),
			};
		},
		list: async (input, caller) => {
			const entry = await entryOf(caller, "Only a rostered Worker can list monitors.");
			if (entry !== undefined && input.workerId !== undefined && input.workerId !== entry.slot) {
				throw new Error("A Worker lists only its own monitors; omit workerId.");
			}
			const slot = entry?.slot ?? input.workerId;
			const records = slot === undefined ? await store.list() : await store.forSlot(slot);
			return { monitors: records.map((record) => view(record, input.includeSource === true)) };
		},
		set: async (input, caller) => {
			const record = await owned(input.monitorId, caller);
			const at = now();
			const next: MonitorRecord = input.enabled
				? { ...omit(record, "paused"), enabled: true, consecutiveFailures: 0, updatedAt: at }
				: { ...record, enabled: false, updatedAt: at };
			await store.patch(record.id, () => next);
			return view(next, false);
		},
		remove: async (input, caller) => {
			const record = await owned(input.monitorId, caller);
			await store.remove(record.id);
			return { removed: record.id };
		},
		dismissed: async (sessionId) => {
			const entry = (await roster.entries()).find((candidate) => candidate.sessionId === sessionId);
			if (entry !== undefined) await store.removeForSlot(entry.slot);
		},
	};
};
