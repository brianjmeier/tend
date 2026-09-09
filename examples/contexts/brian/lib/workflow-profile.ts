import { local, ssh, type AgentProgram, type MachineDeclaration } from "tend";
import { zellij } from "tend/terminals";

import { cleanName, createPiNamer, excerptOf, type ConversationNamer } from "./conversation-naming";
import { devboxPi } from "./devbox-agent";
import type { ManagedCommandRunner } from "./managed-command";
import { localProfileAccess, workProfileAccess, type ProfileAccess } from "./profile-access";
import {
	profileSelectionOf,
	profileContextIds,
	type PersonalRepository,
	type ProfileMode,
	type ProfileSelection,
} from "./profile-display";
import {
	isManagedRepository,
	REPOSITORIES,
	type ManagedRepository,
} from "./managed-workspaces";
import { validModelRoute } from "./model-route";
import { validNamespace } from "./private-state";

export type { PersonalRepository, ProfileMode, ProfileSelection } from "./profile-display";

export type ProfileMachine = MachineDeclaration;

export type WorkflowProfile = Readonly<{
	id: ProfileMode;
	label: string;
	execution: {
		machine(withAgent?: boolean): ProfileMachine;
		access: ProfileAccess;
		/** Where the TypeScript language server lives on this profile's
		 *  machine: an absolute path on the Mac, a PATH name on the devbox.
		 *  The pairing desk resolves it against each Worker's workspace
		 *  (`workspaceTypeScript`) and is off, with the reason, when the
		 *  server or the workspace's own tsserver is missing. */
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
		contextId(name: "workers" | "prs" | "shells"): string;
		namespace(name: string): string;
	};
	prs: { kind: "team" | "solo" };
}>;

export type WorkflowProfileOptions = {
	/** The installed subscription profile's actual Codex route, when it differs
	 * from the standard local profile. */
	personalModel?: string;
};

const PERSONAL_DEFAULT_MODEL = "openai-codex/gpt-5.4";

const repository = (value: string): ManagedRepository => {
	if (!isManagedRepository(value)) throw new Error(`The workflow repository is not managed: ${value}.`);
	return value;
};

const repositoryName = (value: ManagedRepository): string => {
	const match = /^git@github\.com:([^/]+)\/([^/]+)\.git$/.exec(REPOSITORIES[value].origin);
	if (match === null) throw new Error(`The managed repository origin is not a GitHub SSH origin: ${value}.`);
	return `${match[1]}/${match[2]}`;
};

const personalPi = (model: string, options?: { args?: string[] }): AgentProgram => ({
	id: "personal-pi",
	command: ({ sessionFile }) => ({
		executable: "/usr/bin/env",
		args: [
			"PI_MODEL_PROFILE=sub",
			"TEND_MODEL_POLICY=codex-subscription",
			"pi",
			"--workflow-profile",
			"tend",
			"--model-profile",
			"sub",
			"--provider",
			"openai-codex",
			"--model",
			model.slice("openai-codex/".length),
			"--mode",
			"rpc",
			"--session",
			sessionFile,
			...(options?.args ?? []),
		],
	}),
});

const deterministicNamer = (): ConversationNamer => ({
	name: async ({ goal, items }) => {
		const fromGoal = goal.trim() === "interactive" ? undefined : cleanName(goal);
		if (fromGoal !== undefined) return fromGoal;
		const excerpt = excerptOf(items);
		return cleanName(excerpt.head) ?? cleanName(excerpt.tail);
	},
});

const profileNamespace = (name: string): string => {
	if (name.length === 0 || !/^[a-z][a-z0-9-]*$/.test(name)) {
		throw new Error("The workflow profile namespace name is invalid.");
	}
	return validNamespace(name);
};

/** One immutable dependency bundle. Context composition chooses it once;
 * consumers only use nested dependencies, never branch on profile mode. */
export const createWorkflowProfile = (
	selection: ProfileSelection,
	options: WorkflowProfileOptions = {},
): WorkflowProfile => {
	const chosen = profileSelectionOf(selection);
	const contextIds = profileContextIds(chosen);
	if (chosen.mode === "work") {
		return {
			id: "work",
			label: "Work",
			execution: {
				machine: (withAgent = true) =>
					ssh({ host: "dev-example", terminal: zellij(), ...(withAgent ? { agent: devboxPi() } : {}) }),
				access: workProfileAccess,
				/* On the devbox the server is whatever its PATH offers. */
				typescript: { executable: "typescript-language-server", args: ["--stdio"] },
			},
			models: {
				resolve: (requested) => (requested === undefined ? undefined : validModelRoute(requested)),
				naming: (runner) => {
					if (runner === undefined) throw new Error("The Work workflow namer needs its command runner.");
					return createPiNamer({ runner, model: "litellm/openai/us/gpt-5.6-luna" });
				},
			},
			repositories: {
				default: repository("monorepo"),
				allowed: Object.freeze(Object.keys(REPOSITORIES).filter(isManagedRepository)),
				pr: { name: repositoryName("monorepo"), workspace: repository("monorepo") },
			},
			state: { contextId: (name) => contextIds[name], namespace: profileNamespace },
			prs: { kind: "team" },
		};
	}

	const model = options.personalModel ?? PERSONAL_DEFAULT_MODEL;
	if (!model.startsWith("openai-codex/")) {
		throw new Error("The personal workflow model must use the openai-codex provider.");
	}
	validModelRoute(model);
	const selectedRepository: PersonalRepository = chosen.personalRepository;
	return {
		id: "personal",
		label: "Personal",
		execution: {
			machine: (withAgent = true) =>
				local({ terminal: zellij(), ...(withAgent ? { agent: personalPi(model) } : {}) }),
			access: localProfileAccess,
			/* The Mac's installed server, as the pairing preview names it. */
			typescript: { executable: "/usr/local/bin/typescript-language-server", args: ["--stdio"] },
		},
		models: {
			resolve: (requested) => {
				const route = requested ?? model;
				validModelRoute(route);
				if (!route.startsWith("openai-codex/")) {
					throw new Error("The personal workflow accepts only openai-codex model routes.");
				}
				return route;
			},
			naming: () => deterministicNamer(),
		},
		repositories: {
			default: selectedRepository,
			allowed: [repository("tend"), repository("michiadas")],
			pr: { name: repositoryName(selectedRepository), workspace: selectedRepository },
		},
		state: {
			contextId: (name) => contextIds[name],
			namespace: (name) =>
				profileNamespace(
					name.startsWith("prs")
						? `personal-prs-${selectedRepository}${name.slice("prs".length)}`
						: name.startsWith("workers")
							? `personal-workers${name.slice("workers".length)}`
						: `personal-${name}`,
				),
		},
		prs: { kind: "solo" },
	};
};
