// workflow-board.ts — what Workers draws on the Worker's board for a workflow
// (workflows design v3 §3, R2.7). The rules, countable:
//
//  1. Workers writes a NODE shape's `link` and `color`, nothing else of it.
//  2. One arrow per (from, to) pair, ever — the board's own when Brian or the
//     agent drew one, else the one Workers adds — bound to shape ids,
//     `route: "auto"`, text from { went, spawned }.
//  3. Node colour: `muted` unvisited · `accent` occupied · `green` passed ·
//     `brick` a stay whose outcome starts with "fail".
//  4. Arrow colour: `green` a board arrow that was taken · `amber` an arrow
//     Workers drew; an untaken board arrow is not touched. A taken arrow
//     keeps its text.
//  5. Workers never writes text Brian typed, positions or sizes, and never
//     removes a shape it did not add. Its OWN shapes — the frame around the
//     nodes and the owner card beside it (v4 §3) — it may move or remove,
//     and never adds back once Brian removed them (`record.frame`,
//     `record.ownerCard` say `"removed"`; a shape gone from the board with
//     the record still naming it is Brian's removal, left alone).
//  2, amended (v4 §2): at `define`, an arrow with no text of Brian's on a
//     `spawn` or `send` edge gets its via as text; a `move` arrow stays bare;
//     a taken arrow keeps its text.
import type { BoardOp, BoardReadBoard, Tend } from "tend";

import { edgeVia, workflowName } from "./workflow-plan";
import { sessionHash, standingIn, type OwnShape, type Traversal, type WorkflowEdge, type WorkflowNode, type WorkflowRecord } from "./workflow-record";

type Board = Extract<BoardReadBoard, { shapes: unknown }>;
export type BoardShape = Board["shapes"][number];
export type BoardColor = NonNullable<BoardShape["color"]>;

const isFailure = (outcome: string | undefined): boolean => outcome !== undefined && /^fail/i.test(outcome);

/** Rule 3. */
export const nodeColour = (node: WorkflowNode): BoardColor => {
	if (node.occupants.length > 0) return "accent";
	if (node.passed.some((entry) => isFailure(entry.outcome))) return "brick";
	if (node.passed.length > 0) return "green";
	return "muted";
};

/** Rule 4: null when the arrow is left alone. */
export const edgeColour = (edge: WorkflowEdge): BoardColor | null => {
	if (edge.drawn === "workers") return "amber";
	if (edge.taken.length > 0) return "green";
	return null;
};

/** Rule 2: the arrow Workers adds for a move nobody drew. */
export const arrowShapeId = (record: WorkflowRecord, from: string, to: string): string => `wf-${sessionHash(record.owner)}-${from}-${to}`;

export const workersArrow = (record: WorkflowRecord, from: WorkflowNode, to: WorkflowNode, text: Traversal): BoardShape => ({
	id: arrowShapeId(record, from.id, to.id),
	kind: "arrow",
	from: from.shape,
	to: to.shape,
	route: "auto",
	text,
	color: "amber",
});

const colourOf = (shape: BoardShape): BoardColor => shape.color ?? "ink";

const nodeOps = (node: WorkflowNode, shape: BoardShape): BoardOp[] => {
	const colour = nodeColour(node);
	const occupant = node.occupants[node.occupants.length - 1];
	return [
		...(colourOf(shape) === colour ? [] : [{ op: "set" as const, id: node.shape, fields: { color: colour } }]),
		...(occupant === undefined && shape.link !== undefined ? [{ op: "unlink" as const, id: node.shape }] : []),
		...(occupant !== undefined && shape.link?.session !== occupant ? [{ op: "link" as const, id: node.shape, session: occupant }] : []),
	];
};

/** Rule 2, amended: the via as an arrow's text when Brian left it none and the crossing is not a plain move. */
const viaTextOps = (edge: WorkflowEdge, shape: BoardShape): BoardOp[] => {
	const via = edgeVia(edge);
	const text = "text" in shape ? shape.text : undefined;
	return via === "move" || (text !== undefined && text.length > 0) ? [] : [{ op: "set", id: edge.shape, fields: { text: via } }];
};

const edgeOps = (record: WorkflowRecord, edge: WorkflowEdge, from: WorkflowNode, to: WorkflowNode, shape: BoardShape | undefined): BoardOp[] => {
	if (shape === undefined) return edge.drawn === "workers" ? [{ op: "add", shape: workersArrow(record, from, to, edge.text ?? "went") }] : [];
	const colour = edgeColour(edge);
	return [
		...(colour === null || colourOf(shape) === colour ? [] : [{ op: "set" as const, id: edge.shape, fields: { color: colour } }]),
		...viaTextOps(edge, shape),
	];
};

