import type { BoardOp } from "tend";

/** Ogimap's map drawn as the board's own shapes: a box per abstraction (a rectangle, a
 *  bold title saying its state, its pseudocode as editable text), a washed frame per
 *  module around its boxes, and an arrow per call bound to the boxes it joins. The
 *  person edits it like any drawing; `draftOf` reads those edits back as Ogimap's draft. */

export const DRAWN_BY = "ogimap";

export type MapNode = {
	readonly id: string;
	readonly name: string;
	readonly parent?: string | null;
	readonly kind: string;
	readonly pseudo: readonly string[];
	readonly was?: readonly string[];
	readonly status?: "built" | "stale" | "proposal";
	readonly ways?: readonly unknown[];
	readonly by?: "human";
	readonly removed?: boolean;
};
export type MapEdge = { readonly from: string; readonly to: string; readonly label?: string; readonly kind?: string; readonly by?: "human"; readonly removed?: boolean };
export type FlowMap = { readonly title: string; readonly nodes: readonly MapNode[]; readonly edges: readonly MapEdge[]; readonly flows: readonly unknown[] };

/** What Workers reads from Ogimap's `GET /api/state`. */
export type OgimapState = {
	readonly map: FlowMap | null;
	readonly busy: string | null;
	readonly last: { readonly summary: string; readonly error?: string } | null;
	readonly task: { readonly phase: string; readonly title?: string; readonly prompt: string; readonly focus?: readonly string[] } | null;
	readonly drift?: readonly string[];
};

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

// ---------- ids: one family per node, readable back ----------

const safe = (id: string): string => id.replace(/[^\w.-]/g, "_");
export const boxId = (node: string): string => `om-box-${safe(node)}`;
const titleId = (node: string): string => `om-title-${safe(node)}`;
const pseudoId = (node: string): string => `om-code-${safe(node)}`;
const frameId = (node: string): string => `om-frame-${safe(node)}`;
const labelId = (node: string): string => `om-label-${safe(node)}`;
const edgeId = (edge: MapEdge): string => `om-edge-${safe(edge.from)}--${safe(edge.to)}`;
const isOurs = (id: string): boolean => id.startsWith("om-");

// ---------- what a box says ----------

const STATE_WORD: Readonly<Record<string, string>> = { stale: "to build", proposal: "proposed" };
const STATE_COLOR: Readonly<Record<string, string>> = { built: "green", stale: "accent", proposal: "amber" };
const ADDED = "+ ";

const titleOf = (node: MapNode, drift: boolean): string => {
	const word = drift ? "code changed" : STATE_WORD[node.status ?? "built"];
	return word === undefined ? node.name : `${node.name} · ${word}`;
};
const nameFromTitle = (text: string): string => text.replace(/ · (to build|proposed|code changed)$/, "").trim();

/** The pseudocode, with the lines the task's plan adds marked `+ `. */
const codeOf = (node: MapNode): string => {
	const was = node.was ?? (node.status === "proposal" ? [] : node.pseudo);
	return node.pseudo.map((line) => (was.includes(line) ? line : `${ADDED}${line}`)).join("\n");
};
const linesFromCode = (text: string): string[] =>
	text.split("\n").map((line) => (line.startsWith(ADDED) ? line.slice(ADDED.length) : line).replace(/\s+$/, "")).filter((line, at, all) => line !== "" || at < all.length - 1);

// ---------- layout ----------

// The board's own text metrics: small text is 12px on 14px lines, about 7px a
// character; a text shape's y is the middle of its block, not its top.
const LINE = 14;
const CHAR = 7;
const BOX_W = 300;
const PAD = 12;
const WRAP = BOX_W - 2 * PAD;
const FRAME_PAD = 16;
const FRAME_HEAD = 44;
const GAP = 14;
const COL_GAP = 96;
const TOP = 120;

/** How many lines a text takes once the board wraps it at this width, word by word. */
const wrappedLines = (text: string, width: number): number => {
	const columns = Math.floor(width / CHAR);
	return text.split("\n").reduce((sum, line) => {
		let lines = 1;
		let used = 0;
		for (const word of line.split(" ")) {
			const room = used === 0 ? word.length : used + 1 + word.length;
			if (room <= columns) used = room;
			else {
				lines += used === 0 ? 0 : 1;
				used = Math.min(word.length, columns);
				lines += Math.floor(Math.max(0, word.length - 1) / columns);
			}
		}
		return sum + lines;
	}, 0);
};

