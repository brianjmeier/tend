
import type { ConversationNamer } from "./conversation-naming";
import { admissionOf, type WorkerAdmissionPolicy } from "./delegation-admission";
import { messageOf, quietly } from "./errors";
import { createFinishedPrArchive, type FinishedPrs } from "./finished-pr-archive";
import { signalled, type ManagedCommandRunner } from "./managed-command";
import type { PendingPrograms } from "./pending-programs";
import { applyPendingPrograms, heldWorkersOf, pendingStandingOf, stationLeadOf, switchArrived, switchProgramInput, switchPrograms, type SwitchProgramInput, type Telling } from "./switch-program";
import { createLaneNaming } from "./lane-naming";
import type { ManagedRepository, ManagedWorkspaces } from "./managed-workspaces";
import { createModelCatalog } from "./model-catalog";
import { createTalkBack } from "./talk-back";
import type { Fallbacks } from "./provider-retry";
import { createSupervisorMail, supervisorsAway, type MailFailure, type WaitingMonitor } from "./supervisor-mail";
import type { Caveman } from "./caveman";
import { createWorkerLaunches, ISOLATED_NAMESPACE, SHARED_NAMESPACE } from "./worker-launch";
import { workerCapabilityProfile, workerRequestCapabilityProfile, type WorkerActionStationIds } from "./worker-capabilities";
import { createWorkerLifecycle, supervisedDescendants, type IdleClones } from "./worker-lifecycle";
import { endLanded, isLanded, type Descendant, type DescendantEnd } from "./supervised-descendants";
import { projectWorkers, reconciledEntries, type WorkersProjection } from "./worker-projection";
import { createWorkerDrafts } from "./worker-drafts";
import { createWorkerRecovery, type RosterPeer } from "./worker-recovery";
import { createWorkerRetirement } from "./worker-retirement";
import { slotFromDisplayName, type CleanupQueue, type RosterEntry, type WorkerRoster } from "./worker-roster";
import type { ActionProps, ActionSection, StationProps, Tend } from "tend";
import type { Seen, WorkerStation, WorkerTend } from "./worker-tend";

/** A settle inside a pass ends its commands with the pass's signal; one outside a pass has none. */
type Settling = WorkerStation & { readonly signal?: AbortSignal };
import { noteRests } from "./worker-rest";
import { createRestedWork } from "./rested-work";


export type { MailAuthor, Seen, WorkerCard, WorkerStation, WorkerSession, WorkerTend } from "./worker-tend";
export type { MailSummary } from "./worker-mailbox";
export type { DelegateWorkerInput, WorkerAdmissionPolicy, WorkspaceChoice } from "./delegation-admission";
export { goalTitle } from "./text";
export type {
	WorkerGroup,
	WorkerGroupHead,
	WorkerGroupMember,
	WorkersProjection,
	WorkerState,
	WorkerSummary,
} from "./worker-projection";
export { laneAtRest, laneWorking, projectWorkers, workerCard } from "./worker-projection";

export type SlotRetiredHandler = (tend: WorkerTend, slot: string) => Promise<unknown>;

const report = (label: string, failures: readonly MailFailure[]): string[] =>
	failures.length === 0
		? []
		: [`${label}: ${failures.map((failure) => `${failure.slot}: ${failure.message}`).join("; ")}`];

