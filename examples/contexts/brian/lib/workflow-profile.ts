import { ssh, type MachineDeclaration } from "tend";
import { zellij } from "tend/terminals";

import { createPiNamer, type ConversationNamer } from "./conversation-naming";
import { devboxPi } from "./devbox-agent";
import type { ManagedCommandRunner } from "./managed-command";
import { workProfileAccess, type ProfileAccess } from "./profile-access";
import { isManagedRepository, REPOSITORIES, type ManagedRepository } from "./managed-workspaces";
import { validModelRoute } from "./model-route";
import { validNamespace } from "./private-state";

export type ProfileMachine = MachineDeclaration;

export type WorkflowProfile = Readonly<{
	id: "work";
	label: "Work";
	execution: {
		machine(withAgent?: boolean): ProfileMachine;
		access: ProfileAccess;
		typescript: { executable: string; args: readonly string[] };
	};
	models: {
		resolve(requested?: string): string | undefined;
		naming(runner?: ManagedCommandRunner): ConversationNamer;
	};
	repositories: {
		default: ManagedRepository;
		allowed: readonly ManagedRepository[];
		pr: { name: string; workspace: ManagedRepository };
	};
	state: {
		contextId(name: "workers" | "prs" | "shells" | "backlog" | "retrospective"): string;
		namespace(name: string): string;
	};
}>;

const repository = (value: string): ManagedRepository => {
	if (!isManagedRepository(value)) throw new Error(`The workflow repository is not managed: ${value}.`);
	return value;
};

const repositoryName = (value: ManagedRepository): string => {
	const match = /^git@github\.com:([^/]+)\/([^/]+)\.git$/.exec(REPOSITORIES[value].origin);
	if (match === null) throw new Error(`The managed repository origin is not a GitHub SSH origin: ${value}.`);
	return `${match[1]}/${match[2]}`;
};

const profileNamespace = (name: string): string => {
	if (name.length === 0 || !/^[a-z][a-z0-9-]*$/.test(name)) {
		throw new Error("The workflow namespace name is invalid.");
	}
	return validNamespace(name);
};

/** The one installed workflow dependency bundle. */
export const createWorkflowProfile = (): WorkflowProfile => ({
	id: "work",
	label: "Work",
	execution: {
		machine: (withAgent = true) =>
			ssh({ host: "dev-example", terminal: zellij(), ...(withAgent ? { agent: devboxPi() } : {}) }),
		access: workProfileAccess,
		typescript: { executable: "typescript-language-server", args: ["--stdio"] },
	},
	models: {
		resolve: (requested) => (requested === undefined ? undefined : validModelRoute(requested)),
		naming: (runner) => {
			if (runner === undefined) throw new Error("The workflow namer needs its command runner.");
			return createPiNamer({ runner, model: "litellm/openai/us/gpt-5.6-luna" });
		},
	},
	repositories: {
		default: repository("monorepo"),
		allowed: Object.freeze(Object.keys(REPOSITORIES).filter(isManagedRepository)),
		pr: { name: repositoryName("monorepo"), workspace: repository("monorepo") },
	},
	state: { contextId: (name) => name, namespace: profileNamespace },
});