/* ————— Workers' own shapes: the frame and the owner card (v4 §3) ————— */

type Box = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

export const frameShapeId = (record: Pick<WorkflowRecord, "owner">): string => `wf-${sessionHash(record.owner)}-frame`;
/** The frame's caption: a text at its top-left corner — a rect centres its own text, under the boxes. */
export const captionShapeId = (record: Pick<WorkflowRecord, "owner">): string => `wf-${sessionHash(record.owner)}-caption`;
export const ownerShapeId = (record: Pick<WorkflowRecord, "owner">): string => `wf-${sessionHash(record.owner)}-owner`;

/** The room the frame leaves around the node boxes, and where the owner card stands. */
export const FRAME_PAD = 28;
export const OWNER_CARD = { w: 168, h: 56, gap: 24 } as const;

const isBox = (shape: BoardShape): shape is BoardShape & Box => "w" in shape && "h" in shape && "x" in shape && "y" in shape;

/** The node boxes' union plus padding; null when no node box is on the board. */
export const frameBounds = (record: WorkflowRecord, board: Board): Box | null => {
	const boxes = record.nodes.flatMap((node) => {
		const shape = board.shapes.find((candidate) => candidate.id === node.shape);
		return shape !== undefined && isBox(shape) ? [shape] : [];
	});
	if (boxes.length === 0) return null;
	const left = Math.min(...boxes.map((box) => box.x)) - FRAME_PAD;
	const top = Math.min(...boxes.map((box) => box.y)) - FRAME_PAD;
	const right = Math.max(...boxes.map((box) => box.x + box.w)) + FRAME_PAD;
	const bottom = Math.max(...boxes.map((box) => box.y + box.h)) + FRAME_PAD;
	return { x: left, y: top, w: right - left, h: bottom - top };
};

export const frameShape = (record: WorkflowRecord, bounds: Box): BoardShape => ({ id: frameShapeId(record), kind: "rect", ...bounds, color: "muted" });

/** Where the caption stands inside the frame. */
export const CAPTION_INSET = { x: 12, y: 6 } as const;
export const captionAt = (frame: Box): { readonly x: number; readonly y: number } => ({ x: frame.x + CAPTION_INSET.x, y: frame.y + CAPTION_INSET.y });
export const captionShape = (record: WorkflowRecord, frame: Box): BoardShape => ({ id: captionShapeId(record), kind: "text", ...captionAt(frame), text: workflowName(record), color: "muted", size: "s" });

/** The owner card's place: beside the frame, under its left edge — where a desk's board still shows it. */
export const ownerBox = (frame: Box): Box => ({ x: frame.x, y: frame.y + frame.h + OWNER_CARD.gap, w: OWNER_CARD.w, h: OWNER_CARD.h });

export const ownerShape = (record: WorkflowRecord, frame: Box): BoardShape => ({ id: ownerShapeId(record), kind: "rect", ...ownerBox(frame), text: "owner", color: "muted" });

const sameBox = (a: Box, b: Box): boolean => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** The frame and its caption: added behind everything at first, re-fitted
 *  to the boxes on every draw, never added back once removed. */
export const frameOps = (record: WorkflowRecord, board: Board): BoardOp[] => {
	if (record.frame === "removed") return [];
	const bounds = frameBounds(record, board);
	if (bounds === null) return [];
	const existing = board.shapes.find((shape) => shape.id === frameShapeId(record));
	if (existing === undefined) {
		if (record.frame !== undefined) return [];
		return [
			{ op: "add", shape: frameShape(record, bounds), at: 0 },
			{ op: "add", shape: captionShape(record, bounds), at: 1 },
		];
	}
	const caption = board.shapes.find((shape) => shape.id === captionShapeId(record));
	const at = captionAt(bounds);
	const captionStands = caption !== undefined && "x" in caption && caption.x === at.x && caption.y === at.y && "text" in caption && caption.text === workflowName(record);
	return [
		...(isBox(existing) && sameBox(existing, bounds) ? [] : [{ op: "set" as const, id: existing.id, fields: { ...bounds } }]),
		...(caption === undefined || captionStands ? [] : [{ op: "set" as const, id: caption.id, fields: { ...at, text: workflowName(record) } }]),
	];
};

/** The owner card: beside the frame, linked to the owner while it is home
 *  — standing in a node, the node's box carries the link (a session links
 *  at most one shape). */
