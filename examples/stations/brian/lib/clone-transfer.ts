import type { RosterEntry } from "./roster-entry";
import type { WorkerRoster } from "./worker-roster";

/**
 * A clone has exactly one owner record (ADR 2026-10-01, one owner per
 * clone). A record owns the clone it provisioned under its own roster's
 * managed namespace (`isolated`) or one it took over (`inherited`, which
 * names the namespace and slot the clone lives under, so the new owner
 * disposes of it where it stands). A handover moves ownership; nothing
 * shares a clone. Generic: any two records, in one roster or two.
 */

/** A clone and where it lives: the managed namespace and slot its directory stands under, its checkout, and what it checked out. */
export type HandedClone = { namespace: string; slot: string; cwd: string; repository: string; branch: string };

/** Another roster a handover may cross, as its station's managed namespace names its clones. */
export type HandoverPeer = { entries: readonly RosterEntry[]; namespace: string };

/** The clone a record owns — none for a record that works in a checkout it does not own, or in none. */
export const clonesOwnedBy = (entry: RosterEntry, ownNamespace: string): HandedClone[] => {
	const workspace = entry.workspace;
	if (workspace?.mode === "isolated") return [{ namespace: ownNamespace, slot: entry.slot, cwd: workspace.cwd, repository: workspace.repository, branch: workspace.branch }];
	if (workspace?.mode === "inherited") return [{ ...workspace.clone, cwd: workspace.cwd, repository: workspace.repository, branch: workspace.branch }];
	return [];
};

/** The record that takes a clone over: it works in it and owns it where it lives. */
export const takingOver = (entry: RosterEntry, clone: HandedClone): RosterEntry => ({
	...entry,
	workspace: { mode: "inherited", cwd: clone.cwd, repository: clone.repository, branch: clone.branch, clone: { namespace: clone.namespace, slot: clone.slot } },
});

/** The record that hands its clone over: it may still stand in the checkout, but it owns nothing there. */
export const handingOver = (entry: RosterEntry): RosterEntry => {
	const workspace = entry.workspace;
	if (workspace === undefined || !("cwd" in workspace)) return entry;
	return { ...entry, workspace: { mode: "shared", cwd: workspace.cwd } };
};

const isSameClone = (left: HandedClone, right: HandedClone): boolean => left.namespace === right.namespace && left.slot === right.slot;

/** The clone a live record working in someone else's checkout takes over: the one a record of the same session owns there. */
const cloneToTake = (entry: RosterEntry, peers: readonly HandoverPeer[]): HandedClone[] => {
	const workspace = entry.workspace;
	if (entry.archived === true || entry.sessionId === undefined || workspace?.mode !== "shared") return [];
	return peers.flatMap((peer) => peer.entries
		.filter((candidate) => candidate.sessionId === entry.sessionId)
		.flatMap((candidate) => clonesOwnedBy(candidate, peer.namespace))
		.filter((clone) => clone.cwd === workspace.cwd));
};

/** Whether a peer record of the same session has taken this record's clone over. */
const isHandedOver = (entry: RosterEntry, ownNamespace: string, peers: readonly HandoverPeer[]): boolean =>
	clonesOwnedBy(entry, ownNamespace).some((owned) => peers.some((peer) => peer.entries.some((candidate) =>
		candidate.sessionId === entry.sessionId && candidate.workspace?.mode === "inherited" && clonesOwnedBy(candidate, peer.namespace).some((taken) => isSameClone(taken, owned)))));

/**
 * One roster's half of every handover between it and its peers, idempotent:
 * a live record working in a peer's clone by the same session takes it over
 * (a live record wins over an archived one), and a record whose clone a peer
 * record took over leaves this roster — dropped, not archived. Run on each
 * side, in either order, it settles a handover and changes nothing after.
 */
export const settleHandovers = (roster: WorkerRoster, ownNamespace: string, peers: readonly HandoverPeer[]): Promise<void> =>
	roster.mutate((entries) => {
		const settled = entries
			.filter((entry) => !isHandedOver(entry, ownNamespace, peers))
			.map((entry) => cloneToTake(entry, peers).reduce(takingOver, entry));
		const changed = settled.length !== entries.length || settled.some((entry, index) => entry !== entries[index]);
		return { entries: changed ? settled : entries, result: undefined };
	});
