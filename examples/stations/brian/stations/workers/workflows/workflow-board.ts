import type { BoardOp, BoardReadBoard, Tend } from "tend";
import { readWholeBoard } from "tend/kit";

import { opt } from "../lib/decode";
import { quietly } from "../lib/errors";
import { nodeState, occupantsOf, sessionHash, workflowName, type NodeState, type OwnShape, type Stay, type Task, type TaskArrow, type TaskState, type WorkflowEdge, type WorkflowNode, type WorkflowRecord, type WorkflowRecords } from "./workflow-record";

export type Board = Extract<BoardReadBoard, { shapes: unknown }>;
export type BoardShape = Board["shapes"][number];
export type BoardColor = NonNullable<BoardShape["color"]>;
type Box = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

const COLOUR_OF: Record<NodeState, BoardColor> = { working: "accent", failed: "brick", done: "green", pending: "muted" };

const nodeColour = (node: WorkflowNode): BoardColor => COLOUR_OF[nodeState(node)];

const stayColour = (stay: Stay): BoardColor => COLOUR_OF[nodeState({ stays: [stay] })];

const colourOf = (shape: BoardShape): BoardColor => shape.color ?? "ink";

const isBox = (shape: BoardShape): shape is BoardShape & Box => "w" in shape && "h" in shape && "x" in shape && "y" in shape;

const prefix = (record: Pick<WorkflowRecord, "owner">): string => `wf-${sessionHash(record.owner)}`;

const bringTo = (shape: BoardShape, want: { readonly fields?: Readonly<Record<string, unknown>>; readonly link?: string | null }): BoardOp[] => {
	const held = shape as unknown as Readonly<Record<string, unknown>>;
	const differing = Object.entries(want.fields ?? {}).filter(([key, value]) => (key === "color" ? colourOf(shape) : held[key]) !== value);
	const ops: BoardOp[] = differing.length === 0 ? [] : [{ op: "set", id: shape.id, fields: Object.fromEntries(differing) }];
	if (want.link === undefined || (shape.link?.session ?? null) === want.link) return ops;
	if (want.link === null) return [...ops, { op: "unlink", id: shape.id }];
	return [...ops, { op: "link", id: shape.id, session: want.link }];
};


const boxSession = (node: WorkflowNode): string | null => occupantsOf(node)[0] ?? node.stays.at(-1)?.session ?? null;

const chippedStays = (node: WorkflowNode): Stay[] => {
	const box = boxSession(node);
	const latest = new Map<string, Stay>();
	for (const stay of node.stays) if (stay.session !== box) latest.set(stay.session, stay);
	return [...latest.values()];
};

export const chipShapeId = (record: Pick<WorkflowRecord, "owner">, node: WorkflowNode, session: string): string => `${prefix(record)}-${node.id}-${sessionHash(session)}`;

const CHIP = { h: 56, gap: 8 } as const;

type ChipLayout = ReadonlyMap<string, Box>;

