import type { CiGap } from "./github";
import type { MonitorPrs, MonitorRecord, PrMonitor, PrRequirement, TimerMonitor } from "./worker-monitors";

/** A pull request as the PRs station last read it: its head and what holds there. */
export type PrHead = { number: number; head: string; isCiGreen: boolean; ciGap: CiGap; reviewBotVerdictAtHead: string | null };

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

const HOLDS: Readonly<Record<PrRequirement, (pr: PrHead, watched: MonitorPrs) => boolean>> = {
	"new-head": (pr, watched) => watched.armedHeads[String(pr.number)] !== pr.head,
	"ci-green-at-head": (pr) => pr.isCiGreen && pr.ciGap === "none",
	"bot-approved-at-head": (pr) => pr.reviewBotVerdictAtHead === "APPROVED",
};

const isWatched = (record: PrMonitor, pr: PrHead): boolean => record.pr.prs === "open" || record.pr.prs.includes(pr.number);

export type ArmedHeads = Pick<MonitorPrs, "armedHeads" | "staleHeads">;

/** The heads a watch starts from: each named PR's head on GitHub as it is
 *  armed, and the head the station last read when that one is older. Without
 *  a live head (the read failed, or the watch is on every open PR) the head
 *  last read counts as seen, so the watch waits for the next push. */
export const headsAtArming = (prs: number[] | "open", lastRead: readonly Pick<PrHead, "number" | "head">[], live: ReadonlyMap<number, string> | null): ArmedHeads => {
	const named = prs === "open" ? null : new Set(prs);
	const liveHeads = named === null || live === null ? [] : [...live].filter(([pr]) => named.has(pr));
	const armedHeads = Object.fromEntries(liveHeads.map(([pr, head]) => [String(pr), head]));
	const stale = lastRead.filter((read) => (named === null || named.has(read.number)) && armedHeads[String(read.number)] !== read.head);
	return { armedHeads, staleHeads: Object.fromEntries(stale.map((read) => [String(read.number), read.head])) };
};

/** The PRs this watch newly meets: every requirement holds at the PR's head,
 *  the head is not one superseded or seen when it was armed, and the watch
 *  has not fired for that head yet. */
export const prMatches = (prs: readonly PrHead[], record: PrMonitor): PrMatch["matched"] =>
	prs
		.filter((pr) => isWatched(record, pr)
			&& record.pr.staleHeads[String(pr.number)] !== pr.head
			&& record.pr.firedHeads[String(pr.number)] !== pr.head
			&& record.pr.require.every((requirement) => HOLDS[requirement](pr, record.pr)))
		.map((pr) => ({ pr: pr.number, head: pr.head }));

export const prWatchMatches = (records: readonly MonitorRecord[], prs: readonly PrHead[]): PrMatch[] =>
	records.filter(isPrWatch).map((record) => ({ record, matched: prMatches(prs, record) })).filter((match) => match.matched.length > 0);

export const prMail = (record: Pick<PrMonitor, "name" | "pr">, lines: readonly string[]): string =>
	[`[monitor ${record.name}] ${record.pr.require.join(" and ")}:`, ...lines.map((line) => `- ${line}`)].join("\n");

export const prLine = (matched: { pr: number; head: string }): string => `#${matched.pr} at ${matched.head.slice(0, 7)}`;