/** Where a text block whose top line sits at `top` puts its middle. */
const middleOf = (top: number, lines: number, line = LINE): number => top + line / 2 + ((lines - 1) * line) / 2;

const CODE_TOP = PAD + LINE + 10;
const boxHeight = (node: MapNode): number => CODE_TOP + wrappedLines(codeOf(node), WRAP) * LINE + PAD;

/** How far down the chain of calls each node sits: 0 for one nothing among them calls.
 *  `endOf` names the node among them an edge's end belongs to; a cycle stops growing
 *  once it reaches the number of nodes. */
const depthsOf = (nodes: readonly MapNode[], edges: readonly MapEdge[], endOf: (id: string) => string | undefined): Map<string, number> => {
	const depth = new Map(nodes.map((node) => [node.id, 0]));
	for (let pass = 0; pass < nodes.length; pass++)
		for (const edge of edges) {
			const from = endOf(edge.from);
			const to = endOf(edge.to);
			if (from === undefined || to === undefined || from === to || !depth.has(from) || !depth.has(to)) continue;
			const next = depth.get(from)! + 1;
			if (depth.get(to)! < next && next < nodes.length) depth.set(to, next);
		}
	return depth;
};

/** The top-level abstractions in columns, by the longest chain of calls into each. */
const columnsOf = (tops: readonly MapNode[], edges: readonly MapEdge[], topOf: (id: string) => string | undefined): MapNode[][] => {
	const depth = depthsOf(tops, edges, topOf);
	const columns: MapNode[][] = [];
	for (const node of tops) (columns[depth.get(node.id)!] ??= []).push(node);
	return columns.filter((column) => column !== undefined);
};

/** A module's boxes top to bottom so that a caller sits above what it calls, keeping
 *  the map's order otherwise: calls inside a module then run down, not across boxes. */
const inCallOrder = (kids: readonly MapNode[], edges: readonly MapEdge[]): MapNode[] => {
	const depth = depthsOf(kids, edges, (id) => id);
	return [...kids].sort((a, b) => depth.get(a.id)! - depth.get(b.id)!);
};

// ---------- drawing ----------

export type Drawing = { readonly shapes: readonly Shape[]; readonly nodeOf: Readonly<Record<string, string>> };