export const createWorkerDelegation = ({
	pending,
	peerRosters,
	roster,
	cleanup,
	workspacesFor,
	createSlot,
	runnerFor,
	now,
	depthLimit,
	thinkingLevel,
	voice,
	namerFor,
	policy,
	monitors,
	dropMonitors,
	warn,
	workspacesAt,
	settleHandovers,
	idleClones,
	finishedPrs,
	checksRestedWork,
	peerEntries,
	ownerStationId = "workers",
	workersStationId = "workers",
	actionStationIds,
	releaseLeases,
	fallbacks,
}: {
	pending: PendingPrograms;
	peerRosters(): Promise<readonly RosterPeer[]>;
	roster: WorkerRoster;
	cleanup: CleanupQueue;
	workspacesFor(tend: WorkerTend, namespace: string): ManagedWorkspaces;
	workspacesAt(tend: WorkerTend, namespace: string): ManagedWorkspaces;
	settleHandovers(held: ReadonlySet<string>): Promise<void>;
	idleClones: IdleClones;
	finishedPrs: FinishedPrs;
	/** Whether a resting Worker's checkout is read for work left outside a PR: it is woken once to finish it, then flagged. */
	checksRestedWork: boolean;
	peerEntries(): Promise<readonly RosterEntry[]>;
	ownerStationId?: string;
	workersStationId?: string;
	actionStationIds: WorkerActionStationIds;
	createSlot: () => string;
	runnerFor(tend: WorkerTend): ManagedCommandRunner;
	now: () => string;
	namerFor?(tend: WorkerTend): ConversationNamer;
	depthLimit?: number;
	thinkingLevel?: string;
	voice?: Pick<Caveman, "worker" | "subWorker">;
	policy: WorkerAdmissionPolicy;
	monitors: () => Promise<readonly WaitingMonitor[]>;
	dropMonitors(slot: string): Promise<void>;
	warn: (line: string) => void;
	releaseLeases(tend: WorkerTend, sessionId: string): Promise<void>;
	/** The routes a Worker moves to, in order, when its model's route keeps failing. */
	fallbacks: Fallbacks;
}) => {
	const admission = admissionOf(policy);
	const lifecycle = createWorkerLifecycle<WorkerTend>({
		roster,
		cleanup,
		isolatedWorkspaces: (tend) => workspacesFor(tend, ISOLATED_NAMESPACE),
		catalog: policy.catalog,
		workspacesAt,
		now,
		peerEntries,
		idleClones,
	});
	const { mailLaunchFailures, mailLeavingFailures, scanRests, retryProviderFailures, claimRests, mailCompletions } = createSupervisorMail({ roster, now, monitors, fallbacks });
	const restedWork = createRestedWork({ roster, catalog: policy.catalog, now });
	const talkBack = createTalkBack({ roster, noun: "Worker" });
	const { nameOneLane } = createLaneNaming({ roster, now, namerFor });
	const catalog = createModelCatalog(admission);
	const launches = createWorkerLaunches({
		roster,
		now,
		createSlot,
		admission,
		catalog,
		workspacesFor,
		depthLimit,
		thinkingLevel,
		voice,
		reconcile: (tend, ctx) => settle(tend, ctx),
		discard: (tend, slot) => lifecycle.discardPending(tend, slot),
	});
	const { resumeLaunches } = launches;
	const slotRetiredHandlers = new Set<SlotRetiredHandler>();
	const onSlotRetired = (handler: SlotRetiredHandler): (() => void) => {
		slotRetiredHandlers.add(handler);
		return () => {
			slotRetiredHandlers.delete(handler);
		};
	};
	const discardPending = async (tend: WorkerTend, slot: string): Promise<void> => {
		launches.retireSlot(slot);
		await lifecycle.discardPending(tend, slot);
		launches.forgetRetired(slot);
		for (const handler of slotRetiredHandlers) await quietly(handler(tend, slot));
	};
	const end = async (tend: WorkerTend, child: Descendant, how: DescendantEnd): Promise<void> => {
		if (child.kind === "pending") return discardPending(tend, child.slot);
		await releaseLeases(tend, child.sessionId);
		await endLanded(tend, child, how);
	};
	const remove: typeof lifecycle.remove = async (tend, event, ctx) => {
		await lifecycle.remove(tend, event, ctx);
		const descendants = supervisedDescendants(await roster.entries(), event.session.id, ctx.sessions);
		for (const child of descendants) if (child.kind === "pending") await discardPending(tend, child.slot);
		await retirement.leave(tend, ctx, new Map(descendants.filter(isLanded).map((child) => [child.slot, { reach: "worker", end: event.reason }])));
	};
	const reportFloor = ownerStationId === actionStationIds.fixers || ownerStationId === actionStationIds.reviewers ? [{ resources: ["@action"], operations: [`actions.${ownerStationId}.report`] }] : [];
	const capabilitiesFor = async (session: Pick<WorkerStation["sessions"][number], "id" | "displayName" | "alive">, ctx: { asked?: { id: string; from?: { kind: string; sessionId?: string } }[]; briefedBy?: string } = {}) => {
		const entries = await roster.entries();
		const slot = slotFromDisplayName(session.displayName);
		const found = entries.find((candidate) => candidate.sessionId === session.id) ??
			(slot === undefined ? undefined : entries.find((candidate) => candidate.slot === slot && candidate.sessionId === undefined));
		if (found === undefined) return reportFloor;
		const retired = found.archived === true || (found.departed === true && found.sessionId !== session.id);
		if (retired && (ctx.briefedBy === undefined || !session.alive)) return reportFloor;
		if (retired) await lifecycle.reinstate(found.slot, session.id);
		return [
			...workerCapabilityProfile({ ...found, sessionId: session.id }, ownerStationId, workersStationId, actionStationIds, ctx.briefedBy),
			...workerRequestCapabilityProfile(session.id, ctx.asked ?? []),
		].map(({ resources, operations }) => ({ resources, operations }));
	};

	const projectionOf = (entries: readonly RosterEntry[], ctx: WorkerStation): WorkersProjection =>
		projectWorkers(entries, ctx.sessions, lifecycle.cleanupFailures());
	const standingProjection = async (ctx: WorkerStation): Promise<WorkersProjection> => projectionOf(await roster.entries(), ctx);

	const sparesWarned = new Set<string>();
	const failuresOf = (error: unknown): string[] =>
		error instanceof AggregateError ? error.errors.flatMap(failuresOf) : [messageOf(error)];
	const pruneSpares = async (tend: WorkerTend, namespace: string, keep: 0 | 1): Promise<void> => {
		try { await workspacesFor(tend, namespace).pruneSpares?.(keep); }
		catch (error) {
			for (const failure of failuresOf(error)) {
				if (sparesWarned.has(failure)) continue;
				sparesWarned.add(failure);
				warn(`Removing leftover ${namespace} workspaces failed; retrying next pass: ${failure}`);
			}
		}
	};

	const reconcileOnce = async (
		tend: WorkerTend,
		ctx: Settling,
	): Promise<WorkersProjection> => {
		await pruneSpares(tend, ISOLATED_NAMESPACE, 1);
		await pruneSpares(tend, SHARED_NAMESPACE, 0);
		await settleHandovers(new Set(ctx.sessions.map((session) => session.id)));
		const sessions: Seen = new Map(ctx.sessions.map((session) => [session.id, session]));
		const away = await supervisorsAway(tend, await roster.entries(), ctx.sessions);
		const repairedAtStart = await roster.mutate((current) => {
			const entries = reconciledEntries(current, ctx.sessions, away);
			return { entries, result: entries };
		});
		resumeLaunches(tend, ctx, repairedAtStart);
		const launchFailures = await mailLaunchFailures(tend, sessions, repairedAtStart, away);
		const leavingFailures = await mailLeavingFailures(tend, sessions, repairedAtStart);
		const restedWorkFailures = checksRestedWork ? await restedWork.pass(tend, ctx.signal === undefined ? runnerFor(tend) : signalled(runnerFor(tend), ctx.signal), sessions, repairedAtStart) : [];
		const scans = await scanRests(tend, sessions, checksRestedWork ? await roster.entries() : repairedAtStart, away);
		const retried = await retryProviderFailures(tend, sessions, scans);
		const claimed = await claimRests(ctx, sessions, retried.scans, away);
		const notificationFailures = await mailCompletions(tend, sessions, claimed, away);
		const talkBackFailures = await talkBack.pass(tend, sessions, repairedAtStart, sessions);
		const entries = await roster.entries();
		await lifecycle.reconcileCleanup(tend, ctx.sessions, entries);
		const projection = projectionOf(entries, ctx);
		const failures = [
			...report("Worker launch failure notifications failed", launchFailures),
			...report("Worker leaving failure notifications failed", leavingFailures),
			...report("Worker completion notifications failed", notificationFailures),
			...report("Worker provider retries failed", retried.failures),
			...report("Worker talk-back failed", talkBackFailures),
			...(restedWorkFailures.length === 0 ? [] : [`Worker rested-work wake failed: ${restedWorkFailures.join("; ")}`]),
		];
		if (failures.length > 0) throw new Error(failures.join("; "));
		return projection;
	};

	let reconcileQueue: Promise<void> = Promise.resolve();
	const settle = (tend: WorkerTend, ctx: Settling): Promise<WorkersProjection> => {
		const operation = reconcileQueue.then(
			() => reconcileOnce(tend, ctx),
			() => reconcileOnce(tend, ctx),
		);
		reconcileQueue = operation.then(
			() => undefined,
			() => undefined,
		);
		return operation;
	};

	const reclaimOnce = async (tend: WorkerTend, ctx: WorkerStation): Promise<void> => {
		const away = await supervisorsAway(tend, await roster.entries(), ctx.sessions);
		const entries = await roster.mutate((current) => {
			const repaired = reconciledEntries(current, ctx.sessions, away);
			return { entries: repaired, result: repaired };
		});
		await lifecycle.reconcileCleanup(tend, ctx.sessions, entries);
	};
	const reclaimClones = (tend: WorkerTend, ctx: WorkerStation): Promise<void> => {
		const operation = reconcileQueue.then(
			() => reclaimOnce(tend, ctx),
			() => reclaimOnce(tend, ctx),
		);
		reconcileQueue = operation.then(
			() => undefined,
			() => undefined,
		);
		return operation;
	};

	let naming: Promise<void> | null = null;
	const nameBeside = (tend: WorkerTend, ctx: WorkerStation) => {
		if (naming !== null) return;
		const sessions: Seen = new Map(ctx.sessions.map((session) => [session.id, session]));
		naming = roster.entries()
			.then((entries) => nameOneLane(tend, sessions, entries))
			.then(
				(failure) => { if (failure !== undefined) warn(failure); },
				(error) => { warn(`Worker naming failed: ${messageOf(error)}`); },
			)
			.finally(() => { naming = null; });
	};
	const finishedPrArchive = createFinishedPrArchive({ catalog: policy.catalog, now, finishedPrs });
	let archiving: Promise<void> | null = null;
	const archiveFinishedBeside = (tend: WorkerTend, ctx: WorkerStation) => {
		if (archiving !== null) return;
		archiving = roster.entries()
			.then((entries) => finishedPrArchive.pass(tend, runnerFor(tend), ctx.sessions, entries))
			.catch((error: unknown) => { warn(`Archiving Workers whose PR finished failed: ${messageOf(error)}`); })
			.finally(() => { archiving = null; });
	};
	const reconcile = async (tend: WorkerTend, ctx: Settling): Promise<WorkersProjection> => {
		const projection = await settle(tend, ctx);
		await noteRests(tend, roster, new Map(ctx.sessions.map((session) => [session.id, session])), await roster.entries(), now);
		if (projection.summary.leaving > 0) retirement.startDraining(tend, ctx);
		nameBeside(tend, ctx);
		archiveFinishedBeside(tend, ctx);
		return projection;
	};

	const projectionFor = (
		tend: WorkerTend,
		ctx: WorkerStation,
		standing: WorkersProjection | undefined,
	): Promise<WorkersProjection> =>
		standing === undefined ? settle(tend, ctx) : Promise.resolve(standing);

	const recovery = createWorkerRecovery({ roster, peerRosters, now, standingProjection, dropMonitors, launches });
	const drafts = createWorkerDrafts({ roster, discardPending: (tend, slot) => discardPending(tend as unknown as WorkerTend, slot) });
	const retirement = createWorkerRetirement({ roster, now, end, releaseLeases, recheckKept: lifecycle.recheckKept, projectionFor, recovery });

	const switchOwn = async <Region, Card>(tend: Tend<Region, Card>, input: SwitchProgramInput, ctx: StationProps) =>
		switchPrograms(tend.sessions, policy.offeredPrograms, input, heldWorkersOf((await standingProjection(ctx)).workers, ctx.sessions), pending);
	const switchProgram = <Region, Card>(): ActionSection<Region, Card> => ({
		title: "Move Workers to another program",
		description: "Move this station's Workers onto another program, such as claude-code, one after another: each conversation is handed over to the new program. scope all moves every Worker here that is not archived and not already there; scope named moves the sessions in ids. Answers which switched, which were skipped and why, and which failed, so one refusal never stops the rest. A Worker whose turn is busy switches when its turn ends and is listed as pending until then. Lead sessions are never moved.",
		input: switchProgramInput,
		access: "user",
		delegable: true,
		run: (tend: Tend<Region, Card>, input: SwitchProgramInput, ctx: ActionProps) => switchOwn(tend, input, ctx),
	});

	const tellingOf = <Region, Card>(tend: Tend<Region, Card>, ctx: StationProps): Telling => {
		const lead = stationLeadOf(ctx.sessions, `${ownerStationId}-lead`);
		return {
			tell: lead === null ? null : (body) => tend.sessions.send({ id: lead, body, delivery: "steer", when: "now", tags: ["program-switch"], requestId: `program-switch-${Date.parse(now())}-${createSlot()}` }).then(() => undefined),
			titleOf: (sessionId) => ctx.sessions.find((session) => session.id === sessionId)?.displayName ?? sessionId,
		};
	};
	const applyPending = async <Region, Card>(tend: Tend<Region, Card>, ctx: StationProps): Promise<void> =>
		{
		const { workers } = await standingProjection(ctx);
		return applyPendingPrograms(tend.sessions, pending, pendingStandingOf(workers, ctx.sessions), tellingOf(tend, ctx), warn);
	};
	const switchOnArrival = <Region, Card>(tend: Tend<Region, Card>, id: string, fence: readonly string[] | null): Promise<void> =>
		switchArrived(tend.sessions, id, fence ?? policy.offeredPrograms, pending, warn);

	return {
		delegate: launches.delegate,
		applyPending,
		switchOnArrival,
		switchProgram,
		switchOwn,
		validateSelection: launches.validateSelection,
		policySelection: launches.policySelection,
		adopt: launches.adopt,
		enqueue: launches.enqueue,
		onLanded: launches.onLanded,
		onSlotRetired,
		inspect: recovery.inspect,
		rosterBrief: recovery.rosterBrief,
		models: catalog.models,
		logs: recovery.logs,
		cancel: recovery.cancel,
		wait: recovery.wait,
		retry: recovery.retry,
		reconcile,
		settle,
		hasFinishedPr: finishedPrArchive.hasFinishedPr,
		finishedHeadsOf: finishedPrArchive.finishedHeadsOf,
		reclaimClones,
		capabilitiesFor,
		archiveMany: retirement.archiveMany,
		drainLeaving: retirement.drainLeaving,
		done: retirement.done,
		closeDone: retirement.closeDone,
		clearSettled: retirement.clearSettled,
		stopTree: retirement.stopTree,
		remove,
		restore: async (tend: WorkerTend, session: { id: string; displayName: string }): Promise<void> => {
			await lifecycle.restore(tend, session);
			await lifecycle.preparing(tend, session.id);
		},
		restoreQuickly: lifecycle.restore,
		preparing: lifecycle.preparing,
		drafts,
		warmSpare: async (tend: WorkerTend, repository: ManagedRepository): Promise<void> => {
			await workspacesFor(tend, ISOLATED_NAMESPACE).warm?.(repository);
		},
	};
};

export type WorkerDelegation = ReturnType<typeof createWorkerDelegation>;
