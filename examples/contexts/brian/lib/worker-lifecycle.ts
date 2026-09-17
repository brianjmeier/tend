import { omit } from "./decode";
import { messageOf } from "./errors";
import { CLONE_RETENTION, couldNotVerify, type CloneRetention } from "./clone-retention";
import { isManagedRepository, WorkspacePreservedError, type ManagedRepository, type ManagedWorkspaces } from "./managed-workspaces";
import {
	slotFromDisplayName,
	type CleanupQueue,
	type CleanupIntent,
	type RosterEntry,
	type WorkerRoster,
} from "./worker-roster";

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

const MAX_DEPTH = 32;

/**
 * The supervised background subtree, deepest-first.
 *
 * Supervision is a live link: only a background Worker this context can still
 * see is walked, so a Worker that moved away detaches itself and its subtree
 * from the cascade exactly as the lifecycle table requires. A frontline Worker
 * is a peer, never a descendant, so the walk never crosses one.
 */
export const supervisedDescendants = (
	entries: readonly RosterEntry[],
	rootSessionId: string,
	sessions: readonly LifecycleSession[],
): RosterEntry[] => {
	const visible = new Set(sessions.map((session) => session.id));
	const supervised = new Map<string, RosterEntry[]>();
	for (const entry of entries) {
		if (
			entry.role !== "background" ||
			entry.supervisor === null ||
			entry.sessionId === undefined ||
			entry.archived === true ||
			entry.departed === true ||
			!visible.has(entry.sessionId)
		) {
			continue;
		}
		const siblings = supervised.get(entry.supervisor);
		if (siblings === undefined) supervised.set(entry.supervisor, [entry]);
		else siblings.push(entry);
	}
	const found: Array<{ entry: RosterEntry; depth: number }> = [];
	const seen = new Set<string>([rootSessionId]);
	let frontier = [{ sessionId: rootSessionId, depth: 0 }];
	while (frontier.length > 0 && frontier[0]!.depth < MAX_DEPTH) {
		const next: Array<{ sessionId: string; depth: number }> = [];
		for (const { sessionId, depth } of frontier) {
			for (const child of supervised.get(sessionId) ?? []) {
				if (seen.has(child.sessionId!)) continue;
				seen.add(child.sessionId!);
				found.push({ entry: child, depth: depth + 1 });
				next.push({ sessionId: child.sessionId!, depth: depth + 1 });
			}
		}
		frontier = next;
	}
	return found
		.sort((left, right) => right.depth - left.depth)
		.map(({ entry }) => entry);
};

const managedRepository = (value: string, slot: string): ManagedRepository => {
	if (!isManagedRepository(value)) {
		throw new Error(`Worker ${slot} records a repository Tend does not manage.`);
	}
	return value;
};

/** The checkout an entry works in, when it has one. */
const checkoutOf = (entry: Pick<RosterEntry, "workspace">): string | undefined =>
	entry.workspace !== undefined && "cwd" in entry.workspace ? entry.workspace.cwd : undefined;

/** Off the board for good: archived, or departed to another context. */
export const isRetired = (entry: Pick<RosterEntry, "archived" | "departed">): boolean =>
	entry.archived === true || entry.departed === true;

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

