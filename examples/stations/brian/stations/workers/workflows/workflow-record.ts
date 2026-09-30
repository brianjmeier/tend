// workflow-record.ts — the durable record of one orchestrator's workflow: the
// nodes it defined off boxes on its board (each an owned station), the
// sub-Workers that stood in each, the arrows between them and what flowed
// along them. One file per orchestrator; deleted with its node trees and
// handoffs when the orchestrator leaves.
import { createHash } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import { isRecord, opt } from "../lib/decode";
import { loadDurableFile, saveDurableFile, type DurableFileLoad } from "../lib/durable-file";
import { quietly } from "../lib/errors";
import { stateRoot } from "../lib/private-state";

/** What a node hands on: a named text, one file, or a set of files. */
export type ArtefactKind = "text" | "file" | "files";
export type Artefact = { readonly name: string; readonly kind: ArtefactKind; readonly description: string };

/** What an arrow carries: the artefact its source produces, and — for files —
 *  where in the receiver's own checkout they land. */
export type EdgeHandoff = { readonly name: string; readonly path?: string };

/** One sub-Worker's stay in a node; open while `leftAt` is absent. */
export type Stay = {
	readonly session: string;
	readonly enteredAt: string;
	readonly leftAt?: string;
	readonly outcome?: string;
};

/** An artefact that actually flowed along an arrow, and whom it reached. */
export type Handoff = {
	readonly id: string;
	readonly edge: { readonly from: string; readonly to: string };
	readonly name: string;
	readonly kind: ArtefactKind;
	readonly producedBy: string;
	readonly at: string;
	readonly body?: string;
	readonly paths?: readonly string[];
	readonly deliveredTo?: { readonly session: string; readonly at: string };
};

/** A `delegate { node }` accepted and not yet landed: its roster slot, the
 *  node it goes into, the node it was delegated from, and the stored
 *  handoff it carries. Durable, so a reload between acceptance and landing
 *  still takes the Worker into its node. */
export type PendingLaunch = {
	readonly slot: string;
	readonly node: string;
	readonly from?: string;
	readonly handoff?: string;
};

/** A shape Workers added for the workflow, or the person's word that it stays gone. */
export type OwnShape = { readonly shape: string } | "removed";

export type WorkflowNode = {
	readonly id: string;
	readonly stationId: string;
	readonly title: string;
	readonly shape: string;
	/** The node's standing brief: what any sub-Worker does here. */
	readonly prompt: string;
	/** The program a sub-Worker delegated here starts on, unless the delegation names one. */
	readonly program?: string;
	readonly model?: string;
	readonly thinkingLevel?: string;
	readonly produces?: readonly Artefact[];
	readonly consumes?: readonly string[];
	readonly stays: readonly Stay[];
};

export type WorkflowEdge = {
	readonly from: string;
	readonly to: string;
	readonly shape: string;
	/** The person's or the agent's arrow read off the board at `define`, or one Workers drew for a hop nobody drew. */
	readonly drawn: "board" | "workers";
	readonly handoff?: EdgeHandoff;
	readonly taken: readonly { readonly session: string; readonly at: string }[];
};

export type WorkflowRecord = {
	readonly owner: string;
	readonly board: string;
	/** The board sheet's name, else `define`'s; absent reads as `workflow`. */
	readonly name?: string;
	readonly nodes: readonly WorkflowNode[];
	readonly edges: readonly WorkflowEdge[];
	readonly handoffs?: readonly Handoff[];
	readonly pending?: readonly PendingLaunch[];
	readonly frame?: OwnShape;
	readonly ownerCard?: OwnShape;
};

type File = { version: 2; workflow: WorkflowRecord };
const VERSION = 2;

export const NODE_ID = /^[a-z][a-z0-9-]{0,23}$/;

const ownerKey = (owner: string): string => owner.replace(/[^A-Za-z0-9_-]/g, "_");

export const sessionHash = (owner: string): string => createHash("sha256").update(owner).digest("hex").slice(0, 8);

/** `wf-<sessionHash>-<node>`: unique across Workers; the same node id in two workflows never collides. */
export const nodeStationId = (owner: string, node: string): string => `wf-${sessionHash(owner)}-${node}`;

