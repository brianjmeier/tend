import { randomUUID } from "node:crypto";

import type { Caller } from "../lib/caller";
import { omit, opt } from "../lib/decode";
import { isLive, workspaceCwdOf, type MonitorRunner, type MonitorTend } from "./monitor-runner";
import { compileMonitor, type MonitorChecker, type MonitorReport } from "../lib/monitor-runtime";
import {
	isMonitorNotify,
	lastOf,
	MONITOR_TIMEOUT_DEFAULT_SECONDS,
	MONITOR_TIMEOUT_MAX_SECONDS,
	refusalToAdd,
	validMonitorName,
	type MonitorNotify,
	type MonitorRecord,
	type MonitorStore,
} from "../lib/worker-monitors";
import type { RosterEntry, WorkerRoster } from "../lib/worker-roster";

/**
 * The four monitor actions' decisions (docs/worker-monitors.md), apart from
 * the wire so they are tested without a station: who may add (a rostered
 * Worker, for itself), the gate an add passes (bounds, compile, dry run),
 * and whose monitor a caller may touch (its own; the user, any).
 */

export type AddMonitorInput = {
	name: string;
	description?: string;
	source: string;
	timeoutSeconds?: number;
	notify?: string;
};

export type AddMonitorResult = { monitorId: string; name: string; first: MonitorReport };

/** A record as an action answers it: without its source unless asked. */
export type MonitorView = Omit<MonitorRecord, "source"> & { source?: string };

export const ONLY_ROSTERED = "Only a rostered Worker can add a monitor.";
export const ANOTHER_WORKERS = "That monitor belongs to another Worker.";

export interface MonitorActions {
	add(tend: MonitorTend, input: AddMonitorInput, caller: Caller): Promise<AddMonitorResult>;
	list(input: { workerId?: string; includeSource?: boolean }, caller: Caller): Promise<{ monitors: MonitorView[] }>;
	set(input: { monitorId: string; enabled: boolean }, caller: Caller): Promise<MonitorView>;
	remove(input: { monitorId: string }, caller: Caller): Promise<{ removed: string }>;
	/** A dismissed Worker's monitors go with it: the session's slot, read
	 *  off the roster before the entry archives, loses every monitor. */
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
	const timeoutSeconds = input.timeoutSeconds ?? MONITOR_TIMEOUT_DEFAULT_SECONDS;
	if (!Number.isSafeInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > MONITOR_TIMEOUT_MAX_SECONDS) {
		throw new Error(`timeoutSeconds is a whole number from 1 to ${MONITOR_TIMEOUT_MAX_SECONDS}.`);
	}
	return timeoutSeconds;
};

const notifyOf = (input: Pick<AddMonitorInput, "notify">): MonitorNotify => {
	const notify = input.notify ?? "change";
	if (!isMonitorNotify(notify)) throw new Error('notify is "change", "alert" or "never".');
	return notify;
};

export const createMonitorActions = ({
	store,
	roster,
	runner,
	now,
	createId = randomUUID,
	compile = compileMonitor,
}: {
	store: MonitorStore;
	roster: Pick<WorkerRoster, "entries">;
	runner: Pick<MonitorRunner, "attempt">;
	/** The instant as an ISO stamp: when a monitor was added or changed. */
	now: () => string;
	createId?: () => string;
	compile?: (source: string) => MonitorChecker;
}): MonitorActions => {
	/** The calling agent's live roster entry, or undefined for the user. */
	const entryOf = async (caller: Caller, refusal: string): Promise<RosterEntry | undefined> => {
		if (caller.kind === "user") return undefined;
		const entry = (await roster.entries()).find(
			(candidate) => candidate.sessionId === caller.sessionId && isLive(candidate),
		);
		if (entry === undefined) throw new Error(refusal);
		return entry;
	};

	/** One monitor the caller may touch: any for the user, its own for a Worker. */
	const owned = async (monitorId: string, caller: Caller): Promise<MonitorRecord> => {
		const entry = await entryOf(caller, "Only a rostered Worker can touch a monitor.");
		const record = (await store.list()).find((candidate) => candidate.id === monitorId);
		if (record === undefined) throw new Error(`No monitor ${monitorId}.`);
		if (entry !== undefined && record.slot !== entry.slot) throw new Error(ANOTHER_WORKERS);
		return record;
	};

	return {
		add: async (tend, input, caller) => {
			const entry = await entryOf(caller, ONLY_ROSTERED);
			if (entry === undefined || entry.sessionId === undefined) throw new Error(ONLY_ROSTERED);
			const name = nameOf(input);
			const timeoutSeconds = timeoutSecondsOf(input);
			const notify = notifyOf(input);
			const refusal = refusalToAdd(await store.list(), entry.slot, name);
			if (refusal !== null) throw new Error(refusal);
			const checker = compile(input.source);
			/* The dry run: broken code is refused here, never stored. */
			const first = await runner.attempt(tend, checker, {
				timeoutMs: timeoutSeconds * 1_000,
				previous: undefined,
				cwd: workspaceCwdOf(entry),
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
				notify,
				enabled: true,
				createdAt: at,
				updatedAt: at,
				runs: 1,
				consecutiveFailures: 0,
				last: lastOf(at, first),
			};
			await store.add(record);
			return { monitorId: record.id, name: record.name, first: first.report };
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
