import type { KitTimers } from "tend/kit";
import { opt } from "../lib/decode";
import { messageOf, quietly } from "../lib/errors";
import { groupBy } from "../lib/group-by";
import type { ManagedCommandHost, ManagedCommandRunner } from "../lib/managed-command";
import type { MonitorFact, MonitorFacts } from "./monitor-facts";
import {
	compileMonitor,
	monitorSummary,
	runMonitorOnce,
	type MonitorChecker,
	type MonitorPrevious,
	type MonitorReport,
	type MonitorRun,
} from "../lib/monitor-runtime";
import {
	lastOf,
	MONITOR_PAUSE_AFTER,
	previousOf,
	type MonitorLast,
	type MonitorRecord,
	type MonitorStore,
} from "../lib/worker-monitors";
import { isRetired, type RosterEntry, type WorkerRoster } from "../lib/worker-roster";

/**
 * The Workers loop's monitor pass (docs/worker-monitors.md): every tick, run
 * each Worker's enabled monitors on this machine, record what they said,
 * and mail the Worker when that is news. A Worker at rest is woken by the
 * mail; that is the point. Nothing here may fail the loop: a broken monitor
 * records its error, pauses itself after three, and the others run on.
 */

/** What the runner needs of Tend: commands under `manage`, and mail. */
export type MonitorTend = ManagedCommandHost & {
	sessions: { send(input: { id: string; body: string; delivery: "queue" }): Promise<unknown> };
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
	entry?.workspace === undefined || !("cwd" in entry.workspace) ? undefined : entry.workspace.cwd;

/** Disabled and paused stand before what the last run said; a monitor that
 *  has not run yet is pending. */
const factStatusOf = (record: MonitorRecord): MonitorFact["status"] => {
	if (!record.enabled) return "disabled";
	if (record.paused !== undefined) return "paused";
	if (record.last === undefined) return "pending";
	return record.last.status;
};

/** A record as the page reads it. */
export const factOf = (record: MonitorRecord): MonitorFact => ({
	id: record.id,
	name: record.name,
	...opt("description", record.description),
	enabled: record.enabled,
	status: factStatusOf(record),
	summary: record.last?.summary ?? null,
	at: record.last?.at ?? null,
	runs: record.runs,
});

/** What one run leaves on the record, and the mail it earns. */
type Outcome = { last: MonitorLast; failures: number; paused: MonitorRecord["paused"]; mail: string | undefined };

/* The first run was the dry run the agent saw; mail only a later
   transition, or every alert when asked. */
const isNews = (record: MonitorRecord, report: MonitorReport): boolean => {
	const changed = record.last !== undefined && record.last.status !== report.status;
	return (record.notify === "change" && changed) || (record.notify === "alert" && report.status === "alert");
};

const reported = (record: MonitorRecord, at: string, run: MonitorRun): Outcome => ({
	last: lastOf(at, run),
	failures: 0,
	paused: undefined,
	mail: isNews(record, run.report) ? reportMail(record, run.report) : undefined,
});

const failed = (record: MonitorRecord, at: string, durationMs: number, error: unknown): Outcome => {
	const reason = messageOf(error);
	const summary = monitorSummary(reason);
	const failures = record.consecutiveFailures + 1;
	const pausing = failures >= MONITOR_PAUSE_AFTER;
	return {
		last: { at, status: "error", summary, durationMs },
		failures,
		paused: pausing ? { at, reason: summary } : undefined,
		mail: pausing ? pausedMail(record, reason) : undefined,
	};
};

/** A roster entry still standing: not archived, not departed. */
export const isLive = (entry: RosterEntry): boolean => !isRetired(entry);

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
	clock,
	fetch: fetcher,
	compile = compileMonitor,
}: {
	store: MonitorStore;
	roster: Pick<WorkerRoster, "entries">;
	runnerFor(tend: MonitorTend): ManagedCommandRunner;
	/** The station's clock: a run's deadline, its duration and the stamp it is recorded at. */
	clock: KitTimers;
	/** The HTTP a checker's `api.fetch` reaches. */
	fetch: typeof globalThis.fetch;
	compile?: (source: string) => MonitorChecker;
}): MonitorRunner => {
	/* Compiled once per activation per source: a record edited since is
	   compiled again, so a stale checker never runs. */
	const compiled = new Map<string, { updatedAt: string; checker: MonitorChecker }>();
	const checkerFor = (record: MonitorRecord): MonitorChecker => {
		const held = compiled.get(record.id);
		if (held !== undefined && held.updatedAt === record.updatedAt) return held.checker;
		const checker = compile(record.source);
		compiled.set(record.id, { updatedAt: record.updatedAt, checker });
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
				clock,
				fetch: fetcher,
			},
			timeoutMs,
		);
	};

	/** One monitor's run, recorded whatever happened; mail when it is news. */
	const runOne = async (tend: MonitorTend, record: MonitorRecord, entry: RosterEntry): Promise<void> => {
		const started = clock.now();
		const at = new Date(started).toISOString();
		const run = async (): Promise<MonitorRun> =>
			attempt(tend, checkerFor(record), {
				timeoutMs: record.timeoutSeconds * 1_000,
				previous: previousOf(record),
				cwd: workspaceCwdOf(entry),
			});
		const outcome = await run().then(
			(finished) => reported(record, at, finished),
			(error: unknown) => failed(record, at, clock.now() - started, error),
		);
		await store.patch(record.id, (current) => ({
			...current,
			runs: current.runs + 1,
			consecutiveFailures: outcome.failures,
			last: outcome.last,
			...opt("paused", outcome.paused ?? current.paused),
		}));
		/* A Worker that has gone away must not fail the tick. */
		if (outcome.mail !== undefined) await quietly(tend.sessions.send({ id: record.sessionId, body: outcome.mail, delivery: "queue" }));
	};

	const isRunnable = (record: MonitorRecord): boolean => record.enabled && record.paused === undefined;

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
			records.filter(isRunnable).map((record) => runOne(tend, record, live.get(record.slot)!)),
		);
		return Object.fromEntries(
			[...groupBy(await store.list(), (record) => record.slot)].flatMap(([slot, held]) => {
				const sessionId = live.get(slot)?.sessionId;
				return sessionId === undefined ? [] : [[sessionId, held.map(factOf)]];
			}),
		);
	};

	return { attempt, tick };
};
