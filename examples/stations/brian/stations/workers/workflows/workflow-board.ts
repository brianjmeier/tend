// workflow-board.ts — what Workers draws on the orchestrator's board for its
// workflow. The rules, countable:
//
//  1. Workers writes a node box's `link` and `color`, nothing else of it.
//  2. A node box links the sub-Worker standing in it — the one who entered
//     first — else the last one who stood there, so a finished node still
//     opens its Worker. Every other Worker who stood there is a chip under
//     the box, linked to its session and coloured by its own stay.
//  3. Colour: `muted` pending · `accent` working · `green` done · `brick`
//     failed (a last stay whose outcome starts with "fail").
//  4. One arrow per (from, to) pair: the board's own when someone drew one,
//     else one Workers adds when a Worker took that hop. A taken arrow is
//     `green`; one Workers drew is `amber` until taken. An untaken board
//     arrow is left alone, and an arrow's text is never Workers'.
//  5. Workers never writes text the person typed, positions or sizes of their
//     shapes, and never removes a shape it did not add. Its own shapes — the
//     frame, its caption, the owner card, the chips — it may move or remove,
//     and never adds the frame or the owner card back once the person
//     removed them.
import type { BoardOp, BoardReadBoard, Tend } from "tend";

import { opt } from "../lib/decode";
import { nodeState, occupantsOf, sessionHash, workflowName, type NodeState, type OwnShape, type Stay, type WorkflowEdge, type WorkflowNode, type WorkflowRecord } from "./workflow-record";

type Board = Extract<BoardReadBoard, { shapes: unknown }>;
export type BoardShape = Board["shapes"][number];
export type BoardColor = NonNullable<BoardShape["color"]>;
type Box = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

const COLOUR_OF: Record<NodeState, BoardColor> = { working: "accent", failed: "brick", done: "green", pending: "muted" };

export const nodeColour = (node: WorkflowNode): BoardColor => COLOUR_OF[nodeState(node)];

const stayColour = (stay: Stay): BoardColor => COLOUR_OF[nodeState({ stays: [stay] })];

const colourOf = (shape: BoardShape): BoardColor => shape.color ?? "ink";

const isBox = (shape: BoardShape): shape is BoardShape & Box => "w" in shape && "h" in shape && "x" in shape && "y" in shape;

const prefix = (record: Pick<WorkflowRecord, "owner">): string => `wf-${sessionHash(record.owner)}`;

/* ————— nodes and their chips (rules 1–3) ————— */

/** The session a node's box opens: the first standing, else the last who stood. */
export const boxSession = (node: WorkflowNode): string | null => occupantsOf(node)[0] ?? node.stays.at(-1)?.session ?? null;

/** Everyone else who stood in the node, once each, by their latest stay. */
const chippedStays = (node: WorkflowNode): Stay[] => {
	const box = boxSession(node);
	const latest = new Map<string, Stay>();
	for (const stay of node.stays) if (stay.session !== box) latest.set(stay.session, stay);
	return [...latest.values()];
};

export const chipShapeId = (record: Pick<WorkflowRecord, "owner">, node: WorkflowNode, session: string): string => `${prefix(record)}-${node.id}-${sessionHash(session)}`;

const CHIP = { h: 56, gap: 8 } as const;

/** A chip is as wide as its node's box, side by side under it. */
const chipBox = (box: Box, index: number): Box => ({ x: box.x + index * (box.w + CHIP.gap), y: box.y + box.h + CHIP.gap, w: box.w, h: CHIP.h });

const isChipOf = (record: WorkflowRecord, node: WorkflowNode) => (shape: BoardShape): boolean => shape.id.startsWith(`${prefix(record)}-${node.id}-`);

const nodeOps = (record: WorkflowRecord, node: WorkflowNode, shape: BoardShape, board: Board): BoardOp[] => {
	const colour = nodeColour(node);
	const session = boxSession(node);
	const own: BoardOp[] = [
		...(colourOf(shape) === colour ? [] : [{ op: "set" as const, id: node.shape, fields: { color: colour } }]),
		...(session === null && shape.link !== undefined ? [{ op: "unlink" as const, id: node.shape }] : []),
		...(session !== null && shape.link?.session !== session ? [{ op: "link" as const, id: node.shape, session }] : []),
	];
	if (!isBox(shape)) return own;
	const stays = chippedStays(node);
	const wanted = new Set(stays.map((stay) => chipShapeId(record, node, stay.session)));
	const standing = board.shapes.filter(isChipOf(record, node));
	const removed: BoardOp[] = standing.filter((chip) => !wanted.has(chip.id)).map((chip) => ({ op: "remove", id: chip.id }));
	const chips = stays.flatMap((stay, index): BoardOp[] => {
		const id = chipShapeId(record, node, stay.session);
		const at = chipBox(shape, index);
		const chip = standing.find((candidate) => candidate.id === id);
		if (chip === undefined) return [{ op: "add", shape: { id, kind: "rect", ...at, color: stayColour(stay) } }, { op: "link", id, session: stay.session }];
		const moved = isBox(chip) && (chip.x !== at.x || chip.y !== at.y);
		return [
			...(moved ? [{ op: "set" as const, id, fields: { x: at.x, y: at.y } }] : []),
			...(colourOf(chip) === stayColour(stay) ? [] : [{ op: "set" as const, id, fields: { color: stayColour(stay) } }]),
			...(chip.link?.session === stay.session ? [] : [{ op: "link" as const, id, session: stay.session }]),
		];
	});
	return [...own, ...removed, ...chips];
};

