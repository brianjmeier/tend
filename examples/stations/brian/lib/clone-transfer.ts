import type { RosterEntry } from "./roster-entry";
import type { WorkerRoster } from "./worker-roster";


export type HandedClone = { namespace: string; slot: string; cwd: string; repository: string; branch: string };

export type HandoverPeer = { entries: readonly RosterEntry[]; namespace: string };

export const clonesOwnedBy = (entry: RosterEntry, ownNamespace: string): HandedClone[] => {
	const workspace = entry.workspace;
	if (workspace?.mode === "isolated") return [{ namespace: ownNamespace, slot: entry.slot, cwd: workspace.cwd, repository: workspace.repository, branch: workspace.branch }];
	if (workspace?.mode === "inherited") return [{ ...workspace.clone, cwd: workspace.cwd, repository: workspace.repository, branch: workspace.branch }];
	return [];
};

export const takingOver = (entry: RosterEntry, clone: HandedClone): RosterEntry => ({
	...entry,
	workspace: { mode: "inherited", cwd: clone.cwd, repository: clone.repository, branch: clone.branch, clone: { namespace: clone.namespace, slot: clone.slot } },
});

export const handingOver = (entry: RosterEntry): RosterEntry => {
	const workspace = entry.workspace;
	if (workspace === undefined || !("cwd" in workspace)) return entry;
	return { ...entry, workspace: { mode: "shared", cwd: workspace.cwd } };
};

/** A session moved in from a peer station keeps working where it worked: its peer record, reborn here as a frontline
 *  record under the same slot that takes over the clone the peer owned. Null where no live peer record holds a checkout. */
export const arrivingFrom = (peers: readonly HandoverPeer[], sessionId: string): RosterEntry | null => {
	for (const peer of peers) {
		const entry = peer.entries.find((candidate) => candidate.sessionId === sessionId && candidate.archived !== true);
		if (entry?.workspace === undefined || !("cwd" in entry.workspace)) continue;
		const arriving: RosterEntry = {
			slot: entry.slot, sessionId, role: "frontline", supervisor: null, root: entry.slot,
			origin: entry.origin, goal: entry.goal, workspace: { mode: "shared", cwd: entry.workspace.cwd },
			...(entry.createdAt === undefined ? {} : { createdAt: entry.createdAt }),
		};
		return clonesOwnedBy(entry, peer.namespace).reduce(takingOver, arriving);
	}
	return null;
};

export const registerArrival = (roster: WorkerRoster, peers: readonly HandoverPeer[], sessionId: string): Promise<RosterEntry | null> =>
	roster.mutate((entries) => {
		if (entries.some((entry) => entry.sessionId === sessionId && entry.archived !== true)) return { entries, result: null };
		const arriving = arrivingFrom(peers, sessionId);
		if (arriving === null || entries.some((entry) => entry.slot === arriving.slot)) return { entries, result: null };
		return { entries: [...entries, arriving], result: arriving };
	});

const isSameClone =(left: HandedClone, right: HandedClone): boolean => left.namespace === right.namespace && left.slot === right.slot;

const cloneToTake = (entry: RosterEntry, peers: readonly HandoverPeer[]): HandedClone[] => {
	const workspace = entry.workspace;
	if (entry.archived === true || entry.sessionId === undefined || workspace?.mode !== "shared") return [];
	return peers.flatMap((peer) => peer.entries
		.filter((candidate) => candidate.sessionId === entry.sessionId)
		.flatMap((candidate) => clonesOwnedBy(candidate, peer.namespace))
		.filter((clone) => clone.cwd === workspace.cwd));
};

const isHandedOver = (entry: RosterEntry, ownNamespace: string, peers: readonly HandoverPeer[]): boolean =>
	clonesOwnedBy(entry, ownNamespace).some((owned) => peers.some((peer) => peer.entries.some((candidate) =>
		candidate.sessionId === entry.sessionId && candidate.workspace?.mode === "inherited" && clonesOwnedBy(candidate, peer.namespace).some((taken) => isSameClone(taken, owned)))));

export const settleHandovers = (roster: WorkerRoster, ownNamespace: string, peers: readonly HandoverPeer[]): Promise<void> =>
	roster.mutate((entries) => {
		const settled = entries
			.filter((entry) => !isHandedOver(entry, ownNamespace, peers))
			.map((entry) => cloneToTake(entry, peers).reduce(takingOver, entry));
		const changed = settled.length !== entries.length || settled.some((entry, index) => entry !== entries[index]);
		return { entries: changed ? settled : entries, result: undefined };
	});
