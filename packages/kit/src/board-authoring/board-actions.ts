/**
 * The board-authoring actions (ST-08): placement beside a shape, a flowchart
 * drawn as native shapes, and a flowchart read back and revised as source.
 * Tend's own, shipped in `tend/kit` for every station whose agents hold a
 * board: spread `boardActions` into a station's `actions`. They are ordinary
 * actions over `tend.board` — pure over the board's shapes, no model decides
 * a placement, and what they draw is ordinary shapes Tend never interprets.
 */
import type { BoardReadBoard } from "../../../tend/src/handle";
import type { InferActionInput } from "../../../tend/src/action-schema";
import type { ActionProps, Tend } from "../../../tend/src/index";
import { relativePlacement, type PlacementSide, type RelativePlacementInput } from "./relative-placement";
import { mermaidFlowchart } from "./mermaid-flowchart";
import { flowchartSource, reviseFlowchart } from "./flowchart-revision";

const destination = {
	board: { type: "string", description: "The board's id (b-… in the board delta), never its name." },
	session: { type: "string", optional: true, description: "Agents omit this: they draw on their own conversation's board. The person names a session of this station." },
} as const;

const placementInput = {
	...destination,
	id: { type: "string", description: "New shape ID; existing IDs are refused." },
	kind: { type: "string", enum: ["rect", "ellipse", "diamond"] },
	text: { type: "string" },
	anchor: { type: "string", description: "Existing rectangle, ellipse or diamond ID." },
	relation: { type: "string", enum: ["below", "rightOf"] },
	gap: { type: "number" },
	alignment: { type: "string", enum: ["start", "center", "end"], optional: true, description: "How the box lines up with the anchor; start by default." },
	w: { type: "number" },
	h: { type: "number" },
} as const;

const flowchartInput = {
	...destination,
	source: { type: "string", description: "One or more Mermaid flowcharts (flowchart or graph, TD, TB, BT, LR or RL). Chains, &, labelled, dotted and thick links, --- lines, and box, round, stadium, circle, cylinder and decision nodes are drawn; comments and styling lines are read past and listed in the answer's unsaid. No subgraphs. Each further header starts another diagram, laid out as its own block." },
	namespace: { type: "string", description: "Unique insertion prefix; collisions refuse instead of overwriting." },
	x: { type: "number", optional: true, description: "Origin in a clear area of the board. Give x and y, or an anchor with a relation and a gap." },
	y: { type: "number", optional: true },
	anchor: { type: "string", optional: true, description: "Place the diagram against this existing rectangle, ellipse or diamond instead of absolute coordinates. It keeps the gap from every shape on the board; the answer's side says where it landed." },
	relation: { type: "string", enum: ["below", "rightOf"], optional: true, description: "Where the diagram goes relative to the anchor." },
	gap: { type: "number", optional: true, description: "Space between the anchor and the diagram." },
	alignment: { type: "string", enum: ["start", "center", "end"], optional: true, description: "How the diagram lines up with the anchor; start by default." },
} as const;

const namespaceInput = {
	...destination,
	namespace: { type: "string", description: "The namespace the flowchart was inserted under." },
} as const;

const revisionInput = {
	...namespaceInput,
	source: { type: "string", description: "The whole flowchart source as it should now read, in the Mermaid boardFlowchart takes. Only the differences are patched." },
} as const;

/** Where a board action may draw (ST-08): an agent on its own conversation's
 *  board, the person on a session of this station they name. Station actions
 *  hold broader authority than an agent does, so the destination is fixed
 *  before anything is read or written. */
export async function readDestination(tend: Pick<Tend, "board">, input: { session?: string; board: string }, ctx: ActionProps) {
	const session = ctx.caller.kind === "agent" ? ctx.caller.sessionId : input.session;
	if (!session || (ctx.caller.kind === "agent" && input.session !== undefined && input.session !== session)) {
		throw new Error("Draw on your own session's board; the person names a session of this station.");
	}
	if (!ctx.sessions.some((entry) => entry.id === session)) throw new Error("The session does not belong to this station.");
	if (!input.board.trim()) throw new Error("A board ID is required.");
	const target = { session, board: input.board };
	const answer = await tend.board.read(target);
	if (!("boards" in answer)) throw new Error("Expected full board geometry.");
	const board: BoardReadBoard = answer.boards[input.board] ?? { revision: 0, shapes: [] };
	if (!("shapes" in board)) throw new Error("Expected a full board read, not an unchanged revision.");
	return { target, board };
}

type OriginInput = { x?: number; y?: number; anchor?: string; relation?: RelativePlacementInput["relation"]; gap?: number; alignment?: RelativePlacementInput["alignment"] };

