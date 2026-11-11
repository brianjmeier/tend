import { isIgnoredFilesOnly } from "./clone-retention";
import type { AgentLaunchPreview } from "tend";
import { identityFromDisplayName } from "./display-name";
import type { CleanupFailure } from "./worker-lifecycle";
import { slotFromDisplayName, type FellBack, type RosterEntry, type WorkerOrigin, type WorkerLaunchWorkspace, type WorkerRole, type WorkerWorkspace } from "./worker-roster";
import type { Card } from "./card";
import type { MailSummary } from "./worker-mailbox";
import type { WorkerSession } from "./worker-tend";
import type { WorkerResult } from "./worker-diagnostics";
import { omit, opt } from "./decode";
import { groupBy } from "./group-by";
import { ticketsOfEntry } from "./worker-batches";
import type { WorkerBatch } from "./roster-entry";

export type WorkerState =
	"running" | "resting" | "returned" | "pending" | "failed" | "leaving" | "departed" | "archived";

export type WorkerSummary = {
	slot: string;
	sessionId: string | null;
	role: WorkerRole;
	origin: WorkerOrigin;
	supervisor: string | null;
	root: string;
	depth: number;
	goal: string;
	ticket?: string;
	launchTicket?: string;
	/** Every ticket this Worker works, by id. */
	tickets: string[];
	batch?: WorkerBatch;
	/** Why a Worker marked leaving could not be archived yet, and when. */
	leavingFailure?: { at: string; message: string };
	state: WorkerState;
	retirement?: { kind: "archived" | "departed" };
	workspace?: WorkerWorkspace;
	failure?: { at: string; message: string };
	fellBack?: FellBack;
	createdAt?: string;
	outcome?: { at: string; summary: string };
	workerId?: string;
	result?: WorkerResult;
	lastError?: WorkerResult["error"];
	retryOf?: string;
	cancelRequestedAt?: string;
	mail?: MailSummary;
	archivedAt?: string;
	cloneRetention?: { at: string; reason: string; fragment?: string; freedBytes?: number };
	checkoutFreedAt?: string;
	done?: { at: string; summary: string; pr: number | null; inputRevision: number | null };
};

/** What the page needs of archived Workers it no longer draws: the sessions they left on the board, and how many clones they kept. */
export type KeptCloneFacts = { sessionsOnBoard: string[]; slots: string[]; lines: number };

export type WorkerGroupHead =
	| { kind: "frontline"; sessionId: string | null; slot: string }
	| { kind: "goal" };

export type WorkerGroupMember = {
	slot: string;
	sessionId: string | null;
	role: WorkerRole;
	depth: number;
	status: WorkerState;
};

export type WorkerGroup = { head: WorkerGroupHead; members: WorkerGroupMember[] };

export type WorkersProjection = {
	summary: {
		live: number;
		resting: number;
		returned: number;
		pending: number;
		failed: number;
		leaving: number;
		departed: number;
		archived: number;
		migratedConversations: number;
	};
	groups: WorkerGroup[];
	workers: WorkerSummary[];
	drafts?: WorkerDraft[];
	ungrouped: string[];
	cleanupFailures: CleanupFailure[];
	/** Absent from a draw made before this field: a reloaded view reads the last draw until the station draws again. */
	keptClones?: KeptCloneFacts;
};

export type WorkerDraft = { slot: string; workspace: WorkerLaunchWorkspace; sessionId?: string; launchPreview?: AgentLaunchPreview; failure?: string };

const MIGRATED_PREFIX = "migrated:";
const MAX_DEPTH = 32;

const runsBackgroundTasks = (session: { conversation?: { backgroundTasks?: number } }): boolean => (session.conversation?.backgroundTasks ?? 0) > 0;

export const laneWorking = (session: WorkerSession | undefined): boolean =>
	session?.alive === true &&
	(session.conversation === undefined ||
		runsBackgroundTasks(session) ||
		session.conversation.status === "running" ||
		session.conversation.status === "compacting" ||
		session.conversation.status === "stopping" ||
		session.conversation.status === "waiting");

type RestingGlance = Pick<WorkerSession, "alive"> & { conversation?: { status: string; revision?: number; backgroundTasks?: number } };

export const laneAtRest = (session: RestingGlance | undefined): boolean =>
	session !== undefined &&
	(!session.alive ||
		(session.conversation !== undefined &&
			(session.conversation.status === "exited" ||
				session.conversation.status === "failed" ||
				(session.conversation.status === "idle" && (session.conversation.revision ?? 0) > 0 && !runsBackgroundTasks(session)))));

