import { type AgentProgram, type MachineDeclaration } from "tend";
import { agentProgramsFor, pi, SHIPPED_AGENT_CATALOG } from "tend/agents";

import { createExcerptNamer, createPiNamer, ticketFinder, type ConversationNamer } from "./conversation-naming";
import { createLiteLLMCatalogCache } from "./litellm-catalog-cache";
import type { ManagedCommandHost, ManagedCommandRunner } from "./managed-command";
import { repositoriesOf, type ManagedRepositories, type ManagedRepository } from "./managed-repositories";
import { validModelRoute } from "./model-route";
import { validNamespace } from "./private-state";
import { GCLOUD_AUTH_EXTENSION_SOURCE } from "./gcloud-auth";
import { LITELLM_MODEL_DISCOVERY_SOURCE } from "./litellm-model-discovery";
import { inShell, MODEL_DISCOVERY_FILE, withPinnedModelDiscovery } from "./shell-agent";
import type { StationIo } from "./station-io";
import { shippedZellijAuthoring, type WorkflowMachineAuthoring } from "./workflow-machine-authoring";
import type { WorkflowSettings } from "./workflow-settings";

export type { WorkflowSettings } from "./workflow-settings";

export type ProfileMachine = MachineDeclaration;

type LiteLLMCatalogCache = ReturnType<typeof createLiteLLMCatalogCache>;

export type WorkflowProfile = Readonly<{
	execution: {
		commands: StationIo["commands"];
		workspaceStorage: StationIo["workspaceStorage"];
		newId: StationIo["newId"];
		authoring: WorkflowMachineAuthoring;
		machine(withAgent?: boolean): ProfileMachine;
		typescript: { executable: string; args: readonly string[] };
	};
	identity: { login?: string };
	providers: { gcloudAuth: boolean; tunnels: boolean; pantry: boolean };
	models: {
		resolve(requested?: string): string | undefined;
		naming(runner?: ManagedCommandRunner): ConversationNamer;
		guided: { model: string; thinkingLevel: string | null } | null;
		watchCatalog(tend: ManagedCommandHost): void;
	};
	repositories: {
		default?: ManagedRepository;
		allowed: readonly ManagedRepository[];
		catalog: ManagedRepositories;
	};
	state: {
		stationId(name: "workers" | "prs" | "shells" | "backlog" | "retrospective" | "pantry" | "upkeep"): string;
		namespace(name: string): string;
	};
}>;

export const createWorkflowExecution = (
	authoring: WorkflowMachineAuthoring,
	{ commands, workspaceStorage, newId, typescript }: Pick<WorkflowProfile["execution"], "commands" | "workspaceStorage" | "newId" | "typescript">,
): WorkflowProfile["execution"] => ({
	commands,
	workspaceStorage,
	newId,
	authoring,
	machine: (withAgent = true) => authoring.machine(withAgent),
	typescript,
});

const profileNamespace = (name: string): string => {
	if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error("The workflow namespace name is invalid.");
	return validNamespace(name);
};

export const WORKFLOW_PROGRAMS = Object.freeze(SHIPPED_AGENT_CATALOG.map((program) => program.id));

const configuredPi = (liveCatalog: LiteLLMCatalogCache | undefined, extensions: Readonly<Record<string, string>>): AgentProgram => {
	const configured = pi({
		...(liveCatalog === undefined ? {} : { args: ["--workflow-profile", "tend"] }),
		extensions: { ...extensions, ...(liveCatalog === undefined ? {} : { [MODEL_DISCOVERY_FILE]: LITELLM_MODEL_DISCOVERY_SOURCE }) },
	});
	return liveCatalog === undefined ? configured : { ...withPinnedModelDiscovery(configured), modelCatalog: liveCatalog.read };
};

export const createWorkflowProfile = (settings: WorkflowSettings, io: StationIo): WorkflowProfile => profileOf(settings, {}, io);

export const createWorkersProfile = (settings: WorkflowSettings, io: StationIo): WorkflowProfile =>
	profileOf(settings, settings.gcloudAuth ? { "worker-gcloud-auth.ts": GCLOUD_AUTH_EXTENSION_SOURCE } : {}, io);

const profileOf = (settings: WorkflowSettings, extensions: Readonly<Record<string, string>>, io: StationIo): WorkflowProfile => {
	const catalog = repositoriesOf(settings.repositories);
	const allowed = Object.freeze(Object.keys(catalog));
	const shell = settings.machine === "local" || settings.agentShell === undefined || settings.agentShell.length === 0
		? undefined : settings.agentShell;
	const liveCatalog = shell === undefined ? undefined : createLiteLLMCatalogCache({
		environment: io.environment, now: io.clock.now, timers: io.clock, fetcher: io.fetch,
		runnerFor: io.commands, wait: io.wait,
	});
	const programs = agentProgramsFor({ agent: configuredPi(liveCatalog, extensions) })
		.map((program) => shell === undefined ? program : inShell(program, shell));
	const selected = settings.program === undefined || settings.program === "" ? "pi" : settings.program;
	const agent = programs.find((program) => program.id === selected);
	if (agent === undefined) throw new Error(`Workers runs on ${WORKFLOW_PROGRAMS.join(", ")}; "${selected}" is none of them.`);
	const agents = programs.filter((program) => program.id !== selected);
	const authoring = shippedZellijAuthoring({ host: settings.machine, agent, agents, environmentDirectory: null, runner: null });
	return {
		execution: createWorkflowExecution(authoring, {
			commands: io.commands,
			workspaceStorage: io.workspaceStorage,
			newId: io.newId,
			typescript: { executable: "typescript-language-server", args: ["--stdio"] },
		}),
		identity: { login: settings.login },
		providers: { gcloudAuth: settings.gcloudAuth, tunnels: settings.tunnels, pantry: settings.pantry === true },
		models: {
			resolve: (requested) => (requested === undefined ? undefined : validModelRoute(requested)),
			watchCatalog: (tend) => liveCatalog?.watch(tend),
			guided: settings.guidedModel === undefined || settings.guidedModel.trim() === "" ? null : { model: settings.guidedModel, thinkingLevel: settings.guidedThinkingLevel ?? null },
			naming: (runner) => {
				const tickets = ticketFinder(settings.ticketTeams ?? []);
				if (settings.namingModel === undefined || settings.namingModel.trim().length === 0) return createExcerptNamer({ tickets });
				if (runner === undefined) throw new Error("The workflow namer needs its command runner.");
				return createPiNamer({ runner, model: settings.namingModel, tickets });
			},
		},
		repositories: {
			default: allowed[0],
			allowed,
			catalog,
		},
		state: { stationId: (name) => name, namespace: profileNamespace },
	};
};
