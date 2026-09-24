import { local, ssh, type AgentProgram, type MachineDeclaration } from "tend";
import { claudeCode, codex, opencode, pi } from "tend/agents";
import { zellij } from "tend/terminals";

import { createExcerptNamer, createPiNamer, type ConversationNamer } from "./conversation-naming";
import type { ManagedCommandRunner } from "./managed-command";
import { repositoriesOf, type ManagedRepositories, type ManagedRepository } from "./managed-repositories";
import { validModelRoute } from "./model-route";
import { validNamespace } from "./private-state";
import { agentInShell } from "./shell-agent";
import type { WorkflowSettings } from "./workflow-settings";

export type { WorkflowSettings } from "./workflow-settings";

export type ProfileMachine = MachineDeclaration;

export type WorkflowProfile = Readonly<{
	execution: {
		machine(withAgent?: boolean): ProfileMachine;
		typescript: { executable: string; args: readonly string[] };
	};
	identity: { login?: string };
	providers: { gcloudAuth: boolean; tunnels: boolean };
	models: {
		resolve(requested?: string): string | undefined;
		naming(runner?: ManagedCommandRunner): ConversationNamer;
	};
	repositories: {
		default?: ManagedRepository;
		allowed: readonly ManagedRepository[];
		catalog: ManagedRepositories;
	};
	state: {
		contextId(name: "workers" | "prs" | "shells" | "backlog" | "retrospective" | "day"): string;
		namespace(name: string): string;
	};
}>;

const profileNamespace = (name: string): string => {
	if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error("The workflow namespace name is invalid.");
	return validNamespace(name);
};

/** The catalog programs a station may name as the one its sessions start on. */
export const WORKFLOW_PROGRAMS = ["pi", "claude-code", "codex", "opencode"] as const;

/** The program the settings name (pi when they name none): pi plainly, or
 *  — on another machine — through the dev shell the settings name (an
 *  empty command is none); any other catalog program as it ships. */
const agentFor = (settings: WorkflowSettings): AgentProgram => {
	const program = settings.program === undefined || settings.program === "" ? "pi" : settings.program;
	switch (program) {
		case "pi": {
			const shell = settings.agentShell;
			if (settings.machine === "local" || shell === undefined || shell.length === 0) return pi();
			return agentInShell(shell);
		}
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
	/* Named once, so a program the catalog does not have is refused when
	   the station loads, not at its first spawn. */
	const agent = agentFor(settings);
	return {
		execution: {
			machine: (withAgent = true) =>
				settings.machine === "local"
					? local({ terminal: zellij(), ...(withAgent ? { agent } : {}) })
					: ssh({ host: settings.machine, terminal: zellij(), ...(withAgent ? { agent } : {}) }),
			typescript: { executable: "typescript-language-server", args: ["--stdio"] },
		},
		identity: { login: settings.login },
		providers: { gcloudAuth: settings.gcloudAuth, tunnels: settings.tunnels },
		models: {
			resolve: (requested) => (requested === undefined ? undefined : validModelRoute(requested)),
			naming: (runner) => {
				if (settings.namingModel === undefined) return createExcerptNamer();
				if (runner === undefined) throw new Error("The workflow namer needs its command runner.");
				return createPiNamer({ runner, model: settings.namingModel });
			},
		},
		repositories: {
			default: allowed[0],
			allowed,
			catalog,
		},
		state: { contextId: (name) => name, namespace: profileNamespace },
	};
};
