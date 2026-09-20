import { ssh, type MachineDeclaration } from "tend";
import { zellij } from "tend/terminals";

import { createPiNamer, type ConversationNamer } from "./conversation-naming";
import { devboxPi } from "./devbox-agent";
import type { ManagedCommandRunner } from "./managed-command";
import { MANAGED_REPOSITORIES, type ManagedRepository } from "./managed-workspaces";
import { validModelRoute } from "./model-route";
import { validNamespace } from "./private-state";

export type ProfileMachine = MachineDeclaration;

export type WorkflowProfile = Readonly<{
	execution: {
		machine(withAgent?: boolean): ProfileMachine;
		typescript: { executable: string; args: readonly string[] };
	};
	identity: { login: string };
	models: {
		resolve(requested?: string): string | undefined;
		naming(runner?: ManagedCommandRunner): ConversationNamer;
	};
	repositories: {
		default: ManagedRepository;
		allowed: readonly ManagedRepository[];
	};
	state: {
		contextId(name: "workers" | "prs" | "shells" | "backlog" | "retrospective"): string;
		namespace(name: string): string;
	};
}>;

const profileNamespace = (name: string): string => {
	if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error("The workflow namespace name is invalid.");
	return validNamespace(name);
};

/** The one installed workflow dependency bundle. */
export const createWorkflowProfile = (): WorkflowProfile => ({
	execution: {
		machine: (withAgent = true) =>
			ssh({ host: "dev-example", terminal: zellij(), ...(withAgent ? { agent: devboxPi() } : {}) }),
		typescript: { executable: "typescript-language-server", args: ["--stdio"] },
	},
	identity: { login: "brianjmeier" },
	models: {
		resolve: (requested) => (requested === undefined ? undefined : validModelRoute(requested)),
		naming: (runner) => {
			if (runner === undefined) throw new Error("The workflow namer needs its command runner.");
			return createPiNamer({ runner, model: "litellm/openai/us/gpt-5.6-luna" });
		},
	},
	repositories: {
		default: "monorepo",
		allowed: MANAGED_REPOSITORIES,
	},
	state: { contextId: (name) => name, namespace: profileNamespace },
});
