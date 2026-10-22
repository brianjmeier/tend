import { createHash } from "node:crypto";

import type { BoardOp, Tend } from "tend";
import { BOARD_MAX_OPS_PER_PATCH, blocking, occupiedBy, readWholeBoard, type Obstacle } from "tend/kit";

import { messageOf } from "../lib/errors";
import { unreachable } from "./workflow-graph";
import { edgeShapeId, frameShapeId, frameSideShapeId, layoutWorkflow, rootShapeId, shapePrefix, type BoardShape, type Box } from "./workflow-layout";
import { inTurnsPerOwner } from "../lib/turns-per-owner";
import { UNDRAWN, type WorkflowEdge, type WorkflowRecord, type WorkflowRecords } from "./workflow-record";

type Board = Awaited<ReturnType<typeof readWholeBoard>>;

type Point = { readonly x: number; readonly y: number };

const FRESH_GAP = 80;

const canonical = (value: unknown): string => {
	if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
	if (value !== null && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
	if (typeof value === "number") return JSON.stringify(Math.round(value * 1000) / 1000);
	return JSON.stringify(value);
};

const fingerprint = (shape: unknown): string => createHash("sha256").update(canonical(shape)).digest("hex").slice(0, 16);

const isBox = (shape: BoardShape): shape is BoardShape & Box => "w" in shape && "h" in shape && "x" in shape && "y" in shape;

const readWorkflowBoard = (tend: Pick<Tend, "board">, record: Pick<WorkflowRecord, "owner" | "board">): Promise<Board> =>
	readWholeBoard(tend, { session: record.owner, board: record.board });

const isAdopting = (record: Pick<WorkflowRecord, "drawing">): boolean => record.drawing.replaced.length > 0;

const isOurs = (record: Pick<WorkflowRecord, "owner" | "drawing">, drawnBy: string): ((shape: BoardShape) => boolean) => {
	const prefix = `${shapePrefix(record)}-`;
	const adopting = isAdopting(record);
	return (shape) => shape.id.startsWith(prefix) && (adopting || shape.drawnBy === drawnBy);
};

type Others = { readonly pages: Obstacle[]; readonly rest: Obstacle[] };

const othersOf = (record: WorkflowRecord, board: Board, drawnBy: string): Others => {
	const loose = new Set(looseText(record, board, drawnBy).map((shape) => shape.id));
	const ours = isOurs(record, drawnBy);
	const others = board.shapes.filter((shape) => shape.anchor === undefined && !ours(shape) && !record.drawing.replaced.includes(shape.id) && !loose.has(shape.id));
	return { pages: occupiedBy(others.filter((shape) => shape.kind === "html"), board.shapes), rest: occupiedBy(others.filter((shape) => shape.kind !== "html"), board.shapes) };
};

const hullOf = (occupied: readonly Obstacle[]): Box => {
	const [x, y] = [Math.min(...occupied.map((other) => other.x)), Math.min(...occupied.map((other) => other.y))];
	return { x, y, w: Math.max(...occupied.map((other) => other.x + other.w)) - x, h: Math.max(...occupied.map((other) => other.y + other.h)) - y };
};

const besideAll = (occupied: readonly Obstacle[]): Point => {
	if (occupied.length === 0) return { x: 0, y: 0 };
	const hull = hullOf(occupied);
	return { x: hull.x + hull.w + FRESH_GAP, y: hull.y };
};

const freshPlace = (record: WorkflowRecord, board: Board, occupied: readonly Obstacle[]): Point => {
	const held = adoptedFrame(record, board);
	if (held !== null && blocking(layoutWorkflow(record, held).frame, occupied).length === 0) return { x: held.x, y: held.y };
	return besideAll(occupied);
};

const draggedTo = (record: WorkflowRecord, board: Board, drawnBy: string, place: Point): Point | null => {
	const top = board.shapes.find((shape) => shape.id === frameSideShapeId(record, "top") && isOurs(record, drawnBy)(shape));
	const corner = top?.kind === "line" && typeof top.from === "object" ? top.from : null;
	return corner === null || (corner.x === place.x && corner.y === place.y) ? null : { x: corner.x, y: corner.y };
};

const placeOf = (record: WorkflowRecord, board: Board, drawnBy: string): Point => {
	const { pages, rest } = othersOf(record, board, drawnBy);
	const occupied = [...pages, ...rest];
	const place = record.drawing.place;
	if (place.kind === "unplaced") return freshPlace(record, board, occupied);
	const at = { x: place.x, y: place.y };
	const dragged = draggedTo(record, board, drawnBy, at);
	if (dragged !== null) return dragged;
	const standing = occupiedBy(board.shapes.filter(isOurs(record, drawnBy)), board.shapes);
	const kept = standing.length === 0 ? [] : blocking(hullOf(standing), rest);
	const met = blocking(layoutWorkflow(record, at).frame, occupied);
	return met.every((other) => kept.includes(other)) ? at : besideAll(occupied);
};

const adoptedFrame = (record: WorkflowRecord, board: Board): Box | null => {
	if (!isAdopting(record)) return null;
	const held = board.shapes.find((shape) => shape.id === frameShapeId(record));
	return held !== undefined && isBox(held) ? held : null;
};

const isInside = (box: Box, point: Point): boolean => point.x >= box.x && point.y >= box.y && point.x <= box.x + box.w && point.y <= box.y + box.h;

const looseText = (record: WorkflowRecord, board: Board, drawnBy: string): (BoardShape & { readonly kind: "text" })[] => {
	const frame = adoptedFrame(record, board);
	if (frame === null) return [];
	return board.shapes.filter((shape): shape is BoardShape & { readonly kind: "text" } => shape.kind === "text" && shape.anchor === undefined && !isOurs(record, drawnBy)(shape) && !record.drawing.replaced.includes(shape.id) && isInside(frame, shape));
};

const withLooseText = (notes: readonly string[], loose: readonly { readonly text: string }[]): string[] => {
	if (loose.length === 0) return [...notes];
	const removed = `It also removed the loose text you had drawn inside the old frame: ${loose.map((shape) => `"${shape.text.split("\n")[0]}"`).join(", ")}.`;
	if (notes.length === 0) return [`Workers now draws your workflow for you from its structure, on the same board, and removed the boxes, arrows and cards you had drawn for it. ${removed}`];
	return [...notes.slice(0, -1), `${notes.at(-1)!} ${removed}`];
};

const wantedShapes = (record: WorkflowRecord, at: Point, drawnBy: string): BoardShape[] =>
	layoutWorkflow(record, at).shapes.map((shape) => ({ ...shape, drawnBy, group: shapePrefix(record) }) as BoardShape);

const withoutLink = (shape: BoardShape): BoardShape => {
	const { link: _, ...rest } = shape;
	return rest as BoardShape;
};

const linkOps = (id: string, held: BoardShape["link"], want: BoardShape["link"]): BoardOp[] => {
	if (canonical(held ?? null) === canonical(want ?? null)) return [];
	if (want === undefined) return [{ op: "unlink", id }];
	return [want.session === undefined ? { op: "link", id, to: want.to! } : { op: "link", id, session: want.session }] as BoardOp[];
};

type Plan = { readonly ops: BoardOp[]; readonly redrew: number };

const reconcile = (record: WorkflowRecord, board: Board, wanted: readonly BoardShape[], loose: readonly BoardShape[], drawnBy: string): Plan => {
	const held = new Map(board.shapes.map((shape) => [shape.id, shape]));
	const wantedIds = new Set(wanted.map((shape) => shape.id));
	const isGone = (shape: BoardShape): boolean => (isOurs(record, drawnBy)(shape) && !wantedIds.has(shape.id)) || record.drawing.replaced.includes(shape.id) || loose.includes(shape);
	const removed: BoardOp[] = board.shapes.filter(isGone).map((shape) => ({ op: "remove", id: shape.id }));
	let redrew = 0;
	const drawn = wanted.flatMap((want, index): BoardOp[] => {
		const standing = held.get(want.id);
		const last = record.drawing.drawn[want.id] ?? null;
		if (standing === undefined) {
			if (last !== null) redrew += 1;
			const added: BoardOp = index === 0 ? { op: "add", shape: withoutLink(want), at: 0 } : { op: "add", shape: withoutLink(want) };
			return [added, ...linkOps(want.id, undefined, want.link)];
		}
		const isHandChanged = last !== null && fingerprint(standing) !== last.board;
		const isAsWanted = last === null || isHandChanged ? fingerprint(standing) === fingerprint(want) : last.wanted === fingerprint(want);
		if (isAsWanted) return [];
		if (isHandChanged) redrew += 1;
		const replaced: BoardOp = { op: "replace", shape: { ...withoutLink(want), ...(standing.link === undefined ? {} : { link: standing.link }) } as BoardShape };
		return [replaced, ...linkOps(want.id, standing.link, want.link)];
	});
	return { ops: [...removed, ...drawn], redrew };
};

type Erasure = { readonly edge: WorkflowEdge; readonly removed: boolean };

const erasedEdges = (record: WorkflowRecord, board: Board): WorkflowEdge[] => {
	const standing = new Set(board.shapes.map((shape) => shape.id));
	if (isAdopting(record) || !standing.has(rootShapeId(record))) return [];
	return record.edges.filter((edge) => record.drawing.drawn[edgeShapeId(record, edge)] !== undefined && !standing.has(edgeShapeId(record, edge)));
};

const erasuresOf = (record: WorkflowRecord, erased: readonly WorkflowEdge[]): Erasure[] => {
	const nodes = record.nodes.map((node) => node.id);
	let kept = record.edges;
	return erased.map((edge) => {
		const without = kept.filter((each) => each !== edge);
		const removed = unreachable(nodes, without).length === 0;
		if (removed) kept = without;
		return { edge, removed };
	});
};

const withErasures = (record: WorkflowRecord, erasures: readonly Erasure[]): WorkflowRecord => {
	const removed = new Set(erasures.filter((erasure) => erasure.removed).map((erasure) => erasure.edge));
	const forgotten = new Set(erasures.map((erasure) => edgeShapeId(record, erasure.edge)));
	return {
		...record,
		edges: record.edges.filter((edge) => !removed.has(edge)),
		drawing: { ...record.drawing, drawn: Object.fromEntries(Object.entries(record.drawing.drawn).filter(([id]) => !forgotten.has(id))) },
	};
};

const erasureNote = ({ edge, removed }: Erasure): string =>
	removed ? `The arrow ${edge.from} → ${edge.to} was erased on the board; the workflow no longer has that edge.` : `The arrow ${edge.from} → ${edge.to} was put back: without it node ${edge.to} hangs off nothing.`;

const chunks = <T>(items: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

export type DrawOutcome =
	| { readonly kind: "drawn"; readonly record: WorkflowRecord; readonly redrew: number }
	| { readonly kind: "refused"; readonly record: WorkflowRecord; readonly reason: string };

export const workflowDrawing = ({ records, drawnBy }: { readonly records: Pick<WorkflowRecords, "read" | "update">; readonly drawnBy: string }) => {
	const inTurn = inTurnsPerOwner();
	const adoptOn = async (tend: Pick<Tend, "sessions">, record: WorkflowRecord, board: Board): Promise<WorkflowRecord> => {
		if (erasedEdges(record, board).length === 0) return record;
		let erasures: Erasure[] = [];
		const updated = await records.update(record.owner, (current) => {
			erasures = erasuresOf(current, erasedEdges(current, board));
			return withErasures(current, erasures);
		});
		for (const erasure of erasures) {
			const body = erasureNote(erasure);
			await tend.sessions.send({ id: record.owner, body, delivery: "steer", when: "now", tags: ["workflow"], requestId: `workflow-edge-${fingerprint({ body, drawn: record.drawing.drawn })}` });
		}
		return updated;
	};
	const drawOnce = async (tend: Pick<Tend, "board" | "sessions">, given: WorkflowRecord, adopting: boolean): Promise<DrawOutcome> => {
		const held = await records.read(given.owner);
		if (held === null) return { kind: "drawn", record: given, redrew: 0 };
		const board = await readWorkflowBoard(tend, held);
		const record = adopting ? await adoptOn(tend, held, board) : held;
		const at = placeOf(record, board, drawnBy);
		const wanted = wantedShapes(record, at, drawnBy);
		const loose = looseText(record, board, drawnBy);
		const plan = reconcile(record, board, wanted, loose, drawnBy);
		for (const [index, ops] of chunks(plan.ops, BOARD_MAX_OPS_PER_PATCH).entries()) {
			await tend.board.patch({ session: record.owner, board: record.board, ops, ...(index === 0 && board.revision === 0 ? { create: true } : {}) });
		}
		const after = plan.ops.length === 0 ? board : await readWorkflowBoard(tend, record);
		const standing = new Map(after.shapes.map((shape) => [shape.id, shape]));
		const drawn = Object.fromEntries(wanted.flatMap((want) => (standing.has(want.id) ? [[want.id, { wanted: fingerprint(want), board: fingerprint(standing.get(want.id)) }]] : [])));
		for (const body of withLooseText(record.notes, loose)) await tend.sessions.send({ id: record.owner, body, delivery: "steer", when: "now", tags: ["workflow"], requestId: `workflow-note-${fingerprint(body)}` });
		const isSame = loose.length === 0 && canonical({ place: record.drawing.place, drawn: record.drawing.drawn, replaced: record.drawing.replaced, notes: record.notes }) === canonical({ place: { kind: "at", ...at }, drawn, replaced: [], notes: [] });
		if (isSame) return { kind: "drawn", record, redrew: plan.redrew };
		const updated = await records.update(record.owner, (current) => ({ ...current, drawing: { place: { kind: "at", x: at.x, y: at.y }, drawn, replaced: [] }, notes: current.notes.filter((note) => !record.notes.includes(note)) }));
		return { kind: "drawn", record: updated, redrew: plan.redrew };
	};
	const drawWith = (tend: Pick<Tend, "board" | "sessions">, record: WorkflowRecord, adopting: boolean): Promise<DrawOutcome> =>
		inTurn(record.owner, () => drawOnce(tend, record, adopting)).catch((error: unknown): DrawOutcome => ({ kind: "refused", record, reason: messageOf(error) }));
	const drawn = (tend: Pick<Tend, "board" | "sessions">, record: WorkflowRecord): Promise<DrawOutcome> => drawWith(tend, record, true);
	const drawnAsDefined = (tend: Pick<Tend, "board" | "sessions">, record: WorkflowRecord): Promise<DrawOutcome> => drawWith(tend, record, false);
	const adoptErasedEdges = (tend: Pick<Tend, "board" | "sessions">, record: WorkflowRecord): Promise<WorkflowRecord> =>
		inTurn(record.owner, async () => {
			const held = await records.read(record.owner);
			return held === null ? record : adoptOn(tend, held, await readWorkflowBoard(tend, held));
		});
	const draw = async (tend: Pick<Tend, "board" | "sessions">, record: WorkflowRecord): Promise<WorkflowRecord> => (await drawn(tend, record)).record;
	const cleared = async (tend: Pick<Tend, "board">, left: Pick<WorkflowRecord, "owner" | "board">): Promise<number> => {
		const board = await readWorkflowBoard(tend, left);
		const ours = board.shapes.filter(isOurs({ owner: left.owner, drawing: UNDRAWN }, drawnBy));
		for (const ops of chunks(ours.map((shape): BoardOp => ({ op: "remove", id: shape.id })), BOARD_MAX_OPS_PER_PATCH)) await tend.board.patch({ session: left.owner, board: left.board, ops });
		return ours.length;
	};
	return { draw, drawn, drawnAsDefined, adoptErasedEdges, cleared };
};

export type WorkflowDrawing = ReturnType<typeof workflowDrawing>;
