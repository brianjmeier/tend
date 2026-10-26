import type { PermissionJudgment, Tend } from "tend";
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
	isCheckMonitor,
	lastOf,
	MONITOR_PAUSE_AFTER,
	previousOf,
	withResult,
	type CheckMonitor,
	type MonitorAct,
	type MonitorLast,
	type MonitorRecord,
	type MonitorStore,
	type MonitorThen,
	type PrMonitor,
	type PrRequirement,
	type TimerMonitor,
	type MonitorWhen,
} from "../lib/worker-monitors";
import { isRetired, type RosterEntry, type WorkerRoster } from "../lib/worker-roster";


export type MonitorTend = ManagedCommandHost & {
	sessions: { send(input: { id: string; body: string; delivery: "steer"; when: "now"; requestId: string }): Promise<unknown> };
	permissions: Pick<Tend["permissions"], "judgeCommand">;
};

export type MonitorAllowed = Set<string>;

const UNRUN: Readonly<Record<Exclude<PermissionJudgment["verdict"], "allowed">, string>> = {
	refused: "was refused",
	pending: "waits on the checker",
	unavailable: "could not be judged",
};

const admitCommand = async (tend: MonitorTend, owner: string, allowed: MonitorAllowed, argv: readonly string[], cwd: string | undefined): Promise<void> => {
	const key = JSON.stringify([owner, argv, cwd ?? null]);
	if (allowed.has(key)) return;
	const judgment = await tend.permissions.judgeCommand({ sessionId: owner, argv: [...argv], cwd: cwd ?? null });
	if (judgment.verdict !== "allowed") throw new Error(`${argv.join(" ")} ${UNRUN[judgment.verdict]}: ${judgment.reason}`);
	if (judgment.standing) allowed.add(key);
};

export type MonitorInvoke = (owner: string, operation: string, input: Record<string, unknown>) => Promise<unknown>;

export const MONITOR_HINT =
	"Inspect with actions.workers.listMonitors; remove with actions.workers.removeMonitor.";

export const reportMail = (record: Pick<CheckMonitor, "name">, report: MonitorReport): string =>
	`[monitor ${record.name}] ${report.status}: ${report.summary}\n${MONITOR_HINT}`;

const PAUSED_HINT = "Enable it again with actions.workers.setMonitor, or remove it with actions.workers.removeMonitor.";

export const pausedMail = (record: Pick<CheckMonitor, "name">, reason: string): string =>
	`[monitor ${record.name}] paused after ${MONITOR_PAUSE_AFTER} consecutive errors: ${monitorSummary(reason)}\n${PAUSED_HINT}`;

export const refusedMail = (record: Pick<CheckMonitor, "name">, action: string, reason: string): string =>
	`[monitor ${record.name}] paused: ${action} was refused: ${monitorSummary(reason)}\n${PAUSED_HINT}`;

export const interruptedMail = (record: Pick<CheckMonitor, "name">, action: string): string =>
	`[monitor ${record.name}] ${action} may not have run: Workers stopped while it was acting. It will not be retried; check whether it ran.\n${MONITOR_HINT}`;

type Acted = Extract<MonitorAct, { state: "acted" }>;

const INTERRUPTED = "Workers stopped while it was acting; it may not have run.";

export const workspaceCwdOf = (entry: Pick<RosterEntry, "workspace"> | undefined): string | undefined =>
	entry?.workspace === undefined || !("cwd" in entry.workspace) ? undefined : entry.workspace.cwd;

const factStatusOf = (record: CheckMonitor): MonitorFact["status"] => {
	if (!record.enabled) return "disabled";
	if (record.paused !== undefined) return "paused";
	if (record.last === undefined) return "pending";
	return record.last.status;
};

const ranOf = (record: Pick<CheckMonitor, "then" | "act">): string | null =>
	record.then.kind === "act" && record.act?.state === "acted" && record.act.outcome === "ran" ? record.then.action.replace(/^actions\./, "") : null;

const REQUIREMENT_WORDS: Readonly<Record<PrRequirement, string>> = {
	"ci-green-at-head": "CI green at head",
	"bot-approved-at-head": "bot approval at head",
};

