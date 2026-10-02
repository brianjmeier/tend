/**
 * The board-authoring actions (ST-08): placement beside a shape, a flowchart
 * drawn as native shapes, a flowchart read back and revised as source, and
 * Supported Mermaid flowcharts, ER, class and state diagrams translated to
 * editable native shapes (BD-60, BD-54, BD-55 and BD-56), and tables laid out
 * on one grid.
 * Tend's own, shipped in `tend/kit` for every station whose agents hold a
 * board: spread `boardActions` into a station's `actions`. They are ordinary
 * actions over `tend.board` — pure over the board's shapes, no model decides
 * a placement, and what they draw is ordinary shapes Tend never interprets.
 */
import type { BoardReadBoard } from "../../../tend/src/handle";
import type { InferActionInput } from "../../../tend/src/action-schema";
import type { ActionProps, Tend } from "../../../tend/src/index";
import { BOARD_COLORS, BOARD_MAX_MERMAID_CHARS } from "../../../boards/src/board-geometry";
import { mermaidHeader, MERMAID_HEADER_KEYWORDS } from "../../../boards/src/board-mermaid";
import { placeBeside, type PlacementSide, type RelativePlacementInput } from "./relative-placement";
import { identifier, mermaidFlowchart } from "./mermaid-flowchart";
import { flowchartSource, reviseFlowchart } from "./flowchart-revision";
import { readFlowchart, statementsOf } from "./mermaid-reader";
import { mermaidEr, readEr } from "./mermaid-er";
import { erSource, reviseEr } from "./mermaid-er-revision";
import { mermaidClass } from "./mermaid-class";
import { readClassDiagram } from "./mermaid-class-reader";
import { classSource, reviseClass } from "./mermaid-class-revision";
import { mermaidState, readStateDiagram } from "./mermaid-state";
import { stateSource, reviseState } from "./mermaid-state-revision";
import { mermaidMindmap, readMindmap } from "./mermaid-mindmap";
import { mindmapSource, reviseMindmap } from "./mermaid-mindmap-revision";
import { planLegacyConversion } from "./legacy-conversion";
import { boardTable } from "./board-table";

const NATIVE_TYPES = "flowchart, graph, erDiagram, classDiagram, stateDiagram-v2, stateDiagram and mindmap";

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
	source: { type: "string", description: "Supported Mermaid flowchart, graph, erDiagram, classDiagram, stateDiagram-v2 or stateDiagram source. Flowcharts, ER entities, classes and states become editable native boxes with bound relationships or transitions. Unsupported constructs or mixed diagram types refuse before changing the board; ordinary comments alone are listed in unsaid." },
	namespace: { type: "string", description: "Unique insertion prefix: a letter, then up to 23 letters, digits or underscores. Native shape IDs derive from it; collisions refuse instead of overwriting." },
	x: flowchartInput.x,
	y: flowchartInput.y,
	anchor: flowchartInput.anchor,
	relation: flowchartInput.relation,
	gap: flowchartInput.gap,
	alignment: flowchartInput.alignment,
} as const;

const tableInput = {
	...destination,
	namespace: { type: "string", description: "The table's id: a letter, then up to 23 letters, digits or underscores. Every cell's shape ID derives from it; collisions refuse instead of overwriting." },
	header: { type: "array", items: "string", description: "One label per column, drawn bold above it." },
	rows: {
		type: "array",
		description: "Each row holds exactly one cell per header column.",
		items: {
			type: "array",
			items: {
				type: "object",
				properties: {
					text: "string",
					color: { type: "string", enum: BOARD_COLORS, optional: true, description: "The cell's state: green fixed or shipped, amber open, brick broken, muted won't fix or aside; absent is ink." },
				},
			},
		},
	},
	widths: { type: "array", items: "number", optional: true, description: "One width per column in board px; absent fits each column to its words. A column never narrows past its longest word." },
	x: flowchartInput.x,
	y: flowchartInput.y,
	anchor: { type: "string", optional: true, description: "Place the table against this existing rectangle, ellipse, diamond or Mermaid diagram instead of absolute coordinates. It keeps the gap from every shape on the board; the answer's side says where it landed." },
	relation: { type: "string", enum: ["below", "rightOf"], optional: true, description: "Where the table goes relative to the anchor." },
	gap: { type: "number", optional: true, description: "Space between the anchor and the table." },
	alignment: { type: "string", enum: ["start", "center", "end"], optional: true, description: "How the table lines up with the anchor; start by default." },
} as const;

