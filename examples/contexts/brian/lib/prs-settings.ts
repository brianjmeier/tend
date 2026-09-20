// prs-settings.ts — what the PRs context is told about its world: the login, the repository, the bot, the knobs; shared with Workers, which hands PRs its sessions.

import { repository as defaultRepository } from "./github";
import { managedRepositoryOf, type ManagedRepository } from "./managed-workspaces";
import { defaultRosterRoot } from "./worker-roster";
import { join } from "node:path";

export type Settings = { me: string; reviewBot: string; owner: string; repo: string; workspaceRepo: ManagedRepository; capacity: number; statePath: string
	/** The self-reviewer's route on a draft handed over for babysitting; absent means the profile's own main model and default thinking. */
	selfReview?: { model?: string; thinkingLevel?: string } };

const prsStatePath = (environment: Readonly<Record<string, string | undefined>> = process.env) => join(defaultRosterRoot(environment, "prs"), "prs.json");

export const settingsOf = (environment: Readonly<Record<string, string | undefined>> = process.env, login = "brianjmeier"): Settings => {
	const repository = environment.PRS_REPOSITORY ?? defaultRepository;
	const [owner = "", repo = ""] = repository.split("/");
	return {
		me: environment.PRS_DEV_LOGIN ?? login,
		reviewBot: environment.PRS_REVIEW_BOT ?? "coderabbitai",
		owner,
		repo,
		workspaceRepo: managedRepositoryOf(environment.PRS_WORKSPACE_REPO ?? "monorepo", "PRS_WORKSPACE_REPO"),
		capacity: Number(environment.PRS_CAPACITY ?? 30),
		statePath: prsStatePath(environment),
		selfReview: { model: environment.PRS_SELF_REVIEW_MODEL, thinkingLevel: environment.PRS_SELF_REVIEW_THINKING_LEVEL },
	};
};
