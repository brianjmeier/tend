import { currentBranch } from "./git-branch";
import { pullRequestStateOf } from "./pull-request-state";
import type { ManagedCommandRunner } from "./managed-command";
import { githubNameOf, isManagedRepository, managedDefaultBranch, type ManagedRepositories } from "./managed-repositories";
import type { RosterEntry } from "./roster-entry";
import { isExited } from "./session-life";

export const PR_LOOKUP_INTERVAL_MS = 10 * 60_000;

/** Who archives a Worker whose PR merged or closed: the delegation itself,
 *  or the station, whose own retirement reads `hasFinishedPr`. */
export type FinishedPrs = "archive" | "station";

type BoardSession = { id: string; alive: boolean; conversation?: { status: string } };

type ArchivingTend = { sessions: { archive(id: string): Promise<void> } };

type CloneWorkspace = { cwd: string; repository: string };

const cloneOf = (entry: RosterEntry): CloneWorkspace | undefined =>
	entry.workspace?.mode === "isolated" || entry.workspace?.mode === "inherited" ? entry.workspace : undefined;

export const createFinishedPrArchive = ({ catalog, now, finishedPrs }: { catalog: ManagedRepositories; now: () => string; finishedPrs: FinishedPrs }) => {
	const lookedUpAt = new Map<string, number>();
	const finishedSessions = new Set<string>();

	const prRefOf = async (runner: ManagedCommandRunner, entry: RosterEntry, clone: CloneWorkspace): Promise<string | null> => {
		if (entry.done?.pr != null) return String(entry.done.pr);
		const branch = await currentBranch(runner, clone.cwd);
		return branch === null || branch === managedDefaultBranch(clone.repository, catalog) ? null : branch;
	};

	const finished = async (runner: ManagedCommandRunner, entry: RosterEntry, clone: CloneWorkspace): Promise<boolean> => {
		const ref = await prRefOf(runner, entry, clone);
		if (ref === null) return false;
		const state = await pullRequestStateOf(runner, githubNameOf(clone.repository, catalog), ref);
		return state === "MERGED" || state === "CLOSED";
	};

	const pass = async (tend: ArchivingTend, runner: ManagedCommandRunner, sessions: readonly BoardSession[], entries: readonly RosterEntry[]): Promise<void> => {
		const at = Date.parse(now());
		const board = new Map(sessions.map((session) => [session.id, session]));
		for (const entry of entries) {
			const session = entry.sessionId === undefined ? undefined : board.get(entry.sessionId);
			const clone = cloneOf(entry);
			if (session === undefined || entry.archived === true || clone === undefined || !isExited(session)) continue;
			if (!isManagedRepository(clone.repository, catalog)) continue;
			const last = lookedUpAt.get(entry.slot);
			if (last !== undefined && at - last < PR_LOOKUP_INTERVAL_MS) continue;
			lookedUpAt.set(entry.slot, at);
			const done = await finished(runner, entry, clone).catch(() => false);
			if (done) finishedSessions.add(session.id);
			if (done && finishedPrs === "archive") await tend.sessions.archive(session.id).catch(() => undefined);
		}
	};

	/** Whether the PR of the Worker in this session merged or closed, as the last lookup found it. */
	const hasFinishedPr = (sessionId: string): boolean => finishedSessions.has(sessionId);

	return { pass, hasFinishedPr };
};
