import type { WorkerGroup, WorkerState, WorkerSummary, WorkersProjection } from "./controller";
import { clip } from "./lib/text";
import { slotFromDisplayName } from "./lib/worker-identity";

/**
 * Everything the Workers region decides, as data.
 *
 * The region is folders, not an outline: a Worker's card contains what it
 * delegated, closed until someone opens it. This module builds that forest and
 * decides what each node offers, so the rules are testable in the ordinary
 * personal suite with no DOM anywhere near them. The view is a renderer over
 * it and nothing more.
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
	/** The glance's facts (D3): the agent's own hand line, and — while it
	 *  waits — what it is asking, in its own words (ledger 127) and the
	 *  shape of that ask (R10): the request an answer names, its kind, a
	 *  select's options. The kit's session type names only the hand; the
	 *  question and the ask ride the same spread off the wire and are read
	 *  here as optional, never assumed. */
	conversation?: { status?: string; pendingRequests?: number; statusLine?: string; question?: string; ask?: ScreenAsk };
};

/** The ask as the wire spells it (protocol `ConversationAsk`), typed here
 *  so the view-model stays free of the kit at runtime. */
export type ScreenAsk = { requestId: string; kind: "select" | "permission" | "text"; options?: readonly string[] };

/** The one press a row can offer: discarding a delegation whose spawn was
 *  lost. A returned Worker offers nothing — the kit's Archive on its row is
 *  its dismiss (both go through `sessions.archive`). */
export type RowAction = { kind: "discard"; slot: string; label: string };

/** The tree verb: stop everything running under `root`. */
export type StopInside = { root: string; label: string };

/** One Worker and what it holds. */
export type WorkerNode = {
	slot: string;
	sessionId: string | null;
	/** Used for the spoken labels. */
	goal: string;
	/** What the row prints: the session's name once the namer has named it,
	 *  the goal while the name is still the `worker:<slot>` join key or no
	 *  session exists yet. */
	name: string;
	status: WorkerState;
	/** The one word beside the name the dot cannot carry: `returned` for a
	 *  collaborator that reported and rested, what went wrong for a
	 *  delegation without a session; nothing for the ordinary living. */
	fact: string | null;
	/** Something is running here or anywhere beneath. */
	live: boolean;
	/** A session backs this node, so it draws a card; otherwise a placeholder. */
	render: "card" | "placeholder";
	children: WorkerNode[];
	/** Everything under this node, recursively — the number on its edge line. */
	contains: number;
	/** Offered only by the node whose tree can be stopped — a holder with
	 *  running work inside it. The head itself is a peer and is never swept. */
	stop: StopInside | null;
	action?: RowAction;
};

export type WorkersTop =
	| { kind: "worker"; node: WorkerNode }
	| {
			kind: "goal";
			/** Printed only when the group holds more than one top-level card. */
			label: string;
			nodes: WorkerNode[];
	  };

export type WorkersScreen = {
	loading: boolean;
	failures: Array<{ slot: string; label: string; message: string }>;
	tops: WorkersTop[];
	/** Sessions the roster does not place: arrivals, migrated conversations,
	 *  and anything the projection failed to mention. Plain cards, no lane. */
	loose: string[];
	note: string | null;
};

const GOAL_CLIP = 60;

/** A slot is a UUID; its head is enough to tell two placeholders apart. */
export const shortSlot = (slot: string): string => slot.slice(0, 8);

