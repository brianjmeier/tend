import { CLONE_RETENTION } from "./clone-retention";
import { createCloneDisposal } from "./clone-disposal";
import { cloneInUseOf } from "./clone-in-use";
import { omit } from "./decode";
import { messageOf } from "./errors";
import { isManagedRepository, REPOSITORIES, type ManagedRepositories, type ManagedRepository, type ManagedWorkspaces } from "./managed-workspaces";
import { isRetired, type RosterEntry } from "./roster-entry";
import { supervisedDescendants } from "./supervised-descendants";
import { slotFromDisplayName, type CleanupQueue, type WorkerRoster } from "./worker-roster";

export { cloneInUseOf } from "./clone-in-use";
export { isRetired } from "./roster-entry";
export { supervisedDescendants, type Supervised } from "./supervised-descendants";
export { slotFromDisplayName } from "./worker-roster";

/**
 * The Workers half of Tend's one session-lifecycle path.
 *
 * Core stops terminal custody and then calls `remove` before it commits an
 * archive or kill. This module owns what core deliberately cannot know: which
 * sessions are supervised background descendants, and which directory on disk
 * is a Tend-managed isolated clone that may be deleted. Every failure throws,
 * so the verb refuses and the Worker stays visible and retryable.
 */

/** The conversation glance, as `ContextProps.sessions` carries it — typed
 *  structurally here so the lifecycle stays importable without the SDK. */
export type LifecycleConversationGlance = {
	program: string;
	status: "idle" | "running" | "waiting" | "compacting" | "exited";
	revision: number;
	epoch: number;
	pendingRequests: number;
	model?: string;
	contextPercent?: number;
	statusLine?: string;
};

export type LifecycleSession = {
	id: string;
	displayName: string;
	alive: boolean;
	conversation?: LifecycleConversationGlance;
};

type RemovalReason = "archive" | "kill" | "delete";

interface LifecycleTend {
	sessions: {
		archive(id: string): Promise<void>;
	};
}

export type CleanupFailure = { slot: string; message: string };

/** An isolated clone nothing has yet said must stay. */
const hasUnretainedClone = (entry: RosterEntry): boolean =>
	entry.workspace?.mode === "isolated" && entry.cloneRetention === undefined;

/** Off the board with an isolated clone to its name: what the user's Clean
 *  up and Delete may touch. */
const isRemovedWithClone = (entry: RosterEntry, visible: ReadonlySet<string>): boolean =>
	isRetired(entry) &&
	entry.workspace?.mode === "isolated" &&
	(entry.sessionId === undefined || !visible.has(entry.sessionId));

/** The entry a session stands for: by the join key its name still wears, else by id. */
const entryFor = (
	entries: readonly RosterEntry[],
	session: { id: string; displayName: string },
): RosterEntry | undefined => {
	const slot = slotFromDisplayName(session.displayName);
	return slot === undefined
		? entries.find((entry) => entry.sessionId === session.id)
		: entries.find((entry) => entry.slot === slot);
};

