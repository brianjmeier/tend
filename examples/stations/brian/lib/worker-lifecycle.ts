import { createCloneDisposal } from "./clone-disposal";
import { omit } from "./decode";
import { messageOf } from "./errors";
import type { ManagedCommandHost } from "./managed-command";
import { answeredGone, type SessionAwait } from "./session-gone";
import { renameSession, subtitled, type Renaming } from "./session-identity";
import { isManagedRepository, type ManagedRepositories, type ManagedRepository, type ManagedWorkspaces } from "./managed-workspaces";
import type { CleanupIntent, RosterEntry, WorkerLaunchRef } from "./roster-entry";
import { slotFromDisplayName, type CleanupQueue, type WorkerRoster } from "./worker-roster";

export { isRetired } from "./roster-entry";
export { supervisedDescendants, type Descendant } from "./supervised-descendants";
export { slotFromDisplayName } from "./worker-roster";


export type LifecycleConversationGlance = {
	program: string;
	status: "idle" | "failed" | "running" | "waiting" | "compacting" | "stopping" | "exited";
	revision: number;
	epoch: number;
	pendingRequests: number;
	asks: { waiting: number; open: number };
	model?: string;
	thinkingLevel?: string;
	contextPercent?: number;
	statusLine?: string;
	turnEnd?: { kind: string };
};

export type LifecycleSession = {
	id: string;
	displayName: string;
	subtitle?: string;
	alive: boolean;
	inputRevision?: number;
	lastPromptAt?: string;
	conversation?: LifecycleConversationGlance;
	unlisted?: true;
	refs?: readonly WorkerLaunchRef[];
	hostedIn?: string;
};

type RemovalReason = "archive" | "delete";

interface LifecycleTend extends ManagedCommandHost {
	sessions: {
		archive(id: string): Promise<void>;
		delete(id: string): Promise<void>;
		await?: SessionAwait;
		identity: Renaming["identity"];
		rename: Renaming["rename"];
	};
}

export type CleanupFailure = { slot: string; message: string };

const CLONE_KEPT = "Clone kept";

const ownsClone = (entry: RosterEntry): boolean => entry.workspace?.mode === "isolated" || entry.workspace?.mode === "inherited";

