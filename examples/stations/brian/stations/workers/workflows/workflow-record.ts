import { createHash } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import { isRecord, omit, opt } from "../lib/decode";
import { loadDurableFile, saveDurableFile, type DurableFileLoad } from "../lib/durable-file";
import { quietly } from "../lib/errors";
import { sessionDirectoryName, stateRoot } from "../lib/private-state";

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

export type OwnShape = "drawn" | "removed";

export type WorkflowNode = {
	readonly id: string;
	readonly title: string;
	readonly shape: string;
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
	readonly shape: string;
	readonly kind: EdgeKind;
	readonly handoff?: EdgeHandoff;
	readonly taken: readonly { readonly session: string; readonly at: string }[];
};

export type ReleaseKind = EdgeKind | "start";

export type TaskWorker = { readonly slot: string; readonly session: string | null };

export type TaskLaunch = { readonly selection: Pick<WorkflowNode, "program" | "model" | "thinkingLevel"> };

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
	readonly shape: string;
	readonly goal: string;
	readonly node: string;
	readonly launch: TaskLaunch;
	readonly status: TaskState;
};

export type TaskArrow = { readonly from: string; readonly to: string; readonly kind: EdgeKind; readonly shape: string };

export type WorkflowRecord = {
	readonly owner: string;
	readonly board: string;
	readonly name?: string;
	readonly nodes: readonly WorkflowNode[];
	readonly edges: readonly WorkflowEdge[];
	readonly tasks: readonly Task[];
	readonly taskArrows: readonly TaskArrow[];
	readonly frame?: OwnShape;
	readonly ownerCard?: OwnShape;
};

type File = { version: 4; workflow: WorkflowRecord };
const VERSION = 4;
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

export const standingIn = (record: WorkflowRecord, session: string): WorkflowNode | null =>
	record.nodes.find((node) => node.stays.some((stay) => stay.session === session && isOpen(stay))) ?? null;

export type NodeState = "pending" | "working" | "done" | "failed";

export const nodeState = (node: Pick<WorkflowNode, "stays">): NodeState => {
	if (node.stays.some(isWorking)) return "working";
	const last = node.stays.at(-1);
	if (last === undefined) return "pending";
	if (last.spawned !== undefined) return last.spawnFailed === undefined ? "done" : "failed";
	return /^fail/i.test(last.outcome ?? "") ? "failed" : "done";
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

export const isChildOf = (slot: string) => (stay: Stay): boolean => isOpen(stay) && stay.spawned === slot && stay.spawnFailed === undefined;

export const childFailed = (node: WorkflowNode, slot: string, outcome: string): WorkflowNode => ({
	...node,
	stays: node.stays.map((stay) => (isChildOf(slot)(stay) ? { ...stay, spawnFailed: outcome } : stay)),
});

export const isFailedChildOf = (slot: string, outcome: string) => (stay: Stay): boolean => isOpen(stay) && stay.spawned === slot && stay.spawnFailed === outcome;

export const childRetried = (node: WorkflowNode, failed: string, retry: string, outcome: string): WorkflowNode => ({
	...node,
	stays: node.stays.map((stay) => (isFailedChildOf(failed, outcome)(stay) ? { ...omit(stay, "spawnFailed"), spawned: retry } : stay)),
});

export const hasStarted = (task: Task): boolean => ["releasing", "started", "done", "failed"].includes(task.status.state);

export const isWorkingFor = (task: Task, session: string): boolean => task.status.state === "started" && task.status.worker.session === session;

export const withTask = (record: WorkflowRecord, id: string, change: (task: Task) => Task): WorkflowRecord => ({
	...record,
	tasks: record.tasks.map((task) => (task.id === id ? change(task) : task)),
});

export const endedBy = (session: string, outcome: string) => (task: Task): Task => {
	if (task.status.state !== "started" || task.status.worker.session !== session) return task;
	const worker = task.status.worker;
	return { ...task, status: /^fail/i.test(outcome) ? { state: "failed", worker, outcome } : { state: "done", worker, outcome } };
};

export const isStartedBy = (isOf: (worker: TaskWorker) => boolean) => (task: Task): boolean => task.status.state === "started" && isOf(task.status.worker);

export const failedBy = (isOf: (worker: TaskWorker) => boolean, outcome: string) => (task: Task): Task => {
	if (task.status.state !== "started" || !isOf(task.status.worker)) return task;
	return { ...task, status: { state: "failed", worker: task.status.worker, outcome } };
};

export const withTaken = (record: WorkflowRecord, from: string, to: string, session: string, at: string): WorkflowRecord => ({
	...record,
	edges: record.edges.map((edge) => (edge.from === from && edge.to === to ? { ...edge, taken: [...edge.taken, { session, at }] } : edge)),
});

type V2Edge = Omit<WorkflowEdge, "kind"> & { readonly drawn?: unknown };

type V3Record = Omit<WorkflowRecord, "tasks" | "taskArrows">;

const upgradedFromV2 = (workflow: Omit<V3Record, "edges"> & { readonly edges: readonly V2Edge[] }): V3Record => ({
	...workflow,
	edges: workflow.edges.map(({ drawn: _, ...edge }) => ({ ...edge, kind: "move" })),
});

const upgradedFromV3 = (workflow: V3Record): WorkflowRecord => ({ ...workflow, tasks: [], taskArrows: [] });

type Decoded = { readonly kind: "current"; readonly file: File } | { readonly kind: "retired" } | { readonly kind: "newer"; readonly version: number } | { readonly kind: "missing" };

const decodeRecord = (path: string) => (value: unknown): Decoded => {
	if (!isRecord(value) || !isRecord(value.workflow)) throw new Error(`${path} does not read as a workflow record.`);
	const version = typeof value.version === "number" ? value.version : 0;
	if (version > VERSION) return { kind: "newer", version };
	if (version < OLDEST_KEPT) return { kind: "retired" };
	if (version === 2) return { kind: "current", file: { version: VERSION, workflow: upgradedFromV3(upgradedFromV2(value.workflow as never)) } };
	if (version === 3) return { kind: "current", file: { version: VERSION, workflow: upgradedFromV3(value.workflow as never) } };
	return { kind: "current", file: { version: VERSION, workflow: value.workflow as unknown as WorkflowRecord } };
};

const loadRecord = (path: string): Promise<DurableFileLoad<Decoded>> => loadDurableFile<Decoded>(path, { decode: decodeRecord(path), missing: () => ({ kind: "missing" }) });

const isRetired = (loaded: DurableFileLoad<Decoded>): boolean => loaded.ok && loaded.value.kind === "retired";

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
	const locks = new Map<string, Promise<unknown>>();
	const serialized = <R>(owner: string, operation: () => Promise<R>): Promise<R> => {
		const next = (locks.get(owner) ?? Promise.resolve()).then(operation, operation);
		const settled = next.then(() => undefined, () => undefined);
		locks.set(owner, settled);
		void settled.then(() => { if (locks.get(owner) === settled) locks.delete(owner); });
		return next;
	};
	const mutate = (owner: string, change: (held: WorkflowRecord | null) => WorkflowRecord): Promise<WorkflowRecord> =>
		serialized(owner, async () => write(change(await read(owner))));
	return {
		root,
		read,
		mutate,
		nodeDirectory: (owner: string, node: string): string => join(trees(owner), "nodes", node),
		handoffs: (owner: string): string => join(trees(owner), "handoffs"),
		held: async (owner: string): Promise<WorkflowRecord> => {
			const record = await read(owner);
			if (record === null) throw new Error("You have no workflow yet: draw the stages as boxes on your board, then call defineWorkflow { board, nodes }.");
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