/** Absolute coordinates, or the anchor's geometry and the diagram's own size. Exactly one, complete. */
function originOf(
	input: OriginInput,
	board: BoardReadBoard,
	measure: () => { x: number; y: number; w: number; h: number },
): { x: number; y: number; side?: PlacementSide } {
	const isGiven = (fields: unknown[]) => fields.every((field) => field !== undefined);
	const isAbsent = (fields: unknown[]) => fields.every((field) => field === undefined);
	const absolute = [input.x, input.y];
	const relative = [input.anchor, input.relation, input.gap];
	const isAbsolute = isGiven(absolute) && isAbsent([...relative, input.alignment]);
	const isRelative = isGiven(relative) && isAbsent(absolute);
	if (isAbsolute === isRelative) {
		throw new Error("Give a complete origin: x and y, or an anchor with a relation and a gap — one, not both.");
	}
	if (isAbsolute) return { x: input.x!, y: input.y! };
	/* Measured from an origin of (0,0), so its x/y are how far the drawing reaches
	   back past the origin — a self-cycle bends above and right of its own box. */
	const measured = measure();
	const placed = relativePlacement(board, {
		anchor: input.anchor!,
		relation: input.relation!,
		gap: input.gap!,
		alignment: input.alignment ?? "start",
		size: { w: measured.w, h: measured.h },
	});
	return { x: placed.x - measured.x, y: placed.y - measured.y, side: placed.side };
}

/** What the source said that the drawing does not show — comments,
 *  styling, dotted or thick links — when there is any. */
const unsaidOf = (plan: { unsaid: string[] }): { unsaid?: string[] } => (plan.unsaid.length === 0 ? {} : { unsaid: plan.unsaid });

export const boardActions = {
	boardPlace: {
		access: "context",
		description: "Add a box below or right of an existing box on your session board — use this for any beside, below, under, next-to or right-of request instead of working out x and y for board.patch. Reads current geometry and keeps the gap from every shape, notes, file cards, ink and arrows included; when something is in the way it moves past it, or to the nearest clear side, and answers with the side it used. Never overwrites shapes. Placement is one-time, not a retained constraint. Read the resulting board to check text fitting.",
		input: placementInput,
		run: async (tend: Pick<Tend, "board">, input: InferActionInput<typeof placementInput>, ctx: ActionProps) => {
			const { target, board } = await readDestination(tend, input, ctx);
			if (board.shapes.some((shape) => shape.id === input.id)) throw new Error("The new shape ID already exists.");
			const { basedOnRevision, side, ...geometry } = relativePlacement(board, { ...input, alignment: input.alignment ?? "start", size: { w: input.w, h: input.h } });
			const result = await tend.board.patch({ ...target, ops: [{ op: "add", shape: { id: input.id, kind: input.kind, text: input.text, ...geometry } }] });
			return { basedOnRevision, side, result };
		},
	},
	boardFlowchart: {
		access: "context",
		description: "Insert a simple Mermaid flowchart as editable native boxes and arrows on your session board. Additions only; pick a fresh namespace and clear origin. Existing shape IDs refuse. Read the board after insertion to inspect layout.",
		input: flowchartInput,
		run: async (tend: Pick<Tend, "board">, input: InferActionInput<typeof flowchartInput>, ctx: ActionProps) => {
			const { target, board } = await readDestination(tend, input, ctx);
			const draft = { destination: target, board, namespace: input.namespace };
			const { side, ...origin } = originOf(input, board, () => mermaidFlowchart(input.source, { ...draft, board: { revision: board.revision, shapes: [] }, origin: { x: 0, y: 0 } }).extent);
			const plan = mermaidFlowchart(input.source, { ...draft, origin });
			const result = await tend.board.patch(plan.patch);
			return { basedOnRevision: plan.basedOnRevision, origin: plan.origin, ...(side === undefined ? {} : { side }), ...unsaidOf(plan), result };
		},
	},
	boardFlowchartSource: {
		access: "context",
		description: "Read a flowchart you inserted back as Mermaid source, from the drawing as it is now — nodes first, then edges, one header per diagram — with a list of what the source has no words for (colours, links, hand-routed arrows). Refuses labels it cannot spell and shapes it did not draw; change those with board.patch.",
		input: namespaceInput,
		run: async (tend: Pick<Tend, "board">, input: InferActionInput<typeof namespaceInput>, ctx: ActionProps) => {
			const { board } = await readDestination(tend, input, ctx);
			return { basedOnRevision: board.revision, ...flowchartSource(board, input.namespace) };
		},
	},
	boardFlowchartRevise: {
		access: "context",
		description: "Change a flowchart you inserted by giving its whole source as it should now read. Only what differs is patched: a node that stays keeps the position, size, colour and link it has, an arrow that stays keeps its route, a new node lands beside the nodes that stayed, and what the source drops is removed. A diagram the source gains lands below the drawing; one it loses is removed.",
		input: revisionInput,
		run: async (tend: Pick<Tend, "board">, input: InferActionInput<typeof revisionInput>, ctx: ActionProps) => {
			const { target, board } = await readDestination(tend, input, ctx);
			const plan = reviseFlowchart(input.source, { destination: target, board, namespace: input.namespace });
			if (plan.patch.ops.length === 0) return { basedOnRevision: plan.basedOnRevision, summary: plan.summary, ...unsaidOf(plan), unchanged: true };
			const result = await tend.board.patch(plan.patch);
			return { basedOnRevision: plan.basedOnRevision, summary: plan.summary, ...unsaidOf(plan), result };
		},
	},
} as const;
