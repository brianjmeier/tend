import type { BoardOp } from "tend";
import * as kit from "tend/kit";

import type { BoxView, Edit, MapView } from "./state";

/** Ogimap's map drawn as the board's own shapes: a box per abstraction (a rectangle, a
 *  bold title saying its state, its pseudocode as editable text), a washed frame per
 *  module around its boxes, and an arrow per call bound to the boxes it joins. Ogimap's
 *  view decides what each box says; this module only lays it out, and `editsOf` reports
 *  what the person did to it, for Ogimap to apply. */

export const DRAWN_BY = "ogimap";

/** A shape as the board answers it; only the fields this module reads. */
export type BoardShapeRead = {
	readonly id: string;
	readonly kind: string;
	readonly x?: number;
	readonly y?: number;
	readonly w?: number;
	readonly h?: number;
	readonly text?: string;
	readonly from?: unknown;
	readonly to?: unknown;
	readonly drawnBy?: string;
};

type Shape = Record<string, unknown> & { readonly id: string; readonly kind: string };
type Edge = MapView["edges"][number];

// ---------- ids: one family per box, readable back ----------

const safe = (id: string): string => id.replace(/[^\w.-]/g, "_");
export const boxId = (node: string): string => `om-box-${safe(node)}`;
const titleId = (node: string): string => `om-title-${safe(node)}`;
const pseudoId = (node: string): string => `om-code-${safe(node)}`;
const frameId = (node: string): string => `om-frame-${safe(node)}`;
const labelId = (node: string): string => `om-label-${safe(node)}`;
const edgeId = (edge: Edge): string => `om-edge-${safe(edge.from)}--${safe(edge.to)}`;
const isOurs = (id: string): boolean => id.startsWith("om-");

// ---------- how a box looks: the board's rendering of Ogimap's view ----------

const COLOR: Readonly<Record<BoxView["state"], string>> = { built: "green", "to build": "accent", proposed: "amber", "code changed": "brick" };
const ADDED = "+ ";

const titleOf = (box: BoxView): string => (box.state === "built" ? box.name : `${box.name} · ${box.state}`);
const nameFromTitle = (text: string): string => text.replace(/ · (to build|proposed|code changed)$/, "").trim();

/** The pseudocode as editable text: the lines the plan adds marked `+ `. Lines it takes
 *  away are Ogimap's editor's to show, not text the person edits. */
const codeOf = (box: BoxView): string => box.lines.filter((line) => line.mark !== "removed").map((line) => (line.mark === "added" ? `${ADDED}${line.text}` : line.text)).join("\n");
const linesFromCode = (text: string): string[] =>
	text.split("\n").map((line) => (line.startsWith(ADDED) ? line.slice(ADDED.length) : line).replace(/\s+$/, "")).filter((line, at, all) => line !== "" || at < all.length - 1);

// ---------- layout ----------

// Text is measured the way the board measures it, so each box holds its words and the
// board leaves them in it. A text shape's y is the middle of its block, not its top.
const LINE = 14;
const BOX_W = 300;
const PAD = 12;
const WRAP = BOX_W - 2 * PAD;
const FRAME_PAD = 16;
const GAP = 28;
const COL_GAP = 96;
const TOP = 120;

type Size = "s" | "m" | "l";
// shortcut: a Tend build older than boardShapeBounds in the controller kit gets a rough
// per-line height and draws boxes that may not hold their text; drop once every machine runs it.
const measure: ((shape: Shape) => { y0: number; y1: number } | undefined) | undefined = (kit as unknown as { boardShapeBounds?: (shape: Shape) => { y0: number; y1: number } | undefined }).boardShapeBounds;
/** How tall a text block is once the board wraps it at this width. */
const heightOf = (text: string, size: Size, width = WRAP): number => {
	const bounds = measure?.({ id: "measure", kind: "text", x: 0, y: 0, text, size, wrapWidth: width } as Shape);
	return bounds === undefined ? text.split("\n").length * { s: LINE, m: 19, l: 28 }[size] : bounds.y1 - bounds.y0;
};

/** The parts of a box, top to bottom: its title, then its code. */
const boxLayout = (box: BoxView) => {
	const title = heightOf(titleOf(box), "s");
	const codeTop = PAD + title + 8;
	const code = heightOf(codeOf(box), "s");
	return { title, codeTop, code, h: codeTop + code + PAD };
};

/** How far down the chain of calls each box sits: 0 for one nothing among them calls.
 *  `endOf` names the box among them an edge's end belongs to; a cycle stops growing
 *  once it reaches the number of boxes. */
