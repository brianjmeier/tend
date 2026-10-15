import { createHash } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import { isRecord, omit, opt } from "../lib/decode";
import { loadDurableFile, saveDurableFile, type DurableFileLoad } from "../lib/durable-file";
import { quietly } from "../lib/errors";
import { sessionDirectoryName, stateRoot } from "../lib/private-state";
import { ROOT, unreachable } from "./workflow-graph";

export type ArtefactKind = "text" | "file" | "files";
export type Artefact = { readonly name: string; readonly kind: ArtefactKind; readonly description: string };

type EdgeHandoff = { readonly name: string; readonly path?: string };

export type Stay = {
	readonly session: string;
	readonly enteredAt: string;
	readonly leftAt?: string;
	readonly outcome?: string;
	readonly spawned?: string;
	readonly spawnFailed?: string;
};

export type WorkflowNode = {
	readonly id: string;
	readonly title: string;
	readonly prompt: string;
	readonly program?: string;
	readonly model?: string;
	readonly thinkingLevel?: string;
	readonly produces?: readonly Artefact[];
	readonly stays: readonly Stay[];
};

export type EdgeKind = "move" | "spawn";

export const EDGE_KINDS: readonly EdgeKind[] = ["move", "spawn"];

export type WorkflowEdge = {
	readonly from: string;
	readonly to: string;
	readonly kind: EdgeKind;
	readonly handoff?: EdgeHandoff;
	readonly taken: readonly { readonly session: string; readonly at: string }[];
};

type ReleaseKind = EdgeKind | "start";

export type TaskWorker = { readonly slot: string; readonly session: string | null };

export type TaskState =
	| { readonly state: "queued" }
	| { readonly state: "releasing"; readonly at: string; readonly kind: ReleaseKind }
	| { readonly state: "started"; readonly worker: TaskWorker }
	| { readonly state: "done"; readonly worker: TaskWorker; readonly outcome: string }
	| { readonly state: "failed"; readonly worker: TaskWorker; readonly outcome: string }
	| { readonly state: "held"; readonly reason: string }
	| { readonly state: "cancelled" };

export type Task = {
	readonly id: string;
	readonly goal: string;
	readonly node: string;
	readonly status: TaskState;
};

export type TaskArrow = { readonly from: string; readonly to: string; readonly kind: EdgeKind };

export type Placement = { readonly kind: "unplaced" } | { readonly kind: "at"; readonly x: number; readonly y: number };

export type Fingerprints = { readonly wanted: string; readonly board: string };

export type Drawing = {
	readonly place: Placement;
	readonly drawn: Readonly<Record<string, Fingerprints>>;
	readonly replaced: readonly string[];
};

export type WorkflowRecord = {
	readonly owner: string;
	readonly board: string;
	readonly name?: string;
	readonly nodes: readonly WorkflowNode[];
	readonly edges: readonly WorkflowEdge[];
	readonly tasks: readonly Task[];
	readonly taskArrows: readonly TaskArrow[];
	readonly drawing: Drawing;
	readonly notes: readonly string[];
};

export const UNDRAWN: Drawing = { place: { kind: "unplaced" }, drawn: {}, replaced: [] };

type File = { version: 5; workflow: WorkflowRecord };
const VERSION = 5;
const OLDEST_KEPT = 2;

export const NODE_ID = /^[a-z][a-z0-9-]{0,23}$/;

export const sessionHash = (owner: string): string => createHash("sha256").update(owner).digest("hex").slice(0, 8);

export const nodeStationId = (owner: string, node: string): string => `wf-${sessionHash(owner)}-${node}`;

export const workflowName = (record: Pick<WorkflowRecord, "name">): string => record.name ?? "workflow";

const isOpen = (stay: Stay): boolean => stay.leftAt === undefined;

const isWorking = (stay: Stay): boolean => isOpen(stay) && stay.spawned === undefined;

export const occupantsOf = (node: WorkflowNode): string[] => node.stays.filter(isOpen).map((stay) => stay.session);

