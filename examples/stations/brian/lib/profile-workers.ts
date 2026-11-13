import { join } from "node:path";
import { homedir } from "node:os";
import { messageOf } from "./errors";
import { FIXERS, PR_SIDES } from "./pr-station/side";
import { fileLeaseBook, releaseLeaseOperation, releaseLeasesOf } from "./lease-release";
import type { IdleClones } from "./worker-lifecycle";
import type { FinishedPrs } from "./finished-pr-archive";
import { filePendingPrograms } from "./pending-programs";
import { defineStation, type SessionSummary, type StationConfig, type StationProps, type Tend } from "tend";

import { type ManagedCommandRunner } from "./managed-command";
import { stationPrices } from "./cheap-model";
import {
	createWorkspaceNamespace,
	type ManagedRepositories,
	type ManagedWorkspaces,
	type WorkspaceCaller,
} from "./managed-workspaces";
import {
	createWorkerDelegation,
	type WorkerAdmissionPolicy,
	type WorkerDelegation,
	type WorkerTend,
} from "./worker-delegation";
import { settleHandovers, type HandoverPeer } from "./clone-transfer";
import { createWorkCarrier } from "./carry-work";
import { createOwnCheckouts } from "./own-checkout";
import { ISOLATED_NAMESPACE } from "./worker-launch";
import type { ManagedRepository } from "./managed-repositories";
import { stateRoot, validNamespace } from "./private-state";
import { createMonitorStore, type MonitorStore } from "./worker-monitors";
import {
	createCleanupQueue,
	createForeignRoster,
	createWorkerRoster,
	rosterUpkeepOf,
	type RosterUpkeep,
	defaultRosterRoot,
	type CleanupQueue,
	type RosterEntry,
	type WorkerRoster,
} from "./worker-roster";
import type { ProfileMachine, WorkflowProfile } from "./workflow-profile";

export type ProfileWorkers = {
	delegation: WorkerDelegation;
	roster: WorkerRoster;
	/** The directory this profile's Workers keep their private state in. */
	stateRoot: string;
	cloneNamespace: string;
	monitors: MonitorStore;
	/** The sibling station's records, for a session that moves in from it. */
	peers(): Promise<HandoverPeer[]>;
	cloneFor(tend: WorkerTend, slot: string, repository: ManagedRepository, branch?: string): Promise<string>;
	/** Moves one of this station's sessions out of a checkout it shares into a clone of its own, in this station's roster and clones. */
	ownCheckout(tend: WorkerTend, sessionId: string): Promise<{ note: string }>;
	/** This profile's isolated clones, and the directory they stand in. */
	clones(tend: WorkerTend): ManagedWorkspaces;
	clonesRoot: string;
};

export const defineWorkerStation = <Region, Card>(
	delegation: WorkerDelegation,
	config: Omit<StationConfig<Region, Card>, "starterBoard">,
): StationConfig<Region, Card> => {
	const { loop, arrival } = config;
	return defineStation({
		...config,
		starterBoard: "garden",
		actions: { switchProgram: delegation.switchProgram<Region, Card>(), ...config.actions },
		arrival: { run: async (tend: Tend<Region, Card>, session: SessionSummary, ctx: StationProps) => {
			await delegation.switchOnArrival(tend, session.id, config.agents?.programs ?? null).catch((error: unknown) => console.warn(`[${config.id}] the arriving session's program could not be switched: ${messageOf(error)}`));
			await arrival?.run(tend, session, ctx);
		} },
		...(loop === undefined ? {} : { loop: { ...loop, run: async (tend: Tend<Region, Card>, ctx: StationProps) => {
			await delegation.applyPending(tend, ctx).catch((error: unknown) => console.warn(`[${config.id}] pending program switches could not be applied: ${messageOf(error)}`));
			await loop.run(tend, ctx);
		} } }),
		sessionCapabilities: config.sessionCapabilities ?? { forSession: delegation.capabilitiesFor },
	});
};

export type ProfileWorkersOptions = {
	namespace: Parameters<WorkflowProfile["state"]["stationId"]>[0];
	environment: Readonly<Record<string, string | undefined>>;
	now: () => number;
	runnerFor?(tend: WorkerTend): ManagedCommandRunner;
	machine?: ProfileMachine;
	roster?: WorkerRoster;
	cleanup?: CleanupQueue;
	workspacesFor?(tend: WorkerTend, namespace: string): ManagedWorkspaces;
	idleClones: IdleClones;
	finishedPrs: FinishedPrs;
	checksRestedWork: boolean;
};

