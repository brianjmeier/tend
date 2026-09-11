import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import {
	createManagedCommandRunner,
	type ManagedCommandRunner,
} from "./managed-command";
import type { DeskRoot, DeskTypeScript } from "./desk-backend";
import {
	createManagedWorkspaces,
	type ManagedWorkspaces,
} from "./managed-workspaces";
import {
	createWorkerDelegation,
	type WorkerDelegation,
	type WorkerTend,
} from "./worker-delegation";
import { createMonitorStore, type MonitorStore } from "./worker-monitors";
import {
	createCleanupQueue,
	createWorkerRoster,
	defaultRosterRoot,
	type CleanupQueue,
	type WorkerRoster,
} from "./worker-roster";
import type { WorkflowProfile } from "./workflow-profile";

export type ProfileWorkers = {
	delegation: WorkerDelegation;
	roster: WorkerRoster;
	/** The Workers' monitors, beside the roster in the same root. */
	monitors: MonitorStore;
};

export type ProfileWorkersOptions = {
	/** A context-owned lane namespace. Workers keeps its historic default. */
	namespace?: string;
	environment?: Readonly<Record<string, string | undefined>>;
	runnerFor?(tend: WorkerTend): ManagedCommandRunner;
	/** Test seams; production takes the profile-owned defaults above. */
	roster?: WorkerRoster;
	cleanup?: CleanupQueue;
	workspacesFor?(tend: WorkerTend, namespace: string): ManagedWorkspaces;
};

/**
 * The one profile-aware composition root for Worker lifecycle machinery.
 *
 * The delegation internals still call their historic workspace names
 * (`workers` and `workers-shared`). For a non-Workers owner such as PRs,
 * prefix those names with the owner's lane before the profile scopes them.
 * Thus Work keeps its existing roots exactly, while a PR lane cannot reclaim
 * a clone owned by the Workers context.
 */
export const createProfileWorkers = (
	profile: WorkflowProfile,
	options: ProfileWorkersOptions = {},
): ProfileWorkers => {
	const namespace = options.namespace ?? "workers";
	const environment = options.environment ?? process.env;
	const rosterRoot = defaultRosterRoot(environment, profile.state.namespace(namespace));
	const roster = options.roster ?? createWorkerRoster({ root: rosterRoot });
	const cleanup = options.cleanup ?? createCleanupQueue({ root: rosterRoot });
	const runnerFor = options.runnerFor ?? ((tend: WorkerTend) => createManagedCommandRunner(tend));
	const workspaceNamespace = (workerNamespace: string): string =>
		profile.state.namespace(
			namespace === "workers"
				? workerNamespace
				: `${namespace}-${workerNamespace}`,
		);
	const createWorkspaces =
		options.workspacesFor ??
		((tend: WorkerTend, managedNamespace: string) =>
			createManagedWorkspaces({
				namespace: managedNamespace,
				runner: runnerFor(tend),
			}));

	return {
		roster,
		monitors: createMonitorStore({ root: rosterRoot }),
		delegation: createWorkerDelegation({
			roster,
			cleanup,
			workspacesFor: (tend, workerNamespace) =>
				createWorkspaces(tend, workspaceNamespace(workerNamespace)),
			namerFor: (tend) => profile.models.naming(runnerFor(tend)),
			policy: {
				defaultRepository: profile.repositories.default,
				allowedRepositories: profile.repositories.allowed,
				resolveModel: profile.models.resolve,
			},
		}),
	};
};

/** The workspace's own TypeScript, as the language server is asked to use it. */
export const WORKSPACE_TSSERVER = join("node_modules", "typescript", "lib", "tsserver.js");

/**
 * Where completion for one workspace comes from (docs/pairing-on-workers.md):
 * this profile's language server over the workspace's own
 * `node_modules/typescript/lib/tsserver.js`. Off, with the reason, when the
 * server is not installed where the profile says or the workspace carries no
 * TypeScript — the pairing desk prints the reason and never pretends.
 * Presence is read here, on the profile's machine, where the files are.
 */
export const workspaceTypeScript = (
	profile: WorkflowProfile,
	root: DeskRoot,
	found: (executable: string) => boolean = serverFound,
): DeskTypeScript => {
	const { executable, args } = profile.execution.typescript;
	if (!found(executable)) return { reason: `${executable} is not installed on this machine; completion is off.` };
	const tsserverPath = join(root.absolutePath, WORKSPACE_TSSERVER);
	if (!existsSync(tsserverPath)) return { reason: `${root.label} carries no ${WORKSPACE_TSSERVER}; completion is off.` };
	return { configuration: { roots: { [root.name]: root.absolutePath }, root: root.name, executable, args, tsserverPath } };
};

/** An absolute executable exists on disk; a bare name is on PATH. */
const serverFound = (executable: string): boolean =>
	isAbsolute(executable) ? existsSync(executable) : Bun.which(executable) !== null;