export const createWorkerLifecycle = <Handle extends LifecycleTend>({
	roster,
	cleanup,
	isolatedWorkspaces,
	heldElsewhere,
	catalog = REPOSITORIES,
	now = () => new Date().toISOString(),
}: {
	roster: WorkerRoster;
	cleanup: CleanupQueue;
	/** Only the isolated managed root is ever reclaimed. Shared checkouts and
	 *  every path outside this root are untouchable. */
	isolatedWorkspaces(tend: Handle): ManagedWorkspaces;
	/** The checkouts live entries of OTHER contexts' rosters work in — the PRs
	 *  babysitter after a handoff stands in the Worker's own clone while the
	 *  Worker reads as departed here. Never reclaimed while held. */
	heldElsewhere?: () => Promise<ReadonlySet<string>>;
	/** The repositories this station's profile manages. */
	catalog?: ManagedRepositories;
	now?: () => string;
}) => {
	const managedRepository = (value: string, slot: string): ManagedRepository => {
		if (!isManagedRepository(value, catalog)) {
			throw new Error(`Worker ${slot} records a repository Tend does not manage.`);
		}
		return value;
	};
	const HELD_ELSEWHERE = CLONE_RETENTION.heldElsewhere.sentence;
	const { heldCheckouts, discard, queue, forgetIntent, settle, reclaimOrRetain, discardOrKeep } = createCloneDisposal<Handle>({
		roster,
		cleanup,
		isolatedWorkspaces,
		...(heldElsewhere === undefined ? {} : { heldElsewhere }),
		now,
	});

	/**
	 * The `remove` hook. Intent first, then the deepest-first cascade through
	 * the same public archive verb, then this Worker's own clone, and only
	 * then the intent goes away.
	 */
	const remove = async (
		tend: Handle,
		event: { reason: RemovalReason; session: LifecycleSession },
		ctx: { sessions: LifecycleSession[] },
	): Promise<void> => {
		const entries = await roster.entries();
		const entry = entryFor(entries, event.session);
		// A migrated conversation or a stranger owns nothing here.
		if (entry === undefined) return;

		if (event.reason === "delete") {
			await discardOrKeep(tend, ctx.sessions, entries, entry);
			return;
		}

		if (entry.workspace?.mode === "isolated") {
			await queue({
				slot: entry.slot,
				sessionId: event.session.id,
				reason: event.reason,
				cwd: entry.workspace.cwd,
				at: now(),
			});
		}

		for (const child of supervisedDescendants(entries, event.session.id, ctx.sessions)) {
			// The one archive path: each nested call runs core's verb and this
			// same hook, so every descendant's clone is reclaimed the same way.
			await tend.sessions.archive(child.sessionId);
		}

		if (entry.discardClone === true) await discardOrKeep(tend, ctx.sessions, entries, entry);
		else if (entry.workspace?.mode === "isolated") await reclaimOrRetain(tend, entry.slot);
		else await settle(entry.slot);
	};

	/**
	 * Reclaim a Worker that never became a session.
	 *
	 * A delegation whose spawn was lost to a crash keeps its intent — W1
	 * deliberately never deletes one — so the prepared clone would otherwise
	 * sit in the managed root forever. This is that entry's disposal, and it
	 * takes the same crash-safe order as the hook: intent, clone, settle. It
	 * is only reachable from an explicit user archive, never from a sweep,
	 * because a pending entry cannot prove the session is not alive elsewhere.
	 */
	const discardPending = async (tend: Handle, slot: string): Promise<void> => {
		const entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
		if (entry === undefined) throw new Error(`No Worker holds the slot ${slot}.`);
		if (entry.sessionId !== undefined) {
			throw new Error(`Worker ${slot} has a session; archive it instead.`);
		}
		if (entry.workspace?.mode === "isolated") {
			await queue({
				slot: entry.slot,
				reason: "archive",
				cwd: entry.workspace.cwd,
				at: now(),
			});
			await reclaimOrRetain(tend, entry.slot);
		} else await settle(entry.slot);
	};

	/**
	 * The `restore` hook: reprovision the recorded clone at the same managed
	 * path before the archived record returns, so a later revive can never
	 * point at a deleted directory.
	 */
	const restore = async (
		tend: Handle,
		session: { id: string; displayName: string },
	): Promise<void> => {
		const entries = await roster.entries();
		const entry = entryFor(entries, session);
		if (entry === undefined) return;
		if (entry.workspace?.mode === "isolated") {
			const prepared = await isolatedWorkspaces(tend).prepare({
				slot: entry.slot,
				repository: managedRepository(entry.workspace.repository, entry.slot),
				branch: entry.workspace.branch,
			});
			if (prepared.checkout !== entry.workspace.cwd) {
				throw new Error(
					`The restored clone for worker ${entry.slot} is not at its recorded path.`,
				);
			}
		}
		await roster.patch(entry.slot, (candidate) => ({
			...omit(candidate, "archived", "cloneRetention"),
			sessionId: session.id,
		}));
		await forgetIntent(entry.slot);
	};

	/**
	 * Every activation drains the queue and then looks for a rostered clone
	 * whose reclamation was lost. The scan reads only the validated managed
	 * root and only reclaims slots the roster itself says are archived, so an
	 * unrostered directory — a migrated conversation's clone — is never swept.
	 *
	 * A queued intent whose Worker is still here, or has moved to another
	 * context, is left alone: that archive refused or never happened, the
	 * session still owns its workspace, and the retry is what resumes it.
	 *
	 * The managed root is listed at most once per pass, and only when an
	 * archived isolated clone is not already queued — and once it is proven
	 * gone, its slot is remembered so the next pass does not list the root
	 * again for it.
	 */
	const provenGone = new Set<string>();
	const reconcileCleanup = async (
		tend: Handle,
		sessions: readonly LifecycleSession[],
		entries: readonly RosterEntry[],
	): Promise<CleanupFailure[]> => {
		const failures: CleanupFailure[] = [];
		const attempt = async (slot: string): Promise<void> => {
			try {
				await reclaimOrRetain(tend, slot);
				provenGone.add(slot);
			} catch (error) {
				failures.push({ slot, message: messageOf(error) });
			}
		};
		const visible = new Set(sessions.map((session) => session.id));
		const bySlot = new Map(entries.map((entry) => [entry.slot, entry]));
		const isOnBoard = (entry: RosterEntry): boolean => entry.sessionId !== undefined && visible.has(entry.sessionId);
		const isReclaimable = (entry: RosterEntry): boolean =>
			hasUnretainedClone(entry) && !isOnBoard(entry) && (entry.archived === true || entry.departed !== true);

		const queued = await cleanup.intents();
		for (const intent of queued) {
			const entry = bySlot.get(intent.slot);
			if (entry !== undefined && isReclaimable(entry)) await attempt(intent.slot);
		}

		const queuedSlots = new Set(queued.map((intent) => intent.slot));
		const stale = entries.filter(
			(entry) =>
				entry.archived === true &&
				hasUnretainedClone(entry) &&
				!provenGone.has(entry.slot) &&
				!queuedSlots.has(entry.slot),
		);
		if (stale.length > 0) {
			const present = new Set(await isolatedWorkspaces(tend).list());
			for (const entry of stale) {
				if (present.has(entry.slot)) await attempt(entry.slot);
				else provenGone.add(entry.slot);
			}
		}
		return failures;
	};

	/** User-only retry; the caller never supplies a filesystem path. A
	 *  departed Worker — its session left the canvas without our hook — keeps
	 *  its clone through the unnamed sweep, since the session may live on in
	 *  another context; named by the user, it is reclaimed like an archived one.
	 *  With `discardLocalWork`, the sweep is the one a context whose work is
	 *  all on its source runs: every retained clone of an archived Worker goes,
	 *  local work and all. The roster and the sibling rosters are read once. */
	const cleanupClones = async (
		tend: Handle,
		sessions: readonly LifecycleSession[],
		workerIds?: readonly string[],
		how: { discardLocalWork?: boolean } = {},
	): Promise<{ removed: string[]; retained: Array<{ workerId: string; reason: string }> }> => {
		const entries = await roster.entries();
		const visible = new Set(sessions.map((session) => session.id));
		const discarding = how.discardLocalWork === true;
		const isSwept = (entry: RosterEntry): boolean =>
			entry.archived === true && entry.workspace?.mode === "isolated" && (!discarding || entry.cloneRetention !== undefined);
		const selected = workerIds === undefined ? entries.filter(isSwept).map((entry) => entry.slot) : [...new Set(workerIds)];
		const removed: string[] = [];
		const retained: Array<{ workerId: string; reason: string }> = [];
		if (selected.length === 0) return { removed, retained };
		const isInUse = cloneInUseOf(entries, await heldCheckouts(), visible);
		const outcomeOf = async (slot: string): Promise<{ workerId: string; reason: string } | null> => {
			const entry = entries.find((candidate) => candidate.slot === slot);
			if (entry === undefined || !isRemovedWithClone(entry, visible)) {
				return { workerId: slot, reason: "Only removed Workers with an isolated managed clone can be cleaned up." };
			}
			if (isInUse(entry)) return { workerId: slot, reason: HELD_ELSEWHERE };
			const retained = discarding ? await discardOrKeep(tend, sessions, entries, entry) : await reclaimOrRetain(tend, slot);
			return retained === undefined ? null : { workerId: slot, reason: retained.sentence };
		};
		for (const slot of selected) {
			const outcome = await outcomeOf(slot);
			if (outcome === null) removed.push(slot);
			else retained.push(outcome);
		}
		return { removed, retained };
	};

	/** Explicit user deletion; also used by permanent archive deletion; never by an archive or a sweep. */
	const deleteClone = async (tend: Handle, sessions: readonly LifecycleSession[], slot: string) => {
		const entries = await roster.entries();
		const entry = entries.find(candidate => candidate.slot === slot);
		const visible = new Set(sessions.map((session) => session.id));
		if (entry === undefined || !isRemovedWithClone(entry, visible)) {
			throw new Error("Only removed Workers with an isolated managed clone can be deleted.");
		}
		if (cloneInUseOf(entries, await heldCheckouts(), visible)(entry)) throw new Error(HELD_ELSEWHERE);
		await discard(tend, slot);
		await settle(slot);
		return { deleted: slot };
	};

	return { remove, restore, reconcileCleanup, discardPending, cleanupClones, deleteClone, heldCheckouts };
};