export const ownerOps = (record: WorkflowRecord, board: Board): BoardOp[] => {
	if (record.ownerCard === "removed") return [];
	const bounds = frameBounds(record, board);
	if (bounds === null) return [];
	const existing = board.shapes.find((shape) => shape.id === ownerShapeId(record));
	const home = standingIn(record, record.owner) === null;
	if (existing === undefined) {
		if (record.ownerCard !== undefined) return [];
		return [
			{ op: "add", shape: ownerShape(record, bounds) },
			...(home ? [{ op: "link" as const, id: ownerShapeId(record), session: record.owner }] : []),
		];
	}
	return [
		...(home && existing.link?.session !== record.owner ? [{ op: "link" as const, id: existing.id, session: record.owner }] : []),
		...(!home && existing.link !== undefined ? [{ op: "unlink" as const, id: existing.id }] : []),
	];
};

/** The ops that bring the board to what the record says, and nothing more:
 *  a colour or link that already holds is not written again. */
export const workflowOps = (record: WorkflowRecord, board: Board): BoardOp[] => {
	const shapes = new Map(board.shapes.map((shape) => [shape.id, shape]));
	const nodes = new Map(record.nodes.map((node) => [node.id, node]));
	return [
		...record.nodes.flatMap((node) => {
			const shape = shapes.get(node.shape);
			return shape === undefined ? [] : nodeOps(node, shape);
		}),
		...record.edges.flatMap((edge) => {
			const from = nodes.get(edge.from);
			const to = nodes.get(edge.to);
			return from === undefined || to === undefined ? [] : edgeOps(record, edge, from, to, shapes.get(edge.shape));
		}),
	];
};

/** The unit's own shapes, as ops: the frame around the nodes and the owner
 *  card beside it (v4 §3); `drawWorkflow` draws them with the nodes. */
export const unitOps = (record: WorkflowRecord, board: Board): BoardOp[] => [...frameOps(record, board), ...ownerOps(record, board)];

/** What the record should say of its own shapes once `ops` landed on `board`:
 *  a shape the draw added is named; one the record names that the board no
 *  longer holds was Brian's removal, and stays `"removed"`. */
export const ownShapesAfter = (record: WorkflowRecord, board: Board, ops: readonly BoardOp[]): Pick<WorkflowRecord, "frame" | "ownerCard"> => {
	const after = (held: OwnShape | undefined, id: string): OwnShape | undefined => {
		if (held === "removed") return held;
		if (ops.some((op) => op.op === "add" && op.shape.id === id)) return { shape: id };
		if (held !== undefined && !board.shapes.some((shape) => shape.id === id)) return "removed";
		return held;
	};
	const frame = after(record.frame, frameShapeId(record));
	const ownerCard = after(record.ownerCard, ownerShapeId(record));
	return { ...(frame === undefined ? {} : { frame }), ...(ownerCard === undefined ? {} : { ownerCard }) };
};

/** Rule 5's other half: a shape that stops being a node loses only what Workers gave it. */
export const releaseOps = (shapes: readonly string[], board: Board): BoardOp[] =>
	shapes.flatMap((id): BoardOp[] => {
		const shape = board.shapes.find((candidate) => candidate.id === id);
		if (shape === undefined) return [];
		return [
			...(shape.link === undefined ? [] : [{ op: "unlink" as const, id }]),
			...(shape.color === undefined || shape.color === "ink" ? [] : [{ op: "set" as const, id, fields: { color: "ink" } }]),
		];
	});

export const readWorkflowBoard = async (tend: Pick<Tend, "board">, record: Pick<WorkflowRecord, "owner" | "board">): Promise<Board> => {
	const answer = await tend.board.read({ session: record.owner, board: record.board });
	if (!("boards" in answer)) throw new Error("Expected the board's geometry.");
	const board = answer.boards[record.board] ?? { revision: 0, shapes: [] };
	if (!("shapes" in board)) throw new Error("Expected the whole board, not an unchanged revision.");
	return board;
};

/** Read the owner's board and patch it to the record: nodes, edges, and the unit's own shapes. */
export const drawWorkflow = async (tend: Pick<Tend, "board">, record: WorkflowRecord, released: readonly string[] = []): Promise<{ ops: BoardOp[]; board: Board }> => {
	const board = await readWorkflowBoard(tend, record);
	const ops = [...releaseOps(released, board), ...workflowOps(record, board), ...unitOps(record, board)];
	if (ops.length > 0) await tend.board.patch({ session: record.owner, board: record.board, ops });
	return { ops, board };
};