const namespaceInput = {
	...destination,
	namespace: { type: "string", description: "The namespace the native Mermaid diagram was inserted under." },
} as const;

const revisionInput = {
	...namespaceInput,
	source: { type: "string", description: "The whole native Mermaid source as it should now read. Only the differences are patched." },
} as const;

const legacyConversionInput = {
	...destination,
	id: { type: "string", description: "The selected legacy Mermaid shape ID." },
	expectedRevision: { type: "number", description: "The exact board revision you observed before asking for conversion. A mismatch refuses without writing." },
} as const;

const isBoardRevisionConflict = (error: unknown, boardId: string, expectedRevision: number): error is Error => {
	if (!(error instanceof Error)) return false;
	const prefix = `The board "${boardId}" is at revision `;
	const suffix = `, not expected revision ${expectedRevision}.`;
	if (!error.message.startsWith(prefix) || !error.message.endsWith(suffix)) return false;
	return /^\d+$/.test(error.message.slice(prefix.length, -suffix.length));
};

/** A session's board as one whole read: its geometry, or an empty board it has not drawn yet — never an unchanged-revision answer. */
export async function readWholeBoard(tend: Pick<Tend, "board">, target: { session: string; board: string }): Promise<Extract<BoardReadBoard, { shapes: unknown }>> {
	const answer = await tend.board.read(target);
	if (!("boards" in answer)) throw new Error("Expected full board geometry.");
	const board: BoardReadBoard = answer.boards[target.board] ?? { revision: 0, shapes: [] };
	if (!("shapes" in board)) throw new Error("Expected a full board read, not an unchanged revision.");
	return board;
}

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
	return { target, board: await readWholeBoard(tend, target) };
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

async function drawEr(tend: Pick<Tend, "board">, input: OriginInput & { source: string; namespace: string }, target: Target, board: BoardReadBoard) {
	const draft = { destination: target, board, namespace: input.namespace };
	const { side, ...origin } = originOf(input, board, () => mermaidEr(input.source, { ...draft, board: { revision: board.revision, shapes: [] }, origin: { x: 0, y: 0 } }).extent);
	const plan = mermaidEr(input.source, { ...draft, origin });
	const result = await tend.board.patch(plan.patch);
	return { basedOnRevision: plan.basedOnRevision, ids: plan.patch.ops.flatMap(op => op.op === "add" ? [op.shape.id] : []), origin: plan.origin, ...(side === undefined ? {} : { side }), ...unsaidOf(plan), result };
}

async function drawClass(tend: Pick<Tend, "board">, input: OriginInput & { source: string; namespace: string }, target: Target, board: BoardReadBoard) {
	const draft = { destination: target, board, namespace: input.namespace };
	const { side, ...origin } = originOf(input, board, () => mermaidClass(input.source, { ...draft, board: { revision: board.revision, shapes: [] }, origin: { x: 0, y: 0 } }).extent);
	const plan = mermaidClass(input.source, { ...draft, origin });
	const result = await tend.board.patch(plan.patch);
	return { basedOnRevision: plan.basedOnRevision, ids: plan.patch.ops.flatMap(op => op.op === "add" ? [op.shape.id] : []), origin: plan.origin, ...(side === undefined ? {} : { side }), ...unsaidOf(plan), result };
}

