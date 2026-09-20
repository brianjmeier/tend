// workflow-definition.ts — what `define` is given and what it checks (v4 §1,
// R3.3–5): the nodes, each on a labelled box of the board; the arrows between
// them, one per pair; the edges the input annotates, each on a drawn arrow
// the right way round, its handoff produced by the source and consumed by
// the target; and what is worth a warning. Pure: the verb reads the board and
// writes the trees.
import { opt } from "../lib/decode";
import { KIT_VERBS } from "./workflow-node";
import { captionShapeId, frameShapeId, ownerShapeId, type BoardShape } from "../lib/workflow-board";
import { edgeVia } from "../lib/workflow-plan";
import { NODE_ID, type Artefact, type EdgeHandoff, type WorkflowEdge, type WorkflowNode, type WorkflowRecord } from "../lib/workflow-record";
import type { DefineEdgeInput, DefineNodeInput } from "./workflow-action-inputs";

export const MAXIMUM_NODES = 12;
export const ACTIONS_BYTES = 32 * 1024;
const BOX_KINDS = new Set(["rect", "ellipse", "diamond"]);

/** The action names a module declares, read off its top-level keys for the catalogue answer; the daemon serves the real tools. */
export const actionNamesOf = (source: string | undefined): string[] =>
	source === undefined ? [] : [...source.matchAll(/^\t([A-Za-z_][A-Za-z0-9_]*)\s*:\s*\{/gm)].map((match) => match[1]!).filter((name) => !KIT_VERBS.includes(name));

export type Arrow = Extract<BoardShape, { kind: "arrow" }> & { from: string; to: string };

/** The node ids of a definition, each a node id, none named twice, no box named by two. */
export const requireDistinctNodes = (nodes: readonly DefineNodeInput[]): Set<string> => {
	if (nodes.length === 0 || nodes.length > MAXIMUM_NODES) throw new Error(`A workflow has 1–${MAXIMUM_NODES} nodes; one prompt is no workflow, more than six is a script wearing boxes.`);
	const ids = new Set<string>();
	const shapeIds = new Set<string>();
	for (const node of nodes) {
		if (!NODE_ID.test(node.id)) throw new Error(`"${node.id}" is not a node id: 1–24 lowercase letters, digits and hyphens, starting with a letter.`);
		if (ids.has(node.id)) throw new Error(`Node "${node.id}" is named twice.`);
		if (shapeIds.has(node.shape)) throw new Error(`Shape "${node.shape}" is named by two nodes.`);
		ids.add(node.id);
		shapeIds.add(node.shape);
	}
	return ids;
};

/** A node about to be removed or re-boarded may hold nobody. */
export const requireUnoccupied = (nodes: readonly WorkflowNode[]): void => {
	const occupied = nodes.find((node) => node.occupants.length > 0);
	if (occupied !== undefined) throw new Error(`Node "${occupied.id}" has ${occupied.occupants.length} session(s) standing in it (${occupied.occupants.join(", ")}); leave them first.`);
};

/** What a node takes from its box: the label as its title, and the actions module source that rides into the tree, never the record. */
export type Box = { readonly title: string; readonly actions: string | undefined };

/** The box a node names on this board: a labelled rect, ellipse or diamond that is not the workflow's own; with the node's actions module, bounded. */
export const boxOn = (owner: string, boardId: string, shapes: readonly BoardShape[]): ((node: DefineNodeInput) => Box) => {
	const own = new Set([frameShapeId({ owner }), captionShapeId({ owner }), ownerShapeId({ owner })]);
	const byId = new Map(shapes.map((shape) => [shape.id, shape]));
	return (node) => {
		if (own.has(node.shape)) throw new Error(`Shape "${node.shape}" is the workflow's own frame or owner card, not a stage; draw a box for node "${node.id}".`);
		const shape = byId.get(node.shape);
		if (shape === undefined || !BOX_KINDS.has(shape.kind)) throw new Error(`Shape "${node.shape}" is not a box on board "${boardId}"; draw it first.`);
		const title = ("text" in shape ? shape.text : undefined)?.trim() ?? "";
		if (title === "") throw new Error(`The box "${node.shape}" has no label; give it one — it becomes node "${node.id}"'s title.`);
		const actions = node.actions?.trim();
		if (actions !== undefined && Buffer.byteLength(actions, "utf8") > ACTIONS_BYTES) throw new Error(`Node "${node.id}"'s actions module exceeds ${ACTIONS_BYTES} bytes.`);
		return { title, actions: actions === undefined || actions === "" ? undefined : actions };
	};
};

const pairOf = (from: string, to: string): string => `${from} → ${to}`;

export const producesOf = (node: Pick<WorkflowNode, "produces">): readonly Artefact[] => node.produces ?? [];
export const artefactOf = (node: Pick<WorkflowNode, "id" | "produces">, name: string): Artefact | null => producesOf(node).find((artefact) => artefact.name === name) ?? null;

/** The artefact a node declares under produces, or the refusal that names where to declare it. */
export const producedArtefact = (node: Pick<WorkflowNode, "id" | "produces">, name: string): Artefact => {
	const artefact = artefactOf(node, name);
	if (artefact === null) throw new Error(`Node "${node.id}" does not produce "${name}"; define it under produces first.`);
	return artefact;
};

type Joined = { readonly from: string; readonly to: string; readonly shape: string };

/** Rule 2: the arrows between nodes, one per (from, to) pair, as the pair of node ids each joins. */
const arrowsByPair = (arrows: readonly Arrow[], byShape: ReadonlyMap<string, WorkflowNode>): Map<string, Joined> => {
	const pairs = new Map<string, Joined & { readonly arrow: Arrow }>();
	for (const arrow of arrows) {
		const from = byShape.get(arrow.from)!.id;
		const to = byShape.get(arrow.to)!.id;
		const standing = pairs.get(pairOf(from, to));
		if (standing !== undefined) throw new Error(`Two arrows join ${pairOf(from, to)} (${standing.arrow.id}, ${arrow.id}); one arrow per pair — remove one.`);
		pairs.set(pairOf(from, to), { from, to, shape: arrow.id, arrow });
	}
	return pairs;
};

/** R3.3–5: what an edge entry's handoff declares must be produced, consumed, and — into the workspace — a file with a path. */
const requireHandoffFlows = (from: WorkflowNode, to: WorkflowNode, handoff: EdgeHandoff): void => {
	const key = pairOf(from.id, to.id);
	const artefact = artefactOf(from, handoff.name);
	if (artefact === null) throw new Error(`edge ${key} hands over "${handoff.name}", which node "${from.id}" does not produce; list it under ${from.id}'s produces.`);
	if (!(to.consumes ?? []).includes(handoff.name)) throw new Error(`edge ${key} hands over "${handoff.name}", which node "${to.id}" does not consume; list it under ${to.id}'s consumes.`);
	if (handoff.inject === "workspace" && artefact.kind === "text") throw new Error(`handoff "${handoff.name}" is a text; inject: "workspace" needs a file or files — use prompt or mail.`);
	if (handoff.inject === "workspace" && (handoff.path === undefined || handoff.path.trim() === "")) throw new Error(`handoff "${handoff.name}" is injected into the workspace; give the edge's handoff a path, relative to the target's checkout.`);
};

/** The edges the input lists, by pair: each names two nodes, sits on a drawn arrow the right way round, is listed once, and its handoff flows. */
const listedEntries = (input: { board: string; edges?: readonly DefineEdgeInput[] }, byId: ReadonlyMap<string, WorkflowNode>, arrows: ReadonlyMap<string, Joined>): Map<string, DefineEdgeInput> => {
	const listed = new Map<string, DefineEdgeInput>();
	for (const entry of input.edges ?? []) {
		const from = byId.get(entry.from);
		const to = byId.get(entry.to);
		if (from === undefined || to === undefined) throw new Error(`edges names node "${from === undefined ? entry.from : entry.to}", which is not in nodes.`);
		const key = pairOf(from.id, to.id);
		if (listed.has(key)) throw new Error(`edges lists ${key} twice.`);
		if (!arrows.has(key) && arrows.has(pairOf(to.id, from.id))) throw new Error(`edges entry ${key} runs against the arrow, which is drawn ${pairOf(to.id, from.id)}; reverse the entry or the arrow.`);
		if (!arrows.has(key)) throw new Error(`No arrow joins ${key} on board "${input.board}"; draw it first.`);
		listed.set(key, entry);
		if (entry.handoff !== undefined) requireHandoffFlows(from, to, entry.handoff);
	}
	return listed;
};

/** Every name a node consumes reaches it on some edge's handoff — the entry node, which the brief feeds, exempt. */
const requireConsumedHanded = (nodes: readonly WorkflowNode[], joined: readonly Joined[], listed: ReadonlyMap<string, DefineEdgeInput>): void => {
	const incoming = (node: WorkflowNode) => joined.filter((edge) => edge.to === node.id);
	const isEntry = (node: WorkflowNode) => incoming(node).length === 0 || node === nodes[0];
	const isHanded = (node: WorkflowNode, name: string) => incoming(node).some((edge) => listed.get(pairOf(edge.from, edge.to))?.handoff?.name === name);
	for (const node of nodes.filter((candidate) => !isEntry(candidate))) {
		const unhanded = (node.consumes ?? []).find((name) => !isHanded(node, name));
		if (unhanded !== undefined) throw new Error(`Node "${node.id}" consumes "${unhanded}", but no edge into it hands that over; declare it on an edge's handoff, or drop it from consumes.`);
	}
};

/** A produced artefact no edge carries is worth a word, not a refusal. */
const uncarriedWarnings = (nodes: readonly WorkflowNode[], listed: ReadonlyMap<string, DefineEdgeInput>): string[] =>
	nodes.flatMap((node) =>
		producesOf(node)
			.filter((artefact) => ![...listed.values()].some((entry) => entry.from === node.id && entry.handoff?.name === artefact.name))
			.map((artefact) => `Node "${node.id}" produces "${artefact.name}", which no edge carries.`),
	);

const isSameCrossing = (a: WorkflowEdge, b: WorkflowEdge): boolean => edgeVia(a) === edgeVia(b) && JSON.stringify(a.handoff ?? null) === JSON.stringify(b.handoff ?? null);

/** The edge the record will carry for a drawn arrow: the entry's via and handoff over what stood, keeping what was taken; a crossing may not change under a session standing in its source. */
const plannedEdge = (edge: Joined, entry: DefineEdgeInput | undefined, kept: WorkflowEdge | undefined, occupied: readonly string[]): WorkflowEdge => {
	const planned: WorkflowEdge = {
		from: edge.from,
		to: edge.to,
		shape: edge.shape,
		drawn: "board",
		taken: kept?.taken ?? [],
		...opt("unhanded", kept?.unhanded),
		...(entry === undefined ? {} : { via: entry.via }),
		...opt("handoff", entry?.handoff),
	};
	if (kept !== undefined && !isSameCrossing(kept, planned) && occupied.length > 0) throw new Error(`Edge ${pairOf(edge.from, edge.to)} changes while ${occupied.join(", ")} stand(s) in "${edge.from}"; wait for them to leave.`);
	return planned;
};

/** The plan checks, in order (v4 §1, R3.3–5): the edges the record carries, and what is worth a warning. */
export const planEdges = (input: { board: string; edges?: readonly DefineEdgeInput[] }, nodes: readonly WorkflowNode[], arrows: readonly Arrow[], previous: WorkflowRecord): { edges: WorkflowEdge[]; warnings: string[] } => {
	const byId = new Map(nodes.map((node) => [node.id, node]));
	const byShape = new Map(nodes.map((node) => [node.shape, node]));
	const pairs = arrowsByPair(arrows, byShape);
	const joined = [...pairs.values()];
	const listed = listedEntries(input, byId, pairs);
	requireConsumedHanded(nodes, joined, listed);
	const edges = joined.map((edge) => plannedEdge(edge, listed.get(pairOf(edge.from, edge.to)), previous.edges.find((candidate) => candidate.from === edge.from && candidate.to === edge.to), byId.get(edge.from)!.occupants));
	return { edges, warnings: uncarriedWarnings(nodes, listed) };
};

