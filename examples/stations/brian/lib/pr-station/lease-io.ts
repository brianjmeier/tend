import { AsyncLocalStorage } from "node:async_hooks";
import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { decodeLeaseBook, isFeedEntry, leaseBookText, readPushLog, type Actor, type Cause, type ArchivedHolder, type Holder, type IdleHolder, type LeaseBook, type SessionHolder, type SupervisedHolder, type CheckoutGap } from "../pr-leases";
import { feedPath, keeperBookPath, keeperWorkdirPath, leaseBookPath, pushLogPath } from "../lease-paths";
import { decodeKeeperBook, keeperBookText, type KeeperBook } from "../pr-keeper";
import { branchOf, launchOf, type RosterEntry } from "../roster-entry";
import { checkoutBranchOf } from "../checkout-branch";
import { damagedLinesWords, jsonLinesText, onceEach, readJsonLines } from "../json-lines";
import { stateRoot } from "../private-state";
import { EXITED_GRACE_MS, hasStopped } from "../session-life";
import type { BranchHead, LeaseIo, LeaseSessions } from "./leases";
import type { LeaseCandidate } from "./lease-targets";
import type { PrWorker } from "./push-notice";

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

export type LeaseGit = (argv: readonly string[], cwd: string, timeoutMs: number) => Promise<{ exitCode: number; stdout: string }>;
export type Holding = { holder: SessionHolder; branch: string; head: string };
export type Gap = { ahead: number | null; behind: number | null };
export type GapOf = (sessionId: string, cwd: string, branch: string, head: string) => Promise<Gap>;
const LOCAL_GIT_MS = 15_000;
const FETCH_HEAD_MS = 20_000;
const UNKNOWN_GAP: Gap = { ahead: null, behind: null };

