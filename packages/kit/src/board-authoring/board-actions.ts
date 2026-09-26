/**
 * The board-authoring actions (ST-08): placement beside a shape, a flowchart
 * drawn as native shapes, a flowchart read back and revised as source, and
 * Mermaid flowcharts translated to editable native shapes (BD-60).
 * Tend's own, shipped in `tend/kit` for every station whose agents hold a
 * board: spread `boardActions` into a station's `actions`. They are ordinary
 * actions over `tend.board` — pure over the board's shapes, no model decides
 * a placement, and what they draw is ordinary shapes Tend never interprets.
 */
import type { BoardReadBoard } from "../../../tend/src/handle";
import type { InferActionInput } from "../../../tend/src/action-schema";
import type { ActionProps, Tend } from "../../../tend/src/index";
import { BOARD_MAX_MERMAID_CHARS } from "../../../boards/src/board-geometry";
import { mermaidHeader } from "../../../boards/src/board-mermaid";
import { placeBeside, type PlacementSide, type RelativePlacementInput } from "./relative-placement";
import { identifier, mermaidFlowchart } from "./mermaid-flowchart";
import { flowchartSource, reviseFlowchart } from "./flowchart-revision";
import { readFlowchart } from "./mermaid-reader";

const destination = {
	board: { type: "string", description: "The board's id (b-… in the board delta), never its name." },
	session: { type: "string", optional: true, description: "Agents omit this: they draw on their own conversation's board. The person names a session of this station." },
} as const;

const placementInput = {
	...destination,
	id: { type: "string", description: "New shape ID; existing IDs are refused." },
	kind: { type: "string", enum: ["rect", "ellipse", "diamond"] },
	text: { type: "string" },
	anchor: { type: "string", description: "Existing rectangle, ellipse, diamond or Mermaid diagram ID." },
	relation: { type: "string", enum: ["below", "rightOf"] },
	gap: { type: "number" },
	alignment: { type: "string", enum: ["start", "center", "end"], optional: true, description: "How the box lines up with the anchor; start by default." },
	w: { type: "number" },
	h: { type: "number" },
} as const;

const flowchartInput = {
	...destination,
	source: { type: "string", description: "One or more Mermaid flowcharts (flowchart or graph, TD, TB, BT, LR or RL). Chains, &, labelled --> links, --- lines, and box, round, stadium, circle, cylinder and decision nodes are drawn. Ordinary comments are listed in unsaid. Styling, click actions, directives, dotted or thick links, and subgraphs refuse before writing. Each further header starts another diagram, laid out as its own block." },
	namespace: { type: "string", description: "Unique insertion prefix; collisions refuse instead of overwriting." },
	x: { type: "number", optional: true, description: "Origin in a clear area of the board. Give x and y, or an anchor with a relation and a gap." },
	y: { type: "number", optional: true },
	anchor: { type: "string", optional: true, description: "Place the diagram against this existing rectangle, ellipse, diamond or Mermaid diagram instead of absolute coordinates. It keeps the gap from every shape on the board; the answer's side says where it landed." },
	relation: { type: "string", enum: ["below", "rightOf"], optional: true, description: "Where the diagram goes relative to the anchor." },
	gap: { type: "number", optional: true, description: "Space between the anchor and the diagram." },
	alignment: { type: "string", enum: ["start", "center", "end"], optional: true, description: "How the diagram lines up with the anchor; start by default." },
} as const;

const mermaidInput = {
	...destination,
	source: { type: "string", description: "Mermaid flowchart or graph in the supported native subset: TD, TB, BT, LR or RL; labelled boxes and links, chains and comments. Other diagram types and unsupported constructs refuse without changing the board." },
	namespace: { type: "string", description: "Unique insertion prefix: a letter, then up to 23 letters, digits or underscores. Native shape IDs derive from it; collisions refuse instead of overwriting." },
	x: flowchartInput.x,
	y: flowchartInput.y,
	anchor: flowchartInput.anchor,
	relation: flowchartInput.relation,
	gap: flowchartInput.gap,
	alignment: flowchartInput.alignment,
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
	const placed = placeBeside(board, {
		anchor: input.anchor!,
		relation: input.relation!,
		gap: input.gap!,
		alignment: input.alignment ?? "start",
		size: { w: measured.w, h: measured.h },
	});
	return { x: placed.x - measured.x, y: placed.y - measured.y, side: placed.side };
}

