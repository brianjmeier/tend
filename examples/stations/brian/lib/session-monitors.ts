import { createHash } from "node:crypto";

import { messageOf } from "./errors";
import { dueTimers, headsAtArming, prLine, prMail, prWatchMatches, type PrHead, type PrMatch } from "./monitor-kinds";
import {
	isOwnedBy,
	PR_REQUIREMENTS,
	validMonitorName,
	type MonitorOwner,
	type MonitorRecord,
	type MonitorStore,
	type MonitorThen,
	type PrMonitor,
	type PrRequirement,
	type TimerMonitor,
} from "./worker-monitors";

export type MonitorMail = { id: string; body: string; delivery: "steer"; when: "now"; requestId: string };

export const wakeAtInput = {
	name: { type: "string", description: "1–40 lowercase letters, digits and hyphens; unique among your monitors." },
	at: { type: "string", optional: true, description: "When it first wakes you: a time with its offset, e.g. 2026-10-23T09:00:00-07:00. Omit to start everyMinutes from now." },
	everyMinutes: { type: "number", optional: true, description: "Whole minutes between wakes after the first; omit to wake you once." },
	description: { type: "string", optional: true, description: "What to do when it wakes you; the mail repeats it." },
} as const;

export type WakeAtInput = { name: string; at?: string; everyMinutes?: number; description?: string };

export type WatchPrsInput = { name: string; prs: readonly string[]; require: readonly string[]; description?: string; then?: MonitorThen };

export type MonitorFailure = { id: string; message: string };

/** Whether the owner may call an action now, asked before a monitor that acts is armed. */
export type MonitorActionCheck = (as: string, operation: string, input: Record<string, unknown>) => Promise<{ ok: true } | { ok: false; refusal: string }>;

/** Where a PR watch reads the heads it starts from: the station's last read
 *  of each PR, and GitHub's current heads for the named PRs in one read. */
export type ArmingHeads = {
	lastRead: () => Promise<readonly Pick<PrHead, "number" | "head">[]>;
	live: (prs: readonly number[]) => Promise<ReadonlyMap<number, string>>;
};

/** How a pass reaches sessions: mail one, or call an action as one. */
export type MonitorReach = {
	send: (mail: MonitorMail) => Promise<unknown>;
	invoke: (as: string, operation: string, input: Record<string, unknown>) => Promise<unknown>;
};

export const MONITOR_NAME_SHAPE = "A monitor name is 1–40 characters of lowercase letters, digits and hyphens, starting with a letter or digit.";

const PR_SHAPE = 'prs is a list of PR numbers ("12" or "#12"), or ["open"] for every open pull request, including ones opened later.';

const MINUTE = 60_000;

const nameOf = (name: string): string => {
	if (!validMonitorName(name)) throw new Error(MONITOR_NAME_SHAPE);
	return name;
};

const everyOf = (everyMinutes: number | undefined): number | undefined => {
	if (everyMinutes === undefined) return undefined;
	if (!Number.isSafeInteger(everyMinutes) || everyMinutes < 1) throw new Error("everyMinutes is a whole number of minutes, 1 or more.");
	return everyMinutes;
};

const atOf = (at: string | undefined, now: number): number | undefined => {
	if (at === undefined) return undefined;
	const instant = Date.parse(at);
	if (!Number.isFinite(instant)) throw new Error(`at is a time with its offset, like 2026-10-23T09:00:00-07:00; ${at} is not one.`);
	if (instant <= now) throw new Error(`${at} has passed; give a time still ahead.`);
	return instant;
};

