import { randomUUID } from "node:crypto";

import {
	createManagedCommandRunner,
	type ManagedCommandHost,
} from "./managed-command";
import {
	createManagedWorkspaces,
	MANAGED_REPOSITORIES,
	type ManagedRepository,
} from "./managed-workspaces";
import { createSpecialistRecipes } from "./specialist-recipes";
import {
	startSpecialistSession,
	type SpecialistTend,
} from "./specialist-session";

export const managedWorkspaceInput = {
	repository: {
		type: "string",
		enum: [...MANAGED_REPOSITORIES],
		optional: true,
		description: "Repository to shallowly clone. Defaults to the example monorepo.",
	},
	branch: {
		type: "string",
		optional: true,
		description: "Remote branch to clone. Defaults to main.",
	},
} as const;

export const startDevboxSpecialist = ({
	tend,
	namespace,
	slot = randomUUID(),
	identity,
	title,
	prompt,
	model,
	repository,
	branch,
	spareBranch,
	cardTitle,
}: {
	tend: SpecialistTend & ManagedCommandHost;
	namespace: string;
	/** The managed slot for this specialist's clone. Absent means a fresh
	 *  private one; a context that keys its clones by subject — one directory
	 *  per pull request — names the deterministic slot here instead. */
	slot?: string;
	identity: string;
	title: string;
	prompt: string;
	/** An explicit Pi model route, worn by the spawn and every revive. */
	model?: { provider: string; modelId: string };
	repository: ManagedRepository;
	branch?: string;
	spareBranch?: string;
	cardTitle: string;
}): Promise<{ sessionId: string; slot: string; checkout: string }> =>
	startSpecialistSession({
		tend,
		workspaces: createManagedWorkspaces({
			namespace,
			runner: createManagedCommandRunner(tend),
		}),
		recipes: createSpecialistRecipes({ namespace }),
		slot,
		identity,
		title,
		prompt,
		...(model === undefined ? {} : { model }),
		repository,
		...(branch === undefined ? {} : { branch }),
		...(spareBranch === undefined ? {} : { spareBranch }),
		cardTitle,
	});