/** Nonvisual source comments the drawing does not show, when there are any. */
const unsaidOf = (plan: { unsaid: string[] }): { unsaid?: string[] } => (plan.unsaid.length === 0 ? {} : { unsaid: plan.unsaid });

type Target = Awaited<ReturnType<typeof readDestination>>["target"];

/** boardFlowchart's whole body, once: boardMermaid draws a flowchart it
 *  keeps native through exactly this. */
async function drawFlowchart(tend: Pick<Tend, "board">, input: OriginInput & { source: string; namespace: string }, target: Target, board: BoardReadBoard) {
	const draft = { destination: target, board, namespace: input.namespace };
	const { side, ...origin } = originOf(input, board, () => mermaidFlowchart(input.source, { ...draft, board: { revision: board.revision, shapes: [] }, origin: { x: 0, y: 0 } }).extent);
	const plan = mermaidFlowchart(input.source, { ...draft, origin });
	const result = await tend.board.patch(plan.patch);
	return { basedOnRevision: plan.basedOnRevision, ids: plan.patch.ops.flatMap((op) => op.op === "add" ? [op.shape.id] : []), origin: plan.origin, ...(side === undefined ? {} : { side }), ...unsaidOf(plan), result };
}

/** A converter must accept the entire source before any board write. Other
 *  Mermaid types join here as their native converters land. */
export function mermaidRoute(source: string): { converter: "flowchart" } {
	const keyword = mermaidHeader(source).keyword;
	if (keyword === undefined || !/^(flowchart|graph)\b/i.test(keyword)) {
		throw new Error(`No native ${keyword ?? "Mermaid"} converter yet. Supported today: flowchart and graph.`);
	}
	try {
		readFlowchart(source);
		return { converter: "flowchart" };
	} catch (error) {
		throw new Error(`Cannot convert flowchart to editable shapes: ${error instanceof Error ? error.message : String(error)} Supported today: flowchart and graph.`);
	}
}

export const boardActions = {
	boardPlace: {
		access: "context",
		description: "Add a box below or right of an existing box on your session board — use this for any beside, below, under, next-to or right-of request instead of working out x and y for board.patch. Reads current geometry and keeps the gap from every shape, notes, file cards, ink and arrows included; when something is in the way it moves past it, or to the nearest clear side, and answers with the side it used. Never overwrites shapes. Placement is one-time, not a retained constraint. Read the resulting board to check text fitting.",
		input: placementInput,
		run: async (tend: Pick<Tend, "board">, input: InferActionInput<typeof placementInput>, ctx: ActionProps) => {
			const { target, board } = await readDestination(tend, input, ctx);
			if (board.shapes.some((shape) => shape.id === input.id)) throw new Error("The new shape ID already exists.");
			const { basedOnRevision, side, ...geometry } = placeBeside(board, { ...input, alignment: input.alignment ?? "start", size: { w: input.w, h: input.h } });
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
			return drawFlowchart(tend, input, target, board);
		},
	},
	boardMermaid: {
		access: "context",
		description: "Translate a supported Mermaid flowchart or graph into separate editable Board boxes and bound arrows. Unsupported diagram types or flowchart constructs refuse before any write. Pick a fresh namespace; existing IDs collide. Read the board for native geometry, or use boardFlowchartSource and boardFlowchartRevise for supported source revisions.",
		input: mermaidInput,
		run: async (tend: Pick<Tend, "board">, input: InferActionInput<typeof mermaidInput>, ctx: ActionProps) => {
			const length = input.source.length;
			if (length === 0 || length > BOARD_MAX_MERMAID_CHARS) {
				throw new Error(`A Mermaid source holds 1–${BOARD_MAX_MERMAID_CHARS.toLocaleString("en-US")} characters; this one holds ${length.toLocaleString("en-US")}.`);
			}
			if (!identifier.test(input.namespace)) throw new Error("Mermaid: namespace must be a letter followed by up to 23 letters, digits or underscores.");
			const { target, board } = await readDestination(tend, input, ctx);
			const route = mermaidRoute(input.source);
			if (route.converter === "flowchart") return { kept: "native" as const, ...(await drawFlowchart(tend, input, target, board)) };
			const missing: never = route.converter;
			throw new Error(`No native ${missing} converter yet.`);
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
