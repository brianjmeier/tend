import { skillNameOf, type AgentProgram, type MachineDeclaration } from "tend";
import { agentProgramsFor, pi, SHIPPED_AGENT_CATALOG, withSkills } from "tend/agents";

import { cavemanOf, type Caveman } from "./caveman";
import { carasExportSkill } from "./caras-skill";
import { BATCH_DEFAULTS, type BatchSettings } from "./worker-batches";

import { CHEAP_FALLBACK_MODEL, createCheapModel, type CheapJob, type CheapModel, type ModelPrices } from "./cheap-model";
import { createExcerptNamer, createPiNamer, ticketFinder, type ConversationNamer } from "./conversation-naming";
import type { ManagedCommandRunner } from "./managed-command";
import { repositoriesOf, type ManagedRepositories, type ManagedRepository } from "./managed-repositories";
import { validModelRoute } from "./model-route";
import { NO_FALLBACKS, type Fallbacks } from "./provider-retry";
import { validNamespace } from "./private-state";
import { GCLOUD_AUTH_EXTENSION_SOURCE } from "./gcloud-auth";
import { inShell } from "./shell-agent";
import type { StationIo } from "./station-io";
import { shippedZellijAuthoring, type WorkflowMachineAuthoring } from "./workflow-machine-authoring";
import type { WorkflowSettings } from "./workflow-settings";

export type { WorkflowSettings } from "./workflow-settings";

export type ProfileMachine = MachineDeclaration;

export type WorkflowProfile = Readonly<{
	execution: {
		commands: StationIo["commands"];
		workspaceStorage: StationIo["workspaceStorage"];
		newId: StationIo["newId"];
		githubLine: StationIo["githubLine"];
		agentShell: string | null;
		authoring: WorkflowMachineAuthoring;
		machine(withAgent?: boolean): ProfileMachine;
	};
	identity: { login?: string };
	providers: { gcloudAuth: boolean; tunnels: boolean; pantry: boolean; ogimap: "off" | "ask" | "auto" };
	models: {
		resolve(requested?: string): string | undefined;
		cheap(runner: ManagedCommandRunner, prices: ModelPrices): CheapModel;
		naming(cheap?: CheapModel): ConversationNamer;
		guided: { model: string; thinkingLevel: string | null } | null;
		fallbacks: Fallbacks;
	};
	repositories: {
		default?: ManagedRepository;
		allowed: readonly ManagedRepository[];
		catalog: ManagedRepositories;
	};
	caveman: Caveman;
	batches: BatchSettings;
	state: {
		stationId(name: "workers" | "fixers" | "reviewers" | "shells" | "backlog" | "retrospective" | "pantry" | "upkeep"): string;
		namespace(name: string): string;
	};
}>;

export const createWorkflowExecution = (
	authoring: WorkflowMachineAuthoring,
	{ commands, workspaceStorage, newId, githubLine, agentShell }: Pick<WorkflowProfile["execution"], "commands" | "workspaceStorage" | "newId" | "githubLine" | "agentShell">,
): WorkflowProfile["execution"] => ({
	commands,
	workspaceStorage,
	newId,
	githubLine,
	agentShell,
	authoring,
	machine: (withAgent = true) => authoring.machine(withAgent),
});

const profileNamespace = (name: string): string => {
	if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error("The workflow namespace name is invalid.");
	return validNamespace(name);
};

export const WORKFLOW_PROGRAMS = Object.freeze(SHIPPED_AGENT_CATALOG.map((program) => program.id));

const configuredPi = (shell: string | undefined, extensions: Readonly<Record<string, string>>): AgentProgram =>
	pi({ ...(shell === undefined ? {} : { args: ["--workflow-profile", "tend"] }), extensions });

type GcloudSignIn = { readonly extensions: Readonly<Record<string, string>>; readonly actions: boolean };

const NO_GCLOUD: GcloudSignIn = { extensions: {}, actions: false };

const gcloudSignInOf = (settings: WorkflowSettings, io: StationIo): GcloudSignIn => {
	if (!settings.gcloudAuth) return NO_GCLOUD;
	if (io.stationAsks) return { extensions: {}, actions: true };
	return { extensions: { "worker-gcloud-auth.ts": GCLOUD_AUTH_EXTENSION_SOURCE }, actions: false };
};

export const createWorkflowProfile = (settings: WorkflowSettings, io: StationIo): WorkflowProfile => profileOf(settings, NO_GCLOUD, io);

export const createWorkersProfile = (settings: WorkflowSettings, io: StationIo): WorkflowProfile => profileOf(settings, gcloudSignInOf(settings, io), io);

const configured = (model: string | undefined): string | undefined => model === undefined || model.trim().length === 0 ? undefined : model;

const cheapModelsOf = (settings: WorkflowSettings): Partial<Record<CheapJob, string>> => ({
	naming: configured(settings.namingModel),
	commentTriage: configured(settings.commentTriageModel),
});

/** Skills every program on every station of this setup carries. */
const SETUP_SKILLS = Object.freeze({ [skillNameOf(carasExportSkill)!]: carasExportSkill });

const profileOf = (settings: WorkflowSettings, gcloud: GcloudSignIn, io: StationIo): WorkflowProfile => {
	const catalog = repositoriesOf(settings.repositories);
	const allowed = Object.freeze(Object.keys(catalog));
	const shell = settings.machine === "local" || settings.agentShell === undefined || settings.agentShell.length === 0
		? undefined : settings.agentShell;
	const caveman = cavemanOf(settings.caveman);
	const programs = agentProgramsFor({ agent: configuredPi(shell, gcloud.extensions) })
		.map((program) => withSkills(program, { ...caveman.program, ...SETUP_SKILLS }))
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
			githubLine: io.githubLine,
			agentShell: shell ?? null,
		}),
		identity: { login: settings.login },
		providers: { gcloudAuth: gcloud.actions, tunnels: settings.tunnels, pantry: settings.pantry === true, ogimap: settings.ogimap ?? "ask" },
		models: {
			resolve: (requested) => (requested === undefined ? undefined : validModelRoute(requested)),
			guided: settings.guidedModel === undefined || settings.guidedModel.trim() === "" ? null : { model: settings.guidedModel, thinkingLevel: settings.guidedThinkingLevel ?? null },
			fallbacks: settings.fallbacks ?? NO_FALLBACKS,
			cheap: (runner, prices) => createCheapModel({ runner, prices, models: cheapModelsOf(settings), fallback: CHEAP_FALLBACK_MODEL }),
			naming: (cheap) => {
				const tickets = ticketFinder(settings.ticketTeams ?? []);
				if (configured(settings.namingModel) === undefined) return createExcerptNamer({ tickets });
				if (cheap === undefined) throw new Error("The workflow namer needs its cheap model.");
				return createPiNamer({ cheap, tickets });
			},
		},
		repositories: {
			default: allowed[0],
			allowed,
			catalog,
		},
		caveman,
		batches: settings.batches ?? BATCH_DEFAULTS,
		state: { stationId: (name) => name, namespace: profileNamespace },
	};
};