async function drawState(tend: Pick<Tend, "board">, input: OriginInput & { source: string; namespace: string }, target: Target, board: BoardReadBoard) {
	const draft = { destination: target, board, namespace: input.namespace };
	const { side, ...origin } = originOf(input, board, () => mermaidState(input.source, { ...draft, board: { revision: board.revision, shapes: [] }, origin: { x: 0, y: 0 } }).extent);
	const plan = mermaidState(input.source, { ...draft, origin });
	const result = await tend.board.patch(plan.patch);
	return { basedOnRevision: plan.basedOnRevision, ids: plan.patch.ops.flatMap(op => op.op === "add" ? [op.shape.id] : []), origin: plan.origin, ...(side === undefined ? {} : { side }), ...unsaidOf(plan), result };
}

async function drawMindmap(tend: Pick<Tend, "board">, input: OriginInput & { source: string; namespace: string }, target: Target, board: BoardReadBoard) {
	const draft = { destination: target, board, namespace: input.namespace };
	const { side, ...origin } = originOf(input, board, () => mermaidMindmap(input.source, { ...draft, board: { revision: board.revision, shapes: [] }, origin: { x: 0, y: 0 } }).extent);
	const plan = mermaidMindmap(input.source, { ...draft, origin });
	const result = await tend.board.patch(plan.patch);
	return { basedOnRevision: plan.basedOnRevision, ids: plan.patch.ops.flatMap(op => op.op === "add" ? [op.shape.id] : []), origin: plan.origin, ...(side === undefined ? {} : { side }), ...unsaidOf(plan), result };
}

/** A converter must accept the entire source before any board write. Other
 *  Mermaid types join here as their native converters land. */
export function mermaidRoute(source: string): { converter: "flowchart" | "erDiagram" | "classDiagram" | "stateDiagram-v2" | "mindmap" } {
	const keyword = mermaidHeader(source).keyword;
	// Only a whole statement starts another diagram. A flowchart node such as
	// `erDiagram[Entity] --> B` is ordinary node syntax, not a second header.
	const headers = source.split(/\r\n|\r|\n/).flatMap(line => statementsOf(line.trim())).map(statement => statement.replace(/\s*%%.*$/, "").trim());
	const types = new Set(headers.flatMap(statement => {
		if (/^(flowchart|graph)(?:\s+(?:TD|TB|BT|LR|RL))?$/i.test(statement)) return ["flowchart"];
		if (/^erDiagram$/i.test(statement)) return ["erDiagram"];
		if (/^classDiagram$/i.test(statement)) return ["classDiagram"];
		if (/^stateDiagram(?:-v2)?$/.test(statement)) return ["stateDiagram-v2"];
		if (/^mindmap$/i.test(statement)) return ["mindmap"];
		return [];
	}));
	if (types.size > 1) throw new Error("Mixed Mermaid diagram types cannot become one native Board patch; insert each type separately.");
	if (keyword === "flowchart" || keyword === "graph") {
		const other = headers.find(statement => MERMAID_HEADER_KEYWORDS.some(name =>
			name !== "flowchart" && name !== "graph" && name.toLowerCase() === statement.toLowerCase()));
		if (other !== undefined) throw new Error(`No native ${other} converter inside a flowchart. Insert diagram types separately.`);
	}
	if (keyword === "erDiagram") {
		try { readEr(source); return { converter: "erDiagram" }; }
		catch (error) { throw new Error(`Cannot convert erDiagram to editable shapes: ${error instanceof Error ? error.message : String(error)} Supported today: ${NATIVE_TYPES}.`); }
	}
	if (keyword === "classDiagram") {
		try { readClassDiagram(source); return { converter: "classDiagram" }; }
		catch (error) { throw new Error(`Cannot convert classDiagram to editable shapes: ${error instanceof Error ? error.message : String(error)} Supported today: ${NATIVE_TYPES}.`); }
	}
	if (keyword === "stateDiagram-v2" || keyword === "stateDiagram") {
		try { readStateDiagram(source); return { converter: "stateDiagram-v2" }; }
		catch (error) { throw new Error(`Cannot convert ${keyword} to editable shapes: ${error instanceof Error ? error.message : String(error)} Supported today: ${NATIVE_TYPES}.`); }
	}
	if (keyword?.toLowerCase() === "mindmap") {
		try { readMindmap(source); return { converter: "mindmap" }; }
		catch (error) { throw new Error(`Cannot convert mindmap to editable shapes: ${error instanceof Error ? error.message : String(error)} Supported today: ${NATIVE_TYPES}.`); }
	}
	if (keyword === undefined || !/^(flowchart|graph)\b/i.test(keyword)) {
		throw new Error(`No native ${keyword ?? "Mermaid"} converter yet. Supported today: ${NATIVE_TYPES}.`);
	}
	try {
		readFlowchart(source);
		return { converter: "flowchart" };
	} catch (error) {
		throw new Error(`Cannot convert flowchart to editable shapes: ${error instanceof Error ? error.message : String(error)} Supported today: ${NATIVE_TYPES}.`);
	}
}

