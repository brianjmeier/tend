import { AsyncLocalStorage } from "node:async_hooks";
import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { decodeLeaseBook, decodePushLog, leaseBookText, type Actor, type ArchivedHolder, type FeedEntry, type IdleHolder, type LeaseBook, type SessionHolder } from "./lib/pr-leases";
import { feedPath, keeperBookPath, keeperWorkdirPath, leaseBookPath, pushLogPath } from "./lib/lease-paths";
import { decodeKeeperBook, keeperBookText, type KeeperBook } from "./lib/pr-keeper";
import { branchOf, type RosterEntry } from "./lib/roster-entry";
import { checkoutBranchOf } from "./lib/checkout-branch";
import { stateRoot } from "./lib/private-state";
import { EXITED_GRACE_MS, isExited } from "./lib/session-life";
import type { LeaseIo, LeaseSessions } from "./leases";

export type LeaseFiles = { read(path: string): Promise<string | null>; write(path: string, text: string): Promise<void>; append(path: string, text: string): Promise<void>; list(directory: string): Promise<string[]> };

export const realLeaseFiles = (write: (path: string, text: string) => Promise<void>): LeaseFiles => ({
	read: async (path) => {
		try { return await readFile(path, "utf8"); } catch { return null; }
	},
	write,
	append: async (path, text) => {
		await mkdir(dirname(path), { recursive: true, mode: 0o700 });
		await appendFile(path, text, { mode: 0o600 });
	},
	list: async (directory) => {
		try { return await readdir(directory); } catch { return []; }
	},
});

export const keeperWorkdir = async (environment: Readonly<Record<string, string | undefined>>, project: string): Promise<string> => {
	const path = keeperWorkdirPath(environment, project);
	await mkdir(path, { recursive: true, mode: 0o700 });
	return path;
};

