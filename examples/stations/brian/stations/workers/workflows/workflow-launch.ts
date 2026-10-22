import { createHash } from "node:crypto";

import type { ActionProps, StationProps, Tend } from "tend";

import { agentSessionOf } from "../lib/caller";
import { opt } from "../lib/decode";
import { messageOf, quietly } from "../lib/errors";
import { entryOfRequest, entryOfSlot, isRetired, workflowOf, type RosterEntry, type WorkerLaunchWorkflow, type WorkerWorkspace } from "../lib/roster-entry";
import { carriageOf, requireRootEdge, requireSpawnArrow, type Carriage } from "./workflow-arrows";
import { ROOT } from "./workflow-graph";
import type { WorkflowDrawing } from "./workflow-board";
import { handoffMail, handoffStore, type GivenHandoff, type StoredHandoff } from "./workflow-handoff";
import { workflowLandingDecision, workflowSettleDecision } from "./workflow-policy";
import {
	ARCHIVED_BEFORE_LANDING,
	endedFor,
	isEndedBy,
	isTakenBackBy,
	isUnboundFor,
	LAUNCH_FAILED,
	nodeOf,
	selectionOf,
	spawnedFrom,
	spawnersOf,
	takenBack,
	withNode,
	withTaken,
	type SlotTaken,
	type Spawner,
	type TaskWorker,
	type WorkflowNode,
	type WorkflowRecord,
	type WorkflowRecords,
} from "./workflow-record";
import type { Roster, WorkflowStays } from "./workflow-stays";

export type LaunchWorkspace = { readonly mode: "default" } | { readonly mode: "isolated"; readonly repository: string; readonly branch: string };

export type Selection = Pick<WorkflowNode, "program" | "model" | "thinkingLevel">;

export type SpawnLaunch = {
	readonly requestId: string;
	readonly workspace: LaunchWorkspace;
	readonly owner: string;
	readonly goal: string;
	readonly selection: Selection;
	readonly workflow: WorkerLaunchWorkflow;
};

export type NodeSpawn = { readonly selection: Selection; readonly workflow: WorkerLaunchWorkflow };

type NodeDelegateInput = { readonly role: string; readonly node: string; readonly program?: string; readonly model?: string; readonly thinkingLevel?: string; readonly handoff?: GivenHandoff };

export type Launcher<Region, Card> = (tend: Tend<Region, Card>, ctx: StationProps, spawn: SpawnLaunch) => Promise<{ readonly slot: string }>;

export const DEFAULT_WORKSPACE: LaunchWorkspace = { mode: "default" };

export type Checkouts<Region, Card> = {
	branchOf(tend: Tend<Region, Card>, cwd: string): Promise<string | null>;
	isPushed(tend: Tend<Region, Card>, cwd: string, branch: string): Promise<boolean>;
};

export type BranchStanding = { readonly kind: "ready"; readonly workspace: LaunchWorkspace } | { readonly kind: "no-branch" } | { readonly kind: "unpushed"; readonly branch: string };

export const workspaceAfter = async <Region, Card>(tend: Tend<Region, Card>, checkouts: Checkouts<Region, Card>, workspace: WorkerWorkspace | undefined): Promise<BranchStanding> => {
	if (workspace?.mode !== "isolated" && workspace?.mode !== "inherited") return { kind: "ready", workspace: DEFAULT_WORKSPACE };
	const branch = await checkouts.branchOf(tend, workspace.cwd);
	if (branch === null) return { kind: "no-branch" };
	if (!(await checkouts.isPushed(tend, workspace.cwd, branch))) return { kind: "unpushed", branch };
	return { kind: "ready", workspace: { mode: "isolated", repository: workspace.repository, branch } };
};

export const agentOf = (ctx: ActionProps): string => agentSessionOf(ctx.caller, "Only an agent's session runs a workflow.");

type NodeDelegation = {
	readonly owner: string;
	readonly caller: string;
	readonly node: WorkflowNode;
	readonly from: string | null;
	readonly selection: Selection;
	readonly carriage: Carriage | null;
};

type NodeStart = { readonly owner: string; readonly node: string; readonly from: string | null; readonly carriage: Carriage | null; readonly producedBy: string };