const depthsOf = (boxes: readonly BoxView[], edges: readonly Edge[], endOf: (id: string) => string | undefined): Map<string, number> => {
	const depth = new Map(boxes.map((box) => [box.id, 0]));
	for (let pass = 0; pass < boxes.length; pass++)
		for (const edge of edges) {
			const from = endOf(edge.from);
			const to = endOf(edge.to);
			if (from === undefined || to === undefined || from === to || !depth.has(from) || !depth.has(to)) continue;
			const next = depth.get(from)! + 1;
			if (depth.get(to)! < next && next < boxes.length) depth.set(to, next);
		}
	return depth;
};

/** The top-level abstractions in columns, by the longest chain of calls into each. */
const columnsOf = (tops: readonly BoxView[], edges: readonly Edge[], topOf: (id: string) => string | undefined): BoxView[][] => {
	const depth = depthsOf(tops, edges, topOf);
	const columns: BoxView[][] = [];
	for (const box of tops) (columns[depth.get(box.id)!] ??= []).push(box);
	return columns.filter((column) => column !== undefined);
};

/** A module's boxes top to bottom so that a caller sits above what it calls, keeping
 *  the map's order otherwise: calls inside a module then run down, not across boxes. */
const inCallOrder = (kids: readonly BoxView[], edges: readonly Edge[]): BoxView[] => {
	const depth = depthsOf(kids, edges, (id) => id);
	return [...kids].sort((a, b) => depth.get(a.id)! - depth.get(b.id)!);
};

// ---------- drawing ----------

export type Drawing = { readonly shapes: readonly Shape[]; readonly nodeOf: Readonly<Record<string, string>> };

/** The board's shapes for the boxes the task works in (all of them without a task).
 *  `stopped` says why Ogimap no longer runs, when it doesn't. */
export const drawingOf = (view: MapView | null, heading: string, url: string, stopped: string | null): Drawing => {
	const boxes = (view?.boxes ?? []).filter((box) => box.inTask);
	const edges = view?.edges ?? [];
	const byId = new Map(boxes.map((box) => [box.id, box]));
	const topOf = (id: string): string | undefined => {
		let box = byId.get(id);
		while (box?.parent && byId.has(box.parent)) box = byId.get(box.parent);
		return box?.id;
	};
	const shapes: Shape[] = [];
	const nodeOf: Record<string, string> = {};
	const drawBox = (box: BoxView, x: number, y: number): number => {
		const { title, codeTop, code, h } = boxLayout(box);
		const group = boxId(box.id);
		shapes.push({ id: boxId(box.id), kind: "rect", x, y, w: BOX_W, h, corners: "round", color: COLOR[box.state], fill: box.state === "proposed" ? "wash" : "none", group, drawnBy: DRAWN_BY });
		shapes.push({ id: titleId(box.id), kind: "text", x: x + PAD, y: y + PAD + title / 2, text: titleOf(box), bold: true, size: "s", wrapWidth: WRAP, group, drawnBy: DRAWN_BY });
		shapes.push({ id: pseudoId(box.id), kind: "text", x: x + PAD, y: y + codeTop + code / 2, text: codeOf(box), size: "s", wrapWidth: WRAP, group, drawnBy: DRAWN_BY });
		for (const id of [boxId(box.id), titleId(box.id), pseudoId(box.id)]) nodeOf[id] = box.id;
		return h;
	};

	const standing = stopped !== null ? `Ogimap stopped: ${stopped}` : (view?.standing ?? "Ogimap is starting…");
	const failed = stopped !== null || view?.failed === true;
	shapes.push({ id: "om-head-title", kind: "text", x: 0, y: heightOf(heading, "l", 1200) / 2, text: heading, bold: true, size: "l", wrapWidth: 1200, drawnBy: DRAWN_BY });
	shapes.push({ id: "om-head-standing", kind: "text", x: 0, y: 40 + LINE / 2, text: standing, size: "s", wrapWidth: 1200, color: failed ? "brick" : "muted", drawnBy: DRAWN_BY });
	shapes.push({ id: "om-head-link", kind: "text", x: 0, y: 60 + LINE / 2, text: `Flows and other ways: ${url}`, size: "s", wrapWidth: 1200, color: "muted", drawnBy: DRAWN_BY });

	const tops = boxes.filter((box) => !box.parent || !byId.has(box.parent));
	let x = 0;
	for (const column of columnsOf(tops, edges, topOf)) {
		let y = TOP;
		for (const top of column) {
			const kids = inCallOrder(boxes.filter((box) => box.parent === top.id), edges);
			if (kids.length === 0) {
				y += drawBox(top, x + FRAME_PAD, y) + 40;
				continue;
			}
			const start = y;
			const label = heightOf(titleOf(top), "m");
			let inner = y + 12 + label + 16;
			const at = shapes.length;
			for (const kid of kids) inner += drawBox(kid, x + FRAME_PAD, inner) + GAP;
			const h = inner - start + FRAME_PAD - GAP;
			// The frame goes under its boxes, and its label says what the module is for.
			shapes.splice(at, 0,
				{ id: frameId(top.id), kind: "rect", x, y: start, w: BOX_W + 2 * FRAME_PAD, h, corners: "round", color: top.state === "code changed" ? "brick" : "muted", fill: "wash", group: frameId(top.id), drawnBy: DRAWN_BY },
				{ id: labelId(top.id), kind: "text", x: x + FRAME_PAD, y: start + 12 + label / 2, text: titleOf(top), bold: true, size: "m", wrapWidth: WRAP, group: frameId(top.id), drawnBy: DRAWN_BY },
			);
			nodeOf[frameId(top.id)] = top.id;
			nodeOf[labelId(top.id)] = top.id;
			y = start + h + 40;
		}
		x += BOX_W + 2 * FRAME_PAD + COL_GAP;
	}

	const boxed = new Set(boxes.filter((box) => !boxes.some((kid) => kid.parent === box.id)).map((box) => box.id));
	for (const edge of edges) {
		if (!boxed.has(edge.from) || !boxed.has(edge.to)) continue;
		shapes.push({ id: edgeId(edge), kind: "arrow", from: boxId(edge.from), to: boxId(edge.to), route: "auto", ...(edge.label ? { text: edge.label } : {}), drawnBy: DRAWN_BY });
	}
	return { shapes, nodeOf };
};

