import type { MonitorRecord, PrMonitor, PrRequirement, TimerMonitor } from "./worker-monitors";

/** A pull request as the PRs station last read it: its head and what holds there. */
export type PrHead = { number: number; head: string; isCiGreen: boolean; reviewBotVerdictAtHead: string | null };

export type FiredTimer = { record: TimerMonitor; body: string; next: TimerMonitor | null };

export type PrMatch = { record: PrMonitor; matched: { pr: number; head: string }[] };

const MINUTE = 60_000;

const isTimer = (record: MonitorRecord): record is TimerMonitor => record.kind === "timer";

const isPrWatch = (record: MonitorRecord): record is PrMonitor => record.kind === "pr";

const nextDue = (dueAt: number, everyMs: number, now: number): number => dueAt + everyMs * (Math.floor((now - dueAt) / everyMs) + 1);

export const timerMail = (record: Pick<TimerMonitor, "name" | "description">, now: number): string => {
	const it = `[monitor ${record.name}] it is ${new Date(now).toISOString()}`;
	return record.description === undefined ? it : `${it}: ${record.description}`;
};

/** Each timer due by now, the mail it sends, and what stands after it fires:
 *  a one-time timer is gone, a repeating one is next due on its own beat,
 *  once however many beats were missed. */
export const dueTimers = (records: readonly MonitorRecord[], now: number): FiredTimer[] =>
	records.filter(isTimer).filter((record) => Date.parse(record.timer.dueAt) <= now).map((record) => {
		const every = record.timer.everyMinutes;
		const next = every === undefined
			? null
			: { ...record, timer: { ...record.timer, dueAt: new Date(nextDue(Date.parse(record.timer.dueAt), every * MINUTE, now)).toISOString() } };
		return { record, body: timerMail(record, now), next };
	});

const HOLDS: Readonly<Record<PrRequirement, (pr: PrHead) => boolean>> = {
	"new-head": () => true,
	"ci-green-at-head": (pr) => pr.isCiGreen,
	"bot-approved-at-head": (pr) => pr.reviewBotVerdictAtHead === "APPROVED",
};

const isWatched = (record: PrMonitor, pr: PrHead): boolean => record.pr.prs === "open" || record.pr.prs.includes(pr.number);

/** The PRs this watch newly meets: every requirement holds at the PR's head,
 *  and the watch has not fired for that head yet. */
export const prMatches = (prs: readonly PrHead[], record: PrMonitor): PrMatch["matched"] =>
	prs
		.filter((pr) => isWatched(record, pr) && record.pr.firedHeads[String(pr.number)] !== pr.head && record.pr.require.every((requirement) => HOLDS[requirement](pr)))
		.map((pr) => ({ pr: pr.number, head: pr.head }));

export const prWatchMatches = (records: readonly MonitorRecord[], prs: readonly PrHead[]): PrMatch[] =>
	records.filter(isPrWatch).map((record) => ({ record, matched: prMatches(prs, record) })).filter((match) => match.matched.length > 0);

export const prMail = (record: Pick<PrMonitor, "name" | "pr">, lines: readonly string[]): string =>
	[`[monitor ${record.name}] ${record.pr.require.join(" and ")}:`, ...lines.map((line) => `- ${line}`)].join("\n");

export const prLine = (matched: { pr: number; head: string }): string => `#${matched.pr} at ${matched.head.slice(0, 7)}`;
