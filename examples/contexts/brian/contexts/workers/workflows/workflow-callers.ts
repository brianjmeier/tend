// workflow-callers.ts — who may act on a workflow, and on which node: a
// workflow is its Worker's own, so the caller is a session standing in
// Workers (or, under the person's press, the Worker the panel names), and the
// node it names is one of the record's, running once locked.
import type { ActionProps } from "tend";

import { callerOf, handOf } from "../lib/caller";
import { isRunning } from "./workflow-plan";
import { nodeOf, type WorkflowNode, type WorkflowRecord } from "./workflow-record";

export const agentOf = (ctx: ActionProps): string => {
	const caller = callerOf(ctx.caller);
	if (caller.kind !== "agent") throw new Error("A workflow is a Worker's own: only a session defines, locks, enters or promotes its nodes.");
	return caller.sessionId;
};

/** The calling Worker, standing in Workers. */
export const ownerOf = (ctx: ActionProps): string => {
	const owner = agentOf(ctx);
	if (!ctx.sessions.some((session) => session.id === owner)) throw new Error("Your session is not in Workers; leave your node first.");
	return owner;
};

/** The Worker a promotion is of: the caller, or — under the person's press on the
 *  node's panel, or another station's agent granted it in the person's place —
 *  the Worker the panel names, standing in Workers. */
export const promotingOwnerOf = (ctx: ActionProps, named: string | undefined): string => {
	if (handOf(ctx.caller, ctx.sessions).kind === "agent") return ownerOf(ctx);
	if (named === undefined) throw new Error("Promote from a node's panel names its Worker; a Worker names itself by calling.");
	if (!ctx.sessions.some((session) => session.id === named)) throw new Error(`Session "${named}" is not in Workers: it stands in a node, or has left.`);
	return named;
};

export const requireRunning = (node: WorkflowNode): WorkflowNode => {
	if (!isRunning(node)) throw new Error(`Node "${node.id}" is not running: call lock {}.`);
	return node;
};

export const requireNode = (record: WorkflowRecord, id: string): WorkflowNode => {
	const node = nodeOf(record, id);
	if (node === null) throw new Error(`No node "${id}" in your workflow; the nodes are ${record.nodes.map((candidate) => candidate.id).join(", ") || "none — call define first"}.`);
	return node;
};