// ---------- keeping the board in step ----------

/** The fields of a shape Ogimap owns; where it sits is kept apart, in `placed`. */
const ownedOf = (shape: Shape): string => {
	const { x: _x, y: _y, ...owned } = shape;
	return JSON.stringify(owned);
};

export type Point = { readonly x: number; readonly y: number };
const pointOf = (shape: { readonly x?: number; readonly y?: number }): Point | undefined =>
	typeof shape.x === "number" && typeof shape.y === "number" ? { x: shape.x, y: shape.y } : undefined;
const samePoint = (a: Point | undefined, b: Point | undefined): boolean => a?.x === b?.x && a?.y === b?.y;

/** The ops that bring the board to this drawing. Only shapes whose drawing changed are
 *  set, so the person's edits stand until the map itself changes there; a shape the
 *  person deleted stays deleted until then. A shape still where Workers last placed it
 *  (or never placed by this memory) follows the map's layout; one the person moved
 *  stays where they put it. */
export const boardOpsOf = (
	drawing: Drawing,
	drawn: Readonly<Record<string, string>>,
	placed: Readonly<Record<string, Point>>,
	onBoard: ReadonlyMap<string, { readonly x?: number; readonly y?: number }>,
): { readonly ops: BoardOp[]; readonly drawn: Record<string, string>; readonly placed: Record<string, Point> } => {
	const ops: BoardOp[] = [];
	const next: Record<string, string> = {};
	const nextPlaced: Record<string, Point> = {};
	for (const shape of drawing.shapes) {
		const owned = ownedOf(shape);
		next[shape.id] = owned;
		const at = pointOf(shape as { x?: number; y?: number });
		const here = onBoard.get(shape.id);
		if (here === undefined) {
			if (drawn[shape.id] === owned) continue;
			ops.push({ op: "add", shape: shape as never });
			if (at !== undefined) nextPlaced[shape.id] = at;
			continue;
		}
		const last = placed[shape.id];
		const follows = at !== undefined && (last === undefined || samePoint(pointOf(here), last));
		const keep = follows ? at : last;
		if (keep !== undefined) nextPlaced[shape.id] = keep;
		const move = follows && !samePoint(pointOf(here), at);
		if (drawn[shape.id] === owned && !move) continue;
		const { id: _id, kind: _kind, x: _x, y: _y, ...fields } = shape as Shape & { x?: number; y?: number };
		ops.push({ op: "set", id: shape.id, fields: move ? { ...fields, x: at.x, y: at.y } : fields });
	}
	for (const id of Object.keys(drawn)) if (next[id] === undefined && onBoard.has(id)) ops.push({ op: "remove", id });
	// Arrows bind to boxes, so they go after every box is there.
	ops.sort((a, b) => Number(a.op === "add" && (a.shape as Shape).kind === "arrow") - Number(b.op === "add" && (b.shape as Shape).kind === "arrow"));
	return { ops, drawn: next, placed: nextPlaced };
};

