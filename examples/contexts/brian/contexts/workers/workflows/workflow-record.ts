// workflow-record.ts — the durable record of one Worker's workflow: the nodes
// it defined (each a context tree it owns), who stands in them and who passed,
// and the edges its board carries between them (workflows design v3 §3). One
// file per owner beside the directory its node trees live in; deleted with the
// trees when the owner leaves.
import { createHash } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import type { StationLoadManifest } from "tend";

import { isRecord, opt } from "../lib/decode";
import { loadDurableFile, saveDurableFile, type DurableFileLoad } from "../lib/durable-file";
import { quietly } from "../lib/errors";
import { stateRoot } from "../lib/private-state";

export type Traversal = "went" | "spawned";

/** One session's stay in a node. `model`/`thinkingLevel` are what the session
 *  wore before the workflow — what `leave` restores — carried along a chain of
 *  `next`s; `messageRevisionAt` bounds the transcript slice the panel opens. */
export type PassedEntry = {
	readonly session: string;
	readonly model?: string;
	readonly thinkingLevel?: string;
	readonly enteredAt: string;
	readonly leftAt?: string;
	readonly outcome?: string;
	readonly messageRevisionAt: { readonly entered: number; readonly left?: number };
};

export type NodeActivation = { readonly fingerprint: string; readonly digest: string; readonly revision: number };

/** A promotion staged behind the person's press: the copy of the tree they were
 *  shown (contextId ← name, owned: false), its digest, and the ask. */
export type StagedPromotion = {
	readonly askId: string;
	readonly name: string;
	readonly directory: string;
	readonly sourceDigest: string;
	readonly manifest: StationLoadManifest;
	readonly stagedAt: string;
};

/** What a node hands on: a named text, one file, or a set of files (v4 §1). */
export type ArtefactKind = "text" | "file" | "files";
export type Artefact = { readonly name: string; readonly kind: ArtefactKind; readonly description: string };

/** How a traversal carries a session: the same one moves (`move`), a
 *  sub-worker is spawned into the target (`spawn`), a message reaches a
 *  session already standing there (`send`). */
export type EdgeVia = "move" | "spawn" | "send";
export type HandoffInject = "prompt" | "mail" | "workspace";
/** How a handoff reached a session: where it was injected, `steer` when `hand` steered it in, `late` when it was mailed to a session that had left. */
export type HandoffHow = HandoffInject | "steer" | "late";
export type EdgeHandoff = { readonly name: string; readonly inject: HandoffInject; readonly path?: string };

/** An artefact that actually flowed along an edge. */
export type Handoff = {
	readonly id: string;
	readonly edge: { readonly from: string; readonly to: string };
	readonly name: string;
	readonly kind: ArtefactKind;
	readonly producedBy: string;
	readonly at: string;
	readonly body?: string;
	readonly paths?: readonly string[];
	readonly deliveredTo?: { readonly session: string; readonly at: string; readonly how: HandoffHow };
};

/** A shape Workers added for the workflow, or the person's word that it stays gone. */
export type OwnShape = { readonly shape: string } | "removed";

export type WorkflowNode = {
	readonly id: string;
	readonly contextId: string;
	readonly title: string;
	readonly directory: string;
	readonly shape: string;
	readonly model?: string;
	/** The node's effort: the panel labels it so. */
	readonly thinkingLevel?: string;
	readonly prompt: string;
	readonly actions: readonly string[];
	readonly produces?: readonly Artefact[];
	readonly consumes?: readonly string[];
	/** The tree digest the last write left, so `lock` knows which trees moved. */
	readonly digest: string;
	readonly activated: NodeActivation | null;
	readonly occupants: readonly string[];
	readonly passed: readonly PassedEntry[];
	readonly promotion?: StagedPromotion;
};

export type WorkflowEdge = {
	readonly from: string;
	readonly to: string;
	readonly shape: string;
	/** Whose arrow: one read off the board at `define`, or one Workers drew for a move nobody drew. */
	readonly drawn: "board" | "workers";
	readonly text?: Traversal;
	readonly taken: readonly { readonly session: string; readonly at: string }[];
	/** Absent reads as `move`, no handoff. */
	readonly via?: EdgeVia;
	readonly handoff?: EdgeHandoff;
	/** Stays that left `from` without handing over what this edge declares: the panel's `declared · not handed over`. */
	readonly unhanded?: readonly { readonly session: string; readonly at: string }[];
};

export type WorkflowRecord = {
	readonly owner: string;
	readonly board: string;
	/** The board sheet's name, else `define`'s; absent reads as `workflow`. */
	readonly name?: string;
	readonly nodes: readonly WorkflowNode[];
	readonly edges: readonly WorkflowEdge[];
	readonly handoffs?: readonly Handoff[];
	readonly frame?: OwnShape;
	readonly ownerCard?: OwnShape;
};


type File = { version: 1; workflow: WorkflowRecord };
const VERSION = 1;

export const NODE_ID = /^[a-z][a-z0-9-]{0,23}$/;

const ownerKey = (owner: string): string => owner.replace(/[^A-Za-z0-9_-]/g, "_");

