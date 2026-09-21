import { local, ssh, type MachineDeclaration } from "tend";
import { pi } from "tend/agents";
import { zellij } from "tend/terminals";

import { createPiNamer, type ConversationNamer } from "./conversation-naming";
import { devboxPi } from "./devbox-agent";
import type { ManagedCommandRunner } from "./managed-command";
import { repositoriesOf, type ManagedRepositories, type ManagedRepository } from "./managed-repositories";
import { validModelRoute } from "./model-route";
import { validNamespace } from "./private-state";
import { EXAMPLE_WORKFLOW_SETTINGS, NAMING_MODEL, type WorkflowSettings } from "./workflow-settings";

export { EXAMPLE_WORKFLOW_SETTINGS, type WorkflowSettings } from "./workflow-settings";

export type ProfileMachine = MachineDeclaration;

export type WorkflowProfile = Readonly<{
	execution: {
		machine(withAgent?: boolean): ProfileMachine;
		typescript: { executable: string; args: readonly string[] };
	};
	identity: { login?: string };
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
		contextId(name: "workers" | "prs" | "shells" | "backlog" | "retrospective"): string;
		namespace(name: string): string;
	};
}>;

const profileNamespace = (name: string): string => {
	if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error("The workflow namespace name is invalid.");
	return validNamespace(name);
};

/** The one installed workflow dependency bundle, built from the station's
 *  settings (absent, today's sanitized example). */
export const createWorkflowProfile = (
	settings: WorkflowSettings = EXAMPLE_WORKFLOW_SETTINGS,
): WorkflowProfile => {
	const catalog = repositoriesOf(settings.repositories);
	const allowed = Object.freeze(Object.keys(catalog));
	return {
		execution: {
			machine: (withAgent = true) =>
				settings.machine === "local"
					? local({ terminal: zellij(), ...(withAgent ? { agent: pi() } : {}) })
					: ssh({ host: settings.machine, terminal: zellij(), ...(withAgent ? { agent: devboxPi() } : {}) }),
			typescript: { executable: "typescript-language-server", args: ["--stdio"] },
		},
		identity: { login: settings.login },
		models: {
			resolve: (requested) => (requested === undefined ? undefined : validModelRoute(requested)),
			naming: (runner) => {
				if (runner === undefined) throw new Error("The workflow namer needs its command runner.");
				return createPiNamer({ runner, model: settings.namingModel ?? NAMING_MODEL });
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
