import type { ConversationAsk } from "tend/kit";

import type { WorkerGroup, WorkerSummary, WorkersProjection } from "./controller";
import { slotFromDisplayName } from "./lib/worker-identity";

/**
 * Everything the Workers region decides, as data.
 *
 * The region is folders, not an outline: a Worker's card contains what it
 * delegated, closed until someone opens it. This module builds that forest,
 * so the rules are testable in the ordinary personal suite with no DOM
 * anywhere near them. The rows (`view-model-rows.ts`) are read off it.
 *
 * The invariant this module exists to keep: every session in the snapshot is
 * placed exactly once — as a card on screen, or inside exactly one folder
 * whose count includes it. A Worker the region cannot explain is drawn as a
 * loose card, never dropped.
 */

/** What the model needs from a snapshot session: its id, and its name when
 *  the caller has it — a name still wearing the join key is not a name. */
export type ScreenSession = {
	id: string;
	displayName?: string;
	alive?: boolean;
	machine?: string;
	/** When it was spawned (ISO), off the wire (ledger 18 a). */
	createdAt?: string;
	/** The conversation's coarse clock (ISO): a run started or settled, an
	 *  ask raised or answered — never a draft or a heartbeat (ledger 18 a).
	 *  The rows' idle rule reads it (WK-01). */
	lastActiveAt?: string;
	/** Durable inbound interaction revision for a conditional double reply. */
	inputRevision?: number;
	/** The glance's facts (D3): the agent's own hand line, and — while it
	 *  waits — what it is asking, in its own words (ledger 127) and the
	 *  shape of that ask (R10): the request an answer names, its kind, a
	 *  select's options. The kit's session type names only the hand; the
	 *  question and the ask ride the same spread off the wire and are read
	 *  here as optional, never assumed. */
	conversation?: { status?: string; pendingRequests?: number; statusLine?: string; question?: string; ask?: ConversationAsk };
};

/** One Worker and what it holds. */
export type WorkerNode = {
	slot: string;
	sessionId: string | null;
	/** What the row prints: the session's name once the namer has named it,
	 *  the goal while the name is still the `worker:<slot>` join key or no
	 *  session exists yet. */
	name: string;
	children: WorkerNode[];
};

export type WorkersScreen = {
	loading: boolean;
	failures: Array<{ slot: string; label: string; message: string }>;
	/** The top-level Workers, group by group in the projection's order. */
	tops: WorkerNode[];
	/** Sessions the roster does not place: arrivals, migrated conversations,
	 *  and anything the projection failed to mention. Plain cards, no lane. */
	loose: string[];
};

/** A slot is a UUID; its head is enough to tell two placeholders apart. */
export const shortSlot = (slot: string): string => slot.slice(0, 8);

/** What the row prints: the session's name once the namer has named it;
 *  the goal while the name still wears the `worker:<slot>` join key or no
 *  session exists yet. */
const nameOf = (session: ScreenSession | undefined, goal: string): string => {
	const displayName = session?.displayName;
	return displayName !== undefined && slotFromDisplayName(displayName) === undefined ? displayName : goal;
};

/** A child chain that comes back onto a node it hangs under is cut at the
 *  return, so no walk over the forest runs forever. */
const breakCycles = (node: WorkerNode, seen: Set<string>): void => {
	if (seen.has(node.slot)) {
		node.children = [];
		return;
	}
	seen.add(node.slot);
	for (const child of node.children) breakCycles(child, seen);
};

/**
 * One group's members as a forest.
 *
 * Nesting follows `supervisor`, never `root`: W2 drops a supervisor link when
 * the supervisor goes while the group's head stays, and such a Worker belongs
 * at the top of its head's folder rather than escaping to the region's top
 * level. Members arrive in the projection's deterministic depth-first order, so
 * siblings keep it here; a cycle or a dangling link cannot lose anyone, because
 * whatever the walk does not adopt is returned as a root of the group.
 */
