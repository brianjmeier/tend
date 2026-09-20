import type { RosterEntry } from "./roster-entry";

/**
 * Whether a Worker's isolated clone is still somebody's workspace. Nothing
 * here touches the disk: the roster and the board answer, and the answer
 * marks the projection, keeps the fold honest and stops a reclaim.
 */

/** The checkout an entry works in, when it has one. */
const checkoutOf = (entry: Pick<RosterEntry, "workspace">): string | undefined =>
	entry.workspace !== undefined && "cwd" in entry.workspace ? entry.workspace.cwd : undefined;

/** How many live entries of this roster work in each checkout. */
const liveCheckoutsOf = (entries: readonly RosterEntry[]): ReadonlyMap<string, number> => {
	const counts = new Map<string, number>();
	for (const entry of entries.filter((each) => each.archived !== true)) {
		const cwd = checkoutOf(entry);
		if (cwd !== undefined) counts.set(cwd, (counts.get(cwd) ?? 0) + 1);
	}
	return counts;
};

/**
 * Whether a Worker's clone is still somebody's workspace: its own session
 * is on the board, another live entry of this roster shares the checkout,
 * or a session in another context — the PRs babysitter after a handoff —
 * works in it. A clone in use is nobody's to reclaim or delete, and no fold
 * lists it as retained. The roster is indexed once; the predicate answers
 * per entry.
 */
export const cloneInUseOf = (
	entries: readonly RosterEntry[],
	held: ReadonlySet<string>,
	visibleSessions: ReadonlySet<string>,
): ((entry: RosterEntry) => boolean) => {
	const live = liveCheckoutsOf(entries);
	return (entry) => {
		const cwd = checkoutOf(entry);
		if (entry.workspace?.mode !== "isolated" || cwd === undefined) return false;
		if (entry.sessionId !== undefined && visibleSessions.has(entry.sessionId)) return true;
		const others = (live.get(cwd) ?? 0) - (entry.archived === true ? 0 : 1);
		return held.has(cwd) || others > 0;
	};
};