const entriesOf = async (roots: readonly string[], catalog: ManagedRepositories, upkeep: RosterUpkeep): Promise<RosterEntry[]> =>
	(await Promise.all(roots.map((root) => createForeignRoster({ root, catalog, warn: upkeep.warn }).entries().catch((): RosterEntry[] => [])))).flat();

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
	const upkeep = rosterUpkeepOf(options.now, namespace);
	const roster = options.roster ?? createWorkerRoster({ root: rosterRoot, catalog: profile.repositories.catalog, upkeep });
	const sibling = PR_SIDES.some((side) => side.name === namespace) ? "workers" : FIXERS.name;
	const siblingRosterRoots = [...new Set([defaultRosterRoot(environment, sibling), defaultRosterRoot(environment, profile.state.namespace(sibling))])].filter((root) => root !== rosterRoot);
	const cleanup = options.cleanup ?? createCleanupQueue({ root: rosterRoot, warn: upkeep.warn });
	const runnerFor = options.runnerFor ?? profile.execution.commands;
	const workspaceNamespaceOf = (owner: string) => (workerNamespace: string): string =>
		profile.state.namespace(
			owner === "workers"
				? workerNamespace
				: `${owner}-${workerNamespace}`,
		);
	const workspaceNamespace = workspaceNamespaceOf(namespace);
	const cloneNamespace = workspaceNamespace(ISOLATED_NAMESPACE);
	const peerRosters = async () => [{ stationId: profile.state.stationId(sibling), entries: await entriesOf(siblingRosterRoots, profile.repositories.catalog, upkeep) }];
	const peersOf = async (): Promise<HandoverPeer[]> => [{
		entries: await entriesOf(siblingRosterRoots, profile.repositories.catalog, upkeep),
		namespace: workspaceNamespaceOf(sibling)(ISOLATED_NAMESPACE),
	}];
	const workspaceNamespaces = new Map<string, (caller: WorkspaceCaller) => ManagedWorkspaces>();
	const namespaceOf = (managedNamespace: string): ((caller: WorkspaceCaller) => ManagedWorkspaces) => {
		const current = workspaceNamespaces.get(managedNamespace);
		if (current !== undefined) return current;
		const bind = createWorkspaceNamespace({
			namespace: managedNamespace,
			root: stateRoot(environment, validNamespace(managedNamespace), "workspaces"),
			home: environment.HOME ?? homedir(),
			repositories: profile.repositories.catalog,
			storage: profile.execution.workspaceStorage,
			report: outcome => {
				if (!("error" in outcome)) return;
				const target = outcome.work.kind === "fetch" ? outcome.work.workspace.checkout : `${outcome.work.repository}/${outcome.work.branch} spare`;
				console.error(`[${namespace}] Background ${outcome.work.kind} ${outcome.status} for ${target}:`, outcome.error);
			},
		});
		workspaceNamespaces.set(managedNamespace, bind);
		return bind;
	};
	const createWorkspaces =
		options.workspacesFor ??
		((tend: WorkerTend, managedNamespace: string) => namespaceOf(managedNamespace)({ runner: runnerFor(tend), host: tend }));

	const monitors = createMonitorStore({ root: rosterRoot });
	const cloneFor: ProfileWorkers["cloneFor"] = async (tend, slot, repository, branch) => (await createWorkspaces(tend, cloneNamespace).prepare({ slot, repository, ...(branch === undefined ? {} : { branch }), warmSpare: true })).checkout;
	return {
		roster,
		stateRoot: rosterRoot,
		cloneNamespace,
		monitors,
		peers: peersOf,
		clones: (tend) => createWorkspaces(tend, cloneNamespace),
		clonesRoot: stateRoot(environment, validNamespace(cloneNamespace), "workspaces"),
		cloneFor,
		ownCheckout: (tend, sessionId) => {
			const commands = runnerFor(tend);
			const carrier = createWorkCarrier({ runner: commands });
			return createOwnCheckouts({
				station: namespace,
				roster,
				commands,
				storage: profile.execution.workspaceStorage,
				catalog: profile.repositories.catalog,
				ownClone: (slot, repository, branch) => cloneFor(tend, slot, repository, branch),
				carry: (from, to) => carrier.into(from, to),
			}).give(sessionId);
		},
		delegation: createWorkerDelegation({
			pending: filePendingPrograms(join(rosterRoot, "pending-programs.json")),
			peerRosters,
			monitors: monitors.list,
			dropMonitors: monitors.removeForSlot,
			warn: (line) => console.warn(`[${namespace}] ${line}`),
			createSlot: profile.execution.newId,
			runnerFor,
			ownerStationId: profile.state.stationId(namespace),
			workersStationId: profile.state.stationId("workers"),
			actionStationIds: {
				backlog: profile.state.stationId("backlog"),
				fixers: profile.state.stationId("fixers"),
				reviewers: profile.state.stationId("reviewers"),
				retrospective: profile.state.stationId("retrospective"),
				upkeep: profile.state.stationId("upkeep"),
			},
			roster,
			cleanup,
			releaseLeases: (tend, sessionId) => releaseLeasesOf({
				book: fileLeaseBook(environment),
				release: (as, pr) => tend.actions.invoke({ as, operation: releaseLeaseOperation(profile.state.stationId("fixers")), input: { pr } }),
				warn: (line) => console.warn(`[${namespace}] ${line}`),
			})(sessionId),
			workspacesFor: (tend, workerNamespace) =>
				createWorkspaces(tend, workspaceNamespace(workerNamespace)),
			workspacesAt: createWorkspaces,
			now: () => new Date(options.now()).toISOString(),
			idleClones: options.idleClones,
			finishedPrs: options.finishedPrs,
			checksRestedWork: options.checksRestedWork,
			peerEntries: async () => (await Promise.all(siblingRosterRoots.map((root) => createForeignRoster({ root, catalog: profile.repositories.catalog, warn: upkeep.warn }).entries()))).flat(),
			settleHandovers: async (held) => settleHandovers(roster, cloneNamespace, await peersOf(), held),
			namerFor: (tend) => profile.models.naming(profile.models.cheap(runnerFor(tend), stationPrices(tend, profile.state.stationId(namespace)))),
			policy: admissionPolicyOf(profile, options.machine),
			voice: profile.caveman,
			fallbacks: profile.models.fallbacks,
		}),
	};
};
