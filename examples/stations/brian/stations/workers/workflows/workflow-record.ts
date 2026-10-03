import { createHash } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import { isRecord, opt } from "../lib/decode";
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

export type WorkflowEdge = {
	readonly from: string;
	readonly to: string;
	readonly shape: string;
	readonly drawn: "board" | "workers";
	readonly handoff?: EdgeHandoff;
	readonly taken: readonly { readonly session: string; readonly at: string }[];
};

export type WorkflowRecord = {
	readonly owner: string;
	readonly board: string;
	readonly name?: string;
	readonly nodes: readonly WorkflowNode[];
	readonly edges: readonly WorkflowEdge[];
	readonly frame?: OwnShape;
	readonly ownerCard?: OwnShape;
};

type File = { version: 2; workflow: WorkflowRecord };
const VERSION = 2;

export const NODE_ID = /^[a-z][a-z0-9-]{0,23}$/;

export const sessionHash = (owner: string): string => createHash("sha256").update(owner).digest("hex").slice(0, 8);

export const nodeStationId = (owner: string, node: string): string => `wf-${sessionHash(owner)}-${node}`;

export const workflowName = (record: Pick<WorkflowRecord, "name">): string => record.name ?? "workflow";

const isOpen = (stay: Stay): boolean => stay.leftAt === undefined;

export const occupantsOf = (node: WorkflowNode): string[] => node.stays.filter(isOpen).map((stay) => stay.session);

export const nodeOf = (record: WorkflowRecord, id: string): WorkflowNode | null => record.nodes.find((node) => node.id === id) ?? null;

export const edgeOf = (record: WorkflowRecord, from: string, to: string): WorkflowEdge | undefined => record.edges.find((edge) => edge.from === from && edge.to === to);

export const standingIn = (record: WorkflowRecord, session: string): WorkflowNode | null =>
	record.nodes.find((node) => node.stays.some((stay) => stay.session === session && isOpen(stay))) ?? null;

export type NodeState = "pending" | "working" | "done" | "failed";

export const nodeState = (node: Pick<WorkflowNode, "stays">): NodeState => {
	if (node.stays.some(isOpen)) return "working";
	const last = node.stays.at(-1);
	if (last === undefined) return "pending";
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

export const withTaken = (record: WorkflowRecord, from: string, to: string, session: string, at: string, drawnShape: string): WorkflowRecord => {
	const standing = edgeOf(record, from, to);
	const taken = { session, at };
	if (standing !== undefined) return { ...record, edges: record.edges.map((edge) => (edge === standing ? { ...edge, taken: [...edge.taken, taken] } : edge)) };
	return { ...record, edges: [...record.edges, { from, to, shape: drawnShape, drawn: "workers", taken: [taken] }] };
};

const decodeRecord = (path: string) => (value: unknown): File | null => {
	if (!isRecord(value) || !isRecord(value.workflow)) throw new Error(`${path} does not read as a workflow record.`);
	if (value.version !== VERSION) return null;
	return { version: VERSION, workflow: value.workflow as unknown as WorkflowRecord };
};

const loadRecord = (path: string): Promise<DurableFileLoad<File | null>> => loadDurableFile<File | null>(path, { decode: decodeRecord(path), missing: () => null });

export type WorkflowRecords = ReturnType<typeof workflowRecords>;

export const workflowRecords = ({ root }: { root: string }) => {
	const path = (owner: string): string => join(root, `${sessionDirectoryName(owner)}.json`);
	const trees = (owner: string): string => join(root, sessionDirectoryName(owner));
	const read = async (owner: string): Promise<WorkflowRecord | null> => {
		const loaded = await loadRecord(path(owner));
		if (!loaded.ok) throw loaded.cause;
		return loaded.value?.workflow ?? null;
	};
	const write = async (record: WorkflowRecord): Promise<WorkflowRecord> => {
		await saveDurableFile(path(record.owner), { version: VERSION, workflow: record });
		return record;
	};
	return {
		root,
		read,
		write,
		nodeDirectory: (owner: string, node: string): string => join(trees(owner), "nodes", node),
		handoffs: (owner: string): string => join(trees(owner), "handoffs"),
		held: async (owner: string): Promise<WorkflowRecord> => {
			const record = await read(owner);
			if (record === null) throw new Error("You have no workflow yet: draw the stages as boxes on your board, then call defineWorkflow { board, nodes }.");
			return record;
		},
		update: async (owner: string, change: (record: WorkflowRecord) => WorkflowRecord): Promise<WorkflowRecord> => {
			const record = await read(owner);
			if (record === null) throw new Error(`No workflow record for session "${owner}".`);
			return write(change(record));
		},
		all: async (): Promise<WorkflowRecord[]> => {
			const names = await quietly(readdir(root));
			if (names === undefined) return [];
			const files = names.filter((name) => name.endsWith(".json")).sort();
			const loaded = await Promise.all(files.map((name) => loadRecord(join(root, name))));
			const retired = files.filter((_, index) => loaded[index]!.ok && (loaded[index] as { value: File | null }).value === null);
			await Promise.all(retired.map((name) => quietly(Promise.all([rm(join(root, name), { force: true }), rm(join(root, name.slice(0, -".json".length)), { recursive: true, force: true })]))));
			return loaded.flatMap((each) => (each.ok && each.value !== null ? [each.value.workflow] : []));
		},
		remove: async (owner: string): Promise<void> => {
			await Promise.all([rm(path(owner), { force: true }), rm(`${path(owner)}.bak`, { force: true }), rm(trees(owner), { recursive: true, force: true })]);
		},
	};
};