const actionOf = (
	worker: WorkerSummary,
	backed: boolean,
): RowAction | undefined => {
	// A backed Worker — running, resting or returned — is a session, and the
	// kit's own Archive/Kill are its verbs. No session at all: a delegation
	// whose spawn was lost still prepared a clone, and dismissing by slot is
	// the only way to reclaim it.
	return !backed && worker.sessionId === null
		? { kind: "discard", slot: worker.slot, label: `Discard ${clip(worker.goal, GOAL_CLIP)}` }
		: undefined;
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
const factOf = (worker: WorkerSummary, backed: boolean): string | null => {
	if (backed) return worker.state === "returned" ? "returned" : null;
	return worker.state === "failed" ? "launch failed" : "launch lost";
};

const forestOf = (
	members: readonly WorkerSummary[],
	live: ReadonlyMap<string, ScreenSession>,
): WorkerNode[] => {
	const bySession = new Map(
		members.flatMap((member) =>
			member.sessionId === null ? [] : [[member.sessionId, member] as const],
		),
	);
	const nodeOf = (worker: WorkerSummary): WorkerNode => {
		const session = worker.sessionId === null ? undefined : live.get(worker.sessionId);
		const backed = session !== undefined;
		const action = actionOf(worker, backed);
		const named =
			session?.displayName !== undefined && slotFromDisplayName(session.displayName) === undefined;
		return {
			slot: worker.slot,
			sessionId: worker.sessionId,
			goal: worker.goal,
			name: named ? session.displayName! : worker.goal,
			status: worker.state,
			fact: factOf(worker, backed),
			live: worker.state === "running",
			render: backed ? "card" : "placeholder",
			children: [],
			contains: 0,
			stop: null,
			...(action === undefined ? {} : { action }),
		};
	};
	const nodes = new Map(members.map((member) => [member.slot, nodeOf(member)]));
	const roots: WorkerNode[] = [];
	const claimed = new Set<string>();
	for (const member of members) {
		const node = nodes.get(member.slot)!;
		const supervisor =
			member.supervisor === null ? undefined : bySession.get(member.supervisor);
		// A supervisor outside this group, or a cycle back onto this node, makes
		// it a root here rather than a lost child.
		if (supervisor === undefined || supervisor.slot === member.slot) {
			roots.push(node);
			continue;
		}
		nodes.get(supervisor.slot)!.children.push(node);
		claimed.add(member.slot);
	}
	const count = (node: WorkerNode, seen: Set<string>): number => {
		if (seen.has(node.slot)) {
			node.children = [];
			return 0;
		}
		seen.add(node.slot);
		node.contains = node.children.reduce(
			(total, child) => total + 1 + count(child, seen),
			0,
		);
		node.live = node.live || node.children.some((child) => child.live);
		return node.contains;
	};
	const seen = new Set<string>();
	for (const root of roots) count(root, seen);
	// A cycle would leave members claimed by a parent no root can reach; they
	// are surfaced as roots so the region still holds every one of them.
	const reachable = new Set<string>();
	const mark = (node: WorkerNode): void => {
		reachable.add(node.slot);
		for (const child of node.children) mark(child);
	};
	for (const root of roots) mark(root);
	for (const member of members) {
		if (reachable.has(member.slot) || !claimed.has(member.slot)) continue;
		const orphan = nodes.get(member.slot)!;
		count(orphan, seen);
		roots.push(orphan);
		mark(orphan);
	}
	return roots;
};

export const runningInside = (nodes: readonly WorkerNode[]): boolean =>
	nodes.some((node) => node.live);

const stopFor = (
	root: string,
	label: string,
	children: readonly WorkerNode[],
): StopInside | null =>
	runningInside(children)
		? { root, label: `Stop the work inside ${clip(label, GOAL_CLIP)}` }
		: null;

const placedIds = (nodes: readonly WorkerNode[]): string[] =>
	nodes.flatMap((node) => [
		...(node.render === "card" && node.sessionId !== null ? [node.sessionId] : []),
		...placedIds(node.children),
	]);

const groupTop = (
	group: WorkerGroup,
	bySlot: ReadonlyMap<string, WorkerSummary>,
	live: ReadonlyMap<string, ScreenSession>,
): WorkersTop | null => {
	const members = group.members.flatMap((member) => {
		const worker = bySlot.get(member.slot);
		return worker === undefined ? [] : [worker];
	});
	if (members.length === 0) return null;
	const roots = forestOf(members, live);
	if (roots.length === 0) return null;
	const head = group.head;
	if (head.kind === "frontline") {
		const node = roots.find((root) => root.slot === head.slot) ?? roots[0]!;
		// Anything the head does not hang from still belongs in its folder.
		for (const root of roots) {
			if (root === node) continue;
			node.children.unshift(root);
			node.contains += root.contains + 1;
			node.live = node.live || root.live;
		}
		// Only what is inside can be stopped: the head is a peer, and ancestry
		// never sweeps a peer.
		node.stop = stopFor(head.slot, head.goal, node.children);
		return { kind: "worker", node };
	}
	// The group's first root is the tree `stopTree` sweeps, so it carries the verb.
	roots[0]!.stop = stopFor(roots[0]!.slot, head.label, roots);
	return { kind: "goal", label: head.label, nodes: roots };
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
			note: "Reading the roster…",
		};
	}
	const live = new Map(sessions.map((session) => [session.id, session]));
	const bySlot = new Map(projection.workers.map((worker) => [worker.slot, worker]));
	const tops = projection.groups.flatMap((group) => {
		const top = groupTop(group, bySlot, live);
		return top === null ? [] : [top];
	});
	const placed = new Set(
		tops.flatMap((top) => placedIds(top.kind === "worker" ? [top.node] : top.nodes)),
	);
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
		note:
			tops.length === 0 && loose.length === 0 && projection.cleanupFailures.length === 0
				? "Nothing here yet."
				: null,
	};
};

/** What `stopTree` answered, as the one quiet line the folder prints back. */
export const stopTreeSentence = (answer: {
	stopped: readonly string[];
	spared: readonly string[];
	failures: readonly { slot: string; message: string }[];
}): string =>
	[
		`stopped ${answer.stopped.length}`,
		...(answer.spared.length > 0 ? [`spared ${answer.spared.length}`] : []),
		...(answer.failures.length > 0 ? [`${answer.failures.length} refused`] : []),
	].join(" · ");
