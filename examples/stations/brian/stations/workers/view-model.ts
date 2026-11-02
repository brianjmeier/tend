import type { ConversationAsk } from "tend/kit";

import type { WorkerGroup, WorkerSummary, WorkersProjection } from "./controller";
import { slotFromDisplayName } from "./lib/worker-identity";


export type ScreenSession = {
	id: string;
	displayName?: string;
	alive?: boolean;
	machine?: string;
	createdAt?: string;
	lastActiveAt?: string;
	lastPromptAt?: string;
	inputRevision?: number;
	conversation?: { status?: string; pendingRequests?: number; asks: { waiting: number; open: number }; statusLine?: string; question?: string; ask?: ConversationAsk; waitingForMemory?: { since: string } };
};

export type WorkerNode = {
	slot: string;
	sessionId: string | null;
	name: string;
	children: WorkerNode[];
};

export type WorkersScreen = {
	loading: boolean;
	failures: Array<{ slot: string; label: string; message: string }>;
	tops: WorkerNode[];
	loose: string[];
};

export const shortSlot = (slot: string): string => slot.slice(0, 8);

const nameOf = (session: ScreenSession | undefined, goal: string): string => {
	const displayName = session?.displayName;
	return displayName !== undefined && slotFromDisplayName(displayName) === undefined ? displayName : goal;
};

const breakCycles = (node: WorkerNode, seen: Set<string>): void => {
	if (seen.has(node.slot)) {
		node.children = [];
		return;
	}
	seen.add(node.slot);
	for (const child of node.children) breakCycles(child, seen);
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
	const nodeOf = (worker: WorkerSummary): WorkerNode => ({
		slot: worker.slot,
		sessionId: worker.sessionId,
		name: nameOf(worker.sessionId === null ? undefined : live.get(worker.sessionId), worker.goal),
		children: [],
	});
	const nodes = new Map(members.map((member) => [member.slot, nodeOf(member)]));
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
			loose: ids,
		};
	}
	const live = new Map(sessions.map((session) => [session.id, session]));
	const bySlot = new Map(projection.workers.map((worker) => [worker.slot, worker]));
	const tops = projection.groups.flatMap((group) => groupRoots(group, bySlot, live));
	const placed = new Set([...placedIds(tops), ...(projection.keptClones?.sessionsOnBoard ?? [])]);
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