export const workerCard = (worker: Pick<WorkerSummary, "role" | "workspace"> | undefined): Card => {
	if (worker === undefined)
		return { title: "arrived here", chips: ["no roster entry"], tone: "neutral" };
	return { title: `${worker.role} worker`, chips: chipsOf(worker.workspace), tone: "active" };
};

const chipsOf = (workspace: WorkerWorkspace | undefined): string[] => {
	if (workspace === undefined) return ["launch pending"];
	if (workspace.mode === "conversation") return ["conversation"];
	if (workspace.mode === "foreign") return ["own checkout"];
	if (workspace.mode === "shared") return ["shared workspace", workspace.cwd];
	return [workspace.repository, workspace.branch];
};

export const isMigrated = (session: WorkerSession): boolean =>
	identityFromDisplayName(session.displayName)?.startsWith(MIGRATED_PREFIX) === true;

export const withAdoptedSession = (entry: RosterEntry, sessionId: string): RosterEntry => ({
	...omit(entry, "launch", "launchFailure", "launchFailureMailedAt"),
	...(entry.launch === undefined ? {} : { recipe: entry.launch }),
	sessionId,
});

export const reconciledEntries = (
	entries: readonly RosterEntry[],
	sessions: readonly WorkerSession[],
	away: ReadonlySet<string>,
): RosterEntry[] => {
	const live = new Map(sessions.map((session) => [session.id, session]));
	const bySlot = new Map<string, WorkerSession>();
	for (const session of sessions) {
		const slot = slotFromDisplayName(session.displayName);
		if (slot !== undefined && !bySlot.has(slot)) bySlot.set(slot, session);
	}
	const repairedAll = entries.map((entry): RosterEntry => {
		if (entry.archived === true) return entry;
		const adopted = bySlot.get(entry.slot)?.id ?? entry.sessionId;
		if (adopted === undefined) return omit(entry, "departed");
		const repaired = withAdoptedSession(entry, adopted);
		return live.has(adopted) ? omit(repaired, "departed") : { ...repaired, departed: true };
	});
	const heads = new Set(
		repairedAll
			.filter(
				(entry) =>
					entry.departed !== true &&
					entry.archived !== true &&
					entry.sessionId !== undefined &&
					live.has(entry.sessionId),
			)
			.map((entry) => entry.slot),
	);
	return repairedAll.map((entry) =>
		entry.supervisor !== null &&
		entry.departed !== true &&
		entry.archived !== true &&
		!live.has(entry.supervisor) &&
		!away.has(entry.supervisor)
			? {
					...entry,
					supervisor: null,
					root: heads.has(entry.root) ? entry.root : entry.slot,
				}
			: entry,
	);
};

export const bySessionId = (entries: readonly RosterEntry[]): Map<string, RosterEntry> => {
	const bySession = new Map<string, RosterEntry>();
	for (const entry of entries) {
		if (entry.sessionId !== undefined) bySession.set(entry.sessionId, entry);
	}
	return bySession;
};

export const depthOf = (entry: RosterEntry, bySession: Map<string, RosterEntry>): number => {
	let depth = 0;
	let current = entry;
	const seen = new Set<string>([current.slot]);
	while (current.supervisor !== null && depth < MAX_DEPTH) {
		const parent = bySession.get(current.supervisor);
		if (parent === undefined || seen.has(parent.slot)) break;
		seen.add(parent.slot);
		current = parent;
		depth += 1;
	}
	return depth;
};

export const grouped = (state: WorkerState): boolean => state !== "departed" && state !== "archived";

export const heldByChildren = (workers: readonly WorkerSummary[], lastActiveAt: (sessionId: string) => number | undefined): Map<string, string> =>
	new Map(workers.flatMap((child): [string, string][] => {
		if (child.role !== "background" || child.supervisor === null || !grouped(child.state)) return [];
		const settledAt = child.state === "running" || child.state === "pending" ? undefined : child.result?.at ?? child.failure?.at;
		const isStillOwed = settledAt === undefined || (lastActiveAt(child.supervisor) ?? 0) <= Date.parse(settledAt);
		return isStillOwed ? [[child.supervisor, child.sessionId ?? child.slot]] : [];
	}));

const isSupervised = (worker: WorkerSummary): worker is WorkerSummary & { supervisor: string } =>
	worker.supervisor !== null;

