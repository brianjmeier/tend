import { randomUUID } from "node:crypto";

import type { ConversationNamer } from "./conversation-naming";
import { admissionOf, type WorkerAdmissionPolicy } from "./delegation-admission";
import { createLaneNaming } from "./lane-naming";
import type { ManagedWorkspaces } from "./managed-workspaces";
import { createModelCatalog } from "./model-catalog";
import { workerBrief } from "./worker-brief";
import { createSupervisorMail, type MailFailure } from "./supervisor-mail";
import { createWorkerLaunches, ISOLATED_NAMESPACE, SHARED_NAMESPACE } from "./worker-launch";
import { workerCapabilityProfile, workerRequestCapabilityProfile, type WorkerActionContextIds } from "./worker-capabilities";
import { createWorkerLifecycle } from "./worker-lifecycle";
import { projectWorkers, reconciledEntries, type WorkersProjection } from "./worker-projection";
import { createWorkerRecovery } from "./worker-recovery";
import { createWorkerRetirement } from "./worker-retirement";
import { slotFromDisplayName, type CleanupQueue, type WorkerRoster } from "./worker-roster";
import type { Seen, WorkerContext, WorkerTend } from "./worker-tend";

/**
 * The userland Worker delegation controller.
 *
 * Any of the person's contexts may call `delegate` directly with an explicit
 * context origin; the Workers context additionally projects it as an
 * agent-callable action that stamps origin from the authenticated caller.
 * There is no capacity refusal anywhere: visibility and lineage are the
 * safety mechanisms, and every count is derived from the durable roster.
 *
 * This module is the surface: the vocabulary and the verbs live in their
 * own files — what a delegation asks of Tend (worker-tend), what it admits
 * (delegation-admission), the roster as the region reads it
 * (worker-projection), a session's mailbox (worker-mailbox), what a
 * supervisor is told (supervisor-mail), a settled lane's name
 * (lane-naming), the routes a lane may launch with (model-catalog), the
 * start protocol (worker-launch), the verbs an agent recovers a Worker with
 * (worker-recovery) and a Worker's end (worker-retirement).
 */

export type { MailAuthor, Seen, WorkerCard, WorkerContext, WorkerSession, WorkerTend } from "./worker-tend";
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
export type { CloneInventoryRow } from "./worker-retirement";

/** One pass's refusals, as the sentence the loop throws. */
const report = (label: string, failures: readonly MailFailure[]): string[] =>
	failures.length === 0
		? []
		: [`${label}: ${failures.map((failure) => `${failure.slot}: ${failure.message}`).join("; ")}`];

