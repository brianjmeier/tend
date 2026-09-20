// workflow-diagram.ts — the plan's geometry, pure and browser-safe: the
// order the nodes stand in, where each box and port sits, the route every
// edge takes and where its marks and label ride. The board's shapes never
// reach the view, so the diagram lays itself out: nodes left → right in
// the order the traversal edges give, one row of four, connectors
// port-to-port with the board's own marks (soft corners, open tips). The
// phone stacks the same boxes down one spine.
import type { ArtefactKind, EdgeVia, HandoffInject, WorkflowEdge, WorkflowNode, WorkflowRecord } from "../lib/workflow-record";
import { opt } from "../lib/decode";
import { edgeVia } from "../lib/workflow-plan";

export type Pt = readonly [number, number];

/* ————— the drawing's constants (gen_plan.ts) ————— */

export const BOX = { w: 160, h: 146, gap: 96, pad: 14, top: 36, port: 96, portStep: 24, perRow: 4, rowGap: 72 } as const;
export const PHONE = { x: 12, h: 112, gap: 56, top: 30, margin: 36 } as const;
export const FLYOUT_W = 440;

/* ————— order ————— */

const isTraversal = (edge: WorkflowEdge): boolean => edgeVia(edge) !== "send";

/** Nodes left → right as the traversal edges (move · spawn) order them; a
 *  send is a message and shapes nothing. Ties, and whatever a loop leaves
 *  unordered, keep the record's order. */
export const planOrder = (record: WorkflowRecord): readonly WorkflowNode[] => {
	const ids = record.nodes.map((node) => node.id);
	const known = new Set(ids);
	const traversal = record.edges.filter((edge) => isTraversal(edge) && known.has(edge.from) && known.has(edge.to));
	const remaining = new Set(ids);
	const order: string[] = [];
	const indegree = (id: string): number => traversal.filter((edge) => edge.to === id && remaining.has(edge.from)).length;
	while (remaining.size > 0) {
		const next = ids.find((id) => remaining.has(id) && indegree(id) === 0) ?? ids.find((id) => remaining.has(id))!;
		order.push(next);
		remaining.delete(next);
	}
	return order.map((id) => record.nodes.find((node) => node.id === id)!);
};

/* ————— ports ————— */

export type Port = { readonly name: string; readonly kind: ArtefactKind; readonly y: number; readonly inject?: HandoffInject; readonly from?: WorkflowNode; readonly path?: string };

const kindOf = (record: WorkflowRecord, name: string): ArtefactKind => record.nodes.flatMap((node) => node.produces ?? []).find((artefact) => artefact.name === name)?.kind ?? "text";

/** What enters a node, one port per consumed name: its kind, and the edge that brings it (where it lands, from whom). */
export const consumesOf = (record: WorkflowRecord, node: WorkflowNode): readonly Port[] =>
	(node.consumes ?? []).map((name, index) => {
		const edge = record.edges.find((candidate) => candidate.to === node.id && candidate.handoff?.name === name);
		const from = edge === undefined ? undefined : record.nodes.find((candidate) => candidate.id === edge.from);
		return { name, kind: kindOf(record, name), y: BOX.port + index * BOX.portStep, ...(edge?.handoff === undefined ? {} : { inject: edge.handoff.inject, ...opt("path", edge.handoff.path) }), ...opt("from", from) };
	});

/** What leaves a node, one port per artefact. */
export const producesOf = (node: WorkflowNode): readonly Port[] => (node.produces ?? []).map((artefact, index) => ({ name: artefact.name, kind: artefact.kind, y: BOX.port + index * BOX.portStep }));

/* ————— the flow layout ————— */

export type PlacedNode = { readonly node: WorkflowNode; readonly index: number; readonly x: number; readonly y: number; readonly consumes: readonly Port[]; readonly produces: readonly Port[] };

export type RouteShape = "straight" | "fork" | "loop";

export type PlanRoute = {
	readonly edge: WorkflowEdge;
	readonly via: EdgeVia;
	readonly shape: RouteShape;
	readonly from: PlacedNode;
	readonly to: PlacedNode;
	readonly points: readonly Pt[];
	/** Where the via's mark rides: the session dot, the fork's root, the plane. */
	readonly mark: Pt;
	/** Where the handoff's words sit; `inline` puts plane · name · inject on the line itself. */
	readonly label: { readonly x: number; readonly y: number; readonly inline: boolean };
};

export type PlanLayout = { readonly width: number; readonly height: number; readonly boxH: number; readonly nodes: readonly PlacedNode[]; readonly routes: readonly PlanRoute[] };

type Segment = readonly [Pt, Pt];

const segmentsOf = (points: readonly Pt[]): readonly Segment[] => points.slice(1).map((point, index): Segment => [points[index]!, point]);
const isHorizontal = ([a, b]: Segment): boolean => a[1] === b[1];
const spanOf = ([a, b]: Segment): number => Math.abs(b[0] - a[0]);

