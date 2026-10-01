/* The Workflow's configurable values. This module imports nothing, so a view
   bundle may reach it; `tend` values live in workflow-profile.ts, which no
   view may import. */

export type WorkflowSettings = {
	machine: string;
	login?: string;
	repositories: readonly string[];
	namingModel?: string;
	agentShell?: string;
	/** The catalog program new sessions start on: pi, claude-code, codex or opencode (pi when absent). */
	program?: string;
	gcloudAuth: boolean;
	tunnels: boolean;
	/** Databases from the Pantry station: the database tools, the skill and the supabase shim. */
	pantry?: boolean;
};

/** What a delegation with no repository configured refuses with, wherever it resolves one. */
export const REPOSITORY_NOT_CONFIGURED =
	"No repository is configured for Workers — add one in Settings › Stations or in workers/settings.json.";

/** What a Worker asked to act as a login with none configured refuses with. */
export const LOGIN_NOT_CONFIGURED =
	"No GitHub login is configured for Workers — add one in Settings › Stations or in workers/settings.json.";