const isOverlapping = (a: Box) => (b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const firstFree = (at: Box, taken: readonly Box[]): Box => {
	const hit = taken.filter(isOverlapping(at));
	if (hit.length === 0) return at;
	return firstFree({ ...at, y: Math.max(...hit.map((other) => other.y + other.h)) + CHIP.gap }, taken);
};

const isOurs = (record: Pick<WorkflowRecord, "owner">) => (shape: BoardShape): boolean => shape.id.startsWith(`${prefix(record)}-`);

const othersOf = (record: WorkflowRecord, board: Board): Box[] => board.shapes.filter((shape): shape is BoardShape & Box => isBox(shape) && !isOurs(record)(shape));

const chipLayout = (record: WorkflowRecord, board: Board): ChipLayout => {
	const shapes = new Map(board.shapes.map((shape) => [shape.id, shape]));
	const others = othersOf(record, board);
	return record.nodes.reduce<ChipLayout>((placed, node) => {
		const shape = shapes.get(node.shape);
		if (shape === undefined || !isBox(shape)) return placed;
		return chippedStays(node).reduce<ChipLayout>((held, stay) => {
			const at = firstFree({ x: shape.x, y: shape.y + shape.h + CHIP.gap, w: shape.w, h: CHIP.h }, [...others, ...held.values()]);
			return new Map([...held, [chipShapeId(record, node, stay.session), at]]);
		}, placed);
	}, new Map());
};

const isChipOf = (record: WorkflowRecord, node: WorkflowNode) => (shape: BoardShape): boolean => shape.id.startsWith(`${prefix(record)}-${node.id}-`);

const nodeOps = (record: WorkflowRecord, node: WorkflowNode, shape: BoardShape, board: Board, layout: ChipLayout): BoardOp[] => {
	const own = bringTo(shape, { fields: { color: nodeColour(node) }, link: boxSession(node) });
	if (!isBox(shape)) return own;
	const stays = chippedStays(node);
	const wanted = new Set(stays.map((stay) => chipShapeId(record, node, stay.session)));
	const standing = board.shapes.filter(isChipOf(record, node));
	const removed: BoardOp[] = standing.filter((chip) => !wanted.has(chip.id)).map((chip) => ({ op: "remove", id: chip.id }));
	const chips = stays.flatMap((stay): BoardOp[] => {
		const id = chipShapeId(record, node, stay.session);
		const at = layout.get(id);
		if (at === undefined) return [];
		const chip = standing.find((candidate) => candidate.id === id);
		if (chip === undefined) return [{ op: "add", shape: { id, kind: "rect", ...at, color: stayColour(stay) } }, { op: "link", id, session: stay.session }];
		return bringTo(chip, { fields: { ...at, color: stayColour(stay) }, link: stay.session });
	});
	return [...own, ...removed, ...chips];
};


const isTaken = (edge: WorkflowEdge): boolean => edge.taken.length > 0;

const edgeOps = (edge: WorkflowEdge, shape: BoardShape | undefined): BoardOp[] => {
	if (shape === undefined) return [];
	return bringTo(shape, { fields: { text: edge.kind, ...(isTaken(edge) ? { color: "green" } : {}) } });
};


const TASK_COLOUR_OF: Record<TaskState["state"], BoardColor> = { queued: "muted", releasing: "accent", started: "accent", done: "green", failed: "brick", held: "brick", cancelled: "muted" };

const taskSession = (status: TaskState): string | null => ("worker" in status ? status.worker.session : null);

const taskOps = (task: Task, shape: BoardShape | undefined): BoardOp[] => {
	if (shape === undefined) return [];
	return bringTo(shape, { fields: { color: TASK_COLOUR_OF[task.status.state] }, link: taskSession(task.status) });
};

const taskArrowOps = (arrow: TaskArrow, shape: BoardShape | undefined): BoardOp[] => {
	if (shape === undefined) return [];
	return bringTo(shape, { fields: { text: arrow.kind } });
};


export const frameShapeId = (record: Pick<WorkflowRecord, "owner">): string => `${prefix(record)}-frame`;
export const captionShapeId = (record: Pick<WorkflowRecord, "owner">): string => `${prefix(record)}-caption`;
export const ownerShapeId = (record: Pick<WorkflowRecord, "owner">): string => `${prefix(record)}-owner`;

const FRAME_PAD = 28;
const OWNER_CARD = { w: 184, h: 64, gap: 24 } as const;
const CAPTION_INSET = { x: 12, y: 6 } as const;

const frameBounds = (record: WorkflowRecord, board: Board, layout: ChipLayout): Box | null => {
	const stages = record.nodes.flatMap((node) => board.shapes.filter((shape): shape is BoardShape & Box => shape.id === node.shape && isBox(shape)));
	const cards = record.tasks.flatMap((task) => board.shapes.filter((shape): shape is BoardShape & Box => shape.id === task.shape && isBox(shape)));
	const boxes = [...stages, ...layout.values(), ...cards];
	if (boxes.length === 0) return null;
	const left = Math.min(...boxes.map((box) => box.x)) - FRAME_PAD;
	const top = Math.min(...boxes.map((box) => box.y)) - FRAME_PAD;
	const right = Math.max(...boxes.map((box) => box.x + box.w)) + FRAME_PAD;
	const bottom = Math.max(...boxes.map((box) => box.y + box.h)) + FRAME_PAD;
	return { x: left, y: top, w: right - left, h: bottom - top };
};

const captionAt = (frame: Box) => ({ x: frame.x + CAPTION_INSET.x, y: frame.y + CAPTION_INSET.y });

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
	return [...bringTo(existing, { fields: bounds }), ...(caption === undefined ? [] : bringTo(caption, { fields: { ...captionAt(bounds), text: name } }))];
};