const recencyOf = (worker: WorkerSummary): string => worker.outcome?.at ?? worker.createdAt ?? "";

const byDelegation = (left: WorkerSummary, right: WorkerSummary): number =>
	(left.createdAt ?? "").localeCompare(right.createdAt ?? "") ||
	left.slot.localeCompare(right.slot);

const treeOrder = (members: readonly WorkerSummary[], head: WorkerSummary): WorkerSummary[] => {
	const children = groupBy(members.filter(isSupervised), (member) => member.supervisor);
	for (const siblings of children.values()) siblings.sort(byDelegation);
	const ordered: WorkerSummary[] = [];
	const seen = new Set<string>();
	const walk = (worker: WorkerSummary): void => {
		if (seen.has(worker.slot)) return;
		seen.add(worker.slot);
		ordered.push(worker);
		if (worker.sessionId === null) return;
		for (const child of children.get(worker.sessionId) ?? []) walk(child);
	};
	walk(head);
	for (const member of [...members].sort(byDelegation)) walk(member);
	return ordered;
};

const groupsOf = (workers: readonly WorkerSummary[]): WorkerGroup[] => {
	const byRoot = groupBy(workers.filter((worker) => grouped(worker.state)), (worker) => worker.root);
	const recencyOfRoot = new Map(
		Array.from(byRoot, ([root, members]) => [
			root,
			members.reduce((latest, worker) => {
				const candidate = recencyOf(worker);
				return candidate > latest ? candidate : latest;
			}, ""),
		]),
	);
	const roots = Array.from(byRoot.keys()).sort(
		(left, right) =>
			recencyOfRoot.get(right)!.localeCompare(recencyOfRoot.get(left)!) || left.localeCompare(right),
	);
	return roots.map((root) => {
		const members = byRoot.get(root)!;
		const head =
			members.find((worker) => worker.slot === root) ?? [...members].sort(byDelegation)[0]!;
		return { head: headOf(head), members: treeOrder(members, head).map(memberOf) };
	});
};

const headOf = (head: WorkerSummary): WorkerGroupHead => {
	if (head.role === "frontline") {
		return { kind: "frontline", sessionId: head.sessionId, slot: head.slot };
	}
	return { kind: "goal" };
};

const memberOf = ({ slot, sessionId, role, depth, state }: WorkerSummary): WorkerGroupMember => ({
	slot,
	sessionId,
	role,
	depth,
	status: state,
});

const hasHeardSince = (done: NonNullable<RosterEntry["done"]>, session: WorkerSession | undefined): boolean =>
	done.inputRevision !== null && session?.inputRevision !== undefined && session.inputRevision > done.inputRevision;

const keptCloneFactsOf = (workers: readonly WorkerSummary[], live: ReadonlyMap<string, WorkerSession>): KeptCloneFacts => {
	const archived = workers.filter((worker) => worker.state === "archived");
	const kept = archived.filter((worker) => worker.cloneRetention !== undefined);
	return {
		sessionsOnBoard: archived.flatMap((worker) => (worker.sessionId !== null && live.has(worker.sessionId) ? [worker.sessionId] : [])),
		slots: kept.map((worker) => worker.slot),
		lines: kept.filter((worker) => !isIgnoredFilesOnly(worker.cloneRetention!)).length,
	};
};

