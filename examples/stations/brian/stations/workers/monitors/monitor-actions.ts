import type { ActionCheckAnswer } from "tend";
import type { Caller } from "../lib/caller";
import { omit, opt } from "../lib/decode";
import { isLive, isTriggered, workspaceCwdOf, type MonitorRunner, type MonitorTend } from "./monitor-runner";
import { compileMonitor, type MonitorReport } from "../lib/monitor-runtime";
import { MONITOR_NAME_SHAPE, type SessionMonitors, type WakeAtInput } from "../lib/session-monitors";
import {
	isCheckMonitor,
	isMonitorWhen,
	isOwnedBy,
	lastOf,
	monitorThenOf,
	MONITOR_TIMEOUT_MAX_SECONDS,
	refusalToAdd,
	validMonitorName,
	withResult,
	type CheckMonitor,
	type MonitorOwner,
	type MonitorRecord,
	type MonitorStore,
	type MonitorThenInput,
	type MonitorWhen,
} from "../lib/worker-monitors";
import type { RosterEntry, WorkerRoster } from "../lib/worker-roster";


export type MonitorCheck = (owner: string, operation: string, input: Record<string, unknown>) => Promise<ActionCheckAnswer>;

/** Who calls a monitor action: the person, an agent session, or the station's lead. */
export type MonitorCaller = Caller | { kind: "lead"; sessionId: string };

export type MonitorPolicyInput = { when: string; once: boolean; then: MonitorThenInput };

export type AddMonitorInput = MonitorPolicyInput & {
	name: string;
	description?: string;
	source: string;
	timeoutSeconds: number;
};

export type AddAnyMonitorInput = Partial<MonitorPolicyInput & Pick<AddMonitorInput, "source" | "timeoutSeconds">> & {
	kind?: "check" | "timer";
	name: string;
	description?: string;
	at?: string;
	everyMinutes?: number;
};

export type AddMonitorResult = { monitorId: string; name: string; first: MonitorReport; wouldAct: boolean };

export type MonitorView = Omit<CheckMonitor, "source"> & { source?: string } | Exclude<MonitorRecord, CheckMonitor>;

export const ONLY_ROSTERED = "Only a rostered Worker or the Lead Worker can add a monitor.";
export const ANOTHER_WORKERS = "That monitor belongs to another Worker.";

export interface MonitorActions {
	add(tend: MonitorTend, input: AddMonitorInput, caller: MonitorCaller, stop: AbortSignal): Promise<AddMonitorResult>;
	addAny(tend: MonitorTend, input: AddAnyMonitorInput, caller: MonitorCaller, stop: AbortSignal): Promise<AddMonitorResult | Awaited<ReturnType<SessionMonitors["wakeAt"]>>>;
	wakeAt(input: WakeAtInput, caller: MonitorCaller): ReturnType<SessionMonitors["wakeAt"]>;
	list(input: { workerId?: string; includeSource?: boolean }, caller: MonitorCaller): Promise<{ monitors: MonitorView[] }>;
	set(input: { monitorId: string; enabled: boolean }, caller: MonitorCaller): Promise<MonitorView>;
	remove(input: { monitorId: string }, caller: MonitorCaller): Promise<{ removed: string }>;
	dismissed(sessionId: string): Promise<void>;
}

const view = (record: MonitorRecord, includeSource: boolean): MonitorView =>
	includeSource || !isCheckMonitor(record) ? record : omit(record, "source");

const nameOf = (input: Pick<AddMonitorInput, "name">): string => {
	if (!validMonitorName(input.name)) throw new Error(MONITOR_NAME_SHAPE);
	return input.name;
};

const timeoutSecondsOf = (input: Pick<AddMonitorInput, "timeoutSeconds">): number => {
	const { timeoutSeconds } = input;
	if (!Number.isSafeInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > MONITOR_TIMEOUT_MAX_SECONDS) {
		throw new Error(`timeoutSeconds is a whole number from 1 to ${MONITOR_TIMEOUT_MAX_SECONDS}.`);
	}
	return timeoutSeconds;
};

const WHEN_SHAPE = 'when is "change", "turns-alert", "every-alert" or "never": on a status change, when the check turns to alert, on every alert, or never.';

const ONCE_SHAPE = "once is true or false: true turns the monitor off after it first fires.";

const CHECK_SHAPE = 'A check monitor needs source, timeoutSeconds, when, once and then; a timer (kind "timer") needs at, everyMinutes or both.';

const whenOf = (input: Pick<MonitorPolicyInput, "when">): MonitorWhen => {
	if (!isMonitorWhen(input.when)) throw new Error(WHEN_SHAPE);
	return input.when;
};

const onceOf = (input: Pick<MonitorPolicyInput, "once">): boolean => {
	if (typeof input.once !== "boolean") throw new Error(ONCE_SHAPE);
	return input.once;
};

const checkInputOf = (input: AddAnyMonitorInput): AddMonitorInput => {
	const { source, timeoutSeconds, when, once, then } = input;
	if (source === undefined || timeoutSeconds === undefined || when === undefined || once === undefined || then === undefined) throw new Error(CHECK_SHAPE);
	return { name: input.name, ...opt("description", input.description), source, timeoutSeconds, when, once, then };
};