const ownerOps = (record: WorkflowRecord, board: Board, bounds: Box): BoardOp[] => {
	if (record.ownerCard === "removed") return [];
	const id = ownerShapeId(record);
	const at = firstFree({ x: bounds.x, y: bounds.y + bounds.h + OWNER_CARD.gap, w: OWNER_CARD.w, h: OWNER_CARD.h }, othersOf(record, board));
	const existing = board.shapes.find((shape) => shape.id === id);
	if (existing === undefined) {
		if (record.ownerCard !== undefined) return [];
		return [{ op: "add", shape: { id, kind: "rect", ...at, text: "orchestrator", color: "muted" } }, { op: "link", id, session: record.owner }];
	}
	return bringTo(existing, { fields: { x: at.x, y: at.y }, link: record.owner });
};

const workflowOps = (record: WorkflowRecord, board: Board): BoardOp[] => {
	const shapes = new Map(board.shapes.map((shape) => [shape.id, shape]));
	const layout = chipLayout(record, board);
	const own = [
		...record.nodes.flatMap((node) => {
			const shape = shapes.get(node.shape);
			return shape === undefined ? [] : nodeOps(record, node, shape, board, layout);
		}),
		...record.edges.flatMap((edge) => edgeOps(edge, shapes.get(edge.shape))),
		...record.tasks.flatMap((task) => taskOps(task, shapes.get(task.shape))),
		...record.taskArrows.flatMap((arrow) => taskArrowOps(arrow, shapes.get(arrow.shape))),
	];
	const bounds = frameBounds(record, board, layout);
	return bounds === null ? own : [...frameOps(record, board, bounds), ...own, ...ownerOps(record, board, bounds)];
};

const ownShapesAfter = (record: WorkflowRecord, board: Board, ops: readonly BoardOp[]): Pick<WorkflowRecord, "frame" | "ownerCard"> => {
	const after = (held: OwnShape | undefined, id: string): OwnShape | undefined => {
		if (held === "removed") return held;
		if (ops.some((op) => op.op === "add" && op.shape.id === id)) return "drawn";
		if (held === "drawn" && !board.shapes.some((shape) => shape.id === id)) return "removed";
		return held;
	};
	return { ...opt("frame", after(record.frame, frameShapeId(record))), ...opt("ownerCard", after(record.ownerCard, ownerShapeId(record))) };
};

const releaseOps = (record: WorkflowRecord, nodes: readonly WorkflowNode[], board: Board): BoardOp[] =>
	nodes.flatMap((node): BoardOp[] => {
		const shape = board.shapes.find((candidate) => candidate.id === node.shape);
		const chips = board.shapes.filter(isChipOf(record, node)).map((chip): BoardOp => ({ op: "remove", id: chip.id }));
		return shape === undefined ? chips : [...bringTo(shape, { fields: { color: "ink" }, link: null }), ...chips];
	});

export const readWorkflowBoard = (tend: Pick<Tend, "board">, record: Pick<WorkflowRecord, "owner" | "board">): Promise<Board> =>
	readWholeBoard(tend, { session: record.owner, board: record.board });

const drawWorkflow = async (tend: Pick<Tend, "board">, record: WorkflowRecord, released: readonly WorkflowNode[]): Promise<{ ops: BoardOp[]; board: Board }> => {
	const board = await readWorkflowBoard(tend, record);
	const ops = [...releaseOps(record, released, board), ...workflowOps(record, board)];
	if (ops.length > 0) await tend.board.patch({ session: record.owner, board: record.board, ops });
	return { ops, board };
};

export const workflowDrawing = (records: Pick<WorkflowRecords, "update">) => {
	const redraw = async (tend: Pick<Tend, "board">, record: WorkflowRecord, released: readonly WorkflowNode[]): Promise<WorkflowRecord> => {
		const drawn = await quietly(drawWorkflow(tend, record, released));
		if (drawn === undefined) return record;
		const own = ownShapesAfter(record, drawn.board, drawn.ops);
		if (own.frame === record.frame && own.ownerCard === record.ownerCard) return record;
		return (await quietly(records.update(record.owner, (held) => ({ ...held, ...own })))) ?? record;
	};
	const draw = (tend: Pick<Tend, "board">, record: WorkflowRecord): Promise<WorkflowRecord> => redraw(tend, record, []);
	return { draw, redraw };
};

export type WorkflowDrawing = ReturnType<typeof workflowDrawing>;
