import type { ActionProps, BoardReadBoard, InferActionInput, Tend } from "tend";
import { relativePlacement } from "./board-authoring/relative-placement";
import { mermaidFlowchart } from "./board-authoring/mermaid-flowchart";

const destination = {
	board: { type: "string", description: "Session board ID." },
	session: { type: "string", optional: true, description: "Users must select a session of this context. Agents omit this to use their own session." },
} as const;

const placementInput = {
	...destination,
	id: { type: "string", description: "New shape ID; existing IDs are refused." },
	kind: { type: "string", enum: ["rect", "ellipse", "diamond"] },
	text: { type: "string" },
	anchor: { type: "string", description: "Existing rectangle, ellipse or diamond ID." },
	relation: { type: "string", enum: ["below", "rightOf"] },
	gap: { type: "number" },
	alignment: { type: "string", enum: ["start", "center", "end"] },
	w: { type: "number" },
	h: { type: "number" },
} as const;

const flowchartInput = {
	...destination,
	source: { type: "string", description: "One or more flowchart TD or LR diagrams, one directed edge per statement; no styles, subgraphs or edge chains. Each further flowchart header starts another diagram, laid out as its own block." },
	namespace: { type: "string", description: "Unique insertion prefix; collisions refuse instead of overwriting." },
	x: { type: "number", optional: true, description: "Origin in a clear area of the board. Give x and y, or an anchor with a relation and a gap." },
	y: { type: "number", optional: true },
	anchor: { type: "string", optional: true, description: "Place the diagram against this existing rectangle, ellipse or diamond instead of absolute coordinates." },
	relation: { type: "string", enum: ["below", "rightOf"], optional: true, description: "Where the diagram goes relative to the anchor." },
	gap: { type: "number", optional: true, description: "Space between the anchor and the diagram." },
	alignment: { type: "string", enum: ["start", "center", "end"], optional: true, description: "How the diagram lines up with the anchor; start by default." },
} as const;

/** Context actions hold broader authority than agents: constrain the destination before reading or writing. */
async function readDestination(tend: Pick<Tend, "board">, input: { session?: string; board: string }, ctx: ActionProps) {
	const session = ctx.caller.kind === "agent" ? ctx.caller.sessionId : input.session;
	if (!session || (ctx.caller.kind === "agent" && input.session !== undefined && input.session !== session)) {
		throw new Error("Select your own session board; users must name a session of this context.");
	}
	if (!ctx.sessions.some((entry) => entry.id === session)) throw new Error("The session does not belong to this context.");
	if (!input.board.trim()) throw new Error("A board ID is required.");
	const target = { session, board: input.board };
	const answer = await tend.board.read(target);
	if (!("boards" in answer)) throw new Error("Expected full board geometry.");
	const board: BoardReadBoard = answer.boards[input.board] ?? { revision: 0, shapes: [] };
	if (!("shapes" in board)) throw new Error("Expected a full board read, not an unchanged revision.");
	return { target, board };
}

/** Absolute coordinates, or the anchor's geometry and the diagram's own extent. Exactly one. */
function originOf(
	input: { x?: number; y?: number; anchor?: string; relation?: string; gap?: number; alignment?: string },
	board: BoardReadBoard,
	extentAt: (origin: { x: number; y: number }) => { w: number; h: number },
): { x: number; y: number } {
	const absolute = input.x !== undefined || input.y !== undefined;
	const relative = input.anchor !== undefined || input.relation !== undefined || input.gap !== undefined;
	if (absolute === relative) throw new Error("Give an origin x and y, or an anchor with a relation and a gap — not both.");
	if (absolute) {
		if (input.x === undefined || input.y === undefined) throw new Error("An absolute origin needs both x and y.");
		return { x: input.x, y: input.y };
	}
	if (input.anchor === undefined || input.relation === undefined || input.gap === undefined) {
		throw new Error("A relative origin needs an anchor, a relation and a gap.");
	}
	const size = extentAt({ x: 0, y: 0 });
	const placed = relativePlacement(board, {
		anchor: input.anchor,
		relation: input.relation as "below" | "rightOf",
		gap: input.gap,
		alignment: (input.alignment ?? "start") as "start" | "center" | "end",
		size,
	});
	return { x: placed.x, y: placed.y };
}

export const boardActions = {
	boardPlace: {
		access: "context",
		description: "Add a box below or right of an existing box on your session board. Reads current geometry; never overwrites shapes. Placement is one-time, not a retained constraint. Read the resulting board to check text fitting.",
		input: placementInput,
		run: async (tend: Pick<Tend, "board">, input: InferActionInput<typeof placementInput>, ctx: ActionProps) => {
			const { target, board } = await readDestination(tend, input, ctx);
			if (board.shapes.some((shape) => shape.id === input.id)) throw new Error("The new shape ID already exists.");
			const { basedOnRevision, ...geometry } = relativePlacement(board, { ...input, size: { w: input.w, h: input.h } });
			const result = await tend.board.patch({ ...target, ops: [{ op: "add", shape: { id: input.id, kind: input.kind, text: input.text, ...geometry } }] });
			return { basedOnRevision, result };
		},
	},
	boardFlowchart: {
		access: "context",
		description: "Insert a simple Mermaid flowchart as editable native boxes and arrows on your session board. Additions only; pick a fresh namespace and clear origin. Existing shape IDs refuse. Read the board after insertion to inspect layout.",
		input: flowchartInput,
		run: async (tend: Pick<Tend, "board">, input: InferActionInput<typeof flowchartInput>, ctx: ActionProps) => {
			const { target, board } = await readDestination(tend, input, ctx);
			const draft = { destination: target, board, namespace: input.namespace };
			const origin = originOf(input, board, (at) => mermaidFlowchart(input.source, { ...draft, origin: at }).extent);
			const plan = mermaidFlowchart(input.source, { ...draft, origin });
			const result = await tend.board.patch(plan.patch);
			return { basedOnRevision: plan.basedOnRevision, origin, result };
		},
	},
} as const;
