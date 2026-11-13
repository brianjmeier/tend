import { standInOwnClone, type OwnClone } from "./clone-transfer";
import { currentBranch, trackingRef } from "./git-branch";
import { runChecked, type ManagedCommandRunner } from "./managed-command";
import type { ManagedRepositories, ManagedRepository } from "./managed-repositories";
import { repositoryOfCheckout } from "./managed-workspaces";
import type { RosterEntry } from "./roster-entry";
import type { WorkerRoster } from "./worker-roster";
import type { WorkspaceStorage } from "./workspace-storage";

export type OwnCheckout = {
	/** Stands the Worker in a clone of its own and answers with the sentence to tell it; throws the sentence
	 *  that says what must happen first when a clone cannot honestly be made. */
	give(sessionId: string): Promise<{ note: string }>;
};

const UNNAMEABLE = "That checkout is not one of Tend's managed clones, so Workers cannot prepare a clone of it. Delegate a Worker into a clone of its own and run this there.";
const NO_BRANCH = "That checkout is not on a branch, and a clone of your own is cloned from one. Check out a branch and push it, then call database again.";
const STANDING_NOWHERE = "The Worker that was stood in a clone of its own is not standing anywhere.";

export const createOwnCheckouts = (deps: {
	station: string;
	roster: Pick<WorkerRoster, "entries" | "mutate">;
	commands: ManagedCommandRunner;
	storage: WorkspaceStorage;
	catalog: ManagedRepositories;
	ownClone(slot: string, repository: ManagedRepository, branch: string): Promise<string>;
	/** Copies the work `from` has not committed into `to`; answers whether there was any. */
	carry(from: string, to: string): Promise<{ carried: boolean }>;
}): OwnCheckout => {
	const repositoryOf = async (entry: RosterEntry, cwd: string): Promise<ManagedRepository | undefined> => {
		const workspace = entry.workspace;
		if (workspace !== undefined && "cwd" in workspace && (workspace.mode === "isolated" || workspace.mode === "inherited")) return workspace.repository;
		return repositoryOfCheckout(deps.storage, deps.catalog, cwd);
	};
	const isOnOrigin = async (cwd: string, branch: string): Promise<boolean> => {
		try {
			await runChecked(deps.commands, ["git", "-C", cwd, "rev-parse", "--verify", "--quiet", trackingRef(branch)]);
			return true;
		} catch {
			return false;
		}
	};
	return {
		give: async (sessionId) => {
			const entry = (await deps.roster.entries()).find((candidate) => candidate.archived !== true && candidate.sessionId === sessionId);
			if (entry === undefined) throw new Error(`Session ${sessionId} stands in no checkout on the ${deps.station} roster, so it cannot be moved into a clone of its own.`);
			const workspace = entry.workspace;
			const cwd = workspace !== undefined && "cwd" in workspace ? workspace.cwd : undefined;
			const repository = cwd === undefined ? undefined : await repositoryOf(entry, cwd);
			if (cwd === undefined || repository === undefined) throw new Error(UNNAMEABLE);
			const branch = await currentBranch(deps.commands, cwd);
			if (branch === null) throw new Error(NO_BRANCH);
			if (!(await isOnOrigin(cwd, branch))) throw new Error(`Your branch ${branch} is not on origin yet, and a clone of your own is cloned from origin. Push it, then call database again.`);
			const checkout = await deps.ownClone(entry.slot, repository, branch);
			const { carried } = await deps.carry(cwd, checkout);
			const own: OwnClone = { cwd: checkout, repository, branch };
			if ((await standInOwnClone(deps.roster, sessionId, own)) === null) throw new Error(STANDING_NOWHERE);
			const cloneBranch = (await currentBranch(deps.commands, checkout)) ?? branch;
			const carriedSentence = carried ? " The work it had not committed came with you." : "";
			return { note: `You now stand in your own clone at ${checkout} (${repository} on ${cloneBranch}): ${cwd} is shared with another Worker, and one .env points at one database.${carriedSentence} Run your work there.` };
		},
	};
};