/** The longest flat run of a route, the first when two tie; a route with none reads end to end. */
const longestHorizontal = (points: readonly Pt[]): Segment => {
	const horizontals = segmentsOf(points).filter(isHorizontal);
	if (horizontals.length === 0) return [points[0]!, points[points.length - 1]!];
	return horizontals.reduce((best, segment) => (spanOf(segment) > spanOf(best) ? segment : best));
};

const midOf = ([a, b]: Segment): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** A route that turns back or changes row loops; a spawn between neighbours forks; the rest run straight. */
const routeShapeOf = (loops: boolean, via: EdgeVia): RouteShape => {
	if (loops) return "loop";
	return via === "spawn" ? "fork" : "straight";
};

/** Where the via mark sits on a spine between stacked neighbours: a spawn's fork hugs the source, a move's dot sits mid-gap. */
const spineMark = (cx: number, bottom: number, via: EdgeVia): Pt => (via === "spawn" ? [cx, bottom + 10] : [cx, bottom + PHONE.gap / 2]);

const portY = (ports: readonly Port[], name: string | undefined): number => ports.find((port) => port.name === name)?.y ?? BOX.port;

/** An edge's two placed ends, or nothing when the record lacks a node it names. */
const endsOf = <Placed extends { readonly node: WorkflowNode }>(placed: readonly Placed[], edge: WorkflowEdge): { readonly from: Placed; readonly to: Placed } | null => {
	const from = placed.find((candidate) => candidate.node.id === edge.from);
	const to = placed.find((candidate) => candidate.node.id === edge.to);
	return from === undefined || to === undefined ? null : { from, to };
};

/** Where a route leaves and lands: just past the source's produce port, just before the target's consume port. */
type Ports = { readonly sx: number; readonly sy: number; readonly tx: number; readonly ty: number };

/** Back the way it came: down under the source's row, along, up into the target. */
const backPoints = ({ sx, sy, tx, ty }: Ports, under: number): Pt[] => [[sx, sy], [sx, under], [tx - 20, under], [tx - 20, ty], [tx, ty]];

/** Along one row: straight when the ports align, one jog otherwise. */
const sameRowPoints = ({ sx, sy, tx, ty }: Ports): Pt[] => {
	const midx = (sx + tx) / 2;
	return sy === ty ? [[sx, sy], [tx, ty]] : [[sx, sy], [midx, sy], [midx, ty], [tx, ty]];
};

/** Down to the next row: out, down through the row gap, along, up into the target. */
const acrossRowsPoints = ({ sx, sy, tx, ty }: Ports, gapY: number): Pt[] => [[sx, sy], [sx + 12, sy], [sx + 12, gapY], [tx - 20, gapY], [tx - 20, ty], [tx, ty]];

/** The whole drawing: boxes in rows of four, every edge routed port to port. */
export const planLayout = (record: WorkflowRecord): PlanLayout => {
	const ordered = planOrder(record);
	const consumes = new Map(ordered.map((node) => [node.id, consumesOf(record, node)]));
	const produces = new Map(ordered.map((node) => [node.id, producesOf(node)]));
	const deepest = Math.max(0, ...[...consumes.values(), ...produces.values()].map((ports) => ports.length));
	const boxH = Math.max(BOX.h, BOX.port + (deepest - 1) * BOX.portStep + 26);
	const rowStride = boxH + BOX.rowGap;
	const nodes: PlacedNode[] = ordered.map((node, index) => ({
		node,
		index,
		x: BOX.pad + (index % BOX.perRow) * (BOX.w + BOX.gap),
		y: BOX.top + Math.floor(index / BOX.perRow) * rowStride,
		consumes: consumes.get(node.id)!,
		produces: produces.get(node.id)!,
	}));
	const perRow = Math.max(1, Math.min(nodes.length, BOX.perRow));
	const rows = Math.max(1, Math.ceil(nodes.length / BOX.perRow));
	const width = BOX.pad * 2 + perRow * BOX.w + (perRow - 1) * BOX.gap;
	const height = BOX.top + rows * boxH + (rows - 1) * BOX.rowGap + 36;
	const rowBottom = (placed: PlacedNode): number => placed.y + boxH;
	const rowOf = (placed: PlacedNode): number => Math.floor(placed.index / BOX.perRow);
	const routeOf = (edge: WorkflowEdge, { from, to }: { readonly from: PlacedNode; readonly to: PlacedNode }): PlanRoute => {
		const via = edgeVia(edge);
		const name = edge.handoff?.name;
		const ports: Ports = { sx: from.x + BOX.w + 6, sy: from.y + portY(from.produces, name), tx: to.x - 8, ty: to.y + portY(to.consumes, name) };
		const back = to.index <= from.index;
		const sameRow = rowOf(to) === rowOf(from);
		const pointsOf = (): Pt[] => {
			if (back) return backPoints(ports, rowBottom(from) + 18);
			if (sameRow) return sameRowPoints(ports);
			return acrossRowsPoints(ports, rowBottom(from) + BOX.rowGap / 2);
		};
		const points = pointsOf();
		const shape = routeShapeOf(back || !sameRow, via);
		const along = midOf(longestHorizontal(points));
		const mark: Pt = via === "spawn" && shape !== "loop" ? [ports.sx + 8, ports.sy] : along;
		const label = shape === "loop" ? { x: along[0], y: along[1], inline: true } : { x: (ports.sx + ports.tx) / 2, y: ports.sy, inline: false };
		return { edge, via, shape, from, to, points, mark, label };
	};
	const routes = record.edges.flatMap((edge) => {
		const ends = endsOf(nodes, edge);
		return ends === null ? [] : [routeOf(edge, ends)];
	});
	return { width, height, boxH, nodes, routes };
};

