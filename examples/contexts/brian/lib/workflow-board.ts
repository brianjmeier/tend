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
//     removes a shape it did not add.
import type { BoardOp, BoardReadBoard, Tend } from "tend";

import { sessionHash, type Traversal, type WorkflowEdge, type WorkflowNode, type WorkflowRecord } from "./workflow-record";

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

const edgeOps = (record: WorkflowRecord, edge: WorkflowEdge, from: WorkflowNode, to: WorkflowNode, shape: BoardShape | undefined): BoardOp[] => {
	if (shape === undefined) return edge.drawn === "workers" ? [{ op: "add", shape: workersArrow(record, from, to, edge.text ?? "went") }] : [];
	const colour = edgeColour(edge);
	return colour === null || colourOf(shape) === colour ? [] : [{ op: "set", id: edge.shape, fields: { color: colour } }];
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

/** Read the owner's board and patch it to the record. */
export const drawWorkflow = async (tend: Pick<Tend, "board">, record: WorkflowRecord, released: readonly string[] = []): Promise<BoardOp[]> => {
	const board = await readWorkflowBoard(tend, record);
	const ops = [...releaseOps(released, board), ...workflowOps(record, board)];
	if (ops.length > 0) await tend.board.patch({ session: record.owner, board: record.board, ops });
	return ops;
};
