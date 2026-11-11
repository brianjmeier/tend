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
	type CompiledCheck,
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
import { slackTokenOf, slackWatchOfSource, slackWatchSource, type SlackLogin, type SlackRunInput } from "./slack-watch";


export type MonitorTend = ManagedCommandHost & {
	sessions: { send(input: { id: string; body: string; delivery: "steer"; when: "now"; tags?: string[]; requestId: string }): Promise<unknown> };
	permissions: Pick<Tend["permissions"], "judgeCommand">;
	isolate: Pick<Tend["isolate"], "run">;
};

const UNRUN: Readonly<Record<Exclude<PermissionJudgment["verdict"], "allowed">, string>> = {
	refused: "was refused",
	pending: "waits on the checker",
	unavailable: "could not be judged",
};

type Admission = { owner: string; argv: readonly string[]; cwd: string | undefined; timeoutMs: number; signal: AbortSignal; clock: KitTimers };

const judgedWithin = (tend: MonitorTend, { owner, argv, cwd, timeoutMs, signal, clock }: Admission): Promise<PermissionJudgment> => {
	const command = argv.join(" ");
	let handle: unknown;
	let onAbort: () => void = () => {};
	const unjudged = new Promise<never>((_, reject) => {
		handle = clock.setTimeout(() => reject(new Error(`${command} was not judged within ${timeoutMs} ms.`)), timeoutMs);
		onAbort = () => reject(new Error(`${command} did not start: the monitor stopped while it was judged.`));
		signal.addEventListener("abort", onAbort, { once: true });
		if (signal.aborted) onAbort();
	});
	return Promise.race([tend.permissions.judgeCommand({ sessionId: owner, argv: [...argv], cwd: cwd ?? null }), unjudged]).finally(() => {
		clock.clearTimeout(handle);
		signal.removeEventListener("abort", onAbort);
	});
};

const admitCommand = async (tend: MonitorTend, admission: Admission): Promise<number> => {
	const started = admission.clock.now();
	const judgment = await judgedWithin(tend, admission);
	if (judgment.verdict !== "allowed") throw new Error(`${admission.argv.join(" ")} ${UNRUN[judgment.verdict]}: ${judgment.reason}`);
	const left = admission.timeoutMs - (admission.clock.now() - started);
	if (left <= 0) throw new Error(`${admission.argv.join(" ")} was not judged within ${admission.timeoutMs} ms.`);
	return left;
};

export type MonitorInvoke = (owner: string, operation: string, input: Record<string, unknown>) => Promise<unknown>;

export const MONITOR_HINT =
	"Inspect with actions.workers.listMonitors; remove with actions.workers.removeMonitor.";

export const MONITOR_TAG = "monitor";

const WOKE = "→ woke the worker";

const firingMail = (line: string, body: string): string => `${line} ${WOKE}\n${body}`;

export const reportMail = (record: Pick<CheckMonitor, "name">, report: MonitorReport): string =>
	firingMail(`Monitor “${record.name}” fired: ${report.summary}`, `[monitor ${record.name}] ${report.status}: ${report.summary}\n${MONITOR_HINT}`);

const PAUSED_HINT = "Enable it again with actions.workers.setMonitor, or remove it with actions.workers.removeMonitor.";

export const pausedMail = (record: Pick<CheckMonitor, "name">, reason: string): string =>
	firingMail(`Monitor “${record.name}” paused after ${MONITOR_PAUSE_AFTER} errors: ${monitorSummary(reason)}`, `[monitor ${record.name}] paused after ${MONITOR_PAUSE_AFTER} consecutive errors: ${monitorSummary(reason)}\n${PAUSED_HINT}`);

export const refusedMail = (record: Pick<CheckMonitor, "name">, action: string, reason: string): string =>
	firingMail(`Monitor “${record.name}” fired, but ${action} was refused`, `[monitor ${record.name}] paused: ${action} was refused: ${monitorSummary(reason)}\n${PAUSED_HINT}`);

export const interruptedMail = (record: Pick<CheckMonitor, "name">, action: string): string =>
	firingMail(`Monitor “${record.name}” fired, but ${action} may not have run`, `[monitor ${record.name}] ${action} may not have run: Workers stopped while it was acting. It will not be retried; check whether it ran.\n${MONITOR_HINT}`);

export const wakeMail = (record: Pick<CheckMonitor, "name" | "sessionId">, body: string, last: MonitorLast): string =>
	firingMail(`Monitor “${record.name}” of ${record.sessionId} fired: ${last.summary}`, `${body}\n[monitor ${record.name}] ${last.status}: ${last.summary}`);