export const nodeOf = (record: WorkflowRecord, id: string): WorkflowNode | null => record.nodes.find((node) => node.id === id) ?? null;

export const edgeOf = (record: WorkflowRecord, from: string, to: string): WorkflowEdge | undefined => record.edges.find((edge) => edge.from === from && edge.to === to);

export const hasRootEdge = (record: Pick<WorkflowRecord, "edges">, node: string): boolean => record.edges.some((edge) => edge.from === ROOT && edge.to === node);

export const standingIn = (record: WorkflowRecord, session: string): WorkflowNode | null =>
	record.nodes.find((node) => node.stays.some((stay) => stay.session === session && isOpen(stay))) ?? null;

const isFailedOutcome = (outcome: string): boolean => /^fail/i.test(outcome);

export const selectionOf = (node: Pick<WorkflowNode, "program" | "model" | "thinkingLevel">): Pick<WorkflowNode, "program" | "model" | "thinkingLevel"> => ({
	...opt("program", node.program),
	...opt("model", node.model),
	...opt("thinkingLevel", node.thinkingLevel),
});

export type NodeState = "pending" | "working" | "done" | "failed";

export const nodeState = (node: Pick<WorkflowNode, "stays">): NodeState => {
	if (node.stays.some(isWorking)) return "working";
	const last = node.stays.at(-1);
	if (last === undefined) return "pending";
	if (last.spawned !== undefined) return last.spawnFailed === undefined ? "done" : "failed";
	return last.outcome !== undefined && isFailedOutcome(last.outcome) ? "failed" : "done";
};

export const withNode = (record: WorkflowRecord, id: string, change: (node: WorkflowNode) => WorkflowNode): WorkflowRecord => ({
	...record,
	nodes: record.nodes.map((node) => (node.id === id ? change(node) : node)),
});

export const entered = (node: WorkflowNode, session: string, at: string): WorkflowNode => ({ ...node, stays: [...node.stays, { session, enteredAt: at }] });

export const left = (node: WorkflowNode, session: string, at: string, outcome: string | undefined): WorkflowNode => ({
	...node,
	stays: node.stays.map((stay) => (stay.session === session && isOpen(stay) ? { ...stay, leftAt: at, ...opt("outcome", outcome) } : stay)),
});

export const spawnedFrom = (node: WorkflowNode, session: string, slot: string, outcome: string | undefined): WorkflowNode => ({
	...node,
	stays: node.stays.map((stay) => (stay.session === session && isOpen(stay) ? { ...stay, spawned: slot, ...opt("outcome", outcome) } : stay)),
});

const isChildOf = (slot: string) => (stay: Stay): boolean => isOpen(stay) && stay.spawned === slot && stay.spawnFailed === undefined;

const childFailed = (node: WorkflowNode, slot: string, outcome: string): WorkflowNode => ({
	...node,
	stays: node.stays.map((stay) => (isChildOf(slot)(stay) ? { ...stay, spawnFailed: outcome } : stay)),
});

const isFailedChildOf = (slot: string, outcome: string) => (stay: Stay): boolean => isOpen(stay) && stay.spawned === slot && stay.spawnFailed === outcome;

const childRetried = (node: WorkflowNode, failed: string, retry: string, outcome: string): WorkflowNode => ({
	...node,
	stays: node.stays.map((stay) => (isFailedChildOf(failed, outcome)(stay) ? { ...omit(stay, "spawnFailed"), spawned: retry } : stay)),
});

type TaskPhase = { readonly isPending: boolean; readonly isUnfinished: boolean; readonly hasStarted: boolean; readonly isWaiting: boolean; readonly hasFailed: boolean };

