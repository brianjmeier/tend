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
	source: { type: "string", description: "Simple flowchart TD or LR, one directed edge per statement; no styles, subgraphs or edge chains." },
	namespace: { type: "string", description: "Unique insertion prefix; collisions refuse instead of overwriting." },
	x: { type: "number", description: "Origin in a clear area of the board." },
	y: { type: "number" },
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
			const plan = mermaidFlowchart(input.source, { destination: target, board, namespace: input.namespace, origin: { x: input.x, y: input.y } });
			const result = await tend.board.patch(plan.patch);
			return { basedOnRevision: plan.basedOnRevision, result };
		},
	},
} as const;