type NodeLaunch = NodeStart & { readonly requestId: string; readonly workspace: LaunchWorkspace; readonly goal: string; readonly selection: Selection };

type SlotStanding =
	| { readonly kind: "pending" }
	| { readonly kind: "landed"; readonly session: string }
	| { readonly kind: "left" }
	| { readonly kind: "ended"; readonly outcome: string; readonly taken: SlotTaken }
	| { readonly kind: "retried"; readonly by: string };

const isLiveRetry = (entry: RosterEntry): boolean =>
	entry.retryOf !== undefined && !isRetired(entry) && entry.launchFailure === undefined && workflowOf(entry) !== undefined;

const endedOf = (entry: RosterEntry): string | null => {
	if (isRetired(entry)) return ARCHIVED_BEFORE_LANDING;
	return entry.launchFailure === undefined ? null : LAUNCH_FAILED;
};

const slotStandingOf = (slot: string, entries: readonly RosterEntry[]): SlotStanding => {
	const retry = entries.find((entry) => entry.retryOf === slot && isLiveRetry(entry));
	if (retry !== undefined) return { kind: "retried", by: retry.slot };
	const entry = entryOfSlot(entries, slot);
	if (entry === undefined || workflowOf(entry) === undefined) return { kind: "pending" };
	if (entry.sessionId !== undefined) return isRetired(entry) ? { kind: "left" } : { kind: "landed", session: entry.sessionId };
	const outcome = endedOf(entry);
	return outcome === null ? { kind: "pending" } : { kind: "ended", outcome, taken: { slot, requestId: entry.requestId ?? null } };
};

const spawnRequestId = (owner: string, from: string, to: string, caller: string, enteredAt: string): string =>
	`spawn:${createHash("sha256").update([owner, from, to, caller, enteredAt].join("\n")).digest("hex")}`;