/** The board's shapes for the part of the map a task works in (all of it without a task). */
export const drawingOf = (state: OgimapState, url: string, stopped: string | null): Drawing => {
	const map = state.map;
	const focus = state.task?.focus;
	const nodes = (map?.nodes ?? []).filter((node) => focus === undefined || focus.includes(node.id));
	const byId = new Map(nodes.map((node) => [node.id, node]));
	const drift = new Set(state.drift ?? []);
	const topOf = (id: string): string | undefined => {
		let node = byId.get(id);
		while (node?.parent && byId.has(node.parent)) node = byId.get(node.parent);
		return node?.id;
	};
	const shapes: Shape[] = [];
	const nodeOf: Record<string, string> = {};
	const box = (node: MapNode, x: number, y: number): number => {
		const h = boxHeight(node);
		const group = boxId(node.id);
		shapes.push({ id: boxId(node.id), kind: "rect", x, y, w: BOX_W, h, corners: "round", color: drift.has(node.id) ? "brick" : STATE_COLOR[node.status ?? "built"], fill: node.status === "proposal" ? "wash" : "none", group, drawnBy: DRAWN_BY });
		shapes.push({ id: titleId(node.id), kind: "text", x: x + PAD, y: middleOf(y + PAD, 1), text: titleOf(node, drift.has(node.id)), bold: true, size: "s", wrapWidth: WRAP, group, drawnBy: DRAWN_BY });
		shapes.push({ id: pseudoId(node.id), kind: "text", x: x + PAD, y: middleOf(y + CODE_TOP, wrappedLines(codeOf(node), WRAP)), text: codeOf(node), size: "s", wrapWidth: WRAP, group, drawnBy: DRAWN_BY });
		for (const id of [boxId(node.id), titleId(node.id), pseudoId(node.id)]) nodeOf[id] = node.id;
		return h;
	};

	const task = state.task;
	const standing = stopped !== null ? `Ogimap stopped: ${stopped}`
		: state.last?.error ? state.last.error
		: state.busy === "framing" ? "The Worker is drawing the map for this task…"
		: state.busy === "turn" ? "The Worker has the pen: building what the map says…"
		: task?.phase === "done" ? "Done: everything on this map is built."
		: "Your pen: edit the boxes, draw arrows, then hand the pen to the Worker.";
	shapes.push({ id: "om-head-title", kind: "text", x: 0, y: middleOf(0, 1, 28), text: task?.title ?? map?.title ?? "Ogimap", bold: true, size: "l", wrapWidth: 1200, drawnBy: DRAWN_BY });
	shapes.push({ id: "om-head-standing", kind: "text", x: 0, y: middleOf(40, 1), text: standing, size: "s", wrapWidth: 1200, color: state.last?.error || stopped !== null ? "brick" : "muted", drawnBy: DRAWN_BY });
	shapes.push({ id: "om-head-link", kind: "text", x: 0, y: middleOf(60, 1), text: `Flows and other ways: ${url}`, size: "s", wrapWidth: 1200, color: "muted", drawnBy: DRAWN_BY });

	const tops = nodes.filter((node) => !node.parent || !byId.has(node.parent));
	const columns = columnsOf(tops, map?.edges ?? [], topOf);
	let x = 0;
	for (const column of columns) {
		let y = TOP;
		for (const top of column) {
			const kids = inCallOrder(nodes.filter((node) => node.parent === top.id), map?.edges ?? []);
			if (kids.length === 0) {
				y += box(top, x + FRAME_PAD, y) + 40;
				continue;
			}
			const start = y;
			let inner = y + FRAME_HEAD;
			const at = shapes.length;
			for (const kid of kids) inner += box(kid, x + FRAME_PAD, inner) + GAP;
			const h = inner - start + FRAME_PAD - GAP;
			// The frame goes under its boxes, and its label says what the module is for.
			shapes.splice(at, 0,
				{ id: frameId(top.id), kind: "rect", x, y: start, w: BOX_W + 2 * FRAME_PAD, h, corners: "round", color: drift.has(top.id) ? "brick" : "muted", fill: "wash", group: frameId(top.id), drawnBy: DRAWN_BY },
				{ id: labelId(top.id), kind: "text", x: x + FRAME_PAD, y: middleOf(start + 12, 1, 19), text: titleOf(top, drift.has(top.id)), bold: true, size: "m", wrapWidth: WRAP, group: frameId(top.id), drawnBy: DRAWN_BY },
			);
			nodeOf[frameId(top.id)] = top.id;
			nodeOf[labelId(top.id)] = top.id;
			y = start + h + 40;
		}
		x += BOX_W + 2 * FRAME_PAD + COL_GAP;
	}

	const boxed = new Set(nodes.filter((node) => !nodes.some((kid) => kid.parent === node.id)).map((node) => node.id));
	for (const edge of map?.edges ?? []) {
		if (!boxed.has(edge.from) || !boxed.has(edge.to)) continue;
		shapes.push({ id: edgeId(edge), kind: "arrow", from: boxId(edge.from), to: boxId(edge.to), route: "auto", ...(edge.label ? { text: edge.label } : {}), drawnBy: DRAWN_BY });
	}
	return { shapes, nodeOf };
};

// ---------- keeping the board in step ----------

/** The fields of a shape Ogimap owns; where it sits is the person's once drawn. */
const ownedOf = (shape: Shape): string => {
	const { x: _x, y: _y, ...owned } = shape;
	return JSON.stringify(owned);
};

/** The ops that bring the board to this drawing. Only shapes whose drawing changed are
 *  set, so the person's edits stand until the map itself changes there; a shape the
 *  person deleted stays deleted until then; nothing the person moved is moved back. */
export const boardOpsOf = (drawing: Drawing, drawn: Readonly<Record<string, string>>, onBoard: ReadonlySet<string>): { readonly ops: BoardOp[]; readonly drawn: Record<string, string> } => {
	const ops: BoardOp[] = [];
	const next: Record<string, string> = {};
	for (const shape of drawing.shapes) {
		const owned = ownedOf(shape);
		next[shape.id] = owned;
		if (drawn[shape.id] === owned) continue;
		if (!onBoard.has(shape.id)) ops.push({ op: "add", shape: shape as never });
		else {
			const { id: _id, kind: _kind, x: _x, y: _y, ...fields } = shape;
			ops.push({ op: "set", id: shape.id, fields });
		}
	}
	for (const id of Object.keys(drawn)) if (next[id] === undefined && onBoard.has(id)) ops.push({ op: "remove", id });
	// Arrows bind to boxes, so they go after every box is there.
	ops.sort((a, b) => Number(a.op === "add" && (a.shape as Shape).kind === "arrow") - Number(b.op === "add" && (b.shape as Shape).kind === "arrow"));
	return { ops, drawn: next };
};

