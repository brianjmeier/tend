// prs-settings.ts — what the PRs station is told about its world: the login, the repository, the bot, the knobs; shared with Workers, which hands PRs its sessions.

import { githubNameOf, managedRepositoryOf, type ManagedRepositories, type ManagedRepository } from "./managed-workspaces";
import { defaultRosterRoot } from "./worker-roster";
import { join } from "node:path";

export type Settings = { me: string; reviewBot: string; owner: string; repo: string; workspaceRepo: ManagedRepository; capacity: number; statePath: string
	/** The self-reviewer's route on a draft handed over for babysitting; absent means the profile's own main model and default thinking. */
	selfReview?: { model?: string; thinkingLevel?: string } };

const prsStatePath = (environment: Readonly<Record<string, string | undefined>> = process.env) => join(defaultRosterRoot(environment, "prs"), "prs.json");

export const settingsOf = (environment: Readonly<Record<string, string | undefined>>, login: string | undefined, catalog: ManagedRepositories): Settings => {
	const configured = environment.PRS_WORKSPACE_REPO ?? Object.keys(catalog)[0];
	const workspaceRepo = configured === undefined ? "" : managedRepositoryOf(configured, "PRS_WORKSPACE_REPO", catalog);
	const repository = environment.PRS_REPOSITORY ?? (workspaceRepo === "" ? "" : githubNameOf(workspaceRepo, catalog));
	const [owner = "", repo = ""] = repository.split("/");
	return {
		me: environment.PRS_DEV_LOGIN ?? login ?? "me",
		reviewBot: environment.PRS_REVIEW_BOT ?? "coderabbitai",
		owner,
		repo,
		workspaceRepo,
		capacity: Number(environment.PRS_CAPACITY ?? 30),
		statePath: prsStatePath(environment),
		selfReview: { model: environment.PRS_SELF_REVIEW_MODEL, thinkingLevel: environment.PRS_SELF_REVIEW_THINKING_LEVEL },
	};
};
