import type { StationProps, Tend } from "tend";

import { messageOf, quietly } from "../lib/errors";
import { entryOfSession, entryOfSlot, isRetired, type RosterEntry } from "../lib/roster-entry";
import { requireCardsAndArrows, type PlanTasksInput } from "./workflow-arrows";
import { readWorkflowBoard, type WorkflowDrawing } from "./workflow-board";
import { DEFAULT_WORKSPACE, type LaunchWorkspace, type WorkflowLaunch } from "./workflow-launch";
import {
	hasStarted,
	heldOn,
	nodeOf,
	phaseOf,
	selectionOf,
	standingIn,
	taskRequestId,
	upstreamsOf,
	withTask,
	workerOf,
	workflowName,
	type EdgeKind,
	type Task,
	type TaskState,
	type TaskWorker,
	type Upstream,
	type WorkflowRecord,
	type WorkflowRecords,
} from "./workflow-record";
import { briefOf, type Roster, type WorkflowStays } from "./workflow-stays";

const UPSTREAM_GONE = "upstream Worker is gone";

type Readiness = "resting" | "busy" | "gone";

const GONE_STATUSES = new Set(["exited", "failed"]);

const readinessOf = (sessions: StationProps["sessions"], entries: readonly RosterEntry[], session: string): Readiness => {
	const entry = entryOfSession(entries, session);
	const live = sessions.find((candidate) => candidate.id === session);
	if (entry === undefined || isRetired(entry) || live === undefined || !live.alive) return "gone";
	const status = live.conversation?.status ?? "exited";
	if (GONE_STATUSES.has(status)) return "gone";
	return status === "idle" ? "resting" : "busy";
};

type Releasing = Extract<TaskState, { readonly state: "releasing" }>;

type Stacking = { readonly kind: "ready"; readonly workspace: LaunchWorkspace } | { readonly kind: "hold"; readonly reason: string };

const waysOut = (id: string): string => `startTask { id: "${id}" } starts it now with a fresh Worker; cancelTask { id: "${id}" } drops it.`;

const kindOfRelease = (upstreams: readonly Upstream[]): EdgeKind => (upstreams.some((upstream) => upstream.arrow.kind === "move") ? "move" : "spawn");

const withStatus = (id: string, status: TaskState) => (record: WorkflowRecord): WorkflowRecord => withTask(record, id, (task) => ({ ...task, status }));

const isReleasing = (status: TaskState): boolean => status.state === "releasing";

const isWaiting = (status: TaskState): boolean => phaseOf(status).isWaiting;

const transitionOf = (id: string, isFrom: (status: TaskState) => boolean, change: (record: WorkflowRecord) => WorkflowRecord) => (held: WorkflowRecord): WorkflowRecord | null => {
	const task = held.tasks.find((candidate) => candidate.id === id);
	return task === undefined || !isFrom(task.status) ? null : change(held);
};

const goalOf = (record: WorkflowRecord, task: Task): string => {
	const before = upstreamsOf(record, task).flatMap(({ task: upstream }) => (upstream.status.state === "done" ? [`- ${upstream.id}: ${upstream.status.outcome}`] : []));
	const goal = `Task "${task.id}" of ${workflowName(record)}: ${task.goal}`;
	return before.length === 0 ? goal : [goal, "What the tasks before it came to:", ...before].join("\n\n");
};

export type Checkouts<Region, Card> = {
	branchOf(tend: Tend<Region, Card>, cwd: string): Promise<string | null>;
	isPushed(tend: Tend<Region, Card>, cwd: string, branch: string): Promise<boolean>;
};

