import { AsyncLocalStorage } from "node:async_hooks";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";

import { decodeLeaseBook, decodePushLog, leaseBookText, type Actor, type FeedEntry, type LeaseBook, type SessionHolder } from "./lib/pr-leases";
import { feedPath, leaseBookPath, pushLogPath } from "./lib/lease-paths";
import { branchOf, type RosterEntry } from "./lib/roster-entry";
import { checkoutBranchOf } from "./lib/checkout-branch";
import type { LeaseIo, LeaseSessions } from "./leases";

export type LeaseFiles = { read(path: string): Promise<string | null>; write(path: string, text: string): Promise<void>; append(path: string, text: string): Promise<void> };

export const realLeaseFiles = (write: (path: string, text: string) => Promise<void>): LeaseFiles => ({
	read: async (path) => {
		try { return await readFile(path, "utf8"); } catch { return null; }
	},
	write,
	append: async (path, text) => {
		await mkdir(dirname(path), { recursive: true, mode: 0o700 });
		await appendFile(path, text, { mode: 0o600 });
	},
});

const cwdOf = (entry: RosterEntry): string | null => (entry.workspace !== undefined && "cwd" in entry.workspace ? entry.workspace.cwd : null);

export const leaseSessionsOf = async (files: Pick<LeaseFiles, "read">, workers: readonly RosterEntry[], own: readonly { id: string; callsign: string }[]): Promise<LeaseSessions> => {
	const standing = workers.filter((entry): entry is RosterEntry & { sessionId: string } => entry.sessionId !== undefined && entry.archived !== true);
	const holderOf = (entry: RosterEntry & { sessionId: string }): SessionHolder => ({ kind: "session", id: entry.sessionId, name: entry.slot });
	const onBranches = (await Promise.all(standing.map(async (entry) => {
		const cwd = cwdOf(entry);
		const branches = [branchOf(entry.workspace), cwd === null ? null : await checkoutBranchOf(files, cwd)];
		return [...new Set(branches.filter((branch): branch is string => branch !== null))].map((branch) => ({ session: holderOf(entry), branch }));
	}))).flat();
	return { alive: [...standing.map(holderOf), ...own.map((session): SessionHolder => ({ kind: "session", id: session.id, name: session.callsign }))], onBranches };
};

export const leaseIoOf = (seams: {
	station: string;
	environment: Readonly<Record<string, string | undefined>>;
	files: LeaseFiles;
	workers: () => Promise<readonly RosterEntry[]>;
	own: () => readonly { id: string; callsign: string }[];
	send: (to: string, body: string, requestId: string) => Promise<void>;
}): LeaseIo => {
	const path = leaseBookPath(seams.environment);
	let tail: Promise<unknown> = Promise.resolve();
	const book = async (): Promise<LeaseBook> => decodeLeaseBook(await seams.files.read(path));
	const acting = new AsyncLocalStorage<Actor>();
	return {
		station: seams.station,
		book,
		mutate: (change) => {
			const task = tail.then(async () => {
				const before = await book();
				const { book: after, result } = change(before);
				if (leaseBookText(after) !== leaseBookText(before)) await seams.files.write(path, leaseBookText(after));
				return result;
			});
			tail = task.catch(() => undefined);
			return task;
		},
		feed: async (project, entries) => {
			if (entries.length > 0) await seams.files.append(feedPath(seams.environment, project), entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
		},
		feedOf: async (project) => ((await seams.files.read(feedPath(seams.environment, project))) ?? "").split("\n").filter((line) => line !== "").map((line) => JSON.parse(line) as FeedEntry),
		sessions: async () => leaseSessionsOf(seams.files, await seams.workers(), seams.own()),
		pushes: async () => decodePushLog(await seams.files.read(pushLogPath(seams.environment))),
		tell: ({ to, body, requestId }) => seams.send(to, body, requestId),
		actingAs: (actor, run) => acting.run(actor, run),
		actor: () => acting.getStore() ?? null,
	};
};