/* ————— the phone's stack ————— */

export type StackedNode = PlacedNode & { readonly w: number };
export type StackRoute = Omit<PlanRoute, "from" | "to" | "shape"> & { readonly from: StackedNode; readonly to: StackedNode; readonly shape: "spine" | "margin" };
export type StackLayout = { readonly width: number; readonly height: number; readonly nodes: readonly StackedNode[]; readonly routes: readonly StackRoute[] };

/** The same boxes down one spine, the frame `width` wide: adjacent edges ride the spine, every other edge the right margin. */
export const stackLayout = (record: WorkflowRecord, width: number): StackLayout => {
	const ordered = planOrder(record);
	const w = Math.max(200, width - PHONE.margin);
	const nodes: StackedNode[] = ordered.map((node, index) => ({
		node,
		index,
		x: PHONE.x,
		y: PHONE.top + index * (PHONE.h + PHONE.gap),
		w,
		consumes: consumesOf(record, node),
		produces: producesOf(node),
	}));
	const cx = PHONE.x + w - 46;
	const rx = PHONE.x + w + 12;
	const leaving = new Map<string, number>();
	const routeOf = (edge: WorkflowEdge, { from, to }: { readonly from: StackedNode; readonly to: StackedNode }): StackRoute => {
		const via = edgeVia(edge);
		const bottom = from.y + PHONE.h;
		const adjacent = to.index === from.index + 1;
		const points: Pt[] = adjacent
			? [[cx, bottom + 2], [cx, to.y - 8]]
			: [[cx, bottom + 2], [cx, bottom + 18], [rx, bottom + 18], [rx, to.y + 36], [PHONE.x + w + 8, to.y + 36]];
		const mark: Pt = adjacent ? spineMark(cx, bottom, via) : [rx, (bottom + 18 + to.y + 36) / 2];
		const stacked = leaving.get(from.node.id) ?? 0;
		leaving.set(from.node.id, stacked + 1);
		return { edge, via, shape: adjacent ? "spine" : "margin", from, to, points, mark, label: { x: PHONE.x + 10, y: bottom + 12 + stacked * 16, inline: false } };
	};
	const routes = record.edges.flatMap((edge) => {
		const ends = endsOf(nodes, edge);
		return ends === null ? [] : [routeOf(edge, ends)];
	});
	const last = nodes[nodes.length - 1];
	return { width: w + PHONE.margin, height: last === undefined ? PHONE.top + 36 : last.y + PHONE.h + 36, nodes, routes };
};

/* ————— marks ————— */

/** The board's open tip (board-geometry `arrowHeadPoints`): 9 back, ±4 across, following the last segment. */
export const arrowHead = (route: readonly Pt[]): string => {
	const tip = route[route.length - 1];
	if (tip === undefined) return "";
	const lengthTo = (point: Pt): number => Math.hypot(tip[0] - point[0], tip[1] - point[1]);
	const before = route.slice(0, -1).reverse().find((point) => lengthTo(point) >= 1e-6);
	if (before === undefined) return "";
	const length = lengthTo(before);
	const dx = (tip[0] - before[0]) / length, dy = (tip[1] - before[1]) / length;
	const p = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;
	return `M${p(tip[0] - dx * 9 - dy * 4, tip[1] - dy * 9 + dx * 4)} L${p(tip[0], tip[1])} L${p(tip[0] - dx * 9 + dy * 4, tip[1] - dy * 9 - dx * 4)}`;
};

/** An orthogonal polyline with soft corners (radius 6). */
export const softPath = (points: readonly Pt[], radius = 6): string => {
	if (points.length === 0) return "";
	let d = `M${points[0]![0]} ${points[0]![1]}`;
	for (let index = 1; index < points.length - 1; index++) {
		const [px, py] = points[index - 1]!, [cx, cy] = points[index]!, [nx, ny] = points[index + 1]!;
		const ux = Math.sign(cx - px), uy = Math.sign(cy - py), vx = Math.sign(nx - cx), vy = Math.sign(ny - cy);
		d += ` L${cx - ux * radius} ${cy - uy * radius} Q${cx} ${cy} ${cx + vx * radius} ${cy + vy * radius}`;
	}
	const [ex, ey] = points[points.length - 1]!;
	return `${d} L${ex} ${ey}`;
};

/** The spawn's open branch off its root: `q6 0 9 6 l6 10` along the flow, turned for a downward spine. */
export const forkPath = ([x, y]: Pt, down = false): string => (down ? `M${x} ${y} q0 6 -6 9 l-10 6` : `M${x} ${y} q6 0 9 6 l6 10`);
