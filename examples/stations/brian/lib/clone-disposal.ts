import { couldNotVerify, type CloneRetention } from "./clone-retention";
import { omit } from "./decode";
import { messageOf } from "./errors";
import { WorkspacePreservedError, type ManagedWorkspaces } from "./managed-workspaces";
import type { CleanupIntent, RosterEntry } from "./roster-entry";
import type { CleanupQueue, WorkerRoster } from "./worker-roster";

/** Whether disposing a clone archives its Worker, or only frees the disk under a Worker that stays. */
export type Ending = "archive" | "free";

export type OwnedClone = { workspaces: ManagedWorkspaces; slot: string; cwd: string; repository: string; branch: string };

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
	const ownedClonesOf = (tend: Handle, entry: RosterEntry): OwnedClone[] => {
		const workspace = entry.workspace;
		if (workspace?.mode === "isolated") return [{ workspaces: isolatedWorkspaces(tend), slot: entry.slot, cwd: workspace.cwd, repository: workspace.repository, branch: workspace.branch }];
		if (workspace?.mode === "inherited") return [{ workspaces: workspacesAt(tend, workspace.clone.namespace), slot: workspace.clone.slot, cwd: workspace.cwd, repository: workspace.repository, branch: workspace.branch }];
		return [];
	};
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
	const discard = (clone: OwnedClone): Promise<void> =>
		removedAndGone(clone, { discardLocalWork: true }, "The clone is still on disk.");

	const forgetIntent = (slot: string): Promise<void> =>
		cleanup.mutate((intents) => ({
			intents: intents.filter((intent) => intent.slot !== slot),
			result: undefined,
		}));

	const settle = async (slot: string, ending: Ending, retained?: CloneRetention, freedBytes = 0): Promise<CloneRetention | undefined> => {
		const at = now();
		await roster.patch(slot, (entry) => ({
			...omit(entry, "cloneRetention", "serviceData"),
			...(ending === "archive" ? { archived: true } : {}),
			...(retained === undefined && ending === "free" ? { cloneReleasedAt: at } : {}),
			...(retained === undefined ? {} : { cloneRetention: { at, reason: retained.sentence, fragment: retained.fragment, ...(freedBytes === 0 ? {} : { freedBytes }) } }),
		}));
		await forgetIntent(slot);
		return retained;
	};

	const reclaimOrRetain = async (tend: Handle, entry: RosterEntry, ending: Ending): Promise<CloneRetention | undefined> => {
		let retained: CloneRetention | undefined;
		let freedBytes = 0;
		for (const clone of ownedClonesOf(tend, entry)) {
			try { await reclaim(clone); }
			catch (error) {
				retained = error instanceof WorkspacePreservedError
					? { fragment: error.assessment.fragment, sentence: error.assessment.reason }
					: couldNotVerify(messageOf(error));
				if (error instanceof WorkspacePreservedError) freedBytes += (await clone.workspaces.dropRebuildable?.(clone.slot).catch(() => 0)) ?? 0;
			}
		}
		return settle(entry.slot, ending, retained, freedBytes);
	};

	const queue = async (intent: CleanupIntent): Promise<void> => {
		await cleanup.mutate((intents) => ({
			intents: [...intents.filter((current) => current.slot !== intent.slot), intent],
			result: undefined,
		}));
	};

	const stopServices = async (tend: Handle, entry: RosterEntry): Promise<string[]> => {
		const stopped: string[] = [];
		for (const clone of ownedClonesOf(tend, entry)) stopped.push(...((await clone.workspaces.stopServices?.(clone.slot)) ?? []));
		return stopped;
	};

	const discardOrKeep = async (tend: Handle, entry: RosterEntry): Promise<CloneRetention | undefined> => {
		let retained: CloneRetention | undefined;
		for (const clone of ownedClonesOf(tend, entry)) {
			const stopped = (await clone.workspaces.stopServices?.(clone.slot).catch(() => undefined)) ?? [];
			await clone.workspaces.dropServiceData?.([...new Set([...stopped, ...(entry.serviceData ?? [])])]).catch(() => undefined);
			try { await discard(clone); }
			catch (error) { retained = couldNotVerify(messageOf(error)); }
		}
		return settle(entry.slot, "archive", retained);
	};

	return { queue, forgetIntent, settle, reclaimOrRetain, discardOrKeep, stopServices, ownedClonesOf };
};