const nativeTypeOf = (board: BoardReadBoard, namespace: string): "flowchart" | "erDiagram" | "classDiagram" | "stateDiagram-v2" | "mindmap" => {
	if (!("shapes" in board)) throw new Error("A full board read is required.");
	const owned = board.shapes.filter(shape => shape.id.startsWith(`${namespace}:`));
	if (owned.length === 0) throw new Error(`Nothing is drawn under ${namespace}; insert native Mermaid first.`);
	const erPrefix = `${namespace}:0:er:`;
	const classPrefix = `${namespace}:0:class:`;
	const classRelationPrefix = `${namespace}:0:relation:`;
	const er = owned.some(shape => shape.id.startsWith(erPrefix));
	if (er && owned.some(shape => !shape.id.startsWith(erPrefix))) throw new Error(`Mixed native diagram shapes stand under ${namespace}; change them with board.patch.`);
	const classDiagram = owned.some(shape => shape.id.startsWith(classPrefix) || shape.id.startsWith(classRelationPrefix));
	if (classDiagram && owned.some(shape => !shape.id.startsWith(classPrefix) && !shape.id.startsWith(classRelationPrefix)))
		throw new Error(`Mixed native diagram shapes stand under ${namespace}; change them with board.patch.`);
	const isState = (id: string) => /^(0|[1-9]\d*):state:(TB|BT|LR|RL):/.test(id.slice(namespace.length + 1));
	const stateDiagram = owned.some(shape => isState(shape.id));
	if (stateDiagram && owned.some(shape => !isState(shape.id)))
		throw new Error(`Mixed native diagram shapes stand under ${namespace}; change them with board.patch.`);
	const mindmap = owned.some(shape => shape.id.startsWith(`${namespace}:node:`) || shape.id.startsWith(`${namespace}:edge:`));
	if (mindmap && owned.some(shape => !shape.id.startsWith(`${namespace}:node:`) && !shape.id.startsWith(`${namespace}:edge:`)))
		throw new Error(`Mixed native diagram shapes stand under ${namespace}; change them with board.patch.`);
	return er ? "erDiagram" : classDiagram ? "classDiagram" : stateDiagram ? "stateDiagram-v2" : mindmap ? "mindmap" : "flowchart";
};

type NativeMermaidType = ReturnType<typeof nativeTypeOf>;

function sourceOfNativeType(type: NativeMermaidType, board: BoardReadBoard, namespace: string) {
	switch (type) {
		case "erDiagram": return erSource(board, namespace);
		case "classDiagram": return classSource(board, namespace);
		case "stateDiagram-v2": return stateSource(board, namespace);
		case "mindmap": return mindmapSource(board, namespace);
		case "flowchart": return flowchartSource(board, namespace);
	}
}

function reviseNativeType(type: NativeMermaidType, source: string, input: { destination: Target; board: BoardReadBoard; namespace: string }) {
	switch (type) {
		case "erDiagram": return reviseEr(source, input);
		case "classDiagram": return reviseClass(source, input);
		case "stateDiagram-v2": return reviseState(source, input);
		case "mindmap": return reviseMindmap(source, input);
		case "flowchart": return reviseFlowchart(source, input);
	}
}