const refusalToWake = (entries: readonly RosterEntry[], owner: string, own: RosterEntry | undefined, to: string): string | null => {
	if (to === owner || (own?.supervisor ?? null) === to) return null;
	const target = entries.find((candidate) => candidate.sessionId === to && isLive(candidate));
	const ownSupervisor = own?.supervisor ?? null;
	if (target !== undefined && (target.supervisor === owner || (ownSupervisor !== null && target.supervisor === ownSupervisor))) return null;
	return `A monitor wakes only a session you may mail: yourself, your supervisor, a sub-Worker of yours, or a Worker under your own supervisor. ${to} is none of these.`;
};

export const createMonitorActions = ({
	store,
	roster,
	runner,
	sessionMonitors,
	checkerFor,
	now,
	createId,
}: {
	store: MonitorStore;
	roster: Pick<WorkerRoster, "entries">;
	runner: Pick<MonitorRunner, "attempt">;
	sessionMonitors: Pick<SessionMonitors, "wakeAt">;
	checkerFor(tend: MonitorTend): MonitorCheck;
	now: () => string;
	createId: () => string;
}): MonitorActions => {
	const entryOf = async (sessionId: string, refusal: string): Promise<RosterEntry> => {
		const entry = (await roster.entries()).find((candidate) => candidate.sessionId === sessionId && isLive(candidate));
		if (entry === undefined) throw new Error(refusal);
		return entry;
	};

	type Holder = { owner: MonitorOwner; entry: RosterEntry | undefined };

	const holderOf = async (caller: MonitorCaller, refusal: string): Promise<Holder | undefined> => {
		if (caller.kind === "user") return undefined;
		if (caller.kind === "lead") return { owner: { sessionId: caller.sessionId }, entry: undefined };
		const entry = await entryOf(caller.sessionId, refusal);
		return { owner: { sessionId: caller.sessionId, slot: entry.slot }, entry };
	};

	const ownerOf = async (caller: MonitorCaller): Promise<Holder> => {
		const holder = await holderOf(caller, ONLY_ROSTERED);
		if (holder === undefined) throw new Error(ONLY_ROSTERED);
		return holder;
	};

	const owned = async (monitorId: string, caller: MonitorCaller): Promise<MonitorRecord> => {
		const holder = await holderOf(caller, "Only a rostered Worker or the Lead Worker can touch a monitor.");
		const record = (await store.list()).find((candidate) => candidate.id === monitorId);
		if (record === undefined) throw new Error(`No monitor ${monitorId}.`);
		if (holder !== undefined && !isOwnedBy(record, holder.owner)) throw new Error(ANOTHER_WORKERS);
		return record;
	};

	const add: MonitorActions["add"] = async (tend, input, caller, stop) => {
		const { owner, entry } = await ownerOf(caller);
		const name = nameOf(input);
		const timeoutSeconds = timeoutSecondsOf(input);
		const when = whenOf(input);
		const once = onceOf(input);
		const then = monitorThenOf(input.then);
		const refusal = refusalToAdd(await store.list(), owner, name);
		if (refusal !== null) throw new Error(refusal);
		if (then.kind === "wake") {
			const wakeRefusal = refusalToWake(await roster.entries(), owner.sessionId, entry, then.to);
			if (wakeRefusal !== null) throw new Error(wakeRefusal);
		}
		if (then.kind === "act") {
			const answer = await checkerFor(tend)(owner.sessionId, then.action, then.input);
			if (!answer.ok) throw new Error(`A monitor acts only through an action you may call now; ${then.action} would be refused: ${answer.refusal}`);
		}
		compileMonitor(input.source);
		const first = await runner.attempt(tend, input.source, {
			owner: owner.sessionId,
			timeoutMs: timeoutSeconds * 1_000,
			previous: undefined,
			cwd: workspaceCwdOf(entry),
			stop,
		});
		const at = now();
		const last = lastOf(at, first);
		const record = withResult<CheckMonitor>({
			id: createId(),
			...opt("slot", owner.slot),
			sessionId: owner.sessionId,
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
			last,
		}, last);
		await store.add(record);
		return {
			monitorId: record.id,
			name: record.name,
			first: first.report,
			wouldAct: then.kind === "act" && isTriggered(record, first.report),
		};
	};

	const wakeAt: MonitorActions["wakeAt"] = async (input, caller) => sessionMonitors.wakeAt((await ownerOf(caller)).owner, input);

	return {
		add,
		addAny: async (tend, input, caller, stop) =>
			input.kind === "timer"
				? wakeAt({ name: input.name, ...opt("at", input.at), ...opt("everyMinutes", input.everyMinutes), ...opt("description", input.description) }, caller)
				: add(tend, checkInputOf(input), caller, stop),
		wakeAt,
		list: async (input, caller) => {
			const holder = await holderOf(caller, "Only a rostered Worker or the Lead Worker can list monitors.");
			if (holder !== undefined && input.workerId !== undefined && input.workerId !== holder.owner.slot) throw new Error("You list only your own monitors; omit workerId.");
			const isShown = (record: MonitorRecord): boolean =>
				holder === undefined ? input.workerId === undefined || record.slot === input.workerId : isOwnedBy(record, holder.owner);
			return { monitors: (await store.list()).filter(isShown).map((record) => view(record, input.includeSource === true)) };
		},
		set: async (input, caller) => {
			const record = await owned(input.monitorId, caller);
			if (!isCheckMonitor(record)) throw new Error("Only a check monitor is switched off or on; remove a timer or a PR watch instead.");
			const at = now();
			const next: CheckMonitor = input.enabled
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