/* ————— arrows (rule 4) ————— */

export const arrowShapeId = (record: Pick<WorkflowRecord, "owner">, from: string, to: string): string => `${prefix(record)}-${from}-${to}`;

const edgeColour = (edge: WorkflowEdge): BoardColor | null => {
	if (edge.taken.length > 0) return "green";
	return edge.drawn === "workers" ? "amber" : null;
};

const edgeOps = (edge: WorkflowEdge, from: WorkflowNode, to: WorkflowNode, shape: BoardShape | undefined): BoardOp[] => {
	const colour = edgeColour(edge);
	if (shape === undefined) {
		if (edge.drawn !== "workers") return [];
		return [{ op: "add", shape: { id: edge.shape, kind: "arrow", from: from.shape, to: to.shape, route: "auto", color: colour ?? "amber" } }];
	}
	return colour === null || colourOf(shape) === colour ? [] : [{ op: "set", id: edge.shape, fields: { color: colour } }];
};

/* ————— the frame, its caption and the owner card (rule 5) ————— */

export const frameShapeId = (record: Pick<WorkflowRecord, "owner">): string => `${prefix(record)}-frame`;
export const captionShapeId = (record: Pick<WorkflowRecord, "owner">): string => `${prefix(record)}-caption`;
export const ownerShapeId = (record: Pick<WorkflowRecord, "owner">): string => `${prefix(record)}-owner`;

const FRAME_PAD = 28;
const OWNER_CARD = { w: 184, h: 64, gap: 24 } as const;
const CAPTION_INSET = { x: 12, y: 6 } as const;

/** The node boxes and the chips under them, padded; null when no node box is on the board. */
const frameBounds = (record: WorkflowRecord, board: Board): Box | null => {
	const boxes = record.nodes.flatMap((node) => {
		const shape = board.shapes.find((candidate) => candidate.id === node.shape);
		return shape !== undefined && isBox(shape) ? [shape, ...chippedStays(node).map((_, index) => chipBox(shape, index))] : [];
	});
	if (boxes.length === 0) return null;
	const left = Math.min(...boxes.map((box) => box.x)) - FRAME_PAD;
	const top = Math.min(...boxes.map((box) => box.y)) - FRAME_PAD;
	const right = Math.max(...boxes.map((box) => box.x + box.w)) + FRAME_PAD;
	const bottom = Math.max(...boxes.map((box) => box.y + box.h)) + FRAME_PAD;
	return { x: left, y: top, w: right - left, h: bottom - top };
};

const sameBox = (a: Box, b: Box): boolean => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

const captionAt = (frame: Box) => ({ x: frame.x + CAPTION_INSET.x, y: frame.y + CAPTION_INSET.y });

/** The frame and its caption: added behind everything at first, re-fitted to the boxes on every draw, never added back once removed. */
const frameOps = (record: WorkflowRecord, board: Board, bounds: Box): BoardOp[] => {
	if (record.frame === "removed") return [];
	const existing = board.shapes.find((shape) => shape.id === frameShapeId(record));
	const name = workflowName(record);
	if (existing === undefined) {
		if (record.frame !== undefined) return [];
		return [
			{ op: "add", shape: { id: frameShapeId(record), kind: "rect", ...bounds, color: "muted" }, at: 0 },
			{ op: "add", shape: { id: captionShapeId(record), kind: "text", ...captionAt(bounds), text: name, color: "muted", size: "s" }, at: 1 },
		];
	}
	const caption = board.shapes.find((shape) => shape.id === captionShapeId(record));
	const at = captionAt(bounds);
	const captionStands = caption !== undefined && "x" in caption && caption.x === at.x && caption.y === at.y && "text" in caption && caption.text === name;
	return [
		...(isBox(existing) && sameBox(existing, bounds) ? [] : [{ op: "set" as const, id: existing.id, fields: { ...bounds } }]),
		...(caption === undefined || captionStands ? [] : [{ op: "set" as const, id: caption.id, fields: { ...at, text: name } }]),
	];
};

