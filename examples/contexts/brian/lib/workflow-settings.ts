/* The Workflow's configurable values and today's sanitized example. This
   module imports nothing, so a view bundle may reach it; `tend` values live in
   workflow-profile.ts, which no view may import. */

export type WorkflowSettings = {
	machine: string;
	login?: string;
	repositories: readonly string[];
	namingModel?: string;
};

/** What a delegation with no repository configured refuses with, wherever it resolves one. */
export const REPOSITORY_NOT_CONFIGURED =
	"No repository is configured for Workers — add one in Settings › Stations or in workers/settings.json.";

/** What a Worker asked to act as a login with none configured refuses with. */
export const LOGIN_NOT_CONFIGURED =
	"No GitHub login is configured for Workers — add one in Settings › Stations or in workers/settings.json.";

/** The model that names conversations: the profile's own, and the example's. */
export const NAMING_MODEL = "litellm/openai/us/gpt-5.6-luna";

/** Today's installed profile as values: the example every other context and
 *  every test keeps its byte-identical behaviour with. */
export const EXAMPLE_WORKFLOW_SETTINGS: WorkflowSettings = {
	machine: "dev-example",
	login: "brianjmeier",
	repositories: [
		"example-org/monorepo",
		"example-org/ai-sharing",
		"brianjmeier/michiadas",
		"brianjmeier/tend",
	],
	namingModel: NAMING_MODEL,
};
