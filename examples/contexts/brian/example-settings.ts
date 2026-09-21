/* The example workflow values every context but Workers runs on and every
   test keeps its byte-identical behaviour with. Nothing the shipped tree
   reaches may import this module. */

import { repositoriesOf, type ManagedRepositories } from "./lib/managed-repositories";
import type { WorkflowSettings } from "./lib/workflow-settings";

/** The example settings: a sanitized machine, login, catalog, naming model,
 *  the dev shell a host reaches its pi through, and the two providers the
 *  example turns on (gcloud sign-in and the Mac's port tunnels). */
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

/** The example catalog, for callers that hold the settings but no profile. */
export const EXAMPLE_REPOSITORIES: ManagedRepositories = repositoriesOf(EXAMPLE_WORKFLOW_SETTINGS.repositories);