export const unwokenMail = (record: Pick<CheckMonitor, "name">, to: string, reason: string): string =>
	firingMail(`Monitor “${record.name}” fired, but ${to} could not be woken`, `[monitor ${record.name}] fired, but ${to} could not be woken: ${monitorSummary(reason)}\n${MONITOR_HINT}`);

export const slackAgainMail = (record: Pick<CheckMonitor, "name">): string =>
	`[monitor ${record.name}] is watching Slack again: the station now reads your Slack login itself, so the refused command is gone.`;

const LOGIN_REFUSED = "mcp-auth.json was refused";

const isLoginRefused = (record: CheckMonitor): boolean =>
	record.paused?.reason.includes(LOGIN_REFUSED) === true && slackWatchOfSource(record.source) !== undefined;

const resumed = (record: CheckMonitor): CheckMonitor => {
	const { paused: _paused, ...rest } = record;
	return { ...rest, consecutiveFailures: 0 };
};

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
	"new-head": "a new head",
	"ci-green-at-head": "CI green at head",
	"bot-approved-at-head": "bot approval at head",
};

const requirementsWordOf = (require: readonly PrRequirement[]): string => require.map((requirement) => REQUIREMENT_WORDS[requirement]).join(" and ");

const LATE_AFTER_MS = 10 * 60_000;

const timerSummaryOf = (record: TimerMonitor, now: number): string =>
	now - Date.parse(record.timer.dueAt) > LATE_AFTER_MS ? `late since ${record.timer.dueAt}` : `next at ${record.timer.dueAt}`;

export const MONITOR_EVERY_MS = 30_000;

const WHEN_WORDS: Readonly<Record<MonitorWhen, string>> = {
	change: "on a change",
	"turns-alert": "when it turns alert",
	"every-alert": "on every alert",
	never: "never",
};

const thenWordsOf = (then: MonitorThen): string => {
	if (then.kind === "mail") return "mail";
	if (then.kind === "wake") return `wake ${then.to}`;
	return `run ${then.action.replace(/^actions\./, "")}`;
};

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
	firedAt: record.firedAt ?? null,
	next: nextCheckOf(record),
	when: checkWhenOf(record),
	then: thenWordsOf(record.then),
	recent: record.recent ?? [],
});

const waitingFactOf = (record: Exclude<MonitorRecord, CheckMonitor>, summary: string, when: string, then: string, next: string | null): MonitorFact => ({
	id: record.id,
	name: record.name,
	...opt("description", record.description),
	enabled: true,
	status: "pending",
	summary,
	at: null,
	runs: 0,
	ran: null,
	failures: 0,
	alertedAt: null,
	firedAt: null,
	next,
	when,
	then,
	recent: [],
});

export const factOf = (record: MonitorRecord, now: number): MonitorFact => {
	if (isCheckMonitor(record)) return checkFactOf(record);
	if (record.kind === "timer") return waitingFactOf(record, timerSummaryOf(record, now), timerWhenOf(record), "mail", record.timer.dueAt);
	return waitingFactOf(record, `waits on ${requirementsWordOf(record.pr.require)}`, `${prsWordOf(record.pr.prs)} reach ${requirementsWordOf(record.pr.require)}`, thenWordsOf(record.then), null);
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
	timeoutMs: number;
	previous: MonitorPrevious | undefined;
	cwd: string | undefined;
	stop: AbortSignal;
};

export interface MonitorRunner {
	attempt(tend: MonitorTend, source: string, options: MonitorAttempt): Promise<MonitorRun>;
	tick(tend: MonitorTend, stop: AbortSignal): Promise<MonitorFacts>;
}