export const workflowTasks = <Region, Card>({
	records,
	roster,
	now,
	checkouts,
	launching,
	stays,
	drawing,
}: {
	readonly records: WorkflowRecords;
	readonly roster: Roster;
	readonly now: () => string;
	readonly checkouts: Checkouts<Region, Card>;
	readonly launching: WorkflowLaunch<Region, Card>;
	readonly stays: WorkflowStays<Region, Card>;
	readonly drawing: WorkflowDrawing;
}) => {
	type Handle = Tend<Region, Card>;
	const { draw } = drawing;

	const transition = (owner: string, id: string, isFrom: (status: TaskState) => boolean, change: (record: WorkflowRecord) => WorkflowRecord): Promise<boolean> =>
		records.transact(owner, (held) => {
			const changed = transitionOf(id, isFrom, change)(held);
			return changed === null ? { record: held, result: false } : { record: changed, result: true };
		});

	const hold = async (tend: Handle, owner: string, id: string, reason: string): Promise<boolean> => {
		const held = await transition(owner, id, (status) => phaseOf(status).isPending, withStatus(id, { state: "held", reason }));
		if (held) await tend.sessions.send({ id: owner, body: `Task "${id}" holds: ${reason}. ${waysOut(id)}`, delivery: "queue", tags: ["held"] });
		return held;
	};

	const stackOn = async (tend: Handle, record: WorkflowRecord, task: Task): Promise<Stacking> => {
		const first = upstreamsOf(record, task)[0];
		const worker = first === undefined ? null : workerOf(first.task.status);
		if (worker === null) return { kind: "ready", workspace: DEFAULT_WORKSPACE };
		const workspace = entryOfSlot(await roster.entries(), worker.slot)?.workspace;
		if (workspace?.mode !== "isolated" && workspace?.mode !== "inherited") return { kind: "ready", workspace: DEFAULT_WORKSPACE };
		const branch = await checkouts.branchOf(tend, workspace.cwd);
		if (branch === null) return { kind: "hold", reason: "upstream checkout is on no branch" };
		if (!(await checkouts.isPushed(tend, workspace.cwd, branch))) return { kind: "hold", reason: "upstream branch not pushed" };
		return { kind: "ready", workspace: { mode: "isolated", repository: workspace.repository, branch } };
	};

	const launchTask = async (tend: Handle, ctx: StationProps, record: WorkflowRecord, task: Task, workspace: LaunchWorkspace): Promise<TaskWorker> => {
		const requestId = taskRequestId(record.owner, task.id);
		const prior = await launching.priorWorker(requestId);
		if (prior !== null) return prior;
		const slot = await launching.launchInto(tend, ctx, { requestId, workspace, owner: record.owner, goal: goalOf(record, task), selection: selectionOf(nodeOf(record, task.node)!), node: task.node, from: null, carriage: null, producedBy: record.owner });
		return { slot, session: null };
	};

	const spawnTask = async (tend: Handle, ctx: StationProps, record: WorkflowRecord, task: Task, stacking: boolean): Promise<boolean> => {
		try {
			const stacked = stacking ? await stackOn(tend, record, task) : { kind: "ready" as const, workspace: DEFAULT_WORKSPACE };
			if (stacked.kind === "hold") return await hold(tend, record.owner, task.id, stacked.reason);
			const worker = await launchTask(tend, ctx, record, task, stacked.workspace);
			return await transition(record.owner, task.id, isReleasing, withStatus(task.id, { state: "started", worker }));
		} catch (error) {
			const accepted = await launching.priorWorker(taskRequestId(record.owner, task.id));
			if (accepted === null) return hold(tend, record.owner, task.id, messageOf(error));
			return transition(record.owner, task.id, isReleasing, withStatus(task.id, { state: "started", worker: accepted }));
		}
	};

	const moveTask = async (tend: Handle, record: WorkflowRecord, task: Task): Promise<boolean> => {
		const mover = upstreamsOf(record, task).find((upstream) => upstream.arrow.kind === "move")!;
		const worker = workerOf(mover.task.status);
		const node = nodeOf(record, task.node);
		if (worker === null || worker.session === null || node === null) return hold(tend, record.owner, task.id, UPSTREAM_GONE);
		if (standingIn(record, worker.session) !== null) return false;
		const moved = await stays.moveIn(tend, record.owner, node, worker.session, transitionOf(task.id, isReleasing, withStatus(task.id, { state: "started", worker })), briefOf(record, node, task));
		return moved !== null;
	};

	const complete = (tend: Handle, ctx: StationProps, record: WorkflowRecord, task: Task, kind: Releasing): Promise<boolean> => {
		if (kind.kind === "move") return moveTask(tend, record, task);
		return spawnTask(tend, ctx, record, task, kind.kind === "spawn");
	};

	const moverReadiness = async (ctx: StationProps, upstreams: readonly Upstream[]): Promise<Readiness> => {
		const session = upstreams.flatMap((upstream) => (upstream.arrow.kind === "move" ? [workerOf(upstream.task.status)?.session ?? null] : []))[0];
		if (session === undefined) return "resting";
		if (session === null) return "gone";
		return readinessOf(ctx.sessions, await roster.entries(), session);
	};

	const advance = async (tend: Handle, ctx: StationProps, record: WorkflowRecord, task: Task): Promise<boolean> => {
		const upstreams = upstreamsOf(record, task);
		const status = task.status;
		if (status.state !== "queued" && status.state !== "releasing") return false;
		if (status.state === "queued") {
			const failed = upstreams.find((upstream) => phaseOf(upstream.task.status).hasFailed);
			if (failed !== undefined) return hold(tend, record.owner, task.id, heldOn(failed.task));
			if (!upstreams.every((upstream) => upstream.task.status.state === "done")) return false;
		}
		const kind = status.state === "releasing" ? status.kind : kindOfRelease(upstreams);
		if (kind === "move") {
			const readiness = await moverReadiness(ctx, upstreams);
			if (readiness === "gone") return hold(tend, record.owner, task.id, UPSTREAM_GONE);
			if (readiness === "busy") return false;
		}
		if (status.state === "releasing") return complete(tend, ctx, record, task, status);
		const releasing: Releasing = { state: "releasing", at: now(), kind };
		if (!(await transition(record.owner, task.id, (current) => current.state === "queued", withStatus(task.id, releasing)))) return false;
		await complete(tend, ctx, record, { ...task, status: releasing }, releasing);
		return true;
	};

	const release = async (tend: Handle, ctx: StationProps, record: WorkflowRecord): Promise<void> => {
		let current = record;
		let isChanged = false;
		for (const task of record.tasks.filter((each) => phaseOf(each.status).isPending)) {
			const advanced = await quietly(advance(tend, ctx, current, task));
			if (advanced !== false) {
				current = (await records.read(record.owner)) ?? current;
				isChanged = true;
			}
		}
		if (isChanged) await draw(tend, current);
	};

	const plan = async (tend: Handle, ctx: StationProps, owner: string, input: PlanTasksInput): Promise<WorkflowRecord> => {
		const record = await records.held(owner);
		const board = await readWorkflowBoard(tend, record);
		const arrows = requireCardsAndArrows(record, board, input);
		const queued = input.tasks.map((task): Task => ({ id: task.id, shape: task.shape, goal: task.goal.trim(), node: task.node, status: { state: "queued" } }));
		const planned = await records.update(owner, (held) => {
			const started = held.tasks.filter(hasStarted);
			const clash = queued.find((task) => started.some((each) => each.id === task.id));
			if (clash !== undefined) throw new Error(`Task "${clash.id}" has started; give the new one another id.`);
			const kept = new Set(started.map((task) => task.id));
			return { ...held, tasks: [...started, ...queued], taskArrows: [...held.taskArrows.filter((arrow) => kept.has(arrow.to)), ...arrows] };
		});
		for (const task of queued) if (upstreamsOf(planned, task).length === 0) await advance(tend, ctx, await records.held(owner), task);
		return draw(tend, await records.held(owner));
	};

	const start = async (tend: Handle, ctx: StationProps, owner: string, id: string): Promise<TaskState["state"]> => {
		const status: TaskState = { state: "releasing", at: now(), kind: "start" };
		const released = await transition(owner, id, isWaiting, withStatus(id, status));
		if (!released) throw new Error(`Task "${id}" is not queued or held; only one that waits can be started.`);
		const record = await records.held(owner);
		const task = record.tasks.find((candidate) => candidate.id === id)!;
		await spawnTask(tend, ctx, record, task, false);
		const after = await draw(tend, await records.held(owner));
		return after.tasks.find((candidate) => candidate.id === id)!.status.state;
	};

	const cancel = async (tend: Handle, owner: string, id: string): Promise<void> => {
		const cancelled = await transition(owner, id, isWaiting, withStatus(id, { state: "cancelled" }));
		if (!cancelled) throw new Error(`Task "${id}" is not queued or held; only one that waits can be cancelled.`);
		await draw(tend, await records.held(owner));
	};

	return { plan, start, cancel, release };
};