const requirementsWordOf = (require: readonly PrRequirement[]): string => require.map((requirement) => REQUIREMENT_WORDS[requirement]).join(" and ");

const waitingSummaryOf = (record: Exclude<MonitorRecord, CheckMonitor>): string =>
	record.kind === "timer" ? `next at ${record.timer.dueAt}` : `waits on ${requirementsWordOf(record.pr.require)}`;

export const MONITOR_EVERY_MS = 30_000;

const WHEN_WORDS: Readonly<Record<MonitorWhen, string>> = {
	change: "on a change",
	"turns-alert": "when it turns alert",
	"every-alert": "on every alert",
	never: "never",
};

const thenWordsOf = (then: MonitorThen): string => (then.kind === "mail" ? "mail" : `run ${then.action.replace(/^actions\./, "")}`);

const checkWhenOf = (record: CheckMonitor): string => (record.once ? `${WHEN_WORDS[record.when]}, once` : WHEN_WORDS[record.when]);

const nextCheckOf = (record: CheckMonitor): string | null => {
	if (!record.enabled || record.paused !== undefined || record.last === undefined) return null;
	return new Date(Date.parse(record.last.at) + MONITOR_EVERY_MS).toISOString();
};

const timerWhenOf = (record: TimerMonitor): string => {
	const every = record.timer.everyMinutes === undefined ? null : `every ${record.timer.everyMinutes} min`;
	const at = record.timer.at === undefined ? null : `at ${record.timer.at}`;
	return [at, every].filter((part) => part !== null).join(", ");
};

const prsWordOf = (prs: PrMonitor["pr"]["prs"]): string => (prs === "open" ? "open PRs" : prs.map((pr) => `#${pr}`).join(", "));

const checkFactOf = (record: CheckMonitor): MonitorFact => ({
	id: record.id,
	name: record.name,
	...opt("description", record.description),
	enabled: record.enabled,
	status: factStatusOf(record),
	summary: record.last?.summary ?? null,
	at: record.last?.at ?? null,
	runs: record.runs,
	ran: ranOf(record),
	failures: record.consecutiveFailures,
	alertedAt: record.alertedAt ?? null,
	next: nextCheckOf(record),
	when: checkWhenOf(record),
	then: thenWordsOf(record.then),
	recent: record.recent ?? [],
});

const waitingFactOf = (record: Exclude<MonitorRecord, CheckMonitor>, when: string, then: string, next: string | null): MonitorFact => ({
	id: record.id,
	name: record.name,
	...opt("description", record.description),
	enabled: true,
	status: "pending",
	summary: waitingSummaryOf(record),
	at: null,
	runs: 0,
	ran: null,
	failures: 0,
	alertedAt: null,
	next,
	when,
	then,
	recent: [],
});

export const factOf = (record: MonitorRecord): MonitorFact => {
	if (isCheckMonitor(record)) return checkFactOf(record);
	if (record.kind === "timer") return waitingFactOf(record, timerWhenOf(record), "mail", record.timer.dueAt);
	return waitingFactOf(record, `${prsWordOf(record.pr.prs)} reach ${requirementsWordOf(record.pr.require)}`, thenWordsOf(record.then), null);
};

type Outcome = { last: MonitorLast; failures: number; paused: CheckMonitor["paused"]; isTriggered: boolean; mail: string | undefined };

export const isTriggered = (record: Pick<CheckMonitor, "when" | "last" | "runs">, report: MonitorReport): boolean => {
	if (record.when === "never") return false;
	if (record.when === "change") return record.last !== undefined && record.last.status !== report.status;
	if (record.when === "every-alert") return report.status === "alert";
	return report.status === "alert" && (record.runs === 1 || record.last?.status !== "alert");
};

type ActThen = Extract<MonitorThen, { kind: "act" }>;

const reported = (record: CheckMonitor, at: string, run: MonitorRun): Outcome => {
	const triggered = isTriggered(record, run.report);
	return {
		last: lastOf(at, run),
		failures: 0,
		paused: undefined,
		isTriggered: triggered,
		mail: triggered && record.then.kind === "mail" ? reportMail(record, run.report) : undefined,
	};
};