const TASK_PHASES: Readonly<Record<TaskState["state"], TaskPhase>> = {
	queued: { isPending: true, isUnfinished: true, hasStarted: false, isWaiting: true, hasFailed: false },
	releasing: { isPending: true, isUnfinished: true, hasStarted: true, isWaiting: false, hasFailed: false },
	started: { isPending: false, isUnfinished: true, hasStarted: true, isWaiting: false, hasFailed: false },
	done: { isPending: false, isUnfinished: false, hasStarted: true, isWaiting: false, hasFailed: false },
	failed: { isPending: false, isUnfinished: false, hasStarted: true, isWaiting: false, hasFailed: true },
	held: { isPending: false, isUnfinished: true, hasStarted: false, isWaiting: true, hasFailed: false },
	cancelled: { isPending: false, isUnfinished: false, hasStarted: false, isWaiting: false, hasFailed: true },
};

export const phaseOf = (status: TaskState): TaskPhase => TASK_PHASES[status.state];

export const hasStarted = (task: Task): boolean => phaseOf(task.status).hasStarted;

export const withTask = (record: WorkflowRecord, id: string, change: (task: Task) => Task): WorkflowRecord => ({
	...record,
	tasks: record.tasks.map((task) => (task.id === id ? change(task) : task)),
});

export const endedBy = (session: string, outcome: string) => (task: Task): Task => {
	if (task.status.state !== "started" || task.status.worker.session !== session) return task;
	const worker = task.status.worker;
	return { ...task, status: isFailedOutcome(outcome) ? { state: "failed", worker, outcome } : { state: "done", worker, outcome } };
};

export const isStartedBy = (isOf: (worker: TaskWorker) => boolean) => (task: Task): boolean => task.status.state === "started" && isOf(task.status.worker);

export const failedBy = (isOf: (worker: TaskWorker) => boolean, outcome: string) => (task: Task): Task => {
	if (task.status.state !== "started" || !isOf(task.status.worker)) return task;
	return { ...task, status: { state: "failed", worker: task.status.worker, outcome } };
};

export const ARCHIVED_BEFORE_LANDING = "archived before it landed";

export const LAUNCH_FAILED = "failed to launch";

export const taskRequestId = (owner: string, task: string): string => `task:${createHash("sha256").update([owner, task].join("\n")).digest("hex")}`;

export type Upstream = { readonly arrow: TaskArrow; readonly task: Task };

export const upstreamsOf = (record: WorkflowRecord, task: Task): Upstream[] =>
	record.taskArrows.filter((arrow) => arrow.to === task.id).flatMap((arrow) => record.tasks.filter((candidate) => candidate.id === arrow.from).map((upstream) => ({ arrow, task: upstream })));

const failureOf = (task: Task): string => (task.status.state === "failed" ? `came to "${task.status.outcome}"` : `is ${task.status.state}`);

export const heldOn = (upstream: Task): string => `upstream task "${upstream.id}" ${failureOf(upstream)}`;

export const workerOf = (status: TaskState): TaskWorker | null => ("worker" in status ? status.worker : null);

export const isUnboundFor = (slot: string) => (task: Task): boolean => task.status.state === "started" && task.status.worker.slot === slot && task.status.worker.session === null;

export type SlotTaken = { readonly slot: string; readonly requestId: string | null };

const isTaskOfSlot = (owner: string, taken: SlotTaken) => (task: Task): boolean => {
	if (task.status.state === "started") return task.status.worker.slot === taken.slot;
	return task.status.state === "releasing" && taken.requestId === taskRequestId(owner, task.id);
};

export type Spawner = { readonly node: WorkflowNode; readonly session: string };

export const spawnersOf = (record: WorkflowRecord, slot: string): Spawner[] =>
	record.nodes.flatMap((node) => node.stays.filter(isChildOf(slot)).map((stay) => ({ node, session: stay.session })));

export const isEndedBy = (record: WorkflowRecord, taken: SlotTaken): boolean => record.tasks.some(isTaskOfSlot(record.owner, taken)) || spawnersOf(record, taken.slot).length > 0;