const forestOf = (
	members: readonly WorkerSummary[],
	live: ReadonlyMap<string, ScreenSession>,
): WorkerNode[] => {
	const bySession = new Map(
		members.flatMap((member) =>
			member.sessionId === null ? [] : [[member.sessionId, member] as const],
		),
	);
	const nodeOf = (worker: WorkerSummary): WorkerNode => ({
		slot: worker.slot,
		sessionId: worker.sessionId,
		name: nameOf(worker.sessionId === null ? undefined : live.get(worker.sessionId), worker.goal),
		children: [],
	});
	const nodes = new Map(members.map((member) => [member.slot, nodeOf(member)]));
	/** The member's supervisor inside this group — none when it supervises
	 *  itself or its supervisor stands outside, which makes it a root here
	 *  rather than a lost child. */
	const supervisorOf = (member: WorkerSummary): WorkerSummary | undefined => {
		const supervisor = member.supervisor === null ? undefined : bySession.get(member.supervisor);
		return supervisor?.slot === member.slot ? undefined : supervisor;
	};
	const isRootHere = (member: WorkerSummary): boolean => supervisorOf(member) === undefined;
	const roots = members.filter(isRootHere).map((member) => nodes.get(member.slot)!);
	const claimedMembers = members.filter((member) => !isRootHere(member));
	const claimed = new Set(claimedMembers.map((member) => member.slot));
	for (const member of claimedMembers) {
		nodes.get(supervisorOf(member)!.slot)!.children.push(nodes.get(member.slot)!);
	}
	const seen = new Set<string>();
	for (const root of roots) breakCycles(root, seen);
	// A cycle would leave members claimed by a parent no root can reach; they
	// are surfaced as roots so the region still holds every one of them.
	const reachable = new Set<string>();
	const mark = (node: WorkerNode): void => {
		reachable.add(node.slot);
		for (const child of node.children) mark(child);
	};
	for (const root of roots) mark(root);
	const isOrphaned = (member: WorkerSummary): boolean => claimed.has(member.slot) && !reachable.has(member.slot);
	const adoptAsRoot = (orphan: WorkerNode): void => {
		breakCycles(orphan, seen);
		roots.push(orphan);
		mark(orphan);
	};
	for (const member of members) {
		if (isOrphaned(member)) adoptAsRoot(nodes.get(member.slot)!);
	}
	return roots;
};

const placedIds = (nodes: readonly WorkerNode[]): string[] =>
	nodes.flatMap((node) => [
		...(node.sessionId === null ? [] : [node.sessionId]),
		...placedIds(node.children),
	]);

/** One group's top-level nodes: under a frontline head, everything the head
 *  does not hang from still belongs in its folder; a goal group's roots stand
 *  side by side. */
const groupRoots = (
	group: WorkerGroup,
	bySlot: ReadonlyMap<string, WorkerSummary>,
	live: ReadonlyMap<string, ScreenSession>,
): WorkerNode[] => {
	const members = group.members.flatMap((member) => {
		const worker = bySlot.get(member.slot);
		return worker === undefined ? [] : [worker];
	});
	const roots = forestOf(members, live);
	const head = group.head;
	if (roots.length === 0 || head.kind !== "frontline") return roots;
	const node = roots.find((root) => root.slot === head.slot) ?? roots[0]!;
	for (const root of roots.filter((candidate) => candidate !== node)) node.children.unshift(root);
	return [node];
};

/**
 * The whole region, decided. `sessions` is the snapshot's list in snapshot
 * order; the loose lane keeps that order, so a tick that changed nothing never
 * reshuffles the region.
 */
export const workersScreen = (
	projection: WorkersProjection | null,
	sessions: readonly ScreenSession[],
): WorkersScreen => {
	const ids = sessions.map((session) => session.id);
	if (projection === null) {
		return {
			loading: true,
			failures: [],
			tops: [],
			// Nothing is hidden while the roster is being read.
			loose: ids,
		};
	}
	const live = new Map(sessions.map((session) => [session.id, session]));
	const bySlot = new Map(projection.workers.map((worker) => [worker.slot, worker]));
	const tops = projection.groups.flatMap((group) => groupRoots(group, bySlot, live));
	const placed = new Set(placedIds(tops));
	const loose = ids.filter((id) => !placed.has(id));
	return {
		loading: false,
		failures: projection.cleanupFailures.map((failure) => ({
			slot: failure.slot,
			label: bySlot.get(failure.slot)?.goal ?? shortSlot(failure.slot),
			message: failure.message,
		})),
		tops,
		loose,
	};
};
