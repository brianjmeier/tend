
import { repositoriesOf, type ManagedRepositories } from "./lib/managed-repositories";
import type { PrStationChoices } from "./lib/prs-settings";
import type { WorkflowSettings } from "./lib/workflow-settings";

export const EXAMPLE_WORKFLOW_SETTINGS: WorkflowSettings & PrStationChoices = {
	machine: "dev-example",
	login: "brianjmeier",
	repositories: [
		"example-org/monorepo",
		"example-org/ai-sharing",
		"brianjmeier/michiadas",
		"brianjmeier/tend",
	],
	namingModel: "litellm/openai/us/gpt-5.6-luna",
	guidedModel: "litellm/fireworks/global/deepseek-v4-1-flash",
	leadLadder: "workers",
	firstLine: { model: "litellm/fireworks/global/deepseek-v4-1-flash", thinkingLevel: "xhigh" },
	agentShell: "nix develop --command",
	gcloudAuth: true,
	tunnels: true,
};

export const EXAMPLE_REPOSITORIES: ManagedRepositories = repositoriesOf(EXAMPLE_WORKFLOW_SETTINGS.repositories);