export const endedFor = (record: WorkflowRecord, taken: SlotTaken, outcome: string): WorkflowRecord => {
	const failedTask = (task: Task): Task => {
		if (!isTaskOfSlot(record.owner, taken)(task)) return task;
		const worker = task.status.state === "started" ? task.status.worker : { slot: taken.slot, session: null };
		return { ...task, status: { state: "failed", worker, outcome } };
	};
	const failed: WorkflowRecord = { ...record, tasks: record.tasks.map(failedTask) };
	return spawnersOf(record, taken.slot).reduce<WorkflowRecord>((current, { node }) => withNode(current, node.id, (each) => childFailed(each, taken.slot, outcome)), failed);
};

const isTakenBackFrom = (failed: string) => (task: Task): boolean =>
	task.status.state === "failed" && task.status.outcome === LAUNCH_FAILED && task.status.worker.slot === failed;

export const isTakenBackBy = (record: WorkflowRecord, failed: string): boolean =>
	record.tasks.some(isTakenBackFrom(failed)) || record.nodes.some((node) => node.stays.some(isFailedChildOf(failed, LAUNCH_FAILED)));

export const takenBack = (record: WorkflowRecord, failed: string, retry: string): WorkflowRecord => {
	const reasons = new Set(record.tasks.filter(isTakenBackFrom(failed)).map(heldOn));
	const rebound: WorkflowRecord = { ...record, tasks: record.tasks.map((task) => (isTakenBackFrom(failed)(task) ? { ...task, status: { state: "started", worker: { slot: retry, session: null } } } : task)) };
	const isWaitingOnlyOnRetry = (task: Task): boolean => task.status.state === "held" && reasons.has(task.status.reason) && !upstreamsOf(rebound, task).some((upstream) => phaseOf(upstream.task.status).hasFailed);
	return {
		...rebound,
		tasks: rebound.tasks.map((task) => (isWaitingOnlyOnRetry(task) ? { ...task, status: { state: "queued" } } : task)),
		nodes: rebound.nodes.map((node) => childRetried(node, failed, retry, LAUNCH_FAILED)),
	};
};

export const withTaken = (record: WorkflowRecord, from: string, to: string, session: string, at: string): WorkflowRecord => ({
	...record,
	edges: record.edges.map((edge) => (edge.from === from && edge.to === to ? { ...edge, taken: [...edge.taken, { session, at }] } : edge)),
});

type Shaped<T> = T & { readonly shape: string };

type V4Record = Omit<WorkflowRecord, "nodes" | "edges" | "tasks" | "taskArrows" | "drawing" | "notes"> & {
	readonly nodes: readonly Shaped<WorkflowNode>[];
	readonly edges: readonly Shaped<WorkflowEdge>[];
	readonly tasks: readonly Shaped<Task>[];
	readonly taskArrows: readonly Shaped<TaskArrow>[];
	readonly frame?: unknown;
	readonly ownerCard?: unknown;
};

type V2Edge = Omit<Shaped<WorkflowEdge>, "kind"> & { readonly drawn?: unknown };

type V3Record = Omit<V4Record, "tasks" | "taskArrows">;

const upgradedFromV2 = (workflow: Omit<V3Record, "edges"> & { readonly edges: readonly V2Edge[] }): V3Record => ({
	...workflow,
	edges: workflow.edges.map(({ drawn: _, ...edge }) => ({ ...edge, kind: "move" })),
});

const upgradedFromV3 = (workflow: V3Record): V4Record => ({ ...workflow, tasks: [], taskArrows: [] });

const unshaped = <T>({ shape: _, ...rest }: Shaped<T>): T => rest as unknown as T;

type Structure = Pick<WorkflowRecord, "nodes" | "edges" | "tasks" | "taskArrows">;

const isAfterAnother = (record: Structure, task: Task): boolean => record.taskArrows.some((arrow) => arrow.to === task.id);

