import type { Fallbacks } from "./provider-retry";
import type { CavemanSettings } from "./caveman";
import type { BatchSettings } from "./worker-batches";

export type WorkflowSettings = {
	machine: string;
	login?: string;
	repositories: readonly string[];
	namingModel?: string;
	/** The cheap model that decides whether a standalone PR comment asks for work; unset, the default cheap model. */
	commentTriageModel?: string;
	/** The cheap model a PR fixer's guided option runs on; unset leaves guided options refused. */
	guidedModel?: string;
	guidedThinkingLevel?: string;
	ticketTeams?: readonly string[];
	agentShell?: string;
	program?: string;
	gcloudAuth: boolean;
	tunnels: boolean;
	pantry?: boolean;
	/** How readily Workers reach for Ogimap (`off`, `ask` or `auto`); unset, `ask`. */
	ogimap?: "off" | "ask" | "auto";
	/** Caveman levels by role (`off`, `caveman` or `ultra`); unset, caveman is off. */
	caveman?: CavemanSettings;
	/** How many small tickets queue to one batch Worker, and how many batches one machine runs; unset, 5 and 2. */
	batches?: BatchSettings;
	/** The routes to move a Worker to, in order, when its model's route keeps failing; unset, none. */
	fallbacks?: Fallbacks;
};

export const REPOSITORY_NOT_CONFIGURED =
	"No repository is configured for Workers — add one in Settings › Stations or in workers/settings.json.";

export const LOGIN_NOT_CONFIGURED =
	"No GitHub login is configured for Workers — add one in Settings › Stations or in workers/settings.json.";