const failed = (record: CheckMonitor, at: string, durationMs: number, error: unknown): Outcome => {
	const reason = messageOf(error);
	const summary = monitorSummary(reason);
	const failures = record.consecutiveFailures + 1;
	const pausing = failures >= MONITOR_PAUSE_AFTER;
	return {
		last: { at, status: "error", summary, durationMs },
		failures,
		paused: pausing ? { at, reason: summary } : undefined,
		isTriggered: false,
		mail: pausing ? pausedMail(record, reason) : undefined,
	};
};

export const isLive = (entry: RosterEntry): boolean => !isRetired(entry);

export type MonitorAttempt = {
	owner: string;
	allowed: MonitorAllowed;
	timeoutMs: number;
	previous: MonitorPrevious | undefined;
	cwd: string | undefined;
	stop: AbortSignal;
};

export interface MonitorRunner {
	attempt(tend: MonitorTend, checker: MonitorChecker, options: MonitorAttempt): Promise<MonitorRun>;
	keep(record: CheckMonitor, checker: MonitorChecker, allowed: MonitorAllowed): void;
	tick(tend: MonitorTend, stop: AbortSignal): Promise<MonitorFacts>;
}

export const createMonitorRunner = ({
	store,
	roster,
	runnerFor,
	invokerFor,
	clock,
	fetch: fetcher,
}: {
	store: MonitorStore;
	roster: Pick<WorkerRoster, "entries">;
	runnerFor(tend: MonitorTend): ManagedCommandRunner;
	invokerFor(tend: MonitorTend): MonitorInvoke;
	clock: KitTimers;
	fetch: typeof globalThis.fetch;
}): MonitorRunner => {
	const acting = new Set<string>();
	const stampNow = (): string => new Date(clock.now()).toISOString();
	type Held = { updatedAt: string; checker: MonitorChecker; allowed: MonitorAllowed };
	const compiled = new Map<string, Held>();
	const heldFor = (record: CheckMonitor): Held => {
		const standing = compiled.get(record.id);
		if (standing !== undefined && standing.updatedAt === record.updatedAt) return standing;
		const held = { updatedAt: record.updatedAt, checker: compileMonitor(record.source), allowed: new Set<string>() };
		compiled.set(record.id, held);
		return held;
	};

	const attempt: MonitorRunner["attempt"] = (tend, checker, { owner, allowed, timeoutMs, previous, cwd, stop }) => {
		const runner = runnerFor(tend);
		return runMonitorOnce(
			checker,
			{
				run: async (argv, options) => {
					const at = options.cwd ?? cwd;
					await admitCommand(tend, owner, allowed, argv, at);
					if (options.signal.aborted) throw new Error(`${argv.join(" ")} did not start: the monitor stopped while it was judged.`);
					return runner.run(argv, {
						...opt("cwd", at),
						timeoutMs: options.timeoutMs,
						signal: options.signal,
						source: "monitor",
					});
				},
				previous,
				clock,
				fetch: fetcher,
			},
			timeoutMs,
			stop,
		);
	};

	const runOne = async (tend: MonitorTend, record: CheckMonitor, entry: RosterEntry | undefined, stop: AbortSignal): Promise<void> => {
		const started = clock.now();
		const at = new Date(started).toISOString();
		const run = async (): Promise<MonitorRun> => {
			const held = heldFor(record);
			return attempt(tend, held.checker, {
				owner: record.sessionId,
				allowed: held.allowed,
				timeoutMs: record.timeoutSeconds * 1_000,
				previous: previousOf(record),
				cwd: workspaceCwdOf(entry),
				stop,
			});
		};
		const outcome = await run().then(
			(finished) => reported(record, at, finished),
			(error: unknown) => failed(record, at, clock.now() - started, error),
		);
		if (stop.aborted) return;
		const ran = (current: CheckMonitor): CheckMonitor => withResult({
			...current,
			runs: current.runs + 1,
			consecutiveFailures: outcome.failures,
			last: outcome.last,
			...opt("paused", outcome.paused ?? current.paused),
			enabled: current.enabled && !(outcome.isTriggered && record.once),
		}, outcome.last);
		const then = record.then;
		if (!outcome.isTriggered || then.kind !== "act") {
			await store.patchCheck(record.id, ran);
			if (outcome.mail !== undefined) await quietly(tend.sessions.send({ id: record.sessionId, body: outcome.mail, delivery: "steer", when: "now", requestId: `monitor-${record.id}-${started}` }));
			return;
		}
		acting.add(record.id);
		try {
			await actOn(tend, record, then, at, ran);
		} finally {
			acting.delete(record.id);
		}
	};

	const actOn = async (
		tend: MonitorTend,
		record: CheckMonitor,
		then: ActThen,
		at: string,
		ran: (current: CheckMonitor) => CheckMonitor,
	): Promise<void> => {
		await store.patchCheck(record.id, (current) => ({ ...ran(current), act: { state: "acting", at } }));
		const acted = await invokerFor(tend)(record.sessionId, then.action, then.input).then(
			(): Acted => ({ state: "acted", at: stampNow(), outcome: "ran", summary: `ran ${then.action}` }),
			(error: unknown): Acted => ({ state: "acted", at: stampNow(), outcome: "refused", summary: monitorSummary(messageOf(error)) }),
		);
		const isRefused = acted.outcome === "refused";
		await store.patchCheck(record.id, (current) => ({
			...current,
			act: acted,
			...(isRefused ? { paused: { at: acted.at, reason: acted.summary } } : {}),
		}));
		if (isRefused) await quietly(tend.sessions.send({ id: record.sessionId, body: refusedMail(record, then.action, acted.summary), delivery: "steer", when: "now", requestId: `monitor-refused-${record.id}-${Date.parse(acted.at)}` }));
	};

	const isInterrupted = (record: CheckMonitor): boolean => record.act?.state === "acting" && !acting.has(record.id);

	const settleInterrupted = async (tend: MonitorTend, record: CheckMonitor): Promise<void> => {
		const then = record.then;
		if (then.kind !== "act") return;
		const at = stampNow();
		await store.patchCheck(record.id, (current) => ({
			...current,
			act: { state: "acted", at, outcome: "unknown", summary: INTERRUPTED },
		}));
		await quietly(tend.sessions.send({ id: record.sessionId, body: interruptedMail(record, then.action), delivery: "steer", when: "now", requestId: `monitor-interrupted-${record.id}-${Date.parse(at)}` }));
	};

	const isRunnable = (record: CheckMonitor): boolean => record.enabled && record.paused === undefined;

	const tick: MonitorRunner["tick"] = async (tend, stop) => {
		const live = new Map((await roster.entries()).filter(isLive).map((entry) => [entry.slot, entry]));
		const records = await store.mutate((held) => {
			const kept = held.flatMap((record): MonitorRecord[] => {
				if (record.slot === undefined) return [record];
				const entry = live.get(record.slot);
				if (entry === undefined) return [];
				const sessionId = entry.sessionId ?? record.sessionId;
				return [sessionId === record.sessionId ? record : { ...record, sessionId }];
			});
			return { records: kept, result: kept.filter(isCheckMonitor) };
		});
		await Promise.allSettled(records.filter(isInterrupted).map((record) => settleInterrupted(tend, record)));
		await Promise.allSettled(
			records.filter(isRunnable).map((record) => runOne(tend, record, record.slot === undefined ? undefined : live.get(record.slot), stop)),
		);
		return Object.fromEntries(
			[...groupBy((await store.list()).filter((record) => record.slot !== undefined), (record) => record.slot!)].flatMap(([slot, held]) => {
				const sessionId = live.get(slot)?.sessionId;
				return sessionId === undefined ? [] : [[sessionId, held.map(factOf)]];
			}),
		);
	};

	const keep: MonitorRunner["keep"] = (record, checker, allowed) => {
		compiled.set(record.id, { updatedAt: record.updatedAt, checker, allowed });
	};

	return { attempt, keep, tick };
};