export const createMonitorRunner = ({
	store,
	roster,
	runnerFor,
	invokerFor,
	clock,
	fetch: fetcher,
	slackLogin,
}: {
	store: MonitorStore;
	roster: Pick<WorkerRoster, "entries">;
	runnerFor(tend: MonitorTend): ManagedCommandRunner;
	invokerFor(tend: MonitorTend): MonitorInvoke;
	clock: KitTimers;
	fetch: typeof globalThis.fetch;
	slackLogin: SlackLogin;
}): MonitorRunner => {
	const acting = new Set<string>();
	const stampNow = (): string => new Date(clock.now()).toISOString();
	type Held = { source: string; check: CompiledCheck };
	const compiled = new Map<string, Held>();
	type Plan = { source: string; input(): Promise<SlackRunInput | null> };
	const planOf = (source: string): Plan => {
		const watch = slackWatchOfSource(source);
		if (watch === undefined) return { source, input: async () => null };
		return { source: slackWatchSource(watch), input: async () => ({ token: await slackTokenOf(slackLogin) }) };
	};
	const checkFor = (record: CheckMonitor, source: string): CompiledCheck => {
		const standing = compiled.get(record.id);
		if (standing !== undefined && standing.source === source) return standing.check;
		const check = compileMonitor(source);
		compiled.set(record.id, { source, check });
		return check;
	};

	const attemptWith = async (tend: MonitorTend, check: CompiledCheck, plan: Plan, { owner, timeoutMs, previous, cwd, stop }: MonitorAttempt): Promise<MonitorRun> => {
		const runner = runnerFor(tend);
		const input = await plan.input();
		return runMonitorOnce(
			check,
			{
				isolate: (input) => tend.isolate.run(input),
				run: async (argv, options) => {
					const at = options.cwd ?? cwd;
					const left = await admitCommand(tend, { owner, argv, cwd: at, timeoutMs: options.timeoutMs, signal: options.signal, clock });
					if (options.signal.aborted) throw new Error(`${argv.join(" ")} did not start: the monitor stopped while it was judged.`);
					return runner.run(argv, {
						...opt("cwd", at),
						timeoutMs: left,
						signal: options.signal,
						source: "monitor",
					});
				},
				previous,
				input,
				clock,
				fetch: fetcher,
			},
			timeoutMs,
			stop,
		);
	};

	const attempt: MonitorRunner["attempt"] = (tend, source, options) => {
		const plan = planOf(source);
		return attemptWith(tend, compileMonitor(plan.source), plan, options);
	};

	const runOne = async (tend: MonitorTend, record: CheckMonitor, entry: RosterEntry | undefined, stop: AbortSignal): Promise<void> => {
		const started = clock.now();
		const at = new Date(started).toISOString();
		const plan = planOf(record.source);
		const run = async (): Promise<MonitorRun> =>
			attemptWith(tend, checkFor(record, plan.source), plan, {
				owner: record.sessionId,
				timeoutMs: record.timeoutSeconds * 1_000,
				previous: previousOf(record),
				cwd: workspaceCwdOf(entry),
				stop,
			});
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
			...opt("firedAt", outcome.isTriggered ? at : current.firedAt),
		}, outcome.last);
		const then = record.then;
		if (outcome.isTriggered && then.kind === "wake") {
			await store.patchCheck(record.id, ran);
			await tend.sessions.send({ id: then.to, body: wakeMail(record, then.body, outcome.last), delivery: "steer", when: "now", tags: [MONITOR_TAG], requestId: `monitor-wake-${record.id}-${started}` }).catch((error: unknown) =>
				quietly(tend.sessions.send({ id: record.sessionId, body: unwokenMail(record, then.to, messageOf(error)), delivery: "steer", when: "now", tags: [MONITOR_TAG], requestId: `monitor-unwoken-${record.id}-${started}` })));
			return;
		}
		if (!outcome.isTriggered || then.kind !== "act") {
			await store.patchCheck(record.id, ran);
			if (outcome.mail !== undefined) await quietly(tend.sessions.send({ id: record.sessionId, body: outcome.mail, delivery: "steer", when: "now", tags: [MONITOR_TAG], requestId: `monitor-${record.id}-${started}` }));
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
		if (isRefused) await quietly(tend.sessions.send({ id: record.sessionId, body: refusedMail(record, then.action, acted.summary), delivery: "steer", when: "now", tags: [MONITOR_TAG], requestId: `monitor-refused-${record.id}-${Date.parse(acted.at)}` }));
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
		await quietly(tend.sessions.send({ id: record.sessionId, body: interruptedMail(record, then.action), delivery: "steer", when: "now", tags: [MONITOR_TAG], requestId: `monitor-interrupted-${record.id}-${Date.parse(at)}` }));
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
		const again = records.filter(isLoginRefused);
		await Promise.allSettled(again.map(async (record) => {
			await store.patchCheck(record.id, resumed);
			await quietly(tend.sessions.send({ id: record.sessionId, body: slackAgainMail(record), delivery: "steer", when: "now", requestId: `monitor-slack-again-${record.id}` }));
		}));
		const fresh = new Map(again.map((record) => [record.id, resumed(record)]));
		await Promise.allSettled(
			records.map((record) => fresh.get(record.id) ?? record).filter(isRunnable).map((record) => runOne(tend, record, record.slot === undefined ? undefined : live.get(record.slot), stop)),
		);
		return Object.fromEntries(
			[...groupBy((await store.list()).filter((record) => record.slot !== undefined), (record) => record.slot!)].flatMap(([slot, held]) => {
				const sessionId = live.get(slot)?.sessionId;
				return sessionId === undefined ? [] : [[sessionId, held.map((record) => factOf(record, clock.now()))]];
			}),
		);
	};


	return { attempt, tick };
};
