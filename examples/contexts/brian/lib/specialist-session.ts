import type { Card } from "./card";
import { boundedDisplayName } from "./display-name";
import {
	managedDefaultBranch,
	type ManagedRepository,
	type ManagedWorkspaces,
} from "./managed-workspaces";
import type { SpecialistRecipes } from "./specialist-recipes";

export type SpecialistCard = Card;

export interface SpecialistTend {
	sessions: {
		/** A specialist is a conversation on the context's declared agent
		 *  program — the daemon owns the child and its session file. */
		spawn(input: {
			displayName: string;
			conversation: {
				prompt?: string;
				cwd?: string;
				model?: { provider: string; modelId: string };
				thinkingLevel?: string;
			};
		}): Promise<{ id: string }>;
		draw(id: string, card: Card): Promise<unknown>;
	};
}

export const startSpecialistSession = async ({
	tend,
	workspaces,
	recipes,
	slot,
	identity,
	title,
	prompt,
	model,
	repository,
	branch,
	spareBranch,
	cardTitle,
}: {
	tend: SpecialistTend;
	workspaces: ManagedWorkspaces;
	recipes: SpecialistRecipes;
	slot: string;
	identity: string;
	title: string;
	prompt: string;
	/** An explicit Pi model route, worn by the spawn and every revive. */
	model?: { provider: string; modelId: string };
	repository: ManagedRepository;
	branch?: string;
	spareBranch?: string;
	cardTitle: string;
}): Promise<{ sessionId: string; slot: string; checkout: string }> => {
	/* Durable intent before the side effect (§6): the recipe is recorded before
	   the clone exists, so `restore` can rebuild this exact workspace later even
	   if this spawn dies between here and the session. */
	await recipes.record({
		slot,
		repository,
		branch: branch ?? managedDefaultBranch(repository),
	});
	const workspace = await workspaces.prepare({
		slot,
		repository,
		...(branch === undefined ? {} : { branch }),
		...(spareBranch === undefined ? {} : { spareBranch }),
	});
	let published = false;
	try {
		/* The name carries the subject and the title, nothing else: the clone
		   slot is deterministic from the subject now, so the lifecycle hooks
		   recompute it instead of reading it off the stage. */
		const session = await tend.sessions.spawn({
			displayName: boundedDisplayName(identity, title),
			conversation: {
				prompt,
				cwd: workspace.checkout,
				...(model === undefined ? {} : { model }),
			},
		});
		published = true;
		await tend.sessions.draw(session.id, {
			title: cardTitle,
			chips: [workspace.repository, workspace.branch],
			tone: "active",
		});
		return { sessionId: session.id, slot, checkout: workspace.checkout };
	} finally {
		if (!published && workspace.created) await workspaces.remove(slot);
	}
};