const isExplained = (record: Structure, node: WorkflowNode) => (stay: Stay): boolean =>
	record.edges.some((edge) => edge.to === node.id && edge.taken.some((taken) => taken.session === stay.session)) ||
	record.tasks.some((task) => task.node === node.id && workerOf(task.status)?.session === stay.session && isAfterAnother(record, task));

const rootEdgeInto = (record: Structure, node: WorkflowNode): WorkflowEdge => ({
	from: ROOT,
	to: node.id,
	kind: "spawn",
	taken: node.stays.filter((stay) => !isExplained(record, node)(stay)).map((stay) => ({ session: stay.session, at: stay.enteredAt })),
});

const adoptedRootEdges = (record: Structure): WorkflowEdge[] => {
	const isEnteredFromRoot = (node: WorkflowNode): boolean =>
		node.stays.some((stay) => !isExplained(record, node)(stay)) || record.tasks.some((task) => task.node === node.id && !isAfterAnother(record, task));
	const inferred = record.nodes.filter((node) => !hasRootEdge(record, node.id) && isEnteredFromRoot(node)).map((node) => rootEdgeInto(record, node));
	const nodes = record.nodes.map((node) => node.id);
	const strandedNow = (): string | undefined => unreachable(nodes, [...record.edges, ...inferred])[0];
	for (let stranded = strandedNow(); stranded !== undefined; stranded = strandedNow()) {
		inferred.push(rootEdgeInto(record, record.nodes.find((node) => node.id === stranded)!));
	}
	return inferred;
};

const upgradedFromV4 = (workflow: V4Record): WorkflowRecord => {
	const { frame: _frame, ownerCard: _ownerCard, ...kept } = workflow;
	const structure = {
		nodes: workflow.nodes.map(unshaped<WorkflowNode>),
		edges: workflow.edges.map(unshaped<WorkflowEdge>),
		tasks: workflow.tasks.map(unshaped<Task>),
		taskArrows: workflow.taskArrows.map(unshaped<TaskArrow>),
	};
	const inferred = adoptedRootEdges(structure);
	const replaced = [...workflow.nodes, ...workflow.edges, ...workflow.tasks, ...workflow.taskArrows].map((each) => each.shape);
	const notes = inferred.length === 0 ? [] : [adoptionNote(inferred)];
	return { ...kept, ...structure, edges: [...structure.edges, ...inferred], drawing: { ...UNDRAWN, replaced }, notes };
};

const adoptionNote = (inferred: readonly WorkflowEdge[]): string =>
	`Workers now draws your workflow for you from its structure, on the same board. It kept your nodes, edges and tasks, removed the boxes, arrows and cards you had drawn for them, and added ${inferred.map((edge) => `${ROOT} → ${edge.to}`).join(", ")}: every node now hangs off ${ROOT}, and Workers had already started in these without an edge. Call defineWorkflow to change the structure; the board stays yours for anything else.`;

type Decoded = { readonly kind: "current"; readonly file: File } | { readonly kind: "retired" } | { readonly kind: "newer"; readonly version: number } | { readonly kind: "missing" };

const decodeRecord = (path: string) => (value: unknown): Decoded => {
	if (!isRecord(value) || !isRecord(value.workflow)) throw new Error(`${path} does not read as a workflow record.`);
	const version = typeof value.version === "number" ? value.version : 0;
	if (version > VERSION) return { kind: "newer", version };
	if (version < OLDEST_KEPT) return { kind: "retired" };
	if (version === 2) return { kind: "current", file: { version: VERSION, workflow: upgradedFromV4(upgradedFromV3(upgradedFromV2(value.workflow as never))) } };
	if (version === 3) return { kind: "current", file: { version: VERSION, workflow: upgradedFromV4(upgradedFromV3(value.workflow as never)) } };
	if (version === 4) return { kind: "current", file: { version: VERSION, workflow: upgradedFromV4(value.workflow as never) } };
	return { kind: "current", file: { version: VERSION, workflow: value.workflow as unknown as WorkflowRecord } };
};

