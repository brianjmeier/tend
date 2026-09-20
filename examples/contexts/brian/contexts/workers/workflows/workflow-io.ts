// workflow-io.ts — what every workflow verb reaches: the records under one
// root, the clock, an owner's handoff store, `node.json` as `define` writes
// it, and the draw that keeps the board and the record's own shapes in step.
import { join } from "node:path";

import type { MachineDeclaration, Tend } from "tend";

import type { Ask } from "../lib/asks";
import { opt } from "../lib/decode";
import { quietly } from "../lib/errors";
import { requestsRoot } from "../lib/requests";
import type { RosterEntry } from "../lib/worker-roster";
import { drawWorkflow, ownShapesAfter } from "../lib/workflow-board";
import { handoffStore, type HandoffStore } from "./workflow-handoff";
import type { NodeFile } from "./workflow-node";
import { edgeVia } from "../lib/workflow-plan";
import { workflowRecords, type WorkflowNode, type WorkflowRecord, type WorkflowRecords } from "../lib/workflow-record";

export type WorkflowActionsOptions = {
	/** Workers' own context id: where a session goes home to, and whose inbox the kit writes. */
	home: string;
	/** The Worker's machine as the profile declares it — copied into every node tree. */
	machine: MachineDeclaration;
	resolveModel: (route: string) => string;
	roster: { entries(): Promise<readonly RosterEntry[]> };
	asks: { find(id: string): Ask | null; open(ask: Omit<Ask, "askedAt" | "answer">): Ask };
	records?: WorkflowRecords;
	askIdFor?: () => string;
	environment?: Readonly<Record<string, string | undefined>>;
	now?: () => string;
};

export type WorkflowIo<Region, Card> = {
	readonly home: string;
	readonly machine: MachineDeclaration;
	readonly resolveModel: (route: string) => string;
	readonly roster: WorkflowActionsOptions["roster"];
	readonly asks: WorkflowActionsOptions["asks"];
	readonly records: WorkflowRecords;
	readonly now: () => string;
	readonly askIdFor: () => string;
	readonly storeOf: (owner: string) => HandoffStore;
	/** `node.json` for a node of the record: owned, or as the permanent context it is promoted to. */
	readonly nodeFile: (record: WorkflowRecord, node: WorkflowNode, promoted: { name: string } | null) => NodeFile;
	/** Draw the record, then remember which of Workers' own shapes the draw added and which Brian removed (rule 5). */
	readonly draw: (tend: Tend<Region, Card>, record: WorkflowRecord, released?: readonly string[]) => Promise<WorkflowRecord>;
};

export const workflowIo = <Region, Card>(options: WorkflowActionsOptions): WorkflowIo<Region, Card> => {
	const records = options.records ?? workflowRecords();
	const inboxDirectory = join(requestsRoot(options.environment), options.home);
	return {
		home: options.home,
		machine: options.machine,
		resolveModel: options.resolveModel,
		roster: options.roster,
		asks: options.asks,
		records,
		now: options.now ?? records.now,
		askIdFor: options.askIdFor ?? (() => `ask:${crypto.randomUUID()}`),
		storeOf: (owner) => handoffStore(records.handoffs(owner)),
		nodeFile: (record, node, promoted) => ({
			id: node.id,
			contextId: promoted === null ? node.contextId : promoted.name,
			title: node.title,
			prompt: node.prompt,
			...opt("model", node.model),
			...opt("thinkingLevel", node.thinkingLevel),
			owner: record.owner,
			home: options.home,
			siblings: Object.fromEntries(record.nodes.map((sibling) => [sibling.id, {
				contextId: sibling.contextId, title: sibling.title, prompt: sibling.prompt, actions: sibling.actions,
				...opt("model", sibling.model),
				...opt("thinkingLevel", sibling.thinkingLevel),
				...opt("produces", sibling.produces),
			}])),
			edges: record.edges.map((edge) => ({ from: edge.from, to: edge.to, via: edgeVia(edge), ...opt("handoff", edge.handoff) })),
			inbox: inboxDirectory,
			record: records.path(record.owner),
			handoffs: records.handoffs(record.owner),
			owned: promoted === null,
		}),
		draw: async (tend, record, released = []) => {
			const drawn = await quietly(drawWorkflow(tend, record, released));
			if (drawn === undefined) return record;
			const own = ownShapesAfter(record, drawn.board, drawn.ops);
			if (own.frame === record.frame && own.ownerCard === record.ownerCard) return record;
			return records.update(record.owner, (held) => ({ ...held, ...own }));
		},
	};
};
