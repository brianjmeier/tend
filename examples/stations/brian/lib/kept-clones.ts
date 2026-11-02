import { isIgnoredFilesOnly } from "./clone-retention";
import { currentBranch } from "./git-branch";
import { runChecked, type ManagedCommandRunner } from "./managed-command";
import type { RosterEntry } from "./roster-entry";
import { inGroups } from "./session-retirement";

const CLONES_AT_ONCE = 8;

export type KeptClone = {
	readonly slot: string;
	readonly sessionId: string | null;
	readonly ticket: string | null;
	readonly branch: string | null;
	readonly commitsOnNoRemote: number | null;
	readonly reason: string;
};

export type KeptClones = { readonly clones: readonly KeptClone[]; readonly ignoredOnly: number };

type Retained = RosterEntry & { cloneRetention: NonNullable<RosterEntry["cloneRetention"]>; workspace: { cwd: string } };

const isRetained = (entry: RosterEntry): entry is Retained =>
	entry.archived === true && entry.cloneRetention !== undefined && (entry.workspace?.mode === "isolated" || entry.workspace?.mode === "inherited");

const commitsOnNoRemote = async (runner: ManagedCommandRunner, cwd: string): Promise<number> => {
	const count = Number((await runChecked(runner, ["git", "-C", cwd, "rev-list", "--count", "HEAD", "--branches", "--not", "--remotes"])).trim());
	if (!Number.isSafeInteger(count)) throw new Error(`git counted no commits in ${cwd}`);
	return count;
};

const orNull = <T>(reading: Promise<T>): Promise<T | null> => reading.catch(() => null);

/** The archived Workers whose clone Tend kept, read when asked and written nowhere. A clone kept only for ignored files is a count; a clone git cannot read stays a line, its commits unknown. */
export const keptClonesIn = async (runner: ManagedCommandRunner, entries: readonly RosterEntry[]): Promise<KeptClones> => {
	const retained = entries.filter(isRetained);
	const lines = retained.filter((entry) => !isIgnoredFilesOnly(entry.cloneRetention));
	const clones = await inGroups(lines, CLONES_AT_ONCE, async (entry): Promise<KeptClone> => {
		const [branch, commits] = await Promise.all([orNull(currentBranch(runner, entry.workspace.cwd)), orNull(commitsOnNoRemote(runner, entry.workspace.cwd))]);
		return { slot: entry.slot, sessionId: entry.sessionId ?? null, ticket: entry.named?.ticket ?? null, branch, commitsOnNoRemote: commits, reason: entry.cloneRetention.reason };
	});
	return { clones, ignoredOnly: retained.length - lines.length };
};
