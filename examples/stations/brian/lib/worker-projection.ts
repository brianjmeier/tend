/**
 * The roster as the region reads it: every durable entry repaired against
 * the sessions this station can actually see, then said as a Worker with a
 * lifecycle state, a depth and a tree — the same order `inspect` answers in.
 */
import { identityFromDisplayName } from "./display-name";
import type { CleanupFailure } from "./worker-lifecycle";
import { slotFromDisplayName, type RosterEntry, type WorkerOrigin, type WorkerLaunchWorkspace, type WorkerRole, type WorkerWorkspace } from "./worker-roster";
import type { Card } from "./card";
import type { MailSummary } from "./worker-mailbox";
import type { WorkerSession } from "./worker-tend";
import type { WorkerResult } from "./worker-diagnostics";
import { omit } from "./decode";
import { groupBy } from "./group-by";

/**
 * The lifecycle states the region speaks (§5.4).
 *
 * `returned` is a background Worker that reported and came naturally to rest:
 * still visible, still holding its card, mail, and outcome, waiting for an
 * explicit archive. `resting` is an ordinary frontline pause. `archived` is a
 * Worker whose cleanup completed and whose recipe the roster keeps for restore.
 */
export type WorkerState =
	"running" | "resting" | "returned" | "pending" | "failed" | "departed" | "archived";

export type WorkerSummary = {
	slot: string;
	sessionId: string | null;
	role: WorkerRole;
	origin: WorkerOrigin;
	supervisor: string | null;
	root: string;
	depth: number;
	goal: string;
	state: WorkerState;
	/** Explicit roster retirement. A missing session also reads `departed` in
	 * `state`, but has no retirement fact and must not become a tombstone. */
	retirement?: { kind: "archived" | "departed" };
	workspace?: WorkerWorkspace;
	failure?: { at: string; message: string };
	/** When this Worker was delegated; absent on entries written before the
	 *  roster carried the fact. The region orders by it. */
	createdAt?: string;
	outcome?: { at: string; summary: string };
	workerId?: string;
	result?: WorkerResult;
	lastError?: WorkerResult["error"];
	retryOf?: string;
	cancelRequestedAt?: string;
	mail?: MailSummary;
	cloneRetention?: { at: string; reason: string; fragment?: string };
	done?: { at: string; summary: string; pr: number | null };
};

export type WorkerGroupHead =
	| { kind: "frontline"; sessionId: string | null; slot: string; goal: string }
	| { kind: "goal"; label: string };

export type WorkerGroupMember = {
	slot: string;
	sessionId: string | null;
	role: WorkerRole;
	depth: number;
	status: WorkerState;
	goal: string;
};

export type WorkerGroup = { head: WorkerGroupHead; members: WorkerGroupMember[] };

export type WorkersProjection = {
	summary: {
		live: number;
		resting: number;
		returned: number;
		pending: number;
		failed: number;
		departed: number;
		archived: number;
		migratedConversations: number;
	};
	groups: WorkerGroup[];
	workers: WorkerSummary[];
	/** New worker drafts, off the rows: the workspace each was started on. */
	drafts?: WorkerDraft[];
	ungrouped: string[];
	/** Reclamation that refused: the Worker stayed visible and it is retried
	 *  on every activation until the clone is really gone. */
	cleanupFailures: CleanupFailure[];
};

export type WorkerDraft = { slot: string; workspace: WorkerLaunchWorkspace; failure?: string };

const MIGRATED_PREFIX = "migrated:";
const MAX_DEPTH = 32;

/** Working, in conversation truth: the lane's turn is running or blocked
 *  on a dialog. A session with no glance keeps the terminal-era meaning —
 *  a live process is a working one. */
export const laneWorking = (session: WorkerSession | undefined): boolean =>
	session?.alive === true &&
	(session.conversation === undefined ||
		session.conversation.status === "running" ||
		session.conversation.status === "compacting" ||
		session.conversation.status === "stopping" ||
		session.conversation.status === "waiting");