export const workflowLaunch = <Region, Card>({
	records,
	roster,
	now,
	newId,
	launch,
	checkouts,
	stays,
	drawing,
}: {
	readonly records: WorkflowRecords;
	readonly roster: Roster;
	readonly now: () => string;
	readonly newId: () => string;
	readonly launch: Launcher<Region, Card>;
	readonly checkouts: Checkouts<Region, Card>;
	readonly stays: WorkflowStays<Region, Card>;
	readonly drawing: WorkflowDrawing;
}) => {
	type Handle = Tend<Region, Card>;
	const { draw } = drawing;
	const storeOf = (owner: string) => handoffStore(records.handoffs(owner));

	const store = (owner: string, carriage: Carriage, producedBy: string): StoredHandoff =>
		storeOf(owner).write({ id: `hd-${newId()}`, edge: { from: carriage.from.id, to: carriage.to.id }, artefact: carriage.artefact, ...opt("path", carriage.path), producedBy, at: now(), given: carriage.given });

	const deliver = async (tend: Handle, owner: string, stored: StoredHandoff, session: string): Promise<void> => {
		const held = storeOf(owner);
		const workspace = (await stays.liveEntry(session))?.workspace;
		const copied = stored.path !== undefined && workspace?.mode === "isolated" ? held.copyInto(stored.id, workspace.cwd, stored.path) : [];
		await tend.sessions.send({ id: session, body: handoffMail(stored, copied.length > 0 ? copied.join(", ") : `${held.directory(stored.id)}/files`), delivery: "steer", when: "now", tags: ["handoff"], requestId: `handoff-${stored.id}-${session}` });
		held.deliver(stored.id, { session, at: now() });
	};

	const handOver = async (tend: Handle, owner: string, carriage: Carriage | null, session: string): Promise<void> => {
		if (carriage !== null) await deliver(tend, owner, store(owner, carriage, session), session);
	};

	const priorWorker = async (requestId: string): Promise<TaskWorker | null> => {
		const prior = entryOfRequest(await roster.entries(), requestId);
		return prior === undefined ? null : { slot: prior.slot, session: prior.sessionId ?? null };
	};

	const startInNode = async <Launched>(start: NodeStart, launching: (workflow: WorkerLaunchWorkflow, stored: StoredHandoff | null) => Promise<Launched>): Promise<Launched> => {
		const stored = start.carriage === null ? null : store(start.owner, start.carriage, start.producedBy);
		const workflow: WorkerLaunchWorkflow = { owner: start.owner, node: start.node, ...opt("from", start.from ?? undefined), ...opt("handoff", stored?.id) };
		try {
			return await launching(workflow, stored);
		} catch (error) {
			if (stored !== null) storeOf(start.owner).remove(stored.id);
			throw error;
		}
	};

	const launchInto = async (tend: Handle, ctx: StationProps, start: NodeLaunch): Promise<string> => {
		const launched = await startInNode(start, (workflow) => launch(tend, ctx, { requestId: start.requestId, workspace: start.workspace, owner: start.owner, goal: start.goal, selection: start.selection, workflow }));
		return launched.slot;
	};

	const delegating = async (tend: Handle, ctx: ActionProps, input: NodeDelegateInput): Promise<NodeDelegation> => {
		if (input.role !== "background") throw new Error("A sub-Worker delegated into a node is background.");
		const caller = agentOf(ctx);
		const standing = await stays.standingAnywhere(caller);
		const record = await drawing.adoptErasedEdges(tend, standing?.record ?? (await records.held(caller)));
		const node = nodeOf(record, input.node);
		if (node === null) throw new Error(`This workflow has no node "${input.node}".`);
		if (standing === null) requireRootEdge(record, node);
		else requireSpawnArrow(record, standing.node, node);
		const carriage = carriageOf(record, standing?.node ?? null, node, input.handoff);
		const program = input.program ?? node.program;
		const defaults: Pick<WorkflowNode, "model" | "thinkingLevel"> = program === node.program ? node : {};
		return {
			owner: record.owner,
			caller,
			node,
			from: standing?.node.id ?? null,
			selection: { ...opt("program", program), ...opt("model", input.model ?? defaults.model), ...opt("thinkingLevel", input.thinkingLevel ?? defaults.thinkingLevel) },
			carriage,
		};
	};

	const delegate = async <Launched>(tend: Handle, ctx: ActionProps, input: NodeDelegateInput, launching: (spawn: NodeSpawn) => Promise<Launched>): Promise<Launched> => {
		const delegation = await delegating(tend, ctx, input);
		return startInNode({ owner: delegation.owner, node: delegation.node.id, from: delegation.from, carriage: delegation.carriage, producedBy: delegation.caller }, (workflow) => launching({ selection: delegation.selection, workflow }));
	};

	const spawnWorkspace = async (tend: Handle, session: string): Promise<LaunchWorkspace> => {
		const standing = await workspaceAfter(tend, checkouts, (await stays.liveEntry(session))?.workspace);
		if (standing.kind === "no-branch") throw new Error("Your checkout is on no branch: commit to a branch and push your branch first. Nothing started.");
		if (standing.kind === "unpushed") throw new Error(`Your branch "${standing.branch}" is not pushed: push your branch first. Nothing started.`);
		return standing.workspace;
	};

	const spawnGoal = (owner: string, record: WorkflowRecord, to: WorkflowNode, stored: StoredHandoff | null): string => {
		const brief = stays.brief(record, to, null);
		return stored === null ? brief : [brief, handoffMail(stored, `${storeOf(owner).directory(stored.id)}/files`)].join("\n\n");
	};

	const spawnInto = async (tend: Handle, ctx: StationProps, spawn: { readonly requestId: string; readonly record: WorkflowRecord; readonly from: WorkflowNode; readonly to: WorkflowNode; readonly session: string; readonly carriage: Carriage | null }): Promise<string> => {
		const { requestId, record, from, to, session, carriage } = spawn;
		const workspace = await spawnWorkspace(tend, session);
		const start = { owner: record.owner, node: to.id, from: from.id, carriage, producedBy: session };
		const launched = await startInNode(start, (workflow, stored) => launch(tend, ctx, { requestId, workspace, owner: record.owner, goal: spawnGoal(record.owner, record, to, stored), selection: selectionOf(to), workflow }));
		return launched.slot;
	};

	const spawnAlong = async (tend: Handle, ctx: ActionProps, record: WorkflowRecord, from: WorkflowNode, to: WorkflowNode, session: string, outcome: string | undefined, carriage: Carriage | null) => {
		const stay = from.stays.find((candidate) => candidate.session === session && candidate.leftAt === undefined)!;
		if (stay.spawnFailed !== undefined) throw new Error(`You already started ${stay.spawned} from "${from.title}", and it came to "${stay.spawnFailed}"; your orchestrator decides what follows. End your turn.`);
		const requestId = spawnRequestId(record.owner, from.id, to.id, session, stay.enteredAt);
		const prior = await priorWorker(requestId);
		if (prior === null && stay.spawned !== undefined) throw new Error(`You already started ${stay.spawned} from "${from.title}"; end your turn.`);
		const slot = prior?.slot ?? (await spawnInto(tend, ctx, { requestId, record, from, to, session, carriage }));
		const marked = await records.update(record.owner, (held) => withNode(held, from.id, (node) => spawnedFrom(node, session, slot, outcome)));
		await draw(tend, marked);
		return { spawned: slot, node: to.id, next: `${slot} starts in "${to.title}" with what the arrow carries. Your part here is done: end your turn.` };
	};

	const endSlotIn = async (tend: Handle, owner: string, taken: SlotTaken, outcome: string): Promise<void> => {
		const ended = await records.transact(owner, (held): { record: WorkflowRecord; result: { record: WorkflowRecord; spawners: Spawner[] } } => {
			const record = endedFor(held, taken, outcome);
			return { record, result: { record, spawners: spawnersOf(held, taken.slot) } };
		});
		for (const { node, session } of ended.spawners) {
			await tend.sessions.send({ id: owner, body: `${taken.slot}, which ${session} started from "${node.title}" along a spawn arrow, came to "${outcome}". ${session} still stands in "${node.title}".`, delivery: "steer", when: "now", tags: ["spawn-failed"], requestId: `spawn-ended-${taken.slot}-${node.id}` });
		}
		await draw(tend, ended.record);
	};

	const takeBack = async (tend: Handle, failed: string, retry: string, snapshot: readonly WorkflowRecord[]): Promise<boolean> => {
		const touched = snapshot.filter((record) => isTakenBackBy(record, failed));
		for (const record of touched) await draw(tend, await records.update(record.owner, (held) => takenBack(held, failed, retry)));
		return touched.length > 0;
	};

	const reconcileSlot = async (tend: Handle, slot: string, entries: readonly RosterEntry[], snapshot: readonly WorkflowRecord[]): Promise<boolean> => {
		const standing = slotStandingOf(slot, entries);
		if (standing.kind === "retried") return takeBack(tend, slot, standing.by, snapshot);
		if (standing.kind !== "ended") return false;
		const touched = snapshot.filter((record) => isEndedBy(record, standing.taken));
		for (const record of touched) await quietly(endSlotIn(tend, record.owner, standing.taken, standing.outcome));
		return touched.length > 0;
	};

	const discard = (workflow: WorkerLaunchWorkflow): void => {
		if (workflow.handoff !== undefined) storeOf(workflow.owner).remove(workflow.handoff);
	};

	const slotRetired = async (tend: Handle, slot: string): Promise<void> => {
		const entries = await roster.entries();
		const entry = entryOfSlot(entries, slot);
		if (entry === undefined) return;
		const workflow = workflowOf(entry);
		const carriesTheHandoff = (other: RosterEntry): boolean => other.slot !== slot && !isRetired(other) && workflowOf(other)?.handoff === workflow?.handoff;
		const isShared = workflow?.handoff !== undefined && entries.some(carriesTheHandoff);
		if (workflow !== undefined && !isShared) discard(workflow);
		await reconcileSlot(tend, slot, entries, await records.all());
	};

	const isAwaitingLanding = (entry: RosterEntry, snapshot: readonly WorkflowRecord[]): boolean => {
		const workflow = workflowOf(entry);
		const record = workflow === undefined ? undefined : snapshot.find((each) => each.owner === workflow.owner);
		const node = workflow === undefined || record === undefined ? null : nodeOf(record, workflow.node);
		if (record === undefined || node === null) return false;
		return record.tasks.some(isUnboundFor(entry.slot)) || !node.stays.some((stay) => stay.session === entry.sessionId);
	};

	const landing = new Set<string>();

	const landIn = async (tend: Handle, workflow: WorkerLaunchWorkflow, launched: { readonly slot: string; readonly sessionId: string }): Promise<void> => {
		const record = await records.read(workflow.owner);
		const { evaluation, node } = workflowLandingDecision(workflow, record, launched.sessionId);
		if (record === null) throw new Error(`the workflow of ${workflow.owner} is gone`);
		if (node === null) throw new Error(`the workflow has no node "${workflow.node}" any more`);
		if (record.tasks.some(isUnboundFor(launched.slot))) await records.update(record.owner, (held) => ({ ...held, tasks: held.tasks.map((task) => (isUnboundFor(launched.slot)(task) ? { ...task, status: { state: "started", worker: { slot: launched.slot, session: launched.sessionId } } } : task)) }));
		if (evaluation.kind === "held") return;
		const from = workflow.from;
		await stays.enterIn(tend, record, node, launched.sessionId, (held) => withTaken(held, from ?? ROOT, node.id, launched.sessionId, now()));
		if (workflow.handoff === undefined) return;
		const stored = storeOf(record.owner).read(workflow.handoff);
		if (stored === null) throw new Error(`handoff ${workflow.handoff} is gone from the store`);
		await deliver(tend, record.owner, stored, launched.sessionId);
	};

	const landingFailed = async (tend: Handle, workflow: WorkerLaunchWorkflow, taken: SlotTaken, reason: string): Promise<void> => {
		const outcome = `failed to start: ${reason}`;
		const record = await records.read(workflow.owner);
		const spawners = record === null ? [] : spawnersOf(record, taken.slot);
		if (record !== null) await draw(tend, await records.update(record.owner, (held) => endedFor(held, taken, outcome)));
		const body = `${taken.slot}, started into "${workflow.node}"${workflow.from === undefined ? "" : ` from "${workflow.from}"`}, ${outcome}`;
		const told = [workflow.owner, ...spawners.map((spawner) => spawner.session).filter((session) => session !== workflow.owner)];
		for (const id of told) await tend.sessions.send({ id, body, delivery: "steer", when: "now", tags: ["spawn-failed"], requestId: `spawn-failed-${taken.slot}-${id}` });
	};

	const landed = async (tend: Handle, launched: { readonly slot: string; readonly sessionId: string }): Promise<void> => {
		if (landing.has(launched.slot)) return;
		landing.add(launched.slot);
		try {
			const entries = await roster.entries();
			const entry = entryOfSlot(entries, launched.slot);
			if (entry === undefined || isRetired(entry)) return;
			const workflow = workflowOf(entry);
			if (workflow === undefined) return;
			if (isLiveRetry(entry)) await takeBack(tend, entry.retryOf!, entry.slot, await records.all());
			try {
				await landIn(tend, workflow, launched);
			} catch (error) {
				await landingFailed(tend, workflow, { slot: launched.slot, requestId: entry.requestId ?? null }, messageOf(error));
			}
		} finally {
			landing.delete(launched.slot);
		}
	};

	const settleSlots = async (tend: Handle, snapshot: readonly WorkflowRecord[]): Promise<boolean> => {
		const entries = await roster.entries();
		const slots = new Set(entries.flatMap((entry) => [...(workflowOf(entry) === undefined ? [] : [entry.slot]), ...(isLiveRetry(entry) ? [entry.retryOf!] : [])]));
		const reconciled: boolean[] = [];
		for (const slot of slots) reconciled.push((await quietly(reconcileSlot(tend, slot, entries, snapshot))) !== false);
		const isReconciled = reconciled.some((each) => each);
		const current = isReconciled ? await records.all() : snapshot;
		const landings = entries.filter((entry) => workflowSettleDecision(entry).kind === "open" && isAwaitingLanding(entry, current));
		for (const entry of landings) await quietly(landed(tend, { slot: entry.slot, sessionId: entry.sessionId! }));
		return isReconciled || landings.length > 0;
	};

	return { handOver, priorWorker, launchInto, delegate, spawnAlong, landed, slotRetired, settleSlots };
};

export type WorkflowLaunch<Region, Card> = ReturnType<typeof workflowLaunch<Region, Card>>;
