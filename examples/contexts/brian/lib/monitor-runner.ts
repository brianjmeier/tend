import { opt } from "./decode";
import { messageOf, quietly } from "./errors";
import type { ManagedCommandHost, ManagedCommandRunner } from "./managed-command";
import type { MonitorFact, MonitorFacts } from "./monitor-facts";
import {
	compileMonitor,
	monitorSummary,
	runMonitorOnce,
	type MonitorChecker,
	type MonitorPrevious,
	type MonitorReport,
	type MonitorRun,
} from "./monitor-runtime";
import {
	MONITOR_PAUSE_AFTER,
	previousOf,
	type MonitorLast,
	type MonitorRecord,
	type MonitorStore,
} from "./worker-monitors";
import type { RosterEntry, WorkerRoster } from "./worker-roster";

/**
 * The Workers loop's monitor pass (docs/worker-monitors.md): every tick, run
 * each Worker's enabled monitors on this machine, record what they said,
 * and mail the Worker when that is news. A Worker at rest is woken by the
 * mail; that is the point. Nothing here may fail the loop: a broken monitor
 * records its error, pauses itself after three, and the others run on.
 */

/** What the runner needs of Tend: commands under `manage`, and mail. */
export type MonitorTend = ManagedCommandHost & {
	sessions: { send(input: { id: string; body: string }): Promise<unknown> };
};

export const MONITOR_HINT =
	"Inspect with actions.workers.listMonitors; remove with actions.workers.removeMonitor.";

/** The mail a report sends: `[monitor <name>] <status>: <summary>`. */
export const reportMail = (record: Pick<MonitorRecord, "name">, report: MonitorReport): string =>
	`[monitor ${record.name}] ${report.status}: ${report.summary}\n${MONITOR_HINT}`;

export const pausedMail = (record: Pick<MonitorRecord, "name">, reason: string): string =>
	`[monitor ${record.name}] paused after ${MONITOR_PAUSE_AFTER} consecutive errors: ${monitorSummary(reason)}\n` +
	"Enable it again with actions.workers.setMonitor, or remove it with actions.workers.removeMonitor.";

/** Where a Worker's commands run by default: its managed clone or shared
 *  checkout; nowhere in particular for a foreign or unprovisioned one. */
export const workspaceCwdOf = (entry: Pick<RosterEntry, "workspace"> | undefined): string | undefined =>
	entry?.workspace === undefined || entry.workspace.mode === "foreign" ? undefined : entry.workspace.cwd;

/** A record as the page reads it. */
export const factOf = (record: MonitorRecord): MonitorFact => ({
	id: record.id,
	name: record.name,
	...opt("description", record.description),
	enabled: record.enabled,
	status: !record.enabled
		? "disabled"
		: record.paused !== undefined
			? "paused"
			: record.last === undefined
				? "pending"
				: record.last.status,
	summary: record.last?.summary ?? null,
	at: record.last?.at ?? null,
	runs: record.runs,
});

/** A roster entry still standing: not archived, not departed. */
export const isLive = (entry: RosterEntry): boolean => entry.archived !== true && entry.departed !== true;

export type MonitorAttempt = {
	timeoutMs: number;
	previous: MonitorPrevious | undefined;
	cwd: string | undefined;
};

export interface MonitorRunner {
	/** One run with the Worker's own api — the dry run at add time. Throws
	 *  as the run failed. */
	attempt(tend: MonitorTend, checker: MonitorChecker, options: MonitorAttempt): Promise<MonitorRun>;
	/** The loop's pass: run, record, mail; the facts keyed by owning session. */
	tick(tend: MonitorTend): Promise<MonitorFacts>;
}