export const createWorkerDelegation = ({
	roster,
	cleanup,
	workspacesFor,
	createSlot = randomUUID,
	now = () => new Date().toISOString(),
	brief = workerBrief,
	depthLimit,
	thinkingLevel,
	namerFor,
	policy,
	heldElsewhere,
	ownerContextId = "workers",
	workersContextId = "workers",
	actionContextIds,
}: {
	roster: WorkerRoster;
	cleanup: CleanupQueue;
	workspacesFor(tend: WorkerTend, namespace: string): ManagedWorkspaces;
	/** The checkouts other contexts' live sessions work in (worker-lifecycle.ts). */
	heldElsewhere?: () => Promise<ReadonlySet<string>>;
	ownerContextId?: string;
	workersContextId?: string;
	actionContextIds?: WorkerActionContextIds;
	createSlot?: () => string;
	now?: () => string;
	/** Names settled conversations from their own words (one lane per
	 *  reconcile, bounded by `NAMING`). Absent, lanes keep the name they were
	 *  spawned with. */
	namerFor?(tend: WorkerTend): ConversationNamer;
	/** The brief a delegated session starts with. Absent means the Worker
	 *  brief; a context reusing this machinery for its own collaborators —
	 *  subreviewers — speaks its own here. */
	brief?(input: { goal: string; supervisor?: string }): string;
	/** The maximum `WorkerSummary.depth` a Worker may reach, not a delegation
	 *  hop count. Omitted is unlimited; zero leaves Workers unable to delegate,
	 *  while one permits specialists but no grandchildren. */
	depthLimit?: number;
	/** Worn by every lane this delegation spawns — the prs review lanes ask
	 *  for xhigh. Absent leaves the agent profile's own level standing. */
	thinkingLevel?: string;
	policy: WorkerAdmissionPolicy;
}) => {
	const admission = admissionOf(policy);
	const lifecycle = createWorkerLifecycle<WorkerTend>({
		roster,
		cleanup,
		isolatedWorkspaces: (tend) => workspacesFor(tend, ISOLATED_NAMESPACE),
		catalog: policy.catalog,
		...(heldElsewhere === undefined ? {} : { heldElsewhere }),
	});
	const { mailLaunchFailures, scanRests, claimRests, mailCompletions } = createSupervisorMail({ roster, now });
	const { nameOneLane } = createLaneNaming({ roster, now, namerFor });
	const catalog = createModelCatalog(admission);
	const launches = createWorkerLaunches({
		roster,
		now,
		createSlot,
		admission,
		catalog,
		workspacesFor,
		brief,
		depthLimit,
		thinkingLevel,
		reconcile: (tend, ctx) => reconcile(tend, ctx),
	});
	const { resumeLaunches } = launches;
	/** The station's one declarative provider calls this for the authenticated
	 * session. A `worker:<slot>` identity repairs the spawn/crash gap without
	 * mutating the roster or creating another session. */
	const capabilitiesFor = async (session: Pick<WorkerContext["sessions"][number], "id" | "displayName">, ctx: { asked?: { id: string; from?: { kind: string; sessionId?: string } }[] } = {}) => {
		const entries = await roster.entries();
		const slot = slotFromDisplayName(session.displayName);
		const entry = entries.find((candidate) => candidate.sessionId === session.id) ??
			(slot === undefined ? undefined : entries.find((candidate) => candidate.slot === slot && candidate.sessionId === undefined));
		if (entry === undefined || entry.archived === true || (entry.departed === true && entry.sessionId !== session.id)) return [];
		return [
			...workerCapabilityProfile({ ...entry, sessionId: session.id }, ownerContextId, workersContextId, actionContextIds),
			...workerRequestCapabilityProfile(session.id, ctx.asked ?? []),
		].map(({ resources, operations }) => ({ resources, operations }));
	};

	/**
	 * Every activation: repair the roster against the sessions this context
	 * can actually see, resume accepted launches, send the mail each rest and
	 * failure owes, drain the cleanup queue, and answer the draw. Nothing here
	 * wakes anybody: a sent message is delivered to its recipient by the
	 * daemon that committed it, which revives a stopped supervisor and brings
	 * a standing one to a turn. The roster is decoded once at the top and once
	 * at the end; the passes between write through the roster's own serialized
	 * mutations.
	 */
	const reconcileOnce = async (
		tend: WorkerTend,
		ctx: WorkerContext,
	): Promise<WorkersProjection> => {
		await workspacesFor(tend, ISOLATED_NAMESPACE).pruneSpares?.(1);
		const held = lifecycle.heldCheckouts();
		await workspacesFor(tend, SHARED_NAMESPACE).pruneSpares?.(0);
		const sessions: Seen = new Map(ctx.sessions.map((session) => [session.id, session]));
		const repairedAtStart = await roster.mutate((current) => {
			const entries = reconciledEntries(current, ctx.sessions);
			return { entries, result: entries };
		});
		resumeLaunches(tend, ctx, repairedAtStart);
		const launchFailures = await mailLaunchFailures(tend, sessions, repairedAtStart);
		const scans = await scanRests(tend, sessions, repairedAtStart);
		const claimed = await claimRests(ctx, sessions, scans);
		const notificationFailures = await mailCompletions(tend, sessions, claimed);
		const entries = await roster.entries();
		const cleanupFailures = await lifecycle.reconcileCleanup(tend, ctx.sessions, entries);
		const namingFailure = await nameOneLane(tend, sessions, entries);
		const projection = projectWorkers(await roster.entries(), ctx.sessions, cleanupFailures, await held);
		const failures = [
			...(namingFailure === undefined ? [] : [namingFailure]),
			...report("Worker launch failure notifications failed", launchFailures),
			...report("Worker completion notifications failed", notificationFailures),
		];
		if (failures.length > 0) throw new Error(failures.join("; "));
		return projection;
	};

	let reconcileQueue: Promise<void> = Promise.resolve();
	const reconcile = (tend: WorkerTend, ctx: WorkerContext): Promise<WorkersProjection> => {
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

	/** The projection a verb works from: the one the caller already holds
	 *  from this tick, else a fresh reconcile. */
	const projectionFor = (
		tend: WorkerTend,
		ctx: WorkerContext,
		standing: WorkersProjection | undefined,
	): Promise<WorkersProjection> =>
		standing === undefined ? reconcile(tend, ctx) : Promise.resolve(standing);

	const recovery = createWorkerRecovery({ roster, now, projectionFor, launches });
	const retirement = createWorkerRetirement({ roster, now, lifecycle, workspacesFor, reconcile, projectionFor, recovery });

	return {
		delegate: launches.delegate,
		validateSelection: launches.validateSelection,
		adopt: launches.adopt,
		enqueue: launches.enqueue,
		onLanded: launches.onLanded,
		inspect: recovery.inspect,
		models: catalog.models,
		logs: recovery.logs,
		cancel: recovery.cancel,
		wait: recovery.wait,
		retry: recovery.retry,
		reconcile,
		capabilitiesFor,
		archive: retirement.archive,
		done: retirement.done,
		clearSettled: retirement.clearSettled,
		cleanUp: retirement.cleanUp,
		discardRetired: retirement.discardRetired,
		clones: retirement.clones,
		deleteClone: (tend: WorkerTend, ctx: WorkerContext, workerId: string) => lifecycle.deleteClone(tend, ctx.sessions, workerId),
		cleanupClones: (tend: WorkerTend, ctx: WorkerContext, workerIds?: readonly string[]) => lifecycle.cleanupClones(tend, ctx.sessions, workerIds),
		stopTree: retirement.stopTree,
		remove: lifecycle.remove,
		restore: lifecycle.restore,
	};
};

export type WorkerDelegation = ReturnType<typeof createWorkerDelegation>;
