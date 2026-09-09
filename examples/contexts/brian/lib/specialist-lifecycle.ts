import {
	createManagedCommandRunner,
	type ManagedCommandHost,
} from "./managed-command";
import {
	createManagedWorkspaces,
	managedDefaultBranch,
	type ManagedWorkspaces,
} from "./managed-workspaces";
import {
	createSpecialistRecipes,
	type SpecialistRecipes,
} from "./specialist-recipes";
import { specialistIdentityFrom, specialistSlotOf } from "./specialist-identity";

/**
 * The one place a specialist context reclaims a Tend-managed clone.
 *
 * Tend's single archive/kill implementation calls this before it commits, so a
 * session that never owned a clone is left alone, and a removal that fails
 * refuses the archive — the session stays visible and the retry is safe.
 *
 * Which clone: a legacy name spells its slot out; a current name carries only
 * the subject, and the owning context answers `slotFor(subject)` — it knows
 * its own deterministic keying. A subject the context cannot place owns
 * nothing here.
 */

export const removeSpecialistWorkspace = async ({
	tend,
	namespace,
	session,
	workspaces,
	slotFor,
}: {
	tend: ManagedCommandHost;
	namespace: string;
	session: { displayName: string };
	workspaces?: ManagedWorkspaces;
	slotFor?: (subject: string) => string | undefined;
}): Promise<void> => {
	const slot = specialistSlotOf(session, slotFor);
	if (slot === undefined) return;
	const managed =
		workspaces ??
		createManagedWorkspaces({
			namespace,
			runner: createManagedCommandRunner(tend),
		});
	await managed.remove(slot);
};

/**
 * The one place a specialist context reprovisions a clone it reclaimed.
 *
 * Removal deleted the clone the session's retained launch points at, so the
 * owner puts it back before the archived record returns (§6): the recorded
 * recipe rebuilds the same slot at the same managed path, and `prepare` is
 * idempotent, so a restore retried after a refusal succeeds. A session that
 * never owned a clone is left alone; a slot with no recorded recipe cannot be
 * rebuilt honestly, so the restore refuses and the record stays archived.
 */
export const restoreSpecialistWorkspace = async ({
	tend,
	namespace,
	session,
	workspaces,
	recipes,
	slotFor,
}: {
	tend: ManagedCommandHost;
	namespace: string;
	session: { displayName: string };
	workspaces?: ManagedWorkspaces;
	recipes?: SpecialistRecipes;
	slotFor?: (subject: string) => string | undefined;
}): Promise<void> => {
	const identity = specialistIdentityFrom(session.displayName);
	const slot = specialistSlotOf(session, slotFor);
	if (identity === undefined || slot === undefined) return;
	const recorded = await (
		recipes ?? createSpecialistRecipes({ namespace })
	).read(slot);
	if (recorded === undefined) {
		throw new Error(
			`The clone for ${identity.subject} (${slot}) has no recorded recipe, so it cannot be restored; start a new session instead.`,
		);
	}
	const managed =
		workspaces ??
		createManagedWorkspaces({
			namespace,
			runner: createManagedCommandRunner(tend),
		});
	const prepared = await managed.prepare({
		slot: recorded.slot,
		repository: recorded.repository,
		branch: recorded.branch,
		/* A restored clone may sit on a short-lived branch — a pull request's
		   head — so the default branch's spare seeds it and stands back up. */
		spareBranch: managedDefaultBranch(recorded.repository),
	});
	if (prepared.slot !== slot) {
		throw new Error(
			`The restored clone for ${identity.subject} is not at its recorded slot.`,
		);
	}
};
