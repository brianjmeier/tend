// workflow-actions.ts — Workers' workflow verbs (workflows design v3 §3): a
// Worker draws stages on its board, `define` writes one owned context tree per
// box, `lock` activates them through the daemon, `enter`/`delegate { node }`
// move sessions in (workflow-moves.ts), the kit's `next`/`leave` lines in
// Workers' inbox record each traversal and draw it (workflow-inbox.ts), and
// `promote` puts one node behind Brian's press as a permanent context
// (workflow-promotion.ts). Every refusal names the verb that mends it.
import { rm } from "node:fs/promises";

import type { ActionProps, ActionSection, Tend } from "tend";

import { draftOf, writeDraft } from "../lib/context-replacement";
import { boundedProse } from "../lib/durable-file";
import { opt } from "../lib/decode";
import { messageOf } from "../lib/errors";
import { defineInput, lockInput, type DefineInput, type DefineNodeInput } from "../lib/workflow-action-inputs";
import { readWorkflowBoard, type BoardShape } from "../lib/workflow-board";
import { ownerOf } from "../lib/workflow-callers";
import { actionNamesOf, boxOn, planEdges, producesOf, requireDistinctNodes, requireUnoccupied, type Arrow, type Box } from "../lib/workflow-definition";
import { workflowInbox } from "./workflow-inbox";
import { workflowIo, type WorkflowActionsOptions } from "../lib/workflow-io";
import { workflowMoves } from "./workflow-moves";
import { nodeTreeFiles } from "../lib/workflow-node";
import { edgeVia, isRunning } from "../lib/workflow-plan";
import { workflowPromotion } from "./workflow-promotion";
import { nodeContextId, nodeOf, type Artefact, type NodeActivation, type WorkflowEdge, type WorkflowNode, type WorkflowRecord } from "../lib/workflow-record";

export { defineInput, enterInput, landPromotionInput, lockInput, promoteInput } from "../lib/workflow-action-inputs";
export type { DefineEdgeInput, DefineInput, DefineNodeInput, EnterInput, LandPromotionInput, PromoteInput } from "../lib/workflow-action-inputs";
export type { WorkflowActionsOptions } from "../lib/workflow-io";

const PROMPT_CHARS = 8000;

const bytesOf = (files: readonly { path: string; text: string }[]) => files.map((file) => ({ path: file.path, bytes: new Uint8Array(Buffer.from(file.text, "utf8")) }));

