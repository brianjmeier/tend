import { local, ssh, type AgentProgram, type MachineDeclaration } from "tend";
import { claudeCode, codex, opencode, pi } from "tend/agents";
import { zellij } from "tend/terminals";

import { createExcerptNamer, createPiNamer, type ConversationNamer } from "./conversation-naming";
import { createLiteLLMCatalogCache } from "./litellm-catalog-cache";
import type { ManagedCommandHost, ManagedCommandRunner } from "./managed-command";
import { repositoriesOf, type ManagedRepositories, type ManagedRepository } from "./managed-repositories";
import { validModelRoute } from "./model-route";
import { validNamespace } from "./private-state";
import { agentInShell, peerInShell } from "./shell-agent";
import type { WorkflowSettings } from "./workflow-settings";

export type { WorkflowSettings } from "./workflow-settings";

export type ProfileMachine = MachineDeclaration;

export type WorkflowProfile = Readonly<{
	execution: {
		machine(withAgent?: boolean): ProfileMachine;
		wrapProgram(program: AgentProgram): AgentProgram;
		typescript: { executable: string; args: readonly string[] };
	};
	identity: { login?: string };
	providers: { gcloudAuth: boolean; tunnels: boolean; pantry: boolean };
	models: {
		resolve(requested?: string): string | undefined;
		naming(runner?: ManagedCommandRunner): ConversationNamer;
		watchCatalog(tend: ManagedCommandHost): void;
	};
	repositories: {
		default?: ManagedRepository;
		allowed: readonly ManagedRepository[];
		catalog: ManagedRepositories;
	};
	state: {
		stationId(name: "workers" | "prs" | "shells" | "backlog" | "retrospective" | "day" | "pantry"): string;
		namespace(name: string): string;
	};
}>;

const profileNamespace = (name: string): string => {
	if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error("The workflow namespace name is invalid.");
	return validNamespace(name);
};

/** The catalog programs a station may name as the one its sessions start on. */
export const WORKFLOW_PROGRAMS = ["pi", "claude-code", "codex", "opencode"] as const;

/** The catalog's program by id; the authored machine decides how it runs. */
const agentFor = (program: string): AgentProgram => {
	switch (program) {
		case "pi": return pi();
		case "claude-code":
			return claudeCode();
		case "codex":
			return codex();
		case "opencode":
			return opencode();
		default:
			throw new Error(`Workers runs on ${WORKFLOW_PROGRAMS.join(", ")}; "${program}" is none of them.`);
	}
};

/** The one installed workflow dependency bundle, built from the station's settings. */
export const createWorkflowProfile = (settings: WorkflowSettings): WorkflowProfile => {
	const catalog = repositoriesOf(settings.repositories);
	const allowed = Object.freeze(Object.keys(catalog));
	const shell = settings.machine === "local" || settings.agentShell === undefined || settings.agentShell.length === 0
		? undefined : settings.agentShell;
	const liveCatalog = shell === undefined ? undefined : createLiteLLMCatalogCache();
	const wrapProgram = (program: AgentProgram): AgentProgram => {
		if (shell === undefined || liveCatalog === undefined) return program;
		return program.id === "pi"
			? { ...agentInShell(shell), modelCatalog: liveCatalog.read }
			: peerInShell(program, shell);
	};
	/* Named once, so a program the catalog does not have is refused when
	   the station loads, not at its first spawn. */
	const selected = settings.program === undefined || settings.program === "" ? "pi" : settings.program;
	const agent = wrapProgram(agentFor(selected));
	const agents = WORKFLOW_PROGRAMS.filter((id) => id !== selected).map((id) => wrapProgram(agentFor(id)));
	return {
		execution: {
			machine: (withAgent = true) =>
				settings.machine === "local"
					? local({ terminal: zellij(), ...(withAgent ? { agent, agents } : {}) })
					: ssh({ host: settings.machine, terminal: zellij(), ...(withAgent ? { agent, agents } : {}) }),
			wrapProgram,
			typescript: { executable: "typescript-language-server", args: ["--stdio"] },
		},
		identity: { login: settings.login },
		providers: { gcloudAuth: settings.gcloudAuth, tunnels: settings.tunnels, pantry: settings.pantry === true },
		models: {
			resolve: (requested) => (requested === undefined ? undefined : validModelRoute(requested)),
			watchCatalog: (tend) => liveCatalog?.watch(tend),
			naming: (runner) => {
				if (settings.namingModel === undefined || settings.namingModel.trim().length === 0) return createExcerptNamer();
				if (runner === undefined) throw new Error("The workflow namer needs its command runner.");
				return createPiNamer({ runner, model: settings.namingModel });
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