const globOf = (name: string) => new RegExp(`^${name.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
export const filedIn = async (files: Pick<LeaseFiles, "list">, root: string, pattern: string): Promise<boolean> => {
	const segments = pattern.split("/");
	const name = globOf(segments[segments.length - 1]!);
	return (await files.list(join(root, ...segments.slice(0, -1)))).some((entry) => name.test(entry));
};

const cwdOf = (entry: RosterEntry): string | null => (entry.workspace !== undefined && "cwd" in entry.workspace ? entry.workspace.cwd : null);

export type WorkerLife = { alive: boolean; conversation?: { status?: string } } | null;
export type WorkerStanding = "running" | "idle" | "exited" | "gone";
const RUNNING_STATUSES: readonly (string | undefined)[] = [undefined, "running", "compacting", "stopping", "waiting"];
const isRunning = (life: NonNullable<WorkerLife>): boolean => RUNNING_STATUSES.includes(life.conversation?.status);

type Rostered = RosterEntry & { sessionId: string };
const isStanding = (standing: WorkerStanding) => standing === "running" || standing === "idle";

export const leaseSessionsOf = async (
	files: Pick<LeaseFiles, "read">,
	workers: readonly RosterEntry[],
	own: readonly { id: string; callsign: string }[],
	standingOf: (sessionId: string) => Promise<WorkerStanding>,
	idleSinceOf: (sessionId: string) => string,
	held: readonly SessionHolder[],
): Promise<LeaseSessions> => {
	const withSession = workers.filter((entry): entry is Rostered => entry.sessionId !== undefined);
	const rostered = withSession.filter((entry) => entry.archived !== true);
	const judged = await Promise.all(rostered.map(async (entry) => ({ entry, standing: await standingOf(entry.sessionId) })));
	const standing = judged.filter((each) => isStanding(each.standing)).map((each) => each.entry);
	const holderOf = (entry: Rostered): SessionHolder => ({ kind: "session", id: entry.sessionId, name: entry.slot });
	const ownHolders = own.map((session): SessionHolder => ({ kind: "session", id: session.id, name: session.callsign }));
	const known = new Set([...rostered.map((entry) => entry.sessionId), ...own.map((session) => session.id)]);
	const outside = (await Promise.all(held.filter((holder) => !known.has(holder.id)).map(async (holder) => (isStanding(await standingOf(holder.id)) ? [holder] : [])))).flat();
	const alive = [...standing.map(holderOf), ...ownHolders, ...outside];
	const supervisorOf = (entry: RosterEntry): SessionHolder | null => (entry.supervisor === null ? null : (alive.find((each) => each.id === entry.supervisor) ?? null));
	const idle = judged.filter((each) => each.standing === "idle").map(({ entry }): IdleHolder => ({
		session: holderOf(entry),
		state: entry.role === "background" ? "returned" : "resting",
		since: entry.rested?.at ?? idleSinceOf(entry.sessionId),
		said: entry.rested?.said ?? null,
		supervisor: supervisorOf(entry),
	}));
	const holding = new Set(held.map((holder) => holder.id));
	const archived = withSession.filter((entry) => entry.archived === true && holding.has(entry.sessionId)).map((entry): ArchivedHolder => ({ session: holderOf(entry), supervisor: supervisorOf(entry) }));
	const onBranches = (await Promise.all(standing.map(async (entry) => {
		const cwd = cwdOf(entry);
		const branches = [branchOf(entry.workspace), cwd === null ? null : await checkoutBranchOf(files, cwd)];
		return [...new Set(branches.filter((branch): branch is string => branch !== null))].map((branch) => ({ session: holderOf(entry), branch }));
	}))).flat();
	return { alive, exited: judged.filter((each) => each.standing === "exited").map((each) => holderOf(each.entry)), idle, archived, onBranches };
};

export const leaseIoOf = (seams: {
	station: string;
	environment: Readonly<Record<string, string | undefined>>;
	files: LeaseFiles;
	workers: () => Promise<readonly RosterEntry[]>;
	life: (sessionId: string) => Promise<WorkerLife>;
	now: () => number;
	own: () => readonly { id: string; callsign: string }[];
	send: (to: string, body: string, requestId: string) => Promise<void>;
	wakeKeeper: LeaseIo["wakeKeeper"];
}): LeaseIo => {
	const path = leaseBookPath(seams.environment);
	let tail: Promise<unknown> = Promise.resolve();
	const keepersPath = keeperBookPath(seams.environment);
	const book = async (): Promise<LeaseBook> => decodeLeaseBook(await seams.files.read(path));
	const keepers = async (): Promise<KeeperBook> => decodeKeeperBook(await seams.files.read(keepersPath));
	const acting = new AsyncLocalStorage<Actor>();
	const exitedSince = new Map<string, number>();
	const idleSeen = new Map<string, string>();
	const standingOf = async (sessionId: string): Promise<WorkerStanding> => {
		const life = await seams.life(sessionId);
		if (life === null) return "gone";
		if (!isExited(life)) {
			exitedSince.delete(sessionId);
			if (isRunning(life)) {
				idleSeen.delete(sessionId);
				return "running";
			}
			if (!idleSeen.has(sessionId)) idleSeen.set(sessionId, new Date(seams.now()).toISOString());
			return "idle";
		}
		const since = exitedSince.get(sessionId) ?? seams.now();
		exitedSince.set(sessionId, since);
		return seams.now() - since < EXITED_GRACE_MS ? "running" : "exited";
	};
	const idleSinceOf = (sessionId: string): string => idleSeen.get(sessionId)!;
	const settle: LeaseIo["settle"] = (change) => {
		const task = tail.then(async () => {
			const [before, keptBefore] = await Promise.all([book(), keepers()]);
			const { book: after, keepers: kept, result } = change(before, keptBefore);
			if (leaseBookText(after) !== leaseBookText(before)) await seams.files.write(path, leaseBookText(after));
			if (keeperBookText(kept) !== keeperBookText(keptBefore)) await seams.files.write(keepersPath, keeperBookText(kept));
			return result;
		});
		tail = task.catch(() => undefined);
		return task;
	};
	return {
		station: seams.station,
		book,
		keepers,
		settle,
		mutate: (change) => settle((before, kept) => ({ ...change(before), keepers: kept })),
		wakeKeeper: seams.wakeKeeper,
		feed: async (project, entries) => {
			if (entries.length > 0) await seams.files.append(feedPath(seams.environment, project), entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
		},
		feedOf: async (project) => ((await seams.files.read(feedPath(seams.environment, project))) ?? "").split("\n").filter((line) => line !== "").map((line) => JSON.parse(line) as FeedEntry),
		sessions: async () => {
			const holders = (await book()).leases.flatMap((lease) => (lease.holder?.kind === "session" ? [lease.holder] : []));
			return leaseSessionsOf(seams.files, await seams.workers(), seams.own(), standingOf, idleSinceOf, holders);
		},
		pushes: async () => decodePushLog(await seams.files.read(pushLogPath(seams.environment))),
		tell: ({ to, body, requestId }) => seams.send(to, body, requestId),
		actingAs: (actor, run) => acting.run(actor, run),
		actor: () => acting.getStore() ?? null,
		filed: (pattern) => filedIn(seams.files, stateRoot(seams.environment, "workers"), pattern),
	};
};