/** At rest: the child is gone, or the conversation settled its turn —
 *  finished or failed. A one-shot process used to exit when its pass ended;
 *  a conversation settles to idle and stays alive — both are the same rest.
 *  Idle at revision zero is a lane still standing up (the record publishes
 *  before the first prompt lands) — starting, never settled. */
export const laneAtRest = (session: WorkerSession | undefined): boolean =>
	session !== undefined &&
	(!session.alive ||
		(session.conversation !== undefined &&
			(session.conversation.status === "exited" ||
				session.conversation.status === "failed" ||
				(session.conversation.status === "idle" && session.conversation.revision > 0))));

/** The card a Worker's session wears — the same words at launch and on
 *  arrival, so a lane that moved back in reads exactly as one that never
 *  left. A session the roster cannot place says so. */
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

/** A stable `worker:<slot>` session is proof that the accepted launch won.
 * Drop every pre-session marker together so a late failure from a retired
 * activation cannot overwrite an already-visible Worker. */
export const withAdoptedSession = (entry: RosterEntry, sessionId: string): RosterEntry => ({
	...omit(entry, "launch", "launchFailure", "launchFailureMailedAt"),
	...(entry.launch === undefined ? {} : { recipe: entry.launch }),
	sessionId,
});

/**
 * Repair the roster against the sessions the station can actually see.
 *
 * An intent whose spawn was lost to a crash is re-adopted by its
 * `worker:<slot>` display name instead of being spawned again; a worker that
 * left this station is kept as departed audit; a worker that came back is
 * re-adopted.
 */
export const reconciledEntries = (
	entries: readonly RosterEntry[],
	sessions: readonly WorkerSession[],
): RosterEntry[] => {
	const live = new Map(sessions.map((session) => [session.id, session]));
	const bySlot = new Map<string, WorkerSession>();
	for (const session of sessions) {
		const slot = slotFromDisplayName(session.displayName);
		if (slot !== undefined && !bySlot.has(slot)) bySlot.set(slot, session);
	}
	const repairedAll = entries.map((entry): RosterEntry => {
		// An archived Worker is off the canvas by our own hand: its recipe is
		// kept for restore and reconciliation leaves it alone.
		if (entry.archived === true) return entry;
		// `worker:<slot>` is the crash-safe join key, so a session carrying it
		// wins over a recorded id that is no longer on the canvas.
		const adopted = bySlot.get(entry.slot)?.id ?? entry.sessionId;
		if (adopted === undefined) return omit(entry, "departed");
		const repaired = withAdoptedSession(entry, adopted);
		return live.has(adopted) ? omit(repaired, "departed") : { ...repaired, departed: true };
	});
	// A Worker that came back re-adopts its identity, but it may only rejoin
	// supervision if the supervisor it left is still here; otherwise it stops
	// hanging from a stale id. It keeps its tree while that tree's head is
	// still here — losing a supervisor is not losing the goal — and becomes a
	// visible root of its own only when the head has gone too.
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
		!live.has(entry.supervisor)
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

/** The visible lane a Worker belongs to: gone-from-here Workers are audit. */
export const grouped = (state: WorkerState): boolean => state !== "departed" && state !== "archived";

const isSupervised = (worker: WorkerSummary): worker is WorkerSummary & { supervisor: string } =>
	worker.supervisor !== null;

/** A Worker's own recency: it last said something, or it was delegated. */
const recencyOf = (worker: WorkerSummary): string => worker.outcome?.at ?? worker.createdAt ?? "";

/** Delegation order within a sibling set, with slot as the total tiebreak. */
const byDelegation = (left: WorkerSummary, right: WorkerSummary): number =>
	(left.createdAt ?? "").localeCompare(right.createdAt ?? "") ||
	left.slot.localeCompare(right.slot);

/**
 * One tree's members, depth-first preorder from its head: a child follows the
 * supervisor it hangs from, so a grandchild is never separated from its parent
 * by a sibling branch. The walk is cycle-safe, and any member the walk cannot
 * reach — a supervisor that left, a link the roster repaired — is appended
 * rather than dropped, because this region may not hide a Worker.
 */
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

/**
 * The region's groups (§5.4, §8).
 *
 * Every tree is keyed by its stable `root`. A tree a frontline Worker owns is
 * headed by that peer; a tree the user or a station started is headed by its
 * goal. Background Workers hang beneath at their supervision depth, so a
 * frontline Worker delegated by another Worker is a top-level peer with only a
 * quiet origin indicator, never a nested child.
 *
 * The order is the contract, not the renderer's whim: `inspect` and the region
 * read the same one. Trees come newest-first by the most recent thing that
 * happened in them; members come in reading order down the tree.
 */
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
		return { kind: "frontline", sessionId: head.sessionId, slot: head.slot, goal: head.goal };
	}
	return { kind: "goal", label: head.origin.kind === "station" ? head.origin.goal : head.goal };
};