const prsOf = (prs: readonly string[]): number[] | "open" => {
	if (prs.length === 1 && prs[0] === "open") return "open";
	const numbers = prs.map((pr) => (/^#?[1-9]\d*$/.test(pr) ? Number(pr.replace(/^#/, "")) : Number.NaN));
	if (numbers.length === 0 || numbers.some((pr) => !Number.isSafeInteger(pr))) throw new Error(PR_SHAPE);
	return [...new Set(numbers)];
};

const isRequirement = (value: string): value is PrRequirement => PR_REQUIREMENTS.some((requirement) => requirement === value);

const requireOf = (require: readonly string[]): PrRequirement[] => {
	if (require.length === 0 || !require.every(isRequirement)) throw new Error(`require lists one or more of ${PR_REQUIREMENTS.join(", ")}.`);
	return [...new Set(require)];
};

const keyOf = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 16);

/** The monitors a session holds on a station: timers that wake it and PR
 *  watches that mail it once per head. Arming checks the shape and the
 *  owner's cap; each station pass mails what is due, as its owner's own mail
 *  revives a resting session, and lets go of monitors whose owner left. */
export const createSessionMonitors = ({
	store,
	now,
	newId,
}: {
	store: MonitorStore;
	now: () => number;
	newId: () => string;
}) => {
	const stamp = (): string => new Date(now()).toISOString();
	const base = (owner: MonitorOwner, name: string, description: string | undefined) => {
		const at = stamp();
		return {
			id: newId(),
			sessionId: owner.sessionId,
			name: nameOf(name),
			...(description === undefined ? {} : { description }),
			createdAt: at,
			updatedAt: at,
			...(owner.slot === undefined ? {} : { slot: owner.slot }),
		};
	};
	const wakeAt = async (owner: MonitorOwner, input: WakeAtInput): Promise<{ monitorId: string; name: string; dueAt: string }> => {
		const every = everyOf(input.everyMinutes);
		const at = atOf(input.at, now());
		if (at === undefined && every === undefined) throw new Error("Give at, everyMinutes or both: at is when it first wakes you, everyMinutes how often it wakes you after.");
		const dueAt = new Date(at ?? now() + every! * MINUTE).toISOString();
		const record: TimerMonitor = {
			...base(owner, input.name, input.description),
			kind: "timer",
			timer: { ...(at === undefined ? {} : { at: new Date(at).toISOString() }), ...(every === undefined ? {} : { everyMinutes: every }), dueAt },
		};
		await store.add(record);
		return { monitorId: record.id, name: record.name, dueAt };
	};

	const refusalToAct = async (owner: MonitorOwner, prs: number[] | "open", then: MonitorThen, check: MonitorActionCheck): Promise<string | null> => {
		if (then.kind === "wake") return "A PR watch mails you or acts; only a check monitor wakes another session.";
		if (then.kind !== "act") return null;
		if (prs === "open") return 'A PR watch that acts names its PRs; watch ["open"] with a mail instead.';
		for (const pr of prs) {
			const answer = await check(owner.sessionId, then.action, { ...then.input, pr });
			if (!answer.ok) return `A PR watch acts only through an action you may call now; ${then.action} on #${pr} would be refused: ${answer.refusal}`;
		}
		return null;
	};

	const liveOrNull = async (prs: number[] | "open", heads: ArmingHeads): Promise<{ live: ReadonlyMap<number, string> | null; failure: string | null }> => {
		if (prs === "open") return { live: null, failure: null };
		try {
			return { live: await heads.live(prs), failure: null };
		} catch (error) {
			return { live: null, failure: messageOf(error) };
		}
	};

	const watchPrs = async (owner: MonitorOwner, input: WatchPrsInput, check: MonitorActionCheck, heads: ArmingHeads): Promise<{ monitorId: string; name: string; warning?: string }> => {
		const prs = prsOf(input.prs);
		const require = requireOf(input.require);
		const then = input.then ?? { kind: "mail" as const };
		const refusal = await refusalToAct(owner, prs, then, check);
		if (refusal !== null) throw new Error(refusal);
		const { live, failure } = await liveOrNull(prs, heads);
		const record: PrMonitor = {
			...base(owner, input.name, input.description),
			kind: "pr",
			pr: { prs, require, firedHeads: {}, ...headsAtArming(prs, await heads.lastRead(), live) },
			then,
		};
		await store.add(record);
		const seen = Object.entries(record.pr.staleHeads).map(([pr, head]) => prLine({ pr: Number(pr), head })).join(", ");
		return failure === null
			? { monitorId: record.id, name: record.name }
			: { monitorId: record.id, name: record.name, warning: `GitHub's current heads could not be read (${failure}), so the heads last read${seen === "" ? "" : ` (${seen})`} count as seen: the watch fires only once a PR's head changes.` };
	};

	const listFor = async (owner: MonitorOwner): Promise<MonitorRecord[]> => (await store.list()).filter((record) => isOwnedBy(record, owner));

	const remove = async (owner: MonitorOwner, monitorId: string): Promise<{ removed: string }> => {
		const record = (await store.list()).find((candidate) => candidate.id === monitorId);
		if (record === undefined || !isOwnedBy(record, owner)) throw new Error(`You hold no monitor ${monitorId}.`);
		await store.remove(record.id);
		return { removed: record.id };
	};

	const settleTimer = (fired: { record: TimerMonitor; next: TimerMonitor | null }) =>
		store.mutate((records) => ({
			records: records.flatMap((record) => {
				if (record.id !== fired.record.id || record.kind !== "timer" || record.timer.dueAt !== fired.record.timer.dueAt) return [record];
				return fired.next === null ? [] : [{ ...fired.next, updatedAt: stamp() }];
			}),
			result: undefined,
		}));

	const markFired = (match: PrMatch) =>
		store.mutate((records) => ({
			records: records.map((record) => record.id === match.record.id && record.kind === "pr"
				? { ...record, pr: { ...record.pr, firedHeads: { ...record.pr.firedHeads, ...Object.fromEntries(match.matched.map(({ pr, head }) => [String(pr), head])) } } }
				: record),
			result: undefined,
		}));

	const acted = async ({ invoke }: MonitorReach, record: PrMonitor, matched: PrMatch["matched"][number]): Promise<string> => {
		if (record.then.kind !== "act") return prLine(matched);
		const { action, input } = record.then;
		return invoke(record.sessionId, action, { ...input, pr: matched.pr }).then(
			() => `${prLine(matched)}: ran ${action}`,
			(error: unknown) => `${prLine(matched)}: ${action} was refused: ${messageOf(error)}`,
		);
	};

	const firePr = async (reach: MonitorReach, match: PrMatch): Promise<void> => {
		const requestId = `monitor-${match.record.id}-${keyOf(match.matched.map(prLine).join(","))}`;
		if (match.record.then.kind === "act") await markFired(match);
		const lines: string[] = [];
		for (const matched of match.matched) lines.push(await acted(reach, match.record, matched));
		await reach.send({ id: match.record.sessionId, body: prMail(match.record, lines), delivery: "steer", when: "now", requestId });
		if (match.record.then.kind !== "act") await markFired(match);
	};

	const attempt = async (id: string, failures: MonitorFailure[], run: () => Promise<void>): Promise<void> => {
		try {
			await run();
		} catch (error) {
			failures.push({ id, message: messageOf(error) });
		}
	};

	/** One station pass: drop the monitors of owners no longer on the board,
	 *  mail each timer due, and each PR watch newly met by the PRs as read. */
	const pass = async (reach: MonitorReach, liveSessions: readonly string[], prs?: readonly PrHead[]): Promise<MonitorFailure[]> => {
		const live = new Set(liveSessions);
		const records = await store.mutate((held) => {
			const kept = held.filter((record) => record.slot !== undefined || live.has(record.sessionId));
			return { records: kept, result: kept };
		});
		const failures: MonitorFailure[] = [];
		for (const fired of dueTimers(records, now())) {
			await attempt(fired.record.id, failures, async () => {
				await reach.send({ id: fired.record.sessionId, body: fired.body, delivery: "steer", when: "now", requestId: `monitor-${fired.record.id}-${Date.parse(fired.record.timer.dueAt)}` });
				await settleTimer(fired);
			});
		}
		for (const match of prs === undefined ? [] : prWatchMatches(records, prs)) await attempt(match.record.id, failures, () => firePr(reach, match));
		return failures;
	};

	return { wakeAt, watchPrs, listFor, remove, pass };
};

export type SessionMonitors = ReturnType<typeof createSessionMonitors>;