export const workflowActions = <Region, Card>(options: WorkflowActionsOptions) => {
	const io = workflowIo<Region, Card>(options);
	const { records, draw } = io;

	/** The node a box becomes: its title the box's label, its prompt and effort bounded, what it produces and consumes; what stood keeps its activation, occupants and stays. */
	const draftedNode = (owner: string, previous: WorkflowRecord, node: DefineNodeInput, box: Box): WorkflowNode => {
		const kept = nodeOf(previous, node.id);
		const produces = (node.produces ?? []).map((artefact): Artefact => ({ name: boundedProse(artefact.name, "artefact name", 60), kind: artefact.kind, description: boundedProse(artefact.description, `artefact "${artefact.name}" description`, 400) }));
		return {
			id: node.id,
			contextId: nodeContextId(owner, node.id),
			title: box.title,
			directory: records.nodeDirectory(owner, node.id),
			shape: node.shape,
			...(node.model === undefined ? {} : { model: io.resolveModel(node.model) }),
			...(node.thinkingLevel === undefined ? {} : { thinkingLevel: boundedProse(node.thinkingLevel, "thinking level", 80) }),
			prompt: boundedProse(node.prompt, "prompt", PROMPT_CHARS),
			actions: actionNamesOf(box.actions),
			...(produces.length === 0 ? {} : { produces }),
			...(node.consumes === undefined || node.consumes.length === 0 ? {} : { consumes: node.consumes.map((name) => boundedProse(name, "consumed name", 60)) }),
			digest: "",
			activated: kept?.activated ?? null,
			occupants: kept?.occupants ?? [],
			passed: kept?.passed ?? [],
		};
	};

	/** Every node's tree written where its digest moved; the nodes with the digests the trees have. */
	const writeTrees = async (standing: WorkflowRecord, previous: WorkflowRecord, actionsSources: ReadonlyMap<string, string | undefined>): Promise<{ nodes: WorkflowNode[]; written: string[] }> => {
		const written: string[] = [];
		const nodes: WorkflowNode[] = [];
		for (const node of standing.nodes) {
			const draft = draftOf(bytesOf(nodeTreeFiles(io.nodeFile(standing, node, null), io.machine, actionsSources.get(node.id))));
			if (nodeOf(previous, node.id)?.digest !== draft.sourceDigest) {
				await writeDraft(node.directory, draft.files);
				written.push(node.id);
			}
			nodes.push({ ...node, digest: draft.sourceDigest });
		}
		return { nodes, written };
	};

	/** A node dropped from the list: its context released if it was ever hosted, its tree gone. */
	const removeNodes = async (tend: Tend<Region, Card>, removed: readonly WorkflowNode[]): Promise<void> => {
		for (const node of removed) {
			if (node.activated !== null) await tend.contexts.release({ contextId: node.contextId });
			await rm(node.directory, { recursive: true, force: true });
		}
	};

	const define: ActionSection<Region, Card> = {
		description:
			"Turn the boxes you drew into nodes: one owned context per box, its title the box's label, its prompt the stage's standing brief, its model and thinking yours to choose. Arrows between the boxes become the workflow's edges. Call again to change nodes: changed trees are rewritten (lock re-activates them), a node dropped from the list is removed unless a session stands in it. Nothing runs until lock {}. See the brian-worker-workflows skill.",
		access: "context",
		input: defineInput,
		run: async (tend: Tend<Region, Card>, input: DefineInput, ctx: ActionProps) => {
			const owner = ownerOf(ctx);
			const boardId = input.board.trim();
			if (boardId === "") throw new Error("Name the board holding the boxes.");
			const ids = requireDistinctNodes(input.nodes);
			const previous = (await records.read(owner)) ?? { owner, board: boardId, nodes: [], edges: [] };
			const removed = previous.nodes.filter((node) => !ids.has(node.id));
			requireUnoccupied([...removed, ...(previous.board === boardId ? [] : previous.nodes)]);
			const board = await readWorkflowBoard(tend, { owner, board: boardId });
			const boxOf = boxOn(owner, boardId, board.shapes);
			const drafts = input.nodes.map((node) => {
				const box = boxOf(node);
				return { node: draftedNode(owner, previous, node, box), actions: box.actions };
			});
			const drafted = drafts.map((draft) => draft.node);
			const byShape = new Map(drafted.map((node) => [node.shape, node]));
			const isBetweenNodes = (shape: BoardShape): shape is Arrow =>
				shape.kind === "arrow" && typeof shape.from === "string" && typeof shape.to === "string" && byShape.has(shape.from) && byShape.has(shape.to);
			const plan = planEdges(input, drafted, board.shapes.filter(isBetweenNodes), previous);
			const isWorkersEdgeStillBetweenNodes = (edge: WorkflowEdge): boolean => edge.drawn === "workers" && ids.has(edge.from) && ids.has(edge.to) && !plan.edges.some((planned) => planned.from === edge.from && planned.to === edge.to);
			const name = board.name?.trim() || input.name?.trim() || previous.name;
			const standing: WorkflowRecord = {
				...previous,
				owner,
				board: boardId,
				...(name === undefined || name === "" ? {} : { name: boundedProse(name, "workflow name", 80) }),
				nodes: drafted,
				edges: [...plan.edges, ...previous.edges.filter(isWorkersEdgeStillBetweenNodes)],
			};
			const trees = await writeTrees(standing, previous, new Map(drafts.map((draft) => [draft.node.id, draft.actions])));
			await removeNodes(tend, removed);
			const record = await records.write({ ...standing, nodes: trees.nodes });
			const replacedShapes = previous.nodes.filter((node) => node.shape !== nodeOf(record, node.id)?.shape).map((node) => node.shape);
			await draw(tend, record, replacedShapes);
			return {
				name: record.name ?? null,
				nodes: record.nodes.map((node) => ({ id: node.id, title: node.title, contextId: node.contextId, running: isRunning(node), written: trees.written.includes(node.id), produces: producesOf(node).map((artefact) => artefact.name), consumes: node.consumes ?? [] })),
				edges: record.edges.map((edge) => ({ from: edge.from, to: edge.to, via: edgeVia(edge), ...opt("handoff", edge.handoff) })),
				removed: removed.map((node) => node.id),
				warnings: plan.warnings,
				next: "Tell Brian in one sentence what changed; the plan is what he reads before lock. Then call lock {} to activate the nodes, and enter { node }.",
			};
		},
	};

	/** One node's tree hosted through the daemon: its activation, or the failure sentence lock names. */
	const hostNode = async (tend: Tend<Region, Card>, owner: string, contextId: string, node: WorkflowNode): Promise<{ activated: NodeActivation } | { failed: string }> => {
		try {
			const receipt = await tend.contexts.host({ directory: node.directory, owner: { session: owner, contextId }, expectedContextId: node.contextId });
			return { activated: { fingerprint: receipt.fingerprint, digest: node.digest, revision: receipt.revision } };
		} catch (error) {
			return { failed: `${node.id}: ${messageOf(error)}` };
		}
	};

	const lock: ActionSection<Region, Card> = {
		description:
			"Activate every node whose tree is not running — first time, after a change, after any restart. Safe to repeat: a running node is left alone. A node that fails to build is named with the reason; fix it with define and lock again.",
		access: "context",
		input: lockInput,
		run: async (tend: Tend<Region, Card>, _input: Record<string, never>, ctx: ActionProps) => {
			const owner = ownerOf(ctx);
			const record = await records.held(owner);
			const failures: string[] = [];
			const hosted = new Map<string, NodeActivation>();
			for (const node of record.nodes.filter((candidate) => !isRunning(candidate))) {
				const outcome = await hostNode(tend, owner, ctx.id, node);
				if ("failed" in outcome) failures.push(outcome.failed);
				else hosted.set(node.id, outcome.activated);
			}
			/* One write for every node that came up, before any failure is spoken: a re-lock hosts nothing twice. */
			const held = hosted.size === 0 ? record : await records.update(owner, (current) => ({ ...current, nodes: current.nodes.map((node) => ({ ...node, activated: hosted.get(node.id) ?? node.activated })) }));
			if (failures.length > 0) throw new Error(`These nodes did not build — ${failures.join("; ")}. Fix them with define and call lock {} again.`);
			return { activated: [...hosted.keys()], running: held.nodes.map((node) => node.id) };
		},
	};

	return {
		records,
		define,
		lock,
		...workflowMoves(io),
		...workflowPromotion(io),
		...workflowInbox(io),
		/** Every record, for the region's draw. */
		facts: () => records.all(),
		/** The owner left: its record and trees go with it. */
		remove: (owner: string) => records.remove(owner),
	};
};