export const projectWorkers = (
	entries: readonly RosterEntry[],
	sessions: readonly WorkerSession[],
	cleanupFailures: readonly CleanupFailure[] = [],
): WorkersProjection => {
	const live = new Map(sessions.map((session) => [session.id, session]));
	const bySession = bySessionId(entries);
	const workers = entries.filter((entry) => entry.provisional !== true).map((entry): WorkerSummary => {
		const session = entry.sessionId === undefined ? undefined : live.get(entry.sessionId);
		const state = stateOf(entry, session);
		return {
			slot: entry.slot,
			workerId: entry.slot,
			...(entry.result === undefined || state === "running"
				? {}
				: {
						result: entry.result,
						...(entry.result.error ? { lastError: entry.result.error } : {}),
					}),
			...(entry.retryOf ? { retryOf: entry.retryOf } : {}),
			...(entry.cancelRequestedAt ? { cancelRequestedAt: entry.cancelRequestedAt } : {}),
			sessionId: entry.sessionId ?? null,
			role: entry.role,
			origin: entry.origin,
			supervisor: entry.supervisor,
			root: entry.root,
			depth: depthOf(entry, bySession),
			goal: entry.goal,
			...(entry.named?.ticket === undefined ? {} : { ticket: entry.named.ticket }),
			...opt("launchTicket", launchTicketOf(entry)),
			tickets: ticketsOfEntry(entry),
			...opt("batch", entry.batch),
			...(entry.leavingFailure === undefined || entry.archived === true ? {} : { leavingFailure: entry.leavingFailure }),
			state,
			...(entry.archived === true ? { retirement: { kind: "archived" as const } }
				: entry.departed === true ? { retirement: { kind: "departed" as const } } : {}),
			...(entry.workspace === undefined ? {} : { workspace: entry.workspace }),
			...(entry.launchFailure === undefined ? {} : { failure: entry.launchFailure }),
			...(entry.fellBack === undefined ? {} : { fellBack: entry.fellBack }),
			...(entry.createdAt === undefined ? {} : { createdAt: entry.createdAt }),
			...(entry.outcome === undefined ? {} : { outcome: entry.outcome }),
			...opt("archivedAt", entry.archivedAt),
			...(entry.cloneRetention === undefined ? {} : { cloneRetention: entry.cloneRetention }),
			...opt("checkoutFreedAt", entry.archived === true ? undefined : entry.cloneReleasedAt),
			...(entry.done === undefined || hasHeardSince(entry.done, session) ? {} : { done: entry.done }),
		};
	});
	const rosteredSlots = new Set(entries.map((entry) => entry.slot));
	const isRostered = (session: WorkerSession): boolean => {
		const slot = slotFromDisplayName(session.displayName);
		return bySession.has(session.id) || (slot !== undefined && rosteredSlots.has(slot));
	};
	const unmigrated = sessions.filter((session) => !isMigrated(session));
	const counted = countedByState(workers);
	return {
		summary: {
			live: counted.running,
			resting: counted.resting,
			returned: counted.returned,
			pending: counted.pending,
			failed: counted.failed,
			leaving: counted.leaving,
			departed: counted.departed,
			archived: counted.archived,
			migratedConversations: sessions.length - unmigrated.length,
		},
		groups: groupsOf(workers),
		workers,
		drafts: entries.flatMap((entry) => {
			const launch = entry.launch ?? entry.recipe;
			return entry.provisional === true && launch !== undefined ? [{
				slot: entry.slot,
				workspace: launch.workspace,
				...(entry.sessionId === undefined ? {} : { sessionId: entry.sessionId }),
				...(launch.launchPreview === undefined ? {} : { launchPreview: launch.launchPreview }),
				...(entry.launchFailure === undefined ? {} : { failure: entry.launchFailure.message }),
			}] : [];
		}),
		ungrouped: unmigrated.filter((session) => !isRostered(session) && session.unlisted !== true).map((session) => session.id),
		cleanupFailures: [...cleanupFailures],
		keptClones: keptCloneFactsOf(workers, live),
	};
};

export const onPage = (projection: WorkersProjection): WorkersProjection => {
	const failing = new Set(projection.cleanupFailures.map((failure) => failure.slot));
	return { ...projection, workers: projection.workers.filter((worker) => worker.state !== "archived" || failing.has(worker.slot)) };
};

export const launchTicketOf = (entry: RosterEntry): string | undefined =>
	(entry.launch ?? entry.recipe)?.refs?.find((ref) => ref.kind === "ticket")?.id.toUpperCase();

/** The idle sweep archives a Worker and keeps its clone while its dead session stays on the board. */
const isKeptOnBoard = (entry: RosterEntry, session: WorkerSession): boolean =>
	entry.cloneRetention !== undefined && !session.alive;

const stateOf = (entry: RosterEntry, session: WorkerSession | undefined): WorkerState => {
	if (entry.archived === true && (session === undefined || isKeptOnBoard(entry, session))) return "archived";
	if (entry.leaving !== undefined && entry.archived !== true) return "leaving";
	if (entry.launchFailure !== undefined) return "failed";
	if (entry.sessionId === undefined) return "pending";
	if (entry.departed === true || session === undefined) return "departed";
	if (!laneAtRest(session)) return "running";
	return entry.role === "background" ? "returned" : "resting";
};

const countedByState = (workers: readonly WorkerSummary[]): Record<WorkerState, number> => {
	const counts: Record<WorkerState, number> = {
		running: 0,
		resting: 0,
		returned: 0,
		pending: 0,
		failed: 0,
		leaving: 0,
		departed: 0,
		archived: 0,
	};
	for (const worker of workers) counts[worker.state] += 1;
	return counts;
};
