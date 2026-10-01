import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { defineStation, type StationConfig } from "tend";

import {
	createManagedCommandRunner,
	type ManagedCommandRunner,
} from "./managed-command";
import type { DeskRoot, DeskTypeScript } from "./desk-backend";
import { FALLBACK_LADDER } from "./fallback-ladder";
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
	/** The Workers' monitors, beside the roster in the same root. */
	monitors: MonitorStore;
};

/** Keep a Worker's direct reach beside the station that owns it, and the
 *  fallback ladder its conversations walk. */
export const defineWorkerStation = <Region, Card>(
	delegation: WorkerDelegation,
	config: StationConfig<Region, Card>,
): StationConfig<Region, Card> => defineStation({
	...config,
	sessionCapabilities: { forSession: delegation.capabilitiesFor },
	fallback: FALLBACK_LADDER,
});

export type ProfileWorkersOptions = {
	/** A station-owned lane namespace. Workers keeps its historic default. */
	namespace?: Parameters<WorkflowProfile["state"]["stationId"]>[0];
	environment?: Readonly<Record<string, string | undefined>>;
	runnerFor?(tend: WorkerTend): ManagedCommandRunner;
	/** The station's declared machine, when its program guidance changes the profile's catalog. */
	machine?: ProfileMachine;
	/** Test seams; production takes the profile-owned defaults above. */
	roster?: WorkerRoster;
	cleanup?: CleanupQueue;
	workspacesFor?(tend: WorkerTend, namespace: string): ManagedWorkspaces;
};

const isStandingInACheckout = (entry: RosterEntry): entry is RosterEntry & { workspace: { cwd: string } } =>
	entry.archived !== true && entry.workspace !== undefined && "cwd" in entry.workspace;

/** The checkouts live entries of the given rosters work in. */
const checkoutsHeldBy = async (roots: readonly string[], catalog: ManagedRepositories): Promise<ReadonlySet<string>> => {
	const held = new Set<string>();
	for (const root of roots) {
		const entries = await createWorkerRoster({ root, catalog }).entries().catch((): RosterEntry[] => []);
		for (const entry of entries.filter(isStandingInACheckout)) held.add(entry.workspace.cwd);
	}
	return held;
};

export const admissionPolicyOf = (profile: WorkflowProfile, machine: ProfileMachine = profile.execution.machine()): WorkerAdmissionPolicy => {
	return {
		defaultProgram: machine.agent?.id,
		offeredPrograms: [machine.agent, ...(machine.agents ?? [])].flatMap((program) => program === undefined ? [] : [program.id]),
		defaultRepository: profile.repositories.default,
		allowedRepositories: profile.repositories.allowed,
		catalog: profile.repositories.catalog,
		resolveModel: profile.models.resolve,
		allowBareModel: (program) => program !== "pi",
	};
};

/**
 * The one profile-aware composition root for Worker lifecycle machinery.
 *
 * The delegation internals still call their historic workspace names
 * (`workers` and `workers-shared`). For a non-Workers owner such as PRs,
 * prefix those names with the owner's lane before the profile scopes them.
 * Thus Work keeps its existing roots exactly, while a PR lane cannot reclaim
 * a clone owned by the Workers station.
 */
export const createProfileWorkers = (
	profile: WorkflowProfile,
	options: ProfileWorkersOptions = {},
): ProfileWorkers => {
	const namespace = options.namespace ?? "workers";
	const environment = options.environment ?? process.env;
	const rosterRoot = defaultRosterRoot(environment, profile.state.namespace(namespace));
	const roster = options.roster ?? createWorkerRoster({ root: rosterRoot, catalog: profile.repositories.catalog });
	/* The other station's roster: a PR babysitter handed over from Workers
	   stands in the Worker's own clone, registered there (prs/babysit.ts)
	   under the bare namespace and the profile's. Never reclaimed while held. */
	const sibling = namespace === "prs" ? "workers" : "prs";
	const siblingRosterRoots = [...new Set([defaultRosterRoot(environment, sibling), defaultRosterRoot(environment, profile.state.namespace(sibling))])].filter((root) => root !== rosterRoot);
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
				repositories: profile.repositories.catalog,
			}));

	return {
		roster,
		monitors: createMonitorStore({ root: rosterRoot }),
		delegation: createWorkerDelegation({
			ownerStationId: profile.state.stationId(namespace),
			workersStationId: profile.state.stationId("workers"),
			actionStationIds: {
				day: profile.state.stationId("day"),
				backlog: profile.state.stationId("backlog"),
				prs: profile.state.stationId("prs"),
				retrospective: profile.state.stationId("retrospective"),
			},
			roster,
			cleanup,
			heldElsewhere: () => checkoutsHeldBy(siblingRosterRoots, profile.repositories.catalog),
			workspacesFor: (tend, workerNamespace) =>
				createWorkspaces(tend, workspaceNamespace(workerNamespace)),
			namerFor: (tend) => profile.models.naming(runnerFor(tend)),
			policy: admissionPolicyOf(profile, options.machine),
		}),
	};
};

/** The workspace's own TypeScript, as the language server is asked to use it. */
const WORKSPACE_TSSERVER = join("node_modules", "typescript", "lib", "tsserver.js");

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
