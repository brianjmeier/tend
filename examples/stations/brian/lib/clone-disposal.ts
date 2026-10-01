import { couldNotVerify, type CloneRetention } from "./clone-retention";
import { omit } from "./decode";
import { messageOf } from "./errors";
import { WorkspacePreservedError, type ManagedWorkspaces } from "./managed-workspaces";
import type { CleanupIntent, RosterEntry } from "./roster-entry";
import type { CleanupQueue, WorkerRoster } from "./worker-roster";

/** A clone a record owns, where it lives — the managed root it stands under and its slot there — and what it checked out where. */
export type OwnedClone = { workspaces: ManagedWorkspaces; slot: string; cwd: string; repository: string; branch: string };

/**
 * How a Worker's clone leaves the disk and its record settles: the intent
 * queued first, the clone removed and proven gone — or kept, with the
 * sentence that says why on the record — and the intent forgotten last.
 * Every hook and verb of the lifecycle is one of these sentences in order.
 * A record owns at most one clone (ADR 2026-10-01, one owner per clone): the
 * one it provisioned under this station's root, or one it took over, under
 * the root it lives in.
 */
export const createCloneDisposal = <Handle>({
	roster,
	cleanup,
	isolatedWorkspaces,
	workspacesAt,
	now,
}: {
	roster: WorkerRoster;
	cleanup: CleanupQueue;
	isolatedWorkspaces(tend: Handle): ManagedWorkspaces;
	workspacesAt(tend: Handle, namespace: string): ManagedWorkspaces;
	now: () => string;
}) => {
	/** The clone a record owns, where it lives; none for a record that owns no clone. */
	const ownedClonesOf = (tend: Handle, entry: RosterEntry): OwnedClone[] => {
		const workspace = entry.workspace;
		if (workspace?.mode === "isolated") return [{ workspaces: isolatedWorkspaces(tend), slot: entry.slot, cwd: workspace.cwd, repository: workspace.repository, branch: workspace.branch }];
		if (workspace?.mode === "inherited") return [{ workspaces: workspacesAt(tend, workspace.clone.namespace), slot: workspace.clone.slot, cwd: workspace.cwd, repository: workspace.repository, branch: workspace.branch }];
		return [];
	};
	/** Remove the clone and prove it is gone before the intent may be dropped. */
	const removedAndGone = async (
		clone: OwnedClone,
		how: { discardLocalWork: true } | undefined,
		stillThere: string,
	): Promise<void> => {
		await clone.workspaces.remove(clone.slot, how);
		if ((await clone.workspaces.list()).includes(clone.slot)) throw new Error(stillThere);
	};
	const reclaim = (clone: OwnedClone): Promise<void> =>
		removedAndGone(clone, undefined, `The managed clone for worker ${clone.slot} is still on disk.`);
	/** Local work and all. */
	const discard = (clone: OwnedClone): Promise<void> =>
		removedAndGone(clone, { discardLocalWork: true }, "The clone is still on disk.");

	const forgetIntent = (slot: string): Promise<void> =>
		cleanup.mutate((intents) => ({
			intents: intents.filter((intent) => intent.slot !== slot),
			result: undefined,
		}));

	/* The record carries the sentence and its fragment together (R7), so a
	   row never has to look the sentence back up. */
	const settle = async (slot: string, retained?: CloneRetention): Promise<CloneRetention | undefined> => {
		await roster.patch(slot, (entry) => ({
			...omit(entry, "cloneRetention", "serviceData"), archived: true,
			...(retained === undefined ? {} : { cloneRetention: { at: now(), reason: retained.sentence, fragment: retained.fragment } }),
		}));
		await forgetIntent(slot);
		return retained;
	};

	/** A failed proof or cleanup preserves the clone without trapping the session. */
	const reclaimOrRetain = async (tend: Handle, entry: RosterEntry): Promise<CloneRetention | undefined> => {
		let retained: CloneRetention | undefined;
		for (const clone of ownedClonesOf(tend, entry)) {
			try { await reclaim(clone); }
			catch (error) {
				retained = error instanceof WorkspacePreservedError
					? { fragment: error.assessment.fragment, sentence: error.assessment.reason }
					: couldNotVerify(messageOf(error));
			}
		}
		return settle(entry.slot, retained);
	};

	const queue = async (intent: CleanupIntent): Promise<void> => {
		await cleanup.mutate((intents) => ({
			intents: [...intents.filter((current) => current.slot !== intent.slot), intent],
			result: undefined,
		}));
	};

	/** What the Worker started in its clone and left running stops before the
	 *  clone is touched — services follow the clone. Answers the projects
	 *  whose volumes and network are now the clone's alone. */
	const stopServices = async (tend: Handle, entry: RosterEntry): Promise<string[]> => {
		const stopped: string[] = [];
		for (const clone of ownedClonesOf(tend, entry)) stopped.push(...((await clone.workspaces.stopServices?.(clone.slot)) ?? []));
		return stopped;
	};

	/**
	 * The clone goes with the record, local work included: permanent
	 * deletion of the archived record, with the service data its archive
	 * kept. Nothing here refuses: a removal that fails is recorded as
	 * could-not-verify, and the record still goes.
	 */
	const discardOrKeep = async (tend: Handle, entry: RosterEntry): Promise<CloneRetention | undefined> => {
		let retained: CloneRetention | undefined;
		for (const clone of ownedClonesOf(tend, entry)) {
			const stopped = (await clone.workspaces.stopServices?.(clone.slot).catch(() => undefined)) ?? [];
			await clone.workspaces.dropServiceData?.([...new Set([...stopped, ...(entry.serviceData ?? [])])]).catch(() => undefined);
			try { await discard(clone); }
			catch (error) { retained = couldNotVerify(messageOf(error)); }
		}
		return settle(entry.slot, retained);
	};

	return { queue, forgetIntent, settle, reclaimOrRetain, discardOrKeep, stopServices, ownedClonesOf };
};
