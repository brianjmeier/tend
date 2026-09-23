/**
 * The board-authoring actions (ST-08): placement beside a shape, a flowchart
 * drawn as native shapes, a flowchart read back and revised as source, and
 * any Mermaid diagram put on the board (BD-53).
 * Tend's own, shipped in `tend/kit` for every station whose agents hold a
 * board: spread `boardActions` into a station's `actions`. They are ordinary
 * actions over `tend.board` — pure over the board's shapes, no model decides
 * a placement, and what they draw is ordinary shapes Tend never interprets.
 */
import type { BoardReadBoard } from "../../../tend/src/handle";
import type { InferActionInput } from "../../../tend/src/action-schema";
import type { ActionProps, Tend } from "../../../tend/src/index";
import { BOARD_MAX_MERMAID_CHARS, BOARD_MAX_SHAPES } from "../../../boards/src/board-geometry";
import { mermaidHeader } from "../../../boards/src/board-mermaid";
import { placeBeside, type PlacementSide, type RelativePlacementInput } from "./relative-placement";
import { identifier, mermaidFlowchart, vacantExtent } from "./mermaid-flowchart";
import { flowchartSource, reviseFlowchart } from "./flowchart-revision";
import { readFlowchart } from "./mermaid-reader";
import { occupiedBy } from "./occupied-space";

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
	source: { type: "string", description: "One or more Mermaid flowcharts (flowchart or graph, TD, TB, BT, LR or RL). Chains, &, labelled, dotted and thick links, --- lines, and box, round, stadium, circle, cylinder and decision nodes are drawn; comments and styling lines are read past and listed in the answer's unsaid. No subgraphs. Each further header starts another diagram, laid out as its own block." },
	namespace: { type: "string", description: "Unique insertion prefix; collisions refuse instead of overwriting." },
	x: { type: "number", optional: true, description: "Origin in a clear area of the board. Give x and y, or an anchor with a relation and a gap." },
	y: { type: "number", optional: true },
	anchor: { type: "string", optional: true, description: "Place the diagram against this existing rectangle, ellipse, diamond or Mermaid diagram instead of absolute coordinates. It keeps the gap from every shape on the board; the answer's side says where it landed." },
	relation: { type: "string", enum: ["below", "rightOf"], optional: true, description: "Where the diagram goes relative to the anchor." },
	gap: { type: "number", optional: true, description: "Space between the anchor and the diagram." },
	alignment: { type: "string", enum: ["start", "center", "end"], optional: true, description: "How the diagram lines up with the anchor; start by default." },
} as const;

/** A diagram shape's box when the caller gives no size (BD-53). */
export const MERMAID_DIAGRAM_SIZE = { w: 640, h: 400 } as const;

/** What every boardMermaid answer says: the kit never loads Mermaid. */
export const MERMAID_NOTE = "Tend cannot check Mermaid syntax. It draws on the person's screen, where an error shows on the shape.";

