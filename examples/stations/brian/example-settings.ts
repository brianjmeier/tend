
import { repositoriesOf, type ManagedRepositories } from "./lib/managed-repositories";
import type { WorkflowSettings } from "./lib/workflow-settings";

export const EXAMPLE_WORKFLOW_SETTINGS: WorkflowSettings = {
	machine: "dev-example",
	login: "brianjmeier",
	repositories: [
		"example-org/monorepo",
		"example-org/ai-sharing",
		"brianjmeier/michiadas",
		"brianjmeier/tend",
	],
	namingModel: "litellm/openai/us/gpt-5.6-luna",
	agentShell: "nix develop --command",
	gcloudAuth: true,
	tunnels: true,
};

export const EXAMPLE_REPOSITORIES: ManagedRepositories = repositoriesOf(EXAMPLE_WORKFLOW_SETTINGS.repositories);
