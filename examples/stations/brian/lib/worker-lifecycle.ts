import { createCloneDisposal } from "./clone-disposal";
import { couldNotVerify, type CloneRetention } from "./clone-retention";
import { omit } from "./decode";
import { messageOf } from "./errors";
import type { ManagedCommandHost } from "./managed-command";
import { answeredGone, type SessionAwait } from "./session-gone";
import { renameSession, subtitled, type Renaming } from "./session-identity";
import { isManagedRepository, isStationSlot, WorkspacePreservedError, type ManagedRepositories, type ManagedRepository, type ManagedWorkspaces } from "./managed-workspaces";
import { UUID_SLOT } from "./slot";
import { summaryLineOf } from "./text";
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
	backgroundTasks?: number;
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
		messages?: (input: { id: string; afterRevision?: number }) => Promise<{ messages: readonly { revision: number; spoken?: boolean }[]; nextRevision: number }>;
		identity: Renaming["identity"];
		rename: Renaming["rename"];
	};
}

export type CleanupFailure = { slot: string; message: string };

const CLONE_KEPT = "Clone kept";

export type KeptRecheck = { reclaimed: true } | { reclaimed: false; keptBecause: string; freedBytes: number };

export const ENDED_GRACE_MS = 24 * 60 * 60 * 1_000;

export type IdleClones = "reclaim" | "leave";

const ownsClone = (entry: RosterEntry): boolean => entry.workspace?.mode === "isolated" || entry.workspace?.mode === "inherited";

const hasUnretainedClone = (entry: RosterEntry): boolean => ownsClone(entry) && entry.cloneRetention === undefined && entry.cloneReleasedAt === undefined;

const wasFreed = (entry: RosterEntry): boolean =>
	entry.archived !== true && ownsClone(entry) && (entry.cloneReleasedAt !== undefined || entry.cloneRetention !== undefined);

const slotsNamedBy = (entry: RosterEntry): string[] => {
	const workspace = entry.workspace;
	const inherited = workspace?.mode === "inherited" ? [workspace.clone.slot] : [];
	const standing = workspace !== undefined && "cwd" in workspace ? workspace.cwd.split("/").filter((segment) => UUID_SLOT.test(segment)) : [];
	return [entry.slot, ...inherited, ...standing];
};

