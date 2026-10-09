import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { defineStation, type StationConfig } from "tend";

import { type ManagedCommandRunner } from "./managed-command";
import type { DeskRoot, DeskTypeScript } from "./desk-backend";
import {
	createManagedWorkspaces,
	type ManagedRepositories,
	type ManagedWorkspaces,
} from "./managed-workspaces";
import {
	createWorkerDelegation,
	type WorkerAdmissionPolicy,
	type WorkerDelegation,
	type WorkerTend,
} from "./worker-delegation";
import { settleHandovers, type HandoverPeer } from "./clone-transfer";
import { ISOLATED_NAMESPACE } from "./worker-launch";
import type { ManagedRepository } from "./managed-repositories";
import { stateRoot, validNamespace } from "./private-state";
import { createMonitorStore, type MonitorStore } from "./worker-monitors";
import {
	createCleanupQueue,
	createWorkerRoster,
	defaultRosterRoot,
	type CleanupQueue,
	type RosterEntry,
	type WorkerRoster,
} from "./worker-roster";
import type { ProfileMachine, WorkflowProfile } from "./workflow-profile";

export type ProfileWorkers = {
	delegation: WorkerDelegation;
	roster: WorkerRoster;
	cloneNamespace: string;
	monitors: MonitorStore;
	/** The sibling station's records, for a session that moves in from it. */
	peers(): Promise<HandoverPeer[]>;
	cloneFor(tend: WorkerTend, slot: string, repository: ManagedRepository): Promise<string>;
};

export const defineWorkerStation = <Region, Card>(
	delegation: WorkerDelegation,
	config: StationConfig<Region, Card>,
): StationConfig<Region, Card> => defineStation({
	...config,
	sessionCapabilities: config.sessionCapabilities ?? { forSession: delegation.capabilitiesFor },
});

export type ProfileWorkersOptions = {
	namespace: Parameters<WorkflowProfile["state"]["stationId"]>[0];
	environment: Readonly<Record<string, string | undefined>>;
	now: () => number;
	runnerFor?(tend: WorkerTend): ManagedCommandRunner;
	machine?: ProfileMachine;
	roster?: WorkerRoster;
	cleanup?: CleanupQueue;
	workspacesFor?(tend: WorkerTend, namespace: string): ManagedWorkspaces;
};

const entriesOf = async (roots: readonly string[], catalog: ManagedRepositories): Promise<RosterEntry[]> =>
	(await Promise.all(roots.map((root) => createWorkerRoster({ root, catalog }).entries().catch((): RosterEntry[] => [])))).flat();

export const admissionPolicyOf = (profile: WorkflowProfile, machine: ProfileMachine = profile.execution.machine()): WorkerAdmissionPolicy => {
	return {
		offeredPrograms: [machine.agent, ...(machine.agents ?? [])].flatMap((program) => program === undefined ? [] : [program.id]),
		defaultRepository: profile.repositories.default,
		allowedRepositories: profile.repositories.allowed,
		catalog: profile.repositories.catalog,
		resolveModel: profile.models.resolve,
		allowBareModel: (program) => program !== "pi",
	};
};

export const createProfileWorkers = (
	profile: WorkflowProfile,
	options: ProfileWorkersOptions,
): ProfileWorkers => {
	const { namespace, environment } = options;
	const rosterRoot = defaultRosterRoot(environment, profile.state.namespace(namespace));
	const roster = options.roster ?? createWorkerRoster({ root: rosterRoot, catalog: profile.repositories.catalog });
	const sibling = namespace === "prs" ? "workers" : "prs";
	const siblingRosterRoots = [...new Set([defaultRosterRoot(environment, sibling), defaultRosterRoot(environment, profile.state.namespace(sibling))])].filter((root) => root !== rosterRoot);
	const cleanup = options.cleanup ?? createCleanupQueue({ root: rosterRoot });
	const runnerFor = options.runnerFor ?? profile.execution.commands;
	const workspaceNamespaceOf = (owner: string) => (workerNamespace: string): string =>
		profile.state.namespace(
			owner === "workers"
				? workerNamespace
				: `${owner}-${workerNamespace}`,
		);
	const workspaceNamespace = workspaceNamespaceOf(namespace);
	const cloneNamespace = workspaceNamespace(ISOLATED_NAMESPACE);
	const peersOf = async (): Promise<HandoverPeer[]> => [{
		entries: await entriesOf(siblingRosterRoots, profile.repositories.catalog),
		namespace: workspaceNamespaceOf(sibling)(ISOLATED_NAMESPACE),
	}];
	const managedWorkspaces = new Map<string, ManagedWorkspaces>();
	const createWorkspaces =
		options.workspacesFor ??
		((tend: WorkerTend, managedNamespace: string) => {
			const current = managedWorkspaces.get(managedNamespace);
			if (current !== undefined) return current;
			const workspaces = createManagedWorkspaces({
				namespace: managedNamespace,
				root: stateRoot(environment, validNamespace(managedNamespace), "workspaces"),
				home: environment.HOME ?? homedir(),
				runner: runnerFor(tend),
				repositories: profile.repositories.catalog,
				storage: profile.execution.workspaceStorage,
				host: tend,
				report: outcome => {
					if (!("error" in outcome)) return;
					const target = outcome.work.kind === "fetch" ? outcome.work.workspace.checkout : `${outcome.work.repository}/${outcome.work.branch} spare`;
					console.error(`[${namespace}] Background ${outcome.work.kind} ${outcome.status} for ${target}:`, outcome.error);
				},
			});
			managedWorkspaces.set(managedNamespace, workspaces);
			return workspaces;
		});

	const monitors = createMonitorStore({ root: rosterRoot });
	return {
		roster,
		cloneNamespace,
		monitors,
		peers: peersOf,
		cloneFor: async (tend, slot, repository) => (await createWorkspaces(tend, cloneNamespace).prepare({ slot, repository, warmSpare: true })).checkout,
		delegation: createWorkerDelegation({
			monitors: monitors.list,
			createSlot: profile.execution.newId,			ownerStationId: profile.state.stationId(namespace),
			workersStationId: profile.state.stationId("workers"),
			actionStationIds: {
				backlog: profile.state.stationId("backlog"),
				prs: profile.state.stationId("prs"),
				retrospective: profile.state.stationId("retrospective"),
			},
			roster,
			cleanup,
			workspacesFor: (tend, workerNamespace) =>
				createWorkspaces(tend, workspaceNamespace(workerNamespace)),
			workspacesAt: createWorkspaces,
			now: () => new Date(options.now()).toISOString(),
			settleHandovers: async () => settleHandovers(roster, cloneNamespace, await peersOf()),
			namerFor: (tend) => profile.models.naming(runnerFor(tend)),
			policy: admissionPolicyOf(profile, options.machine),
		}),
	};
};

const WORKSPACE_TSSERVER = join("node_modules", "typescript", "lib", "tsserver.js");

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

const serverFound = (executable: string): boolean =>
	isAbsolute(executable) ? existsSync(executable) : Bun.which(executable) !== null;
