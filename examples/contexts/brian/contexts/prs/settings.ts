// settings.ts — what the context is told about its world: the login, the repository, the bot, the knobs. Imports lanes (the Settings type).

import { repository as defaultRepository } from "./lib/github";
import { REPOSITORIES, type ManagedRepository } from "./lib/managed-workspaces";
import { defaultRosterRoot } from "./lib/worker-roster";
import { join } from "node:path";
import type { Settings } from "./lanes";

export const managedRepositoryOf = (name: string): ManagedRepository => {
	if (!Object.hasOwn(REPOSITORIES, name)) throw new Error(`PRS_WORKSPACE_REPO must be one of: ${Object.keys(REPOSITORIES).join(", ")}.`);
	return name as ManagedRepository;
};

export const prsStatePath = (environment: Readonly<Record<string, string | undefined>> = process.env) => join(defaultRosterRoot(environment, "prs"), "prs.json");

export const settingsOf = (environment: Readonly<Record<string, string | undefined>> = process.env): Settings => {
	const repository = environment.PRS_REPOSITORY ?? defaultRepository;
	const [owner = "", repo = ""] = repository.split("/");
	return {
		me: environment.PRS_DEV_LOGIN ?? "example-user",
		reviewBot: environment.PRS_REVIEW_BOT ?? "coderabbitai",
		owner,
		repo,
		workspaceRepo: managedRepositoryOf(environment.PRS_WORKSPACE_REPO ?? "monorepo"),
		capacity: Number(environment.PRS_CAPACITY ?? 3),
		post: environment.PRS_POST === "auto" ? "auto" : "draft",
		statePath: prsStatePath(environment),
	};
};