export const createMonitorRunner = ({
	store,
	roster,
	runnerFor,
	now = () => new Date().toISOString(),
	compile = compileMonitor,
}: {
	store: MonitorStore;
	roster: Pick<WorkerRoster, "entries">;
	runnerFor(tend: MonitorTend): ManagedCommandRunner;
	now?: () => string;
	compile?: (source: string) => MonitorChecker;
}): MonitorRunner => {
	/* Compiled once per activation per source: keyed by id and updatedAt, so
	   a re-added monitor is compiled again and a stale checker never runs. */
	const checkers = new Map<string, MonitorChecker>();
	const checkerFor = (record: MonitorRecord): MonitorChecker => {
		const key = `${record.id}:${record.updatedAt}`;
		let checker = checkers.get(key);
		if (checker === undefined) {
			checker = compile(record.source);
			for (const held of checkers.keys()) if (held.startsWith(`${record.id}:`)) checkers.delete(held);
			checkers.set(key, checker);
		}
		return checker;
	};

	const attempt: MonitorRunner["attempt"] = (tend, checker, { timeoutMs, previous, cwd }) => {
		const runner = runnerFor(tend);
		return runMonitorOnce(
			checker,
			{
				run: (argv, options = {}) =>
					runner.run(argv, {
						...opt("cwd", options.cwd ?? cwd),
						...opt("timeoutMs", options.timeoutMs),
						source: "monitor",
					}),
				previous,
			},
			timeoutMs,
		);
	};

	/** One monitor's run, recorded whatever happened; mail when it is news. */
	const runOne = async (tend: MonitorTend, record: MonitorRecord, entry: RosterEntry): Promise<void> => {
		const at = now();
		const started = Date.now();
		let last: MonitorLast;
		let failures = 0;
		let paused: MonitorRecord["paused"];
		let mail: string | undefined;
		try {
			const { report, log, durationMs } = await attempt(tend, checkerFor(record), {
				timeoutMs: record.timeoutSeconds * 1_000,
				previous: previousOf(record),
				cwd: workspaceCwdOf(entry),
			});
			last = {
				at,
				status: report.status,
				summary: report.summary,
				durationMs,
				...opt("data", report.data),
				...(log.length === 0 ? {} : { log }),
			};
			/* The first run was the dry run the agent saw; mail only a later
			   transition, or every alert when asked. */
			const changed = record.last !== undefined && record.last.status !== report.status;
			if ((record.notify === "change" && changed) || (record.notify === "alert" && report.status === "alert")) {
				mail = reportMail(record, report);
			}
		} catch (error) {
			const reason = messageOf(error);
			last = { at, status: "error", summary: monitorSummary(reason), durationMs: Date.now() - started };
			failures = record.consecutiveFailures + 1;
			if (failures >= MONITOR_PAUSE_AFTER) {
				paused = { at, reason: monitorSummary(reason) };
				mail = pausedMail(record, reason);
			}
		}
		await store.patch(record.id, (current) => ({
			...current,
			runs: current.runs + 1,
			consecutiveFailures: failures,
			last,
			...opt("paused", paused ?? current.paused),
		}));
		/* A Worker that has gone away must not fail the tick. */
		if (mail !== undefined) await quietly(tend.sessions.send({ id: record.sessionId, body: mail }));
	};

	const tick: MonitorRunner["tick"] = async (tend) => {
		const live = new Map((await roster.entries()).filter(isLive).map((entry) => [entry.slot, entry]));
		/* Garbage collection and the mail target, in one atomic pass: a
		   monitor whose Worker is gone is deleted; one whose slot re-adopted
		   a session follows it. */
		const records = await store.mutate((held) => {
			const kept = held.flatMap((record) => {
				const entry = live.get(record.slot);
				if (entry === undefined) return [];
				const sessionId = entry.sessionId ?? record.sessionId;
				return [sessionId === record.sessionId ? record : { ...record, sessionId }];
			});
			return { records: kept, result: kept };
		});
		await Promise.allSettled(
			records
				.filter((record) => record.enabled && record.paused === undefined)
				.map((record) => runOne(tend, record, live.get(record.slot)!)),
		);
		const facts: Record<string, MonitorFact[]> = {};
		for (const record of await store.list()) {
			const sessionId = live.get(record.slot)?.sessionId;
			if (sessionId === undefined) continue;
			(facts[sessionId] ??= []).push(factOf(record));
		}
		return facts;
	};

	return { attempt, tick };
};