// ---------- reading the person's hand back ----------

const drawnOf = (owned: string | undefined): Record<string, unknown> | undefined => (owned === undefined ? undefined : (JSON.parse(owned) as Record<string, unknown>));

export type Hand = { readonly edits: readonly Edit[]; readonly consumed: readonly string[] };

/** What the person did on the board, as edits for Ogimap: rewritten titles and pseudocode,
 *  deleted boxes and arrows, arrows they drew between boxes, and boxes they drew (the
 *  first line names it; it sits in the module whose frame holds it). `consumed` is the
 *  person's own shapes the edits carry, to clear once they are handed over. */
export const editsOf = (drawing: Drawing, drawn: Readonly<Record<string, string>>, board: readonly BoardShapeRead[]): Hand => {
	const here = new Map(board.map((shape) => [shape.id, shape]));
	const edits: Edit[] = [];
	const consumed: string[] = [];
	const nodes = [...new Set(Object.values(drawing.nodeOf))];
	for (const id of nodes) {
		const drewBox = drawn[boxId(id)] !== undefined || drawn[frameId(id)] !== undefined;
		if (drewBox && !here.has(boxId(id)) && !here.has(frameId(id))) {
			edits.push({ op: "remove", id });
			continue;
		}
		const titleShape = drawn[titleId(id)] !== undefined ? titleId(id) : labelId(id);
		const title = here.get(titleShape)?.text;
		const drewTitle = drawnOf(drawn[titleShape])?.text;
		if (title !== undefined && title !== drewTitle && nameFromTitle(title) !== "") edits.push({ op: "rename", id, name: nameFromTitle(title) });
		const code = here.get(pseudoId(id))?.text;
		const drewCode = drawnOf(drawn[pseudoId(id)])?.text;
		if (code !== undefined && drewCode !== undefined && code !== drewCode) edits.push({ op: "pseudo", id, lines: linesFromCode(code) });
	}
	for (const [shapeId, owned] of Object.entries(drawn)) {
		const shape = drawnOf(owned);
		if (shape?.kind !== "arrow" || here.has(shapeId)) continue;
		const from = drawing.nodeOf[shape.from as string];
		const to = drawing.nodeOf[shape.to as string];
		if (from !== undefined && to !== undefined) edits.push({ op: "disconnect", from, to });
	}
	const frames = Object.entries(drawing.nodeOf).filter(([shapeId]) => shapeId.startsWith("om-frame-") && here.has(shapeId)).map(([shapeId, node]) => ({ node, at: here.get(shapeId)! }));
	const inside = (shape: BoardShapeRead): string | null => {
		const cx = (shape.x ?? 0) + (shape.w ?? 0) / 2;
		const cy = (shape.y ?? 0) + (shape.h ?? 0) / 2;
		return frames.find(({ at }) => cx >= (at.x ?? 0) && cx <= (at.x ?? 0) + (at.w ?? 0) && cy >= (at.y ?? 0) && cy <= (at.y ?? 0) + (at.h ?? 0))?.node ?? null;
	};
	const sketched = new Set<string>();
	for (const shape of board) {
		if (isOurs(shape.id) || shape.drawnBy === DRAWN_BY || shape.kind !== "rect" || !shape.text?.trim()) continue;
		const [first, ...rest] = shape.text.trim().split("\n");
		edits.push({ op: "add", key: shape.id, name: first!.trim(), parent: inside(shape), lines: rest.map((line) => line.trim()).filter(Boolean) });
		sketched.add(shape.id);
		consumed.push(shape.id);
	}
	const endOf = (end: unknown): string | undefined => (typeof end !== "string" ? undefined : (drawing.nodeOf[end] ?? (sketched.has(end) ? end : undefined)));
	for (const shape of board) {
		if (isOurs(shape.id) || shape.drawnBy === DRAWN_BY || shape.kind !== "arrow") continue;
		const from = endOf(shape.from);
		const to = endOf(shape.to);
		if (from === undefined || to === undefined || from === to) continue;
		edits.push({ op: "connect", from, to, ...(shape.text ? { label: shape.text } : {}) });
		consumed.push(shape.id);
	}
	return { edits, consumed };
};