const hasUnretainedClone = (entry: RosterEntry): boolean => ownsClone(entry) && entry.cloneRetention === undefined;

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
	isolatedWorkspaces(tend: Handle): ManagedWorkspaces;
	workspacesAt(tend: Handle, namespace: string): ManagedWorkspaces;
	catalog: ManagedRepositories;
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

	const provenGone = new Set<string>();
	const failures = new Map<string, CleanupFailure>();
	let isDisposing = false;
	let board: ReadonlySet<string> = new Set();
	const held = new Set<string>();
	let holds = 0;
	let inHand: { slot: string; done: Promise<void> } | undefined;

	const holding = async (slot: string, work: () => Promise<void>): Promise<void> => {
		held.add(slot);
		holds += 1;
		try {
			while (inHand?.slot === slot) await inHand.done;
			await work();
		} finally {
			held.delete(slot);
			holds += 1;
		}
	};

	const intentOf = (entry: RosterEntry, reason: CleanupIntent["reason"], sessionId?: string): CleanupIntent | undefined =>
		entry.workspace?.mode === "isolated" || entry.workspace?.mode === "inherited"
			? { slot: entry.slot, reason, cwd: entry.workspace.cwd, at: now(), ...(sessionId === undefined ? {} : { sessionId }) }
			: undefined;

	const leaveForDisposal = async (entry: RosterEntry, intent: CleanupIntent | undefined): Promise<void> => {
		if (intent === undefined) {
			await settle(entry.slot);
			return;
		}
		await roster.patch(entry.slot, (current) => ({ ...current, archived: true }));
	};

	const remove = async (
		tend: Handle,
		event: { reason: RemovalReason; session: LifecycleSession },
		ctx: { sessions: LifecycleSession[] },
	): Promise<void> => {
		const entries = await roster.entries();
		const entry = entryFor(entries, event.session);
		if (entry === undefined) return;
		await holding(entry.slot, async () => {
			const intent = intentOf(entry, event.reason, event.session.id);
			if (intent !== undefined) await queue(intent);
			await leaveForDisposal(entry, intent);
		});
	};

	const discardPending = async (_tend: Handle, slot: string): Promise<void> => {
		const entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
		if (entry === undefined) throw new Error(`No Worker holds the slot ${slot}.`);
		if (entry.sessionId !== undefined) {
			throw new Error(`Worker ${slot} has a session; archive it instead.`);
		}
		await holding(entry.slot, async () => {
			const intent = intentOf(entry, "archive");
			if (intent !== undefined) await queue(intent);
			await leaveForDisposal(entry, intent);
		});
	};

	type Provision = { slot: string; done: Promise<void>; failed: boolean };
	const provisions = new Map<string, Provision>();

	const markRestored = async (slot: string, sessionId: string): Promise<void> => {
		await roster.patch(slot, (candidate) => ({
			...omit(candidate, "archived", "cloneRetention", "serviceData", "leaving", "leavingFailure", "leavingFailureMailedAt"),
			sessionId,
		}));
		await forgetIntent(slot);
	};

	const provision = (tend: Handle, slot: string, sessionId: string): Promise<void> => {
		const done = holding(slot, async () => {
			const entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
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
			await markRestored(slot, sessionId);
		});
		const record: Provision = { slot, done, failed: false };
		provisions.set(sessionId, record);
		void Promise.resolve(tend.manage(() => ({
			result: done.then(
				() => { if (provisions.get(sessionId) === record) provisions.delete(sessionId); },
				() => { record.failed = true; },
			),
			teardown: () => done.then(() => undefined, () => undefined),
		}))).catch(() => undefined);
		return done;
	};

	const restore = async (
		tend: Handle,
		session: { id: string; displayName: string },
	): Promise<void> => {
		const entries = await roster.entries();
		const entry = entryFor(entries, session);
		if (entry === undefined) return;
		void provision(tend, entry.slot, session.id).catch(() => undefined);
		await markRestored(entry.slot, session.id);
	};

	const preparing = (tend: Handle, sessionId: string): Promise<void> | undefined => {
		const record = provisions.get(sessionId);
		if (record === undefined) return undefined;
		return record.failed ? provision(tend, record.slot, sessionId) : record.done;
	};

	type Disposal = { entry: RosterEntry; how: "discard" | "release" | "reclaim" };
	const howOf = (intent: CleanupIntent): Disposal["how"] => {
		if (intent.reason === "delete") return "discard";
		return intent.sessionId === undefined ? "reclaim" : "release";
	};
	const pendingDisposals = async (tend: Handle): Promise<Disposal[]> => {
		const entries = await roster.entries();
		const bySlot = new Map(entries.map((entry) => [entry.slot, entry]));
		const isOnBoard = (entry: RosterEntry): boolean => entry.sessionId !== undefined && board.has(entry.sessionId);
		const isDisposable = (entry: RosterEntry, reason: CleanupIntent["reason"]): boolean =>
			reason === "delete" ? ownsClone(entry) : hasUnretainedClone(entry) && (entry.archived === true || entry.departed !== true);
		const queued = await cleanup.intents();
		const asked = queued.flatMap((intent): Disposal[] => {
			const entry = bySlot.get(intent.slot);
			return entry !== undefined && !isOnBoard(entry) && isDisposable(entry, intent.reason) ? [{ entry, how: howOf(intent) }] : [];
		});
		const queuedSlots = new Set(queued.map((intent) => intent.slot));
		const stale: Disposal[] = [];
		for (const entry of entries.filter((each) => each.archived === true && hasUnretainedClone(each) && !provenGone.has(each.slot) && !queuedSlots.has(each.slot))) {
			for (const clone of ownedClonesOf(tend, entry)) {
				if ((await clone.workspaces.list()).includes(clone.slot)) stale.push({ entry, how: "reclaim" });
				else provenGone.add(entry.slot);
			}
		}
		return [...asked, ...stale];
	};

	const dispose = async (tend: Handle, { entry, how }: Disposal): Promise<void> => {
		if (how === "discard") {
			await discardOrKeep(tend, entry);
			return;
		}
		if (how === "reclaim") {
			await reclaimOrRetain(tend, entry);
			return;
		}
		const [clone] = ownedClonesOf(tend, entry);
		const serviceData = await stopServices(tend, entry);
		const kept = await reclaimOrRetain(tend, entry);
		if (kept === undefined) await clone?.workspaces.dropServiceData?.(serviceData);
		else if (serviceData.length > 0) await roster.patch(entry.slot, (current) => ({ ...current, serviceData }));
	};

	const disposeAll = async (tend: Handle, signal: AbortSignal): Promise<void> => {
		const tried = new Set<string>();
		while (!signal.aborted) {
			const holdsBefore = holds;
			const pending = await pendingDisposals(tend);
			if (holds !== holdsBefore) continue;
			const next = pending.find(({ entry }) => !tried.has(entry.slot) && !held.has(entry.slot));
			if (next === undefined) return;
			const { slot } = next.entry;
			tried.add(slot);
			const done = dispose(tend, next).then(
				() => { failures.delete(slot); provenGone.add(slot); },
				(error) => { failures.set(slot, { slot, message: messageOf(error) }); },
			);
			inHand = { slot, done };
			await done;
			inHand = undefined;
		}
	};

	const startDisposing = async (tend: Handle, sessions: readonly LifecycleSession[]): Promise<void> => {
		board = new Set(sessions.map((session) => session.id));
		if (isDisposing) return;
		const waiting = new Set((await pendingDisposals(tend)).map((disposal) => disposal.entry.slot));
		for (const slot of failures.keys()) if (!waiting.has(slot)) failures.delete(slot);
		if (waiting.size === 0 || isDisposing) return;
		isDisposing = true;
		const finished = () => { isDisposing = false; };
		void Promise.resolve(tend.manage(() => {
			const controller = new AbortController();
			const run = disposeAll(tend, controller.signal).finally(finished);
			return { result: run, teardown: () => { controller.abort(); return run.catch(() => undefined); } };
		})).catch(finished);
	};

	const archiveVanished = async (tend: Handle, entries: readonly RosterEntry[]): Promise<void> => {
		const sessionAwait = tend.sessions.await;
		if (sessionAwait === undefined) return;
		for (const entry of entries) {
			if (entry.departed !== true || entry.archived === true || entry.sessionId === undefined || !hasUnretainedClone(entry)) continue;
			if (await answeredGone(sessionAwait, entry.sessionId)) await roster.patch(entry.slot, (current) => (current.departed === true && current.sessionId === entry.sessionId ? { ...current, archived: true } : current));
		}
	};

	const reconcileCleanup = async (
		tend: Handle,
		sessions: readonly LifecycleSession[],
		entries: readonly RosterEntry[],
	): Promise<void> => {
		await archiveVanished(tend, entries);
		await startDisposing(tend, sessions);
		for (const session of sessions.filter((each) => each.subtitle?.startsWith(`${CLONE_KEPT} · `) === true)) {
			const entry = entries.find((candidate) => candidate.sessionId === session.id && candidate.archived !== true);
			if (entry !== undefined) await renameSession(tend.sessions, session.id, subtitled(entry.goal));
		}
	};

	const cleanupFailures = (): CleanupFailure[] => [...failures.values()];

	return { remove, restore, preparing, reconcileCleanup, cleanupFailures, discardPending };
};