/** The owner card under the frame's left edge, linked to the orchestrator: the one who runs the workflow is a tap away too. */
const ownerOps = (record: WorkflowRecord, board: Board, bounds: Box): BoardOp[] => {
	if (record.ownerCard === "removed") return [];
	const id = ownerShapeId(record);
	const at: Box = { x: bounds.x, y: bounds.y + bounds.h + OWNER_CARD.gap, w: OWNER_CARD.w, h: OWNER_CARD.h };
	const existing = board.shapes.find((shape) => shape.id === id);
	if (existing === undefined) {
		if (record.ownerCard !== undefined) return [];
		return [{ op: "add", shape: { id, kind: "rect", ...at, text: "orchestrator", color: "muted" } }, { op: "link", id, session: record.owner }];
	}
	return [
		...(isBox(existing) && (existing.x !== at.x || existing.y !== at.y) ? [{ op: "set" as const, id, fields: { x: at.x, y: at.y } }] : []),
		...(existing.link?.session === record.owner ? [] : [{ op: "link" as const, id, session: record.owner }]),
	];
};

/** The ops that bring the board to what the record says, and nothing more. */
export const workflowOps = (record: WorkflowRecord, board: Board): BoardOp[] => {
	const shapes = new Map(board.shapes.map((shape) => [shape.id, shape]));
	const nodes = new Map(record.nodes.map((node) => [node.id, node]));
	const own = [
		...record.nodes.flatMap((node) => {
			const shape = shapes.get(node.shape);
			return shape === undefined ? [] : nodeOps(record, node, shape, board);
		}),
		...record.edges.flatMap((edge) => {
			const from = nodes.get(edge.from);
			const to = nodes.get(edge.to);
			return from === undefined || to === undefined ? [] : edgeOps(edge, from, to, shapes.get(edge.shape));
		}),
	];
	const bounds = frameBounds(record, board);
	return bounds === null ? own : [...frameOps(record, board, bounds), ...own, ...ownerOps(record, board, bounds)];
};

/** What the record should say of its own shapes once `ops` landed: one the draw added is named; one the record names that the board no longer holds was the person's removal. */
export const ownShapesAfter = (record: WorkflowRecord, board: Board, ops: readonly BoardOp[]): Pick<WorkflowRecord, "frame" | "ownerCard"> => {
	const after = (held: OwnShape | undefined, id: string): OwnShape | undefined => {
		if (held === "removed") return held;
		if (ops.some((op) => op.op === "add" && op.shape.id === id)) return { shape: id };
		if (held !== undefined && !board.shapes.some((shape) => shape.id === id)) return "removed";
		return held;
	};
	return { ...opt("frame", after(record.frame, frameShapeId(record))), ...opt("ownerCard", after(record.ownerCard, ownerShapeId(record))) };
};

/** Rule 5's other half: a box that stops being a node loses only what Workers gave it, and its chips go. */
export const releaseOps = (record: WorkflowRecord, nodes: readonly WorkflowNode[], board: Board): BoardOp[] =>
	nodes.flatMap((node): BoardOp[] => {
		const shape = board.shapes.find((candidate) => candidate.id === node.shape);
		const chips = board.shapes.filter(isChipOf(record, node)).map((chip): BoardOp => ({ op: "remove", id: chip.id }));
		if (shape === undefined) return chips;
		return [
			...(shape.link === undefined ? [] : [{ op: "unlink" as const, id: node.shape }]),
			...(shape.color === undefined || shape.color === "ink" ? [] : [{ op: "set" as const, id: node.shape, fields: { color: "ink" } }]),
			...chips,
		];
	});

export const readWorkflowBoard = async (tend: Pick<Tend, "board">, record: Pick<WorkflowRecord, "owner" | "board">): Promise<Board> => {
	const answer = await tend.board.read({ session: record.owner, board: record.board });
	if (!("boards" in answer)) throw new Error("Expected the board's geometry.");
	const board = answer.boards[record.board] ?? { revision: 0, shapes: [] };
	if (!("shapes" in board)) throw new Error("Expected the whole board, not an unchanged revision.");
	return board;
};

/** Read the orchestrator's board and patch it to the record. */
export const drawWorkflow = async (tend: Pick<Tend, "board">, record: WorkflowRecord, released: readonly WorkflowNode[] = []): Promise<{ ops: BoardOp[]; board: Board }> => {
	const board = await readWorkflowBoard(tend, record);
	const ops = [...releaseOps(record, released, board), ...workflowOps(record, board)];
	if (ops.length > 0) await tend.board.patch({ session: record.owner, board: record.board, ops });
	return { ops, board };
};
