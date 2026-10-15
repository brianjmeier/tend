import { createCloneDisposal } from "./clone-disposal";
import { diskSize } from "./clone-retention";
import { omit } from "./decode";
import { messageOf } from "./errors";
import { isManagedRepository, type ManagedRepositories, type ManagedRepository, type ManagedWorkspaces } from "./managed-workspaces";
import type { RosterEntry } from "./roster-entry";
import { endLanded, isLanded, supervisedDescendants } from "./supervised-descendants";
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
	model?: string;
	thinkingLevel?: string;
	contextPercent?: number;
	statusLine?: string;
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
};

type RemovalReason = "archive" | "delete";

interface LifecycleTend {
	sessions: {
		archive(id: string): Promise<void>;
		delete(id: string): Promise<void>;
		rename(id: string, identity: { displayName: string; subtitle?: string | null }): Promise<unknown>;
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

	const remove = async (
		tend: Handle,
		event: { reason: RemovalReason; session: LifecycleSession },
		ctx: { sessions: LifecycleSession[] },
	): Promise<void> => {
		const entries = await roster.entries();
		const entry = entryFor(entries, event.session);
		if (entry === undefined) return;

		if (event.reason === "delete") {
			for (const child of supervisedDescendants(entries, event.session.id, ctx.sessions).filter(isLanded)) {
				await endLanded(tend, child, "delete");
			}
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

		for (const child of supervisedDescendants(entries, event.session.id, ctx.sessions).filter(isLanded)) {
			await endLanded(tend, child, "archive");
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

		for (const session of sessions.filter((each) => each.subtitle?.startsWith(`${CLONE_KEPT} · `) === true)) {
			const entry = entries.find((candidate) => candidate.sessionId === session.id && candidate.archived !== true);
			if (entry !== undefined) await tend.sessions.rename(session.id, { displayName: session.displayName, subtitle: entry.goal });
		}
		return failures;
	};

	return { remove, restore, reconcileCleanup, discardPending };
};