// ---------- reading the person's edits back ----------

const textOf = (owned: string | undefined): string | undefined => (owned === undefined ? undefined : (JSON.parse(owned) as { text?: string }).text);

export type Draft = { readonly draft: FlowMap; readonly edits: number; readonly consumed: readonly string[] };

/** The person's edits on the board as Ogimap's draft: rewritten titles and pseudocode,
 *  deleted boxes and arrows, arrows they drew between boxes, and boxes they drew (the
 *  first line names it; it sits in the module whose frame holds it). `consumed` is the
 *  person's own shapes that became part of the draft, to clear once it is handed over. */
export const draftOf = (map: FlowMap, drawing: Drawing, drawn: Readonly<Record<string, string>>, board: readonly BoardShapeRead[]): Draft => {
	const here = new Map(board.map((shape) => [shape.id, shape]));
	let edits = 0;
	const nodes = map.nodes.map((node) => {
		if (!Object.values(drawing.nodeOf).includes(node.id)) return node;
		const box = here.has(boxId(node.id)) || here.has(frameId(node.id));
		if (!box && (drawn[boxId(node.id)] !== undefined || drawn[frameId(node.id)] !== undefined)) {
			edits++;
			return { ...node, removed: true };
		}
		let changed: MapNode = node;
		const title = here.get(titleId(node.id))?.text ?? here.get(labelId(node.id))?.text;
		const drewTitle = textOf(drawn[titleId(node.id)]) ?? textOf(drawn[labelId(node.id)]);
		if (title !== undefined && drewTitle !== undefined && title !== drewTitle && nameFromTitle(title) !== "") changed = { ...changed, name: nameFromTitle(title) };
		const code = here.get(pseudoId(node.id))?.text;
		const drewCode = textOf(drawn[pseudoId(node.id)]);
		if (code !== undefined && drewCode !== undefined && code !== drewCode) changed = { ...changed, pseudo: linesFromCode(code) };
		if (changed !== node) edits++;
		return changed;
	});
	const edges = map.edges.map((edge) => {
		if (drawn[edgeId(edge)] !== undefined && !here.has(edgeId(edge))) {
			edits++;
			return { ...edge, removed: true };
		}
		return edge;
	});
	const consumed: string[] = [];
	const added: MapNode[] = [];
	const frames = map.nodes.filter((node) => here.has(frameId(node.id))).map((node) => ({ node: node.id, at: here.get(frameId(node.id))! }));
	const inside = (shape: BoardShapeRead): string | null => {
		const cx = (shape.x ?? 0) + (shape.w ?? 0) / 2;
		const cy = (shape.y ?? 0) + (shape.h ?? 0) / 2;
		const frame = frames.find(({ at }) => cx >= (at.x ?? 0) && cx <= (at.x ?? 0) + (at.w ?? 0) && cy >= (at.y ?? 0) && cy <= (at.y ?? 0) + (at.h ?? 0));
		return frame?.node ?? null;
	};
	const sketched = new Map<string, string>();
	for (const shape of board) {
		if (isOurs(shape.id) || shape.drawnBy === DRAWN_BY || shape.kind !== "rect" || !shape.text?.trim()) continue;
		const [first, ...rest] = shape.text.trim().split("\n");
		const id = `new-${safe(first!.trim().toLowerCase())}`;
		added.push({ id, name: first!.trim(), parent: inside(shape), kind: "step", pseudo: rest.map((line) => line.trim()).filter(Boolean), status: "proposal", by: "human" });
		sketched.set(shape.id, id);
		consumed.push(shape.id);
		edits++;
	}
	const nodeAt = (end: unknown): string | undefined => (typeof end === "string" ? drawing.nodeOf[end] ?? sketched.get(end) : undefined);
	for (const shape of board) {
		if (isOurs(shape.id) || shape.drawnBy === DRAWN_BY || shape.kind !== "arrow") continue;
		const from = nodeAt(shape.from);
		const to = nodeAt(shape.to);
		if (from === undefined || to === undefined || from === to) continue;
		edges.push({ from, to, ...(shape.text ? { label: shape.text } : {}), kind: "call", by: "human" });
		consumed.push(shape.id);
		edits++;
	}
	return { draft: { ...map, nodes: [...nodes, ...added], edges }, edits, consumed };
};
