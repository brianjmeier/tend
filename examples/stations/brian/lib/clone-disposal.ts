import { CLONE_RETENTION, couldNotVerify, type CloneRetention } from "./clone-retention";
import { cloneInUseOf } from "./clone-in-use";
import { omit } from "./decode";
import { messageOf } from "./errors";
import { WorkspacePreservedError, type ManagedWorkspaces } from "./managed-workspaces";
import type { CleanupIntent, RosterEntry } from "./roster-entry";
import type { LifecycleSession } from "./worker-lifecycle";
import type { CleanupQueue, WorkerRoster } from "./worker-roster";

/**
 * How a Worker's clone leaves the disk and its record settles: the intent
 * queued first, the clone removed and proven gone — or kept, with the
 * sentence that says why on the record — and the intent forgotten last.
 * Every hook and verb of the lifecycle is one of these sentences in order.
 */
export const createCloneDisposal = <Handle>({
	roster,
	cleanup,
	isolatedWorkspaces,
	heldElsewhere,
	now,
}: {
	roster: WorkerRoster;
	cleanup: CleanupQueue;
	isolatedWorkspaces(tend: Handle): ManagedWorkspaces;
	heldElsewhere?: () => Promise<ReadonlySet<string>>;
	now: () => string;
}) => {
	/** The checkouts other stations' live sessions work in, read when asked. */
	const heldCheckouts = async (): Promise<ReadonlySet<string>> => (heldElsewhere === undefined ? new Set() : heldElsewhere());
	/** Remove the clone and prove it is gone before the intent may be dropped. */
	const removedAndGone = async (
		tend: Handle,
		slot: string,
		how: { discardLocalWork: true } | undefined,
		stillThere: string,
	): Promise<void> => {
		const workspaces = isolatedWorkspaces(tend);
		await workspaces.remove(slot, how);
		if ((await workspaces.list()).includes(slot)) throw new Error(stillThere);
	};
	const reclaim = (tend: Handle, slot: string): Promise<void> =>
		removedAndGone(tend, slot, undefined, `The managed clone for worker ${slot} is still on disk.`);
	/** Local work and all. */
	const discard = (tend: Handle, slot: string): Promise<void> =>
		removedAndGone(tend, slot, { discardLocalWork: true }, "The clone is still on disk.");

	const forgetIntent = (slot: string): Promise<void> =>
		cleanup.mutate((intents) => ({
			intents: intents.filter((intent) => intent.slot !== slot),
			result: undefined,
		}));

	/* The record carries the sentence and its fragment together (R7), so a
	   row never has to look the sentence back up. */
	const settle = async (slot: string, retained?: CloneRetention): Promise<CloneRetention | undefined> => {
		await roster.patch(slot, (entry) => ({
			...omit(entry, "cloneRetention", "discardClone"), archived: true,
			...(retained === undefined ? {} : { cloneRetention: { at: now(), reason: retained.sentence, fragment: retained.fragment } }),
		}));
		await forgetIntent(slot);
		return retained;
	};

	/** A failed proof or cleanup preserves the clone without trapping the session. */
	const reclaimOrRetain = async (tend: Handle, slot: string): Promise<CloneRetention | undefined> => {
		let retained: CloneRetention | undefined;
		try { await reclaim(tend, slot); }
		catch (error) {
			retained = error instanceof WorkspacePreservedError
				? { fragment: error.assessment.fragment, sentence: error.assessment.reason }
				: couldNotVerify(messageOf(error));
		}
		return settle(slot, retained);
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
	): Promise<CloneRetention | undefined> => {
		if (entry.workspace?.mode !== "isolated") return settle(entry.slot);
		/* The record's own session is the one leaving; only the others count. */
		const others = new Set(sessions.filter((session) => session.id !== entry.sessionId).map((session) => session.id));
		if (cloneInUseOf(entries, await heldCheckouts(), others)(entry)) return settle(entry.slot, CLONE_RETENTION.heldElsewhere);
		try {
			await discard(tend, entry.slot);
			return settle(entry.slot);
		} catch (error) {
			return settle(entry.slot, couldNotVerify(messageOf(error)));
		}
	};

	return { heldCheckouts, discard, queue, forgetIntent, settle, reclaimOrRetain, discardOrKeep };
};