export const createWorkerLifecycle = <Handle extends LifecycleTend>({
	roster,
	cleanup,
	isolatedWorkspaces,
	heldElsewhere,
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
	now?: () => string;
}) => {
	const HELD_ELSEWHERE = CLONE_RETENTION.heldElsewhere.sentence;
	/** The checkouts other contexts' live sessions work in, read when asked. */
	const heldCheckouts = async (): Promise<ReadonlySet<string>> => (heldElsewhere === undefined ? new Set() : heldElsewhere());
	/** Remove the clone, local work and all, and prove it is gone. */
	const discard = async (tend: Handle, slot: string): Promise<void> => {
		const workspaces = isolatedWorkspaces(tend);
		await workspaces.remove(slot, { discardLocalWork: true });
		if ((await workspaces.list()).includes(slot)) throw new Error("The clone is still on disk.");
	};
	const entryFor = (
		entries: readonly RosterEntry[],
		session: { id: string; displayName: string },
	): RosterEntry | undefined => {
		const slot = slotFromDisplayName(session.displayName);
		return slot === undefined
			? entries.find((entry) => entry.sessionId === session.id)
			: entries.find((entry) => entry.slot === slot);
	};

	/** Remove the clone and prove it is gone before the intent may be dropped. */
	const reclaim = async (tend: Handle, slot: string): Promise<void> => {
		const workspaces = isolatedWorkspaces(tend);
		await workspaces.remove(slot);
		if ((await workspaces.list()).includes(slot)) {
			throw new Error(`The managed clone for worker ${slot} is still on disk.`);
		}
	};

	/* The record carries the sentence and its fragment together (R7), so a
	   row never has to look the sentence back up. */
	const settle = async (slot: string, retained?: CloneRetention): Promise<void> => {
		await roster.patch(slot, (entry) => ({
			...omit(entry, "cloneRetention", "discardClone"), archived: true,
			...(retained === undefined ? {} : { cloneRetention: { at: now(), reason: retained.sentence, fragment: retained.fragment } }),
		}));
		await cleanup.mutate((intents) => ({
			intents: intents.filter((intent) => intent.slot !== slot),
			result: undefined,
		}));
	};

	/** A failed proof or cleanup preserves the clone without trapping the session. */
	const reclaimOrRetain = async (tend: Handle, slot: string): Promise<void> => {
		let retained: CloneRetention | undefined;
		try { await reclaim(tend, slot); }
		catch (error) {
			retained = error instanceof WorkspacePreservedError
				? { fragment: error.assessment.fragment, sentence: error.assessment.reason }
				: couldNotVerify(messageOf(error));
		}
		await settle(slot, retained);
	};

	const queue = async (intent: CleanupIntent): Promise<void> => {
		await cleanup.mutate((intents) => ({
			intents: [...intents.filter((current) => current.slot !== intent.slot), intent],
			result: undefined,
		}));
	};

	/**
	 * The clone goes with the record, local work included: permanent
	 * deletion of the archived record, and an archive Clean up asked for
	 * (`discardClone`). A clone another session still works in is that
	 * session's: the record settles and the clone stays, recorded as held.
	 * Nothing here refuses: a removal that fails leaves the clone recorded
	 * as retained, for Reclaim or Delete on the page, and the record still
	 * goes.
	 */
	const discardOrKeep = async (
		tend: Handle,
		sessions: readonly LifecycleSession[],
		entries: readonly RosterEntry[],
		entry: RosterEntry,
	): Promise<void> => {
		if (entry.workspace?.mode !== "isolated") {
			await settle(entry.slot);
			return;
		}
		/* The record's own session is the one leaving; only the others count. */
		const others = new Set(sessions.filter((session) => session.id !== entry.sessionId).map((session) => session.id));
		if (cloneInUseOf(entries, await heldCheckouts(), others)(entry)) {
			await settle(entry.slot, CLONE_RETENTION.heldElsewhere);
			return;
		}
		try {
			await discard(tend, entry.slot);
			await settle(entry.slot);
		} catch (error) {
			await settle(entry.slot, couldNotVerify(messageOf(error)));
		}
	};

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
			await tend.sessions.archive(child.sessionId!);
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
		await cleanup.mutate((intents) => ({
			intents: intents.filter((intent) => intent.slot !== entry.slot),
			result: undefined,
		}));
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
		entries?: readonly RosterEntry[],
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
		const known = entries ?? (await roster.entries());
		const bySlot = new Map(known.map((entry) => [entry.slot, entry]));
		const reclaimable = (slot: string): boolean => {
			const entry = bySlot.get(slot);
			if (entry === undefined) return false;
			if (entry.workspace?.mode !== "isolated" || entry.cloneRetention !== undefined) return false;
			if (entry.sessionId !== undefined && visible.has(entry.sessionId)) return false;
			return entry.archived === true || entry.departed !== true;
		};

		const queued = await cleanup.intents();
		for (const intent of queued) {
			if (reclaimable(intent.slot)) await attempt(intent.slot);
		}

		const stale = known.filter(
			(entry) =>
				entry.archived === true &&
				entry.cloneRetention === undefined &&
				entry.workspace?.mode === "isolated" &&
				!provenGone.has(entry.slot) &&
				!queued.some((intent) => intent.slot === entry.slot),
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
			if (entry === undefined || !isRetired(entry) || entry.workspace?.mode !== "isolated" || (entry.sessionId !== undefined && visible.has(entry.sessionId))) {
				return { workerId: slot, reason: "Only removed Workers with an isolated managed clone can be cleaned up." };
			}
			if (isInUse(entry)) return { workerId: slot, reason: HELD_ELSEWHERE };
			if (discarding) await discardOrKeep(tend, sessions, entries, entry);
			else await reclaimOrRetain(tend, slot);
			const current = (await roster.entries()).find((candidate) => candidate.slot === slot);
			return current?.cloneRetention === undefined ? null : { workerId: slot, reason: current.cloneRetention.reason };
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
		if (entry === undefined || !isRetired(entry) || entry.workspace?.mode !== "isolated" || sessions.some(session => session.id === entry.sessionId)) {
			throw new Error("Only removed Workers with an isolated managed clone can be deleted.");
		}
		const visible = new Set(sessions.map((session) => session.id));
		if (cloneInUseOf(entries, await heldCheckouts(), visible)(entry)) throw new Error(HELD_ELSEWHERE);
		await discard(tend, slot);
		await settle(slot);
		return { deleted: slot };
	};

	return { remove, restore, reconcileCleanup, discardPending, cleanupClones, deleteClone, heldCheckouts };
};