const memberOf = ({ slot, sessionId, role, depth, state, goal }: WorkerSummary): WorkerGroupMember => ({
	slot,
	sessionId,
	role,
	depth,
	status: state,
	goal,
});

export const projectWorkers = (
	entries: readonly RosterEntry[],
	sessions: readonly WorkerSession[],
	cleanupFailures: readonly CleanupFailure[] = [],
): WorkersProjection => {
	const live = new Map(sessions.map((session) => [session.id, session]));
	const bySession = bySessionId(entries);
	const workers = entries.filter((entry) => entry.provisional !== true).map((entry): WorkerSummary => {
		const session = entry.sessionId === undefined ? undefined : live.get(entry.sessionId);
		return {
			slot: entry.slot,
			workerId: entry.slot,
			...(entry.result === undefined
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
			state: stateOf(entry, session),
			...(entry.archived === true ? { retirement: { kind: "archived" as const } }
				: entry.departed === true ? { retirement: { kind: "departed" as const } } : {}),
			...(entry.workspace === undefined ? {} : { workspace: entry.workspace }),
			...(entry.launchFailure === undefined ? {} : { failure: entry.launchFailure }),
			...(entry.createdAt === undefined ? {} : { createdAt: entry.createdAt }),
			...(entry.outcome === undefined ? {} : { outcome: entry.outcome }),
			...(entry.cloneRetention === undefined ? {} : { cloneRetention: entry.cloneRetention }),
			...(entry.done === undefined ? {} : { done: entry.done }),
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
			departed: counted.departed,
			archived: counted.archived,
			migratedConversations: sessions.length - unmigrated.length,
		},
		groups: groupsOf(workers),
		workers,
		drafts: entries.flatMap((entry) => {
			const workspace = (entry.launch ?? entry.recipe)?.workspace;
			return entry.provisional === true && workspace !== undefined ? [{ slot: entry.slot, workspace, ...(entry.launchFailure === undefined ? {} : { failure: entry.launchFailure.message }) }] : [];
		}),
		ungrouped: unmigrated.filter((session) => !isRostered(session) && session.unlisted !== true).map((session) => session.id),
		cleanupFailures: [...cleanupFailures],
	};
};

/** The lifecycle state one roster entry is in, read against the session it names. */
/*  Archived once its session has left the board: the removal hook settles
 *  the roster before the daemon commits, and in between the Worker keeps
 *  its place under its supervisor. */
const stateOf = (entry: RosterEntry, session: WorkerSession | undefined): WorkerState => {
	if (entry.archived === true && session === undefined) return "archived";
	if (entry.launchFailure !== undefined) return "failed";
	if (entry.sessionId === undefined) return "pending";
	if (entry.departed === true || session === undefined) return "departed";
	if (!laneAtRest(session)) return "running";
	// A background Worker at rest has reported and settled; it stays visible
	// with its card and mail until it is archived.
	return entry.role === "background" ? "returned" : "resting";
};

const countedByState = (workers: readonly WorkerSummary[]): Record<WorkerState, number> => {
	const counts: Record<WorkerState, number> = {
		running: 0,
		resting: 0,
		returned: 0,
		pending: 0,
		failed: 0,
		departed: 0,
		archived: 0,
	};
	for (const worker of workers) counts[worker.state] += 1;
	return counts;
};