const loadRecord = (path: string): Promise<DurableFileLoad<Decoded>> => loadDurableFile<Decoded>(path, { decode: decodeRecord(path), missing: () => ({ kind: "missing" }) });

const isRetired = (loaded: DurableFileLoad<Decoded>): boolean => loaded.ok && loaded.value.kind === "retired";

export const inTurnsPerOwner = () => {
	const locks = new Map<string, Promise<unknown>>();
	return <R>(owner: string, operation: () => Promise<R>): Promise<R> => {
		const next = (locks.get(owner) ?? Promise.resolve()).then(operation, operation);
		const settled = next.then(() => undefined, () => undefined);
		locks.set(owner, settled);
		void settled.then(() => { if (locks.get(owner) === settled) locks.delete(owner); });
		return next;
	};
};

export type WorkflowRecords = ReturnType<typeof workflowRecords>;

export const workflowRecords = ({ root }: { root: string }) => {
	const path = (owner: string): string => join(root, `${sessionDirectoryName(owner)}.json`);
	const trees = (owner: string): string => join(root, sessionDirectoryName(owner));
	const read = async (owner: string): Promise<WorkflowRecord | null> => {
		const loaded = await loadRecord(path(owner));
		if (!loaded.ok) throw loaded.cause;
		if (loaded.value.kind === "newer") throw new Error(`The workflow record of "${owner}" was written by a newer Tend (version ${loaded.value.version}); it is left as it is.`);
		return loaded.value.kind === "current" ? loaded.value.file.workflow : null;
	};
	const write = async (record: WorkflowRecord): Promise<WorkflowRecord> => {
		await saveDurableFile(path(record.owner), { version: VERSION, workflow: record });
		return record;
	};
	const serialized = inTurnsPerOwner();
	const mutate = (owner: string, change: (held: WorkflowRecord | null) => WorkflowRecord): Promise<WorkflowRecord> =>
		serialized(owner, async () => write(change(await read(owner))));
	const transact = <R>(owner: string, change: (record: WorkflowRecord) => { readonly record: WorkflowRecord; readonly result: R }): Promise<R> =>
		serialized(owner, async () => {
			const held = await read(owner);
			if (held === null) throw new Error(`No workflow record for session "${owner}".`);
			const changed = change(held);
			await write(changed.record);
			return changed.result;
		});
	return {
		root,
		read,
		mutate,
		transact,
		nodeDirectory: (owner: string, node: string): string => join(trees(owner), "nodes", node),
		handoffs: (owner: string): string => join(trees(owner), "handoffs"),
		held: async (owner: string): Promise<WorkflowRecord> => {
			const record = await read(owner);
			if (record === null) throw new Error("You have no workflow yet: call defineWorkflow { board, nodes, edges } and Workers draws it on that board for you.");
			return record;
		},
		update: (owner: string, change: (record: WorkflowRecord) => WorkflowRecord): Promise<WorkflowRecord> =>
			mutate(owner, (record) => {
				if (record === null) throw new Error(`No workflow record for session "${owner}".`);
				return change(record);
			}),
		all: async (): Promise<WorkflowRecord[]> => {
			const names = await quietly(readdir(root));
			if (names === undefined) return [];
			const files = names.filter((name) => name.endsWith(".json")).sort();
			const loaded = await Promise.all(files.map((name) => loadRecord(join(root, name))));
			const retired = files.filter((_, index) => isRetired(loaded[index]!));
			await Promise.all(retired.map((name) => quietly(Promise.all([rm(join(root, name), { force: true }), rm(join(root, name.slice(0, -".json".length)), { recursive: true, force: true })]))));
			return loaded.flatMap((each) => (each.ok && each.value.kind === "current" ? [each.value.file.workflow] : []));
		},
		remove: (owner: string): Promise<void> =>
			serialized(owner, async () => {
				await Promise.all([rm(path(owner), { force: true }), rm(`${path(owner)}.bak`, { force: true }), rm(trees(owner), { recursive: true, force: true })]);
			}),
	};
};