const sourceAt = async (tend: Pick<Tend, "board">, input: InferActionInput<typeof namespaceInput>, ctx: ActionProps) => {
	const { board } = await readDestination(tend, input, ctx);
	const type = nativeTypeOf(board, input.namespace);
	return { type, basedOnRevision: board.revision, ...sourceOfNativeType(type, board, input.namespace) };
};

const reviseAt = async (tend: Pick<Tend, "board">, input: InferActionInput<typeof revisionInput>, ctx: ActionProps) => {
	const route = mermaidRoute(input.source);
	const { target, board } = await readDestination(tend, input, ctx);
	const type = nativeTypeOf(board, input.namespace);
	if (route.converter !== type) throw new Error(`The ${input.namespace} namespace holds ${type}; revise it with ${type} source.`);
	const plan = reviseNativeType(type, input.source, { destination: target, board, namespace: input.namespace });
	if (plan.patch.ops.length === 0) return { type, basedOnRevision: plan.basedOnRevision, summary: plan.summary, ...unsaidOf(plan), unchanged: true };
	const result = await tend.board.patch(plan.patch);
	return { type, basedOnRevision: plan.basedOnRevision, summary: plan.summary, ...unsaidOf(plan), result };
};

export const boardActions = {
	boardConvertLegacy: {
		access: "station",
		description: "Convert one existing Mermaid block to native editable shapes, only when its whole source is expressible without loss. Supply the exact board revision you read. One revision-guarded patch replaces the old block. If the source has comments or a whole-block link with no unambiguous native meaning, conversion refuses so the person can decide explicitly in the board UI.",
		input: legacyConversionInput,
		run: async (tend: Pick<Tend, "board">, input: InferActionInput<typeof legacyConversionInput>, ctx: ActionProps) => {
			const { target, board } = await readDestination(tend, input, ctx);
			if (input.expectedRevision !== board.revision) {
				return { status: "stale" as const, currentRevision: board.revision, reason: "The board changed; read it again before retrying conversion." };
			}
			const legacy = board.shapes.find(shape => shape.id === input.id);
			if (legacy === undefined || legacy.kind !== "mermaid") throw new Error(`The legacy Mermaid block "${input.id}" no longer stands; read the current board before retrying.`);
			const plan = planLegacyConversion({
				board,
				target,
				id: input.id,
				expectedSource: legacy.source,
				expectedRevision: input.expectedRevision,
			});
			try {
				const result = await tend.board.patch(plan.patch);
				return { status: "converted" as const, type: plan.type, ids: plan.ids, origin: plan.origin, unsaid: plan.unsaid, result };
			} catch (error) {
				if (!isBoardRevisionConflict(error, target.board, input.expectedRevision)) throw error;
				const current = await tend.board.read(target).catch(() => {
					throw new Error("The board revision changed during conversion, and its current state could not be read. Read the board before retrying.");
				});
				const latest = "boards" in current ? current.boards[target.board] : undefined;
				return {
					status: "stale" as const,
					currentRevision: latest?.revision,
					reason: latest !== undefined && "shapes" in latest && !latest.shapes.some(shape => shape.id === input.id)
						? "The original block is no longer present; inspect the board before retrying."
						: "The board changed during conversion; the original block was left untouched. Read it again before retrying.",
				};
			}
		},
	},
	boardPlace: {
		access: "station",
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
		access: "station",
		description: "Insert a simple Mermaid flowchart as editable native boxes and arrows on your session board. Additions only; pick a fresh namespace and clear origin. Existing shape IDs refuse. Read the board after insertion to inspect layout.",
		input: flowchartInput,
		run: async (tend: Pick<Tend, "board">, input: InferActionInput<typeof flowchartInput>, ctx: ActionProps) => {
			const { target, board } = await readDestination(tend, input, ctx);
			return drawFlowchart(tend, input, target, board);
		},
	},
	boardMermaid: {
		access: "station",
		description: "Translate supported Mermaid flowchart, graph, erDiagram, classDiagram, stateDiagram-v2, stateDiagram or mindmap source into editable Board shapes. Mindmap nodes become boxes or text, with bound lines between parent and child. ER entities, classes and states become boxes; class relations retain both arrow ends and dashed strokes, while state transitions become bound arrows. Unsupported or mixed types and constructs refuse before any write. Pick a fresh namespace; use boardMermaidSource and boardMermaidRevise to read and revise the native drawing.",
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
			if (route.converter === "erDiagram") return { kept: "native" as const, ...(await drawEr(tend, input, target, board)) };
			if (route.converter === "classDiagram") return { kept: "native" as const, ...(await drawClass(tend, input, target, board)) };
			if (route.converter === "stateDiagram-v2") return { kept: "native" as const, ...(await drawState(tend, input, target, board)) };
			return { kept: "native" as const, ...(await drawMindmap(tend, input, target, board)) };
		},
	},
	boardTable: {
		access: "station",
		description: "Draw a table — a finding ledger, a case-by-option matrix, any comparison — as native shapes on one aligned grid: bold header labels over boxed cells, each column as wide as its words, each row as tall as its tallest cell. Colour a cell for its state. Use this for comparisons instead of drawing a grid with board.patch or an html shape. Additions only; pick a fresh namespace. Refuses past the board's shape and patch bounds rather than cutting rows.",
		input: tableInput,
		run: async (tend: Pick<Tend, "board">, input: InferActionInput<typeof tableInput>, ctx: ActionProps) => {
			const { target, board } = await readDestination(tend, input, ctx);
			const table = {
				destination: target, board, namespace: input.namespace, header: input.header,
				rows: input.rows.map(row => row.map(cell => cell.color === undefined ? cell.text : { text: cell.text, color: cell.color })),
				widths: input.widths ?? "fit" as const,
			};
			const { side, ...origin } = originOf(input, board, () => boardTable({ ...table, board: { revision: board.revision, shapes: [] }, origin: { x: 0, y: 0 } }).extent);
			const plan = boardTable({ ...table, origin });
			const result = await tend.board.patch(plan.patch);
			return { basedOnRevision: plan.basedOnRevision, ids: plan.patch.ops.flatMap(op => op.op === "add" ? [op.shape.id] : []), origin: plan.origin, ...(side === undefined ? {} : { side }), result };
		},
	},
	boardMermaidSource: {
		access: "station",
		description: "Read a native Mermaid namespace back as canonical flowchart, erDiagram, classDiagram, stateDiagram-v2 or mindmap source from its editable Board shapes. The answer names its type and lists hand changes the source cannot say. Unspellable shapes refuse and name board.patch.",
		input: namespaceInput,
		run: sourceAt,
	},
	boardMermaidRevise: {
		access: "station",
		description: "Revise a native flowchart, erDiagram, classDiagram, stateDiagram-v2 or mindmap namespace from its whole new source. Only differences are patched; existing shapes keep hand position, colour, links and routes. A mismatched type or unspellable hand edit refuses before writing.",
		input: revisionInput,
		run: reviseAt,
	},
	boardFlowchartSource: {
		access: "station",
		description: "Alias of boardMermaidSource for existing callers: read a native flowchart, erDiagram, classDiagram, stateDiagram-v2 or mindmap namespace from the shapes it holds now. Hand changes the source cannot say are listed beside it; unspellable shapes refuse.",
		input: namespaceInput,
		run: async (tend: Pick<Tend, "board">, input: InferActionInput<typeof namespaceInput>, ctx: ActionProps) => {
			const { type: _type, ...answer } = await sourceAt(tend, input, ctx);
			return answer;
		},
	},
	boardFlowchartRevise: {
		access: "station",
		description: "Alias of boardMermaidRevise for existing callers: revise a native flowchart, erDiagram, classDiagram, stateDiagram-v2 or mindmap namespace from its whole new source. Only the difference is patched; hand position, colour, links and routes survive.",
		input: revisionInput,
		run: async (tend: Pick<Tend, "board">, input: InferActionInput<typeof revisionInput>, ctx: ActionProps) => {
			const { type: _type, ...answer } = await reviseAt(tend, input, ctx);
			return answer;
		},
	},
} as const;