export const workflowName = (record: Pick<WorkflowRecord, "name">): string => record.name ?? "workflow";

const isOpen = (stay: Stay): boolean => stay.leftAt === undefined;

/** Who stands in a node now, oldest stay first. */
export const occupantsOf = (node: WorkflowNode): string[] => node.stays.filter(isOpen).map((stay) => stay.session);

export const nodeOf = (record: WorkflowRecord, id: string): WorkflowNode | null => record.nodes.find((node) => node.id === id) ?? null;

/** The node a session stands in, or null when it is home. */
export const standingIn = (record: WorkflowRecord, session: string): WorkflowNode | null =>
	record.nodes.find((node) => node.stays.some((stay) => stay.session === session && isOpen(stay))) ?? null;

export type NodeState = "pending" | "working" | "done" | "failed";

/** A node has no state of its own past what its stays say: working while
 *  someone stands in it, failed when its last closed stay's outcome says so,
 *  done once every stay closed, pending until someone enters. */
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

/** The arrow `from → to` marked taken by a session; an arrow nobody drew is Workers' own. */
export const withTaken = (record: WorkflowRecord, from: string, to: string, session: string, at: string, drawnShape: string): WorkflowRecord => {
	const standing = record.edges.find((edge) => edge.from === from && edge.to === to);
	const taken = { session, at };
	if (standing !== undefined) return { ...record, edges: record.edges.map((edge) => (edge === standing ? { ...edge, taken: [...edge.taken, taken] } : edge)) };
	return { ...record, edges: [...record.edges, { from, to, shape: drawnShape, drawn: "workers", taken: [taken] }] };
};

export const withPending = (record: WorkflowRecord, launch: PendingLaunch): WorkflowRecord => ({
	...record,
	pending: [...(record.pending ?? []).filter((held) => held.slot !== launch.slot), launch],
});

/** The record without a pending launch; `pending` goes when it empties. */
export const withoutPending = (record: WorkflowRecord, slot: string): WorkflowRecord => {
	const { pending: _, ...rest } = record;
	const kept = (record.pending ?? []).filter((held) => held.slot !== slot);
	return kept.length === 0 ? rest : { ...rest, pending: kept };
};

export const withHandoff = (record: WorkflowRecord, handoff: Handoff): WorkflowRecord => ({
	...record,
	handoffs: [...(record.handoffs ?? []).filter((held) => held.id !== handoff.id), handoff],
});

const decodeRecord = (path: string) => (value: unknown): File | null => {
	if (!isRecord(value) || !isRecord(value.workflow)) throw new Error(`${path} does not read as a workflow record.`);
	/* A record written by the node-station workflows (version 1) is not this
	   shape; it reads as none, and the next define writes over it. */
	if (value.version !== VERSION) return null;
	return { version: VERSION, workflow: value.workflow as unknown as WorkflowRecord };
};

const loadRecord = (path: string): Promise<DurableFileLoad<File | null>> => loadDurableFile<File | null>(path, { decode: decodeRecord(path), missing: () => null });

export type WorkflowRecords = ReturnType<typeof workflowRecords>;

/** Every orchestrator's record under one root; writes replace a record whole,
 *  and `remove` takes its node trees and handoffs with it. */
export const workflowRecords = (options: { root?: string } = {}) => {
	const root = options.root ?? stateRoot(process.env, "workflows");
	const path = (owner: string): string => join(root, `${ownerKey(owner)}.json`);
	const trees = (owner: string): string => join(root, ownerKey(owner));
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
		/** Every record under the root, owner order; one that will not read costs only itself. */
		all: async (): Promise<WorkflowRecord[]> => {
			const names = await quietly(readdir(root));
			if (names === undefined) return [];
			const loaded = await Promise.all(names.filter((name) => name.endsWith(".json")).sort().map((name) => loadRecord(join(root, name))));
			return loaded.flatMap((each) => (each.ok && each.value !== null ? [each.value.workflow] : []));
		},
		remove: async (owner: string): Promise<void> => {
			await Promise.all([rm(path(owner), { force: true }), rm(`${path(owner)}.bak`, { force: true }), rm(trees(owner), { recursive: true, force: true })]);
		},
	};
};
