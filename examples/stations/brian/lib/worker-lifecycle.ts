import { createCloneDisposal } from "./clone-disposal";
import { diskSize } from "./clone-retention";
import { omit } from "./decode";
import { messageOf } from "./errors";
import { isManagedRepository, type ManagedRepositories, type ManagedRepository, type ManagedWorkspaces } from "./managed-workspaces";
import type { RosterEntry } from "./roster-entry";
import { supervisedDescendants } from "./supervised-descendants";
import { slotFromDisplayName, type CleanupQueue, type WorkerRoster } from "./worker-roster";

export { isRetired } from "./roster-entry";
export { supervisedDescendants, type Supervised } from "./supervised-descendants";
export { slotFromDisplayName } from "./worker-roster";

/**
 * The Workers half of Tend's one session-lifecycle path.
 *
 * Core stops terminal custody and then calls `remove` before it commits an
 * archive or delete. This module owns what core deliberately cannot know: which
 * sessions are supervised background descendants, and which directory on disk
 * is a Tend-managed isolated clone that may be deleted. Every failure throws,
 * so the verb refuses and the Worker stays visible and retryable.
 */

/** The conversation glance, as `StationProps.sessions` carries it — typed
 *  structurally here so the lifecycle stays importable without the SDK. */
export type LifecycleConversationGlance = {
	program: string;
	status: "idle" | "failed" | "running" | "waiting" | "compacting" | "stopping" | "exited";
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
	subtitle?: string;
	alive: boolean;
	conversation?: LifecycleConversationGlance;
	/** Spawned unlisted: a New worker draft until its first word. */
	unlisted?: true;
};

type RemovalReason = "archive" | "delete";

interface LifecycleTend {
	sessions: {
		archive(id: string): Promise<void>;
		rename(id: string, identity: { displayName: string; subtitle?: string | null }): Promise<unknown>;
	};
}

export type CleanupFailure = { slot: string; message: string };

/** What an archived record's subtitle says while its clone stays with it:
 *  the Archive page's row, where Restore and Delete are. */
const CLONE_KEPT = "Clone kept";

/** Whether a record owns a clone: one it provisioned here, or one it took over. */
const ownsClone = (entry: RosterEntry): boolean => entry.workspace?.mode === "isolated" || entry.workspace?.mode === "inherited";

/** A clone the record owns that nothing has yet said must stay. */
const hasUnretainedClone = (entry: RosterEntry): boolean => ownsClone(entry) && entry.cloneRetention === undefined;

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
	workspacesAt,
	catalog,
	now,
}: {
	roster: WorkerRoster;
	cleanup: CleanupQueue;
	/** This station's isolated managed root, where the clones it provisions live. */
	isolatedWorkspaces(tend: Handle): ManagedWorkspaces;
	/** A managed root by its namespace: where a clone a record took over lives
	 *  (ADR 2026-10-01, one owner per clone). Shared checkouts and every path
	 *  outside a managed root are untouchable. */
	workspacesAt(tend: Handle, namespace: string): ManagedWorkspaces;
	/** The repositories this station's profile manages. */
	catalog: ManagedRepositories;
	/** The instant as an ISO stamp, the station's clock. */
	now: () => string;
}) => {
	const managedRepository = (value: string, slot: string): ManagedRepository => {
		if (!isManagedRepository(value, catalog)) {
			throw new Error(`Worker ${slot} records a repository Tend does not manage.`);
		}
		return value;
	};
	const { queue, forgetIntent, settle, reclaimOrRetain, discardOrKeep, stopServices, ownedClonesOf } = createCloneDisposal<Handle>({
		roster,
		cleanup,
		isolatedWorkspaces,
		workspacesAt,
		now,
	});

	/**
	 * The `remove` hook. Intent first, then the deepest-first cascade through
	 * the same public archive verb, then what this Worker left running in its
	 * clone, then the clone itself, and only then the intent goes away. A clone that holds work nothing else does
	 * stays with the archived record, and the record's subtitle says so; a
	 * delete takes it, local work included.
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
			await discardOrKeep(tend, entry);
			return;
		}

		if (entry.workspace?.mode === "isolated" || entry.workspace?.mode === "inherited") {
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

		const [clone] = ownedClonesOf(tend, entry);
		if (clone === undefined) {
			await settle(entry.slot);
			return;
		}
		const serviceData = await stopServices(tend, entry);
		const kept = await reclaimOrRetain(tend, entry);
		if (kept === undefined) {
			await clone.workspaces.dropServiceData?.(serviceData);
			return;
		}
		if (serviceData.length > 0) await roster.patch(entry.slot, (current) => ({ ...current, serviceData }));
		if (!ctx.sessions.some((session) => session.id === event.session.id)) return;
		const bytes = await clone.workspaces.size?.(clone.slot).catch(() => undefined);
		const subtitle = [CLONE_KEPT, ...(bytes === undefined ? [] : [diskSize(bytes)]), kept.fragment].join(" · ");
		await tend.sessions.rename(event.session.id, { displayName: event.session.displayName, subtitle });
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
		if (entry.workspace?.mode === "isolated" || entry.workspace?.mode === "inherited") {
			await queue({
				slot: entry.slot,
				reason: "archive",
				cwd: entry.workspace.cwd,
				at: now(),
			});
			await reclaimOrRetain(tend, entry);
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
		for (const clone of ownedClonesOf(tend, entry)) {
			const prepared = await clone.workspaces.prepare({
				slot: clone.slot,
				repository: managedRepository(clone.repository, entry.slot),
				branch: clone.branch,
			});
			if (prepared.checkout !== clone.cwd) {
				throw new Error(
					`The restored clone for worker ${entry.slot} is not at its recorded path.`,
				);
			}
		}
		await roster.patch(entry.slot, (candidate) => ({
			...omit(candidate, "archived", "cloneRetention", "serviceData"),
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
	 * station, is left alone: that archive refused or never happened, the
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
		const attempt = async (entry: RosterEntry): Promise<void> => {
			try {
				await reclaimOrRetain(tend, entry);
				provenGone.add(entry.slot);
			} catch (error) {
				failures.push({ slot: entry.slot, message: messageOf(error) });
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
			if (entry !== undefined && isReclaimable(entry)) await attempt(entry);
		}

		const queuedSlots = new Set(queued.map((intent) => intent.slot));
		const stale = entries.filter(
			(entry) =>
				entry.archived === true &&
				hasUnretainedClone(entry) &&
				!provenGone.has(entry.slot) &&
				!queuedSlots.has(entry.slot),
		);
		for (const entry of stale) {
			for (const clone of ownedClonesOf(tend, entry)) {
				if ((await clone.workspaces.list()).includes(clone.slot)) await attempt(entry);
				else provenGone.add(entry.slot);
			}
		}

		/* A restored Worker is back with its clone: the subtitle its archive
		   wrote goes back to the goal. */
		for (const session of sessions.filter((each) => each.subtitle?.startsWith(`${CLONE_KEPT} · `) === true)) {
			const entry = entries.find((candidate) => candidate.sessionId === session.id && candidate.archived !== true);
			if (entry !== undefined) await tend.sessions.rename(session.id, { displayName: session.displayName, subtitle: entry.goal });
		}
		return failures;
	};

	return { remove, restore, reconcileCleanup, discardPending };
};
