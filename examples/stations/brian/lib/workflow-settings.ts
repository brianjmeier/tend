
export type WorkflowSettings = {
	machine: string;
	login?: string;
	repositories: readonly string[];
	namingModel?: string;
	ticketTeams?: readonly string[];
	agentShell?: string;
	program?: string;
	gcloudAuth: boolean;
	tunnels: boolean;
	pantry?: boolean;
};

export const REPOSITORY_NOT_CONFIGURED =
	"No repository is configured for Workers — add one in Settings › Stations or in workers/settings.json.";

export const LOGIN_NOT_CONFIGURED =
	"No GitHub login is configured for Workers — add one in Settings › Stations or in workers/settings.json.";