const keptBy = (error: unknown): CloneRetention =>
	error instanceof WorkspacePreservedError
		? { fragment: error.assessment.fragment, sentence: error.assessment.reason }
		: couldNotVerify(messageOf(error));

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
	peerEntries,
	idleClones,
}: {
	roster: WorkerRoster;
	cleanup: CleanupQueue;
	isolatedWorkspaces(tend: Handle): ManagedWorkspaces;
	workspacesAt(tend: Handle, namespace: string): ManagedWorkspaces;
	catalog: ManagedRepositories;
	now: () => string;
	peerEntries: () => Promise<readonly RosterEntry[]>;
	idleClones: IdleClones;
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
	let ended: ReadonlySet<string> = new Set();
	let orphansSeen: ReadonlySet<string> = new Set();
	const orphansKept = new Map<string, CloneRetention>();
	let isSweeping = false;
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
		(entry.workspace?.mode === "isolated" || entry.workspace?.mode === "inherited") && entry.cloneReleasedAt === undefined
			? { slot: entry.slot, reason, cwd: entry.workspace.cwd, at: now(), ...(sessionId === undefined ? {} : { sessionId }) }
			: undefined;

	const leaveForDisposal = async (entry: RosterEntry, intent: CleanupIntent | undefined): Promise<void> => {
		if (intent === undefined) {
			await settle(entry.slot, "archive");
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
			...omit(candidate, "archived", "departed", "cloneRetention", "serviceData", "leaving", "leavingFailure", "leavingFailureMailedAt", "endedAt", "endedEpoch", "cloneReleasedAt", "archivedAt", "cancelledAt"),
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

	const reinstate = (slot: string, sessionId: string): Promise<void> => holding(slot, () => markRestored(slot, sessionId));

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

	const hasQueuedMail = async (tend: Handle, sessionId: string): Promise<boolean> => {
		if (typeof tend.sessions.messages !== "function") return false;
		let afterRevision = 0;
		for (;;) {
			const page = await tend.sessions.messages({ id: sessionId, afterRevision }).catch(() => undefined);
			if (page === undefined || page.messages.length === 0) return false;
			if (page.messages.some((message) => message.spoken === false)) return true;
			afterRevision = page.nextRevision;
		}
	};

	type Disposal = { entry: RosterEntry; how: "discard" | "release" | "reclaim" | "free" };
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
		const isIdle = (entry: RosterEntry): boolean =>
			entry.archived !== true && hasUnretainedClone(entry) && entry.endedAt !== undefined && entry.sessionId !== undefined &&
			ended.has(entry.sessionId) && !queuedSlots.has(entry.slot) && Date.parse(now()) - Date.parse(entry.endedAt) >= ENDED_GRACE_MS;
		const idle: Disposal[] = [];
		for (const entry of idleClones === "reclaim" ? entries.filter(isIdle) : []) {
			if (!(await hasQueuedMail(tend, entry.sessionId!))) idle.push({ entry, how: "free" });
		}
		const stale: Disposal[] = [];
		for (const entry of entries.filter((each) => each.archived === true && hasUnretainedClone(each) && !provenGone.has(each.slot) && !queuedSlots.has(each.slot))) {
			for (const clone of ownedClonesOf(tend, entry)) {
				if ((await clone.workspaces.list()).includes(clone.slot)) stale.push({ entry, how: "reclaim" });
				else provenGone.add(entry.slot);
			}
		}
		return [...asked, ...idle, ...stale];
	};

	const dispose = async (tend: Handle, { entry, how }: Disposal): Promise<void> => {
		if (how === "discard") {
			await discardOrKeep(tend, entry);
			return;
		}
		if (how === "reclaim") {
			await reclaimOrRetain(tend, entry, "archive");
			return;
		}
		const [clone] = ownedClonesOf(tend, entry);
		const serviceData = await stopServices(tend, entry);
		const kept = await reclaimOrRetain(tend, entry, how === "free" ? "free" : "archive");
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
		ended = new Set(sessions.filter((session) => session.conversation?.status === "exited").map((session) => session.id));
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
			if (entry.departed !== true || entry.archived === true || entry.sessionId === undefined || !(hasUnretainedClone(entry) || wasFreed(entry))) continue;
			if (await answeredGone(sessionAwait, entry.sessionId)) await roster.patch(entry.slot, (current) => (current.departed === true && current.sessionId === entry.sessionId ? { ...current, archived: true } : current));
		}
	};

	const exitedOf = (sessions: readonly LifecycleSession[]): Set<string> =>
		new Set(sessions.filter((session) => session.conversation?.status === "exited").map((session) => session.id));

	const restoreReturned = async (tend: Handle, sessions: readonly LifecycleSession[], entries: readonly RosterEntry[]): Promise<void> => {
		const exited = exitedOf(sessions);
		const onBoard = new Set(sessions.map((session) => session.id));
		const alive = new Set(sessions.filter((session) => session.alive).map((session) => session.id));
		for (const entry of entries) {
			const id = entry.sessionId;
			if (id === undefined || !onBoard.has(id) || exited.has(id)) continue;
			if (!wasFreed(entry) && entry.archived !== true) continue;
			if (entry.archived === true && entry.endedAt === undefined && (entry.departed !== true || !alive.has(id))) continue;
			void provision(tend, entry.slot, id).catch(() => undefined);
			await markRestored(entry.slot, id);
		}
	};

	const noteEnded = async (sessions: readonly LifecycleSession[], entries: readonly RosterEntry[]): Promise<void> => {
		const epochs = new Map(sessions.flatMap((session) => (session.conversation?.status === "exited" ? [[session.id, session.conversation.epoch] as const] : [])));
		const onBoard = new Set(sessions.map((session) => session.id));
		for (const entry of entries) {
			const id = entry.sessionId;
			if (entry.archived === true || id === undefined || !hasUnretainedClone(entry) || !onBoard.has(id)) continue;
			const epoch = epochs.get(id);
			if (epoch !== undefined && entry.endedAt === undefined) {
				const at = now();
				await roster.patch(entry.slot, (current) => (current.sessionId === id && current.endedAt === undefined ? { ...current, endedAt: at, endedEpoch: epoch } : current));
			}
			if (entry.endedAt !== undefined && entry.endedEpoch !== epoch) {
				await roster.patch(entry.slot, (current) => (current.sessionId === id ? omit(current, "endedAt", "endedEpoch") : current));
			}
		}
	};

	const unnamedSlots = async (workspaces: ManagedWorkspaces): Promise<string[]> => {
		const named = new Set([...(await roster.entries()), ...(await peerEntries())].flatMap(slotsNamedBy));
		return (await workspaces.list()).filter((slot) => !named.has(slot) && !isStationSlot(slot));
	};

	const orphansDue = async (workspaces: ManagedWorkspaces): Promise<string[]> => {
		const unnamed = await unnamedSlots(workspaces);
		for (const slot of orphansKept.keys()) if (!unnamed.includes(slot)) orphansKept.delete(slot);
		const seenBefore = orphansSeen;
		orphansSeen = new Set(unnamed);
		return unnamed.filter((slot) => seenBefore.has(slot) && !orphansKept.has(slot));
	};

	const sweepOrphans = async (workspaces: ManagedWorkspaces, due: readonly string[], signal: AbortSignal): Promise<void> => {
		for (const slot of due) {
			if (signal.aborted || !(await unnamedSlots(workspaces)).includes(slot)) continue;
			try { await workspaces.remove(slot); }
			catch (error) { orphansKept.set(slot, keptBy(error)); }
		}
	};

	const startSweeping = async (tend: Handle): Promise<void> => {
		if (idleClones !== "reclaim" || isSweeping) return;
		const workspaces = isolatedWorkspaces(tend);
		const due = await orphansDue(workspaces).catch((): string[] => []);
		if (due.length === 0 || isSweeping) return;
		isSweeping = true;
		const finished = () => { isSweeping = false; };
		void Promise.resolve(tend.manage(() => {
			const controller = new AbortController();
			const run = sweepOrphans(workspaces, due, controller.signal).finally(finished);
			return { result: run, teardown: () => { controller.abort(); return run.catch(() => undefined); } };
		})).catch(finished);
	};

	const reconcileCleanup = async (
		tend: Handle,
		sessions: readonly LifecycleSession[],
		entries: readonly RosterEntry[],
	): Promise<void> => {
		await archiveVanished(tend, entries);
		await restoreReturned(tend, sessions, entries);
		if (idleClones === "reclaim") await noteEnded(sessions, await roster.entries());
		await startDisposing(tend, sessions);
		await startSweeping(tend);
		for (const session of sessions.filter((each) => each.subtitle?.startsWith(`${CLONE_KEPT} · `) === true)) {
			const entry = entries.find((candidate) => candidate.sessionId === session.id && candidate.archived !== true);
			if (entry !== undefined) await renameSession(tend.sessions, session.id, subtitled(summaryLineOf(entry.goal)));
		}
	};

	const recheckKept = async (tend: Handle, slot: string): Promise<KeptRecheck | undefined> => {
		let rechecked: KeptRecheck | undefined;
		await holding(slot, async () => {
			const entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
			if (entry?.archived !== true || entry.cloneRetention === undefined) return;
			await reclaimOrRetain(tend, entry, "archive");
			const after = (await roster.entries()).find((candidate) => candidate.slot === slot)?.cloneRetention;
			rechecked = after === undefined ? { reclaimed: true } : { reclaimed: false, keptBecause: after.reason, freedBytes: after.freedBytes ?? 0 };
		});
		return rechecked;
	};

	const cleanupFailures = (): CleanupFailure[] => [
		...failures.values(),
		...[...orphansKept].map(([slot, kept]) => ({ slot, message: `${CLONE_KEPT} · ${kept.fragment}` })),
	];

	return { remove, restore, reinstate, preparing, reconcileCleanup, cleanupFailures, discardPending, recheckKept };
};