export const sessionHash = (owner: string): string => createHash("sha256").update(owner).digest("hex").slice(0, 8);

/** `wf-<sessionHash>-<node>`: unique across Workers, the same node id in two workflows never collides. */
export const nodeContextId = (owner: string, node: string): string => `wf-${sessionHash(owner)}-${node}`;

const workflowsRoot = (environment: Readonly<Record<string, string | undefined>> = process.env): string => stateRoot(environment, "workflows");
/** Where an owner's handoff bodies are kept: `workflows/<owner>/handoffs/<id>/` — beside the node trees (`workflows/<owner>/<node>`, no dot-names on the way down), so the person can open what flowed after the sessions are gone. */
const HANDOFFS_DIRECTORY = "handoffs";

const decodeRecord = (path: string) => (value: unknown): File => {
	if (!isRecord(value) || value.version !== VERSION || !isRecord(value.workflow)) throw new Error(`${path} does not read as a workflow record.`);
	return { version: VERSION, workflow: value.workflow as unknown as WorkflowRecord };
};

/** The record a file holds, null when the file is not there; an unreadable one is a refusal. */
const loadRecord = (path: string): Promise<DurableFileLoad<File | null>> => loadDurableFile<File | null>(path, { decode: decodeRecord(path), missing: () => null });

const isStanding = (entry: PassedEntry): boolean => entry.leftAt === undefined;

export const nodeOf = (record: WorkflowRecord, id: string): WorkflowNode | null => record.nodes.find((node) => node.id === id) ?? null;

/** The node a session stands in, or null when it is home. */
export const standingIn = (record: WorkflowRecord, session: string): WorkflowNode | null =>
	record.nodes.find((node) => node.occupants.includes(session)) ?? null;

export const hasPassed = (record: WorkflowRecord, session: string): boolean => record.nodes.some((node) => node.passed.some((entry) => entry.session === session));

export const withNode = (record: WorkflowRecord, id: string, change: (node: WorkflowNode) => WorkflowNode): WorkflowRecord => ({
	...record,
	nodes: record.nodes.map((node) => (node.id === id ? change(node) : node)),
});

/** A session enters a node: a new stay opens and the node counts it. */
export const entered = (node: WorkflowNode, entry: PassedEntry): WorkflowNode => ({
	...node,
	occupants: [...node.occupants.filter((occupant) => occupant !== entry.session), entry.session],
	passed: [...node.passed, entry],
});

/** A session leaves a node: its open stay closes with the outcome and the revision it left at. */
export const left = (node: WorkflowNode, session: string, at: string, revision: number | undefined, outcome: string | undefined): WorkflowNode => ({
	...node,
	occupants: node.occupants.filter((occupant) => occupant !== session),
	passed: node.passed.map((entry) =>
		entry.session === session && isStanding(entry)
			? {
					...entry,
					leftAt: at,
					...opt("outcome", outcome),
					messageRevisionAt: { ...entry.messageRevisionAt, ...opt("left", revision) },
				}
			: entry,
	),
});

export const openStay = (node: WorkflowNode, session: string): PassedEntry | null =>
	[...node.passed].reverse().find((entry) => entry.session === session && isStanding(entry)) ?? null;

export type WorkflowRecords = ReturnType<typeof workflowRecords>;

/** Every owner's record under one root; reads answer the file as it stands,
 *  writes replace it whole, and `remove` takes the trees with it. */
export const workflowRecords = (options: { root?: string; now?: () => string } = {}) => {
	const root = options.root ?? workflowsRoot();
	const now = options.now ?? (() => new Date().toISOString());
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
		now,
		path,
		trees,
		nodeDirectory: (owner: string, node: string): string => join(trees(owner), node),
		handoffs: (owner: string): string => join(trees(owner), HANDOFFS_DIRECTORY),
		read,
		write,
		/** The record as it stands, or a refusal naming what is missing. */
		held: async (owner: string): Promise<WorkflowRecord> => {
			const record = await read(owner);
			if (record === null) throw new Error("You have no workflow yet: draw the stages on your board, then call define { nodes, board }.");
			return record;
		},
		update: async (owner: string, change: (record: WorkflowRecord) => WorkflowRecord): Promise<WorkflowRecord> => {
			const record = await read(owner);
			if (record === null) throw new Error(`No workflow record for session "${owner}".`);
			return write(change(record));
		},
		/** Every record under the root, owner order. */
		all: async (): Promise<WorkflowRecord[]> => {
			const names = await quietly(readdir(root));
			if (names === undefined) return [];
			const loaded = await Promise.all(names.filter((candidate) => candidate.endsWith(".json")).sort().map((name) => loadRecord(join(root, name))));
			return loaded.flatMap((each) => (each.ok && each.value !== null ? [each.value.workflow] : []));
		},
		/** The record and every tree under it, gone; nothing to remove is fine. */
		remove: async (owner: string): Promise<void> => {
			await Promise.all([rm(path(owner), { force: true }), rm(`${path(owner)}.bak`, { force: true }), rm(trees(owner), { recursive: true, force: true })]);
		},
	};
};