const mermaidInput = {
	...destination,
	source: { type: "string", description: "Any Mermaid diagram, exactly as you would write it, up to 50,000 characters: sequenceDiagram, erDiagram, classDiagram, stateDiagram-v2, gantt, pie, mindmap, timeline, gitGraph and every other type Mermaid draws. A flowchart (flowchart or graph) becomes native editable boxes and arrows, as boardFlowchart draws it; any other type, or a flowchart the native reader cannot keep whole, becomes one diagram shape that keeps this source. ZenUML is not drawn: its shape says it is not supported." },
	namespace: { type: "string", description: "Unique insertion identity: a letter, then up to 23 letters, digits or underscores. A diagram shape takes it as its id; a native flowchart prefixes its shape ids with it. Collisions refuse instead of overwriting." },
	x: flowchartInput.x,
	y: flowchartInput.y,
	anchor: flowchartInput.anchor,
	relation: flowchartInput.relation,
	gap: flowchartInput.gap,
	alignment: flowchartInput.alignment,
	w: { type: "number", optional: true, description: "A diagram shape's width, 640 by default. A flowchart drawn as native shapes sizes its own boxes." },
	h: { type: "number", optional: true, description: "A diagram shape's height, 400 by default." },
	as: { type: "string", enum: ["diagram"], optional: true, description: "\"diagram\" keeps any source, a flowchart included, as one diagram shape." },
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

/** What the source said that the drawing does not show — comments,
 *  styling, dotted or thick links — when there is any. */
const unsaidOf = (plan: { unsaid: string[] }): { unsaid?: string[] } => (plan.unsaid.length === 0 ? {} : { unsaid: plan.unsaid });

type Target = Awaited<ReturnType<typeof readDestination>>["target"];

/** boardFlowchart's whole body, once: boardMermaid draws a flowchart it
 *  keeps native through exactly this. */
async function drawFlowchart(tend: Pick<Tend, "board">, input: OriginInput & { source: string; namespace: string }, target: Target, board: BoardReadBoard) {
	const draft = { destination: target, board, namespace: input.namespace };
	const { side, ...origin } = originOf(input, board, () => mermaidFlowchart(input.source, { ...draft, board: { revision: board.revision, shapes: [] }, origin: { x: 0, y: 0 } }).extent);
	const plan = mermaidFlowchart(input.source, { ...draft, origin });
	const result = await tend.board.patch(plan.patch);
	return { basedOnRevision: plan.basedOnRevision, origin: plan.origin, ...(side === undefined ? {} : { side }), ...unsaidOf(plan), result };
}

/** Where a Mermaid source goes: native shapes, or one diagram shape — with
 *  the native converter's refusal when it tried and could not keep the
 *  source whole. It reads only the header keyword; a converter reads the
 *  rest. The one routing point BD-54–57 add their converters to. */
export function mermaidRoute(source: string, as?: "diagram"): { kept: "native" } | { kept: "diagram"; because?: string } {
	if (as === "diagram") return { kept: "diagram" };
	const keyword = mermaidHeader(source).keyword;
	if (keyword === undefined || !/^(flowchart|graph)\b/.test(keyword)) return { kept: "diagram" };
	try {
		readFlowchart(source);
		return { kept: "native" };
	} catch (error) {
		return { kept: "diagram", because: error instanceof Error ? error.message : String(error) };
	}
}

/** One diagram shape under the namespace's id, placed the way a flowchart
 *  block is: at the origin given, moved past anything drawn there, or
 *  beside an anchor by its own size. */
async function drawDiagram(tend: Pick<Tend, "board">, input: OriginInput & { source: string; namespace: string; w?: number; h?: number }, target: Target, board: BoardReadBoard) {
	if (!("shapes" in board)) throw new Error("Expected a full board read, not an unchanged revision.");
	const w = input.w ?? MERMAID_DIAGRAM_SIZE.w;
	const h = input.h ?? MERMAID_DIAGRAM_SIZE.h;
	if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) throw new Error("A diagram's w and h must be finite and above 0.");
	if (board.shapes.some((shape) => shape.id === input.namespace)) throw new Error(`Mermaid: shape ID collision: ${input.namespace}. Choose another namespace.`);
	if (board.shapes.length + 1 > BOARD_MAX_SHAPES) throw new Error(`Mermaid: the board already holds ${BOARD_MAX_SHAPES} shapes.`);
	const { side, ...origin } = originOf(input, board, () => ({ x: 0, y: 0, w, h }));
	const at = vacantExtent({ x: origin.x, y: origin.y, w, h }, occupiedBy(board.shapes), "TD");
	const result = await tend.board.patch({ ...target, ops: [{ op: "add", shape: { id: input.namespace, kind: "mermaid", x: at.x, y: at.y, w, h, source: input.source } }] });
	return { basedOnRevision: board.revision, id: input.namespace, x: at.x, y: at.y, w, h, ...(side === undefined ? {} : { side }), result };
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
		description: "Put any Mermaid diagram on your session board. A flowchart becomes native editable boxes and arrows, exactly as boardFlowchart draws them; every other type — sequence, ER, class, state, gantt, pie, mindmap, timeline and the rest — becomes one diagram shape that keeps its source and is drawn by Mermaid on the person's screen. A flowchart the native reader cannot keep whole goes in as a diagram shape too, and the answer's because says why; as: \"diagram\" keeps any flowchart whole. Read a diagram back as its source with board.read, and change it by rewriting that source with board.patch set {id, fields: {source}}. The board image shows a diagram shape only as a labelled box. Tend cannot check Mermaid syntax: an error shows on the shape, to the person.",
		input: mermaidInput,
		run: async (tend: Pick<Tend, "board">, input: InferActionInput<typeof mermaidInput>, ctx: ActionProps) => {
			const length = input.source.length;
			if (length === 0 || length > BOARD_MAX_MERMAID_CHARS) {
				throw new Error(`A Mermaid source holds 1–${BOARD_MAX_MERMAID_CHARS.toLocaleString("en-US")} characters; this one holds ${length.toLocaleString("en-US")}.`);
			}
			if (!identifier.test(input.namespace)) throw new Error("Mermaid: namespace must be a letter followed by up to 23 letters, digits or underscores.");
			const { target, board } = await readDestination(tend, input, ctx);
			const route = mermaidRoute(input.source, input.as);
			if (route.kept === "native") return { kept: "native" as const, ...(await drawFlowchart(tend, input, target, board)), note: MERMAID_NOTE };
			return { ...route, ...(await drawDiagram(tend, input, target, board)), note: MERMAID_NOTE };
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