export const checkoutGapVia = (git: LeaseGit, stampOf: (sessionId: string) => string | null): GapOf => {
	const counted = new Map<string, Gap>();
	const failed = { exitCode: 1, stdout: "" };
	const run = (argv: readonly string[], cwd: string, timeoutMs: number) => git(argv, cwd, timeoutMs).catch(() => failed);
	const hasCommit = async (cwd: string, head: string) => (await run(["cat-file", "-e", `${head}^{commit}`], cwd, LOCAL_GIT_MS)).exitCode === 0;
	const countOf = async (cwd: string, from: string, not: string): Promise<number | null> => {
		const result = await run(["rev-list", "--count", from, "--not", not], cwd, LOCAL_GIT_MS);
		const count = Number.parseInt(result.stdout.trim(), 10);
		return result.exitCode === 0 && Number.isInteger(count) ? count : null;
	};
	return async (sessionId, cwd, branch, head) => {
		const stamp = stampOf(sessionId);
		const key = [sessionId, cwd, branch, head, stamp ?? ""].join("\0");
		const known = stamp === null ? undefined : counted.get(key);
		if (known !== undefined) return known;
		if (!(await hasCommit(cwd, head))) {
			await run(["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "origin", head], cwd, FETCH_HEAD_MS);
			if (!(await hasCommit(cwd, head))) return UNKNOWN_GAP;
		}
		const local = `refs/heads/${branch}`;
		const gap = { ahead: await countOf(cwd, local, head), behind: await countOf(cwd, head, local) };
		if (stamp !== null && gap.ahead !== null && gap.behind !== null) counted.set(key, gap);
		return gap;
	};
};

export type WorkerLife = { alive: boolean; conversation?: { status?: string; turnEnd?: { kind: string; code?: number | null } } } | null;
export type WorkerStanding = "running" | "idle" | "exited" | "gone";
const RUNNING_STATUSES: readonly (string | undefined)[] = [undefined, "running", "compacting", "stopping", "waiting"];
const isRunning = (life: NonNullable<WorkerLife>): boolean => RUNNING_STATUSES.includes(life.conversation?.status);

type Rostered = RosterEntry & { sessionId: string };
const isStanding = (standing: WorkerStanding) => standing === "running" || standing === "idle";

export type OwnSession = { id: string; callsign: string; displayName?: string; refs?: readonly { kind: string; id: string }[]; parentId?: string };

const nameOf = (id: string, ...names: readonly (string | null | undefined)[]): string | null => names.find((name): name is string => name !== undefined && name !== null && name !== "" && name !== id) ?? null;

const candidatesOf = (workers: readonly Rostered[], standing: readonly Rostered[], own: readonly OwnSession[]): LeaseCandidate[] => {
	const entryOf = (id: string) => workers.find((entry) => entry.sessionId === id);
	const isStood = (id: string) => entryOf(id) === undefined || standing.some((entry) => entry.sessionId === id);
	const ownCandidates = own.filter((session) => isStood(session.id)).flatMap((session): LeaseCandidate[] => {
		const entry = entryOf(session.id);
		const title = nameOf(session.id, entry?.named?.title, session.displayName);
		const name = nameOf(session.id, session.callsign, title);
		return name === null ? [] : [{ id: session.id, name, title, refs: [...(session.refs ?? []), ...(entry?.recipe?.refs ?? [])], supervisor: entry?.supervisor ?? session.parentId ?? null }];
	});
	const rostered = standing.filter((entry) => !own.some((session) => session.id === entry.sessionId)).flatMap((entry): LeaseCandidate[] => {
		const title = nameOf(entry.sessionId, entry.named?.title);
		return title === null ? [] : [{ id: entry.sessionId, name: title, title, refs: entry.recipe?.refs ?? [], supervisor: entry.supervisor }];
	});
	return [...ownCandidates, ...rostered];
};

export const leaseSessionsOf = async (
	files: Pick<LeaseFiles, "read">,
	workers: readonly RosterEntry[],
	own: readonly OwnSession[],
	standingOf: (sessionId: string) => Promise<WorkerStanding>,
	idleSinceOf: (sessionId: string) => string,
	holdings: readonly Holding[],
	heads: readonly BranchHead[],
	gapOf: GapOf,
): Promise<LeaseSessions> => {
	const held = holdings.map((holding) => holding.holder);
	const withSession = workers.filter((entry): entry is Rostered => entry.sessionId !== undefined);
	const rostered = withSession.filter((entry) => entry.archived !== true);
	const judged = await Promise.all(rostered.map(async (entry) => ({ entry, standing: await standingOf(entry.sessionId) })));
	const standing = judged.filter((each) => isStanding(each.standing)).map((each) => each.entry);
	const holderOf = (entry: Rostered): SessionHolder => ({ kind: "session", id: entry.sessionId, name: entry.slot });
	const ownHolders = own.map((session): SessionHolder => ({ kind: "session", id: session.id, name: session.callsign }));
	const known = new Set([...rostered.map((entry) => entry.sessionId), ...own.map((session) => session.id)]);
	const outsideJudged = await Promise.all(held.filter((holder) => !known.has(holder.id)).map(async (holder) => ({ holder, standing: await standingOf(holder.id) })));
	const outside = outsideJudged.filter((each) => isStanding(each.standing)).map((each) => each.holder);
	const alive = [...standing.map(holderOf), ...ownHolders, ...outside];
	const supervisorOf = (entry: RosterEntry): SessionHolder | null => (entry.supervisor === null ? null : (alive.find((each) => each.id === entry.supervisor) ?? null));
	const idle = judged.filter((each) => each.standing === "idle").map(({ entry }): IdleHolder => ({
		session: holderOf(entry),
		state: entry.role === "background" ? "returned" : "resting",
		since: entry.rested?.at ?? idleSinceOf(entry.sessionId),
		said: entry.rested?.said ?? null,
		supervisor: supervisorOf(entry),
	}));
	const gone = new Set([...judged.filter((each) => each.standing === "gone").map((each) => each.entry.sessionId), ...outsideJudged.filter((each) => each.standing === "gone").map((each) => each.holder.id)]);
	const isArchived = (holder: SessionHolder) => gone.has(holder.id) || withSession.some((entry) => entry.sessionId === holder.id && entry.archived === true);
	const archived = [...new Map(held.map((holder) => [holder.id, holder])).values()].filter(isArchived).map((holder): ArchivedHolder => {
		const entry = withSession.find((each) => each.sessionId === holder.id);
		return entry === undefined ? { session: holder, supervisor: null } : { session: holderOf(entry), supervisor: supervisorOf(entry) };
	});
	const exited = judged.filter((each) => each.standing === "exited").map(({ entry }): SupervisedHolder => ({ session: holderOf(entry), supervisor: supervisorOf(entry) }));
	const resting = new Set([...exited.map((each) => each.session.id), ...idle.map((each) => each.session.id)]);
	const onBranches = (await Promise.all(standing.map(async (entry) => {
		const cwd = cwdOf(entry);
		const branches = [branchOf(entry.workspace), cwd === null ? null : await checkoutBranchOf(files, cwd)];
		return [...new Set(branches.filter((branch): branch is string => branch !== null))].map((branch) => ({ session: holderOf(entry), branch }));
	}))).flat();
	const headOf = new Map(heads.map((each) => [each.branch, each.head]));
	const onLeased = onBranches.flatMap((on): Holding[] => {
		const head = headOf.get(on.branch);
		return head === undefined ? [] : [{ holder: on.session, branch: on.branch, head }];
	});
	const measured = [...new Map([...holdings.filter((holding) => resting.has(holding.holder.id)), ...onLeased].map((holding) => [`${holding.holder.id}\0${holding.branch}`, holding])).values()];
	const checkouts = (await Promise.all(measured.map(async (holding): Promise<CheckoutGap[]> => {
		const entry = rostered.find((each) => each.sessionId === holding.holder.id);
		const cwd = entry === undefined ? null : cwdOf(entry);
		if (cwd === null) return [];
		const gap = await gapOf(holding.holder.id, cwd, holding.branch, holding.head);
		return gap.ahead === 0 && gap.behind === 0 ? [] : [{ sessionId: holding.holder.id, branch: holding.branch, ...gap }];
	}))).flat();
	const workersOnPrs = standing.filter((entry) => !own.some((session) => session.id === entry.sessionId)).map((entry): PrWorker => ({
		session: holderOf(entry),
		supervisor: supervisorOf(entry),
		refs: launchOf(entry)?.refs ?? [],
		branches: onBranches.filter((on) => on.session.id === entry.sessionId).map((on) => on.branch),
	}));
	return { alive, exited, idle, archived, onBranches, checkouts, candidates: candidatesOf(withSession, standing, own), workers: workersOnPrs };
};

const withWorkerSessions = (book: LeaseBook, workers: readonly RosterEntry[]): LeaseBook => {
	const sessionOf = (holder: Holder | null): Holder | null => {
		if (holder?.kind !== "session" || workers.some((entry) => entry.sessionId === holder.id)) return holder;
		const entry = workers.find((each) => each.slot === holder.id && each.sessionId !== undefined);
		return entry === undefined ? holder : { kind: "session", id: entry.sessionId!, name: entry.slot };
	};
	return { version: 1, leases: book.leases.map((lease) => ({ ...lease, holder: sessionOf(lease.holder) })) };
};

export const leaseIoOf = (seams: {
	station: string;
	environment: Readonly<Record<string, string | undefined>>;
	files: LeaseFiles;
	workers: () => Promise<readonly RosterEntry[]>;
	life: (sessionId: string) => Promise<WorkerLife>;
	now: () => number;
	own: () => readonly OwnSession[];
	send: (to: string, body: string, requestId: string) => Promise<void>;
	wakeKeeper: LeaseIo["wakeKeeper"];
	git: LeaseGit;
	warn: (line: string) => void;
	answered: LeaseIo["answered"];
}): LeaseIo => {
	const path = leaseBookPath(seams.environment);
	let tail: Promise<unknown> = Promise.resolve();
	let feeding: Promise<unknown> = Promise.resolve();
	const warnOnce = onceEach(seams.warn);
	const feedLinesOf = (file: string, text: string | null) => {
		const read = readJsonLines(text ?? "", isFeedEntry);
		if (read.damaged > 0) warnOnce(damagedLinesWords(file, read.damaged, "feed"));
		return read;
	};
	const repaired = async (file: string): Promise<void> => {
		const text = await seams.files.read(file);
		if (text === null) return;
		const read = feedLinesOf(file, text);
		if (read.whole) return;
		await seams.files.write(`${file}.damaged-${new Date(seams.now()).toISOString().replace(/[:.]/g, "-")}`, text);
		await seams.files.write(file, jsonLinesText(read.entries));
	};
	const keepersPath = keeperBookPath(seams.environment);
	const parsedIn = async <T>(file: string, decode: (text: string | null) => T): Promise<T> => {
		const text = await seams.files.read(file);
		try {
			return decode(text);
		} catch (error) {
			if (error instanceof SyntaxError) throw new Error(`${file} is not JSON (${error.message}); move it aside and Fixers starts a fresh one.`);
			throw error;
		}
	};
	const book = (): Promise<LeaseBook> => parsedIn(path, decodeLeaseBook);
	const keepers = (): Promise<KeeperBook> => parsedIn(keepersPath, decodeKeeperBook);
	const acting = new AsyncLocalStorage<Actor>();
	const causing = new AsyncLocalStorage<Cause>();
	const exitedSince = new Map<string, number>();
	const idleSeen = new Map<string, string>();
	const standingOf = async (sessionId: string): Promise<WorkerStanding> => {
		const life = await seams.life(sessionId);
		if (life === null) return "gone";
		if (!hasStopped(life)) {
			exitedSince.delete(sessionId);
			if (life.alive && isRunning(life)) {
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
	const gapOf = checkoutGapVia(seams.git, (sessionId) => idleSeen.get(sessionId) ?? (exitedSince.has(sessionId) ? String(exitedSince.get(sessionId)) : null));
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
			if (entries.length === 0) return;
			const file = feedPath(seams.environment, project);
			const task = feeding.then(async () => {
				await repaired(file);
				await seams.files.append(file, jsonLinesText(entries));
			});
			feeding = task.catch(() => undefined);
			await task;
		},
		feedOf: async (project) => {
			const file = feedPath(seams.environment, project);
			return feedLinesOf(file, await seams.files.read(file)).entries;
		},
		sessions: async (heads) => {
			const workers = await seams.workers();
			const resolved = await settle((before, kept) => {
				const after = withWorkerSessions(before, workers);
				return { book: after, keepers: kept, result: after };
			});
			const holdings = resolved.leases.flatMap((lease): Holding[] => (lease.holder?.kind === "session" ? [{ holder: lease.holder, branch: lease.branch, head: lease.head }] : []));
			return leaseSessionsOf(seams.files, workers, seams.own(), standingOf, idleSinceOf, holdings, [...resolved.leases, ...heads], gapOf);
		},
		pushes: async () => {
			const file = pushLogPath(seams.environment);
			const read = readPushLog(await seams.files.read(file));
			if (read.damaged > 0) warnOnce(damagedLinesWords(file, read.damaged, "push log"));
			return read.records;
		},
		tell: ({ to, body, requestId }) => seams.send(to, body, requestId),
		actingAs: (actor, run) => acting.run(actor, run),
		actor: () => acting.getStore() ?? null,
		causedBy: (cause, run) => causing.run(cause, run),
		cause: () => causing.getStore() ?? null,
		answered: seams.answered,
		filed: (pattern) => filedIn(seams.files, stateRoot(seams.environment, "workers"), pattern),
	};
};
