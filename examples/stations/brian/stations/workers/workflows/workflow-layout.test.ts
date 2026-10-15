import { expect, test } from "bun:test";

import { boardArrowRoute, type BoardShape as CoreShape } from "../../../../../../packages/boards/src/board-geometry";
import { boardArrowLabel } from "../../../../../../packages/boards/src/board-layout";
import { ROOT } from "./workflow-graph";
import { chipShapeId, layoutWorkflow, queuedShapeId, rootShapeId, stageShapeId, type Box, type WorkflowLayout } from "./workflow-layout";
import { UNDRAWN, type EdgeKind, type Stay, type Task, type TaskState, type WorkflowEdge, type WorkflowNode, type WorkflowRecord } from "./workflow-record";

type Point = { x: number; y: number };

const seeded = (seed: number) => {
	let state = seed >>> 0;
	const next = (): number => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const below = (n: number): number => Math.floor(next() * n);
	return { below, pick: <T>(items: readonly T[]): T => items[below(items.length)]! };
};

const AT = "2026-10-15T09:00:00.000Z";

const STATES: readonly TaskState["state"][] = ["queued", "releasing", "started", "done", "failed", "held", "cancelled"];

const randomRecord = (seed: number): WorkflowRecord => {
	const random = seeded(seed);
	const ids = Array.from({ length: 1 + random.below(8) }, (_, index) => `n${index}`);
	const edges: WorkflowEdge[] = [];
	const add = (from: string, to: string, kind: EdgeKind) => {
		if (from !== to && !edges.some((edge) => edge.from === from && edge.to === to)) edges.push({ from, to, kind, taken: random.below(2) === 0 ? [] : [{ session: "s", at: AT }] });
	};
	ids.forEach((id, index) => add(index === 0 || random.below(3) === 0 ? ROOT : ids[random.below(index)]!, id, random.below(2) === 0 ? "move" : "spawn"));
	for (let extra = random.below(6); extra > 0; extra--) add(random.pick(ids), random.pick(ids), "spawn");
	const sessions = Array.from({ length: 10 }, (_, index) => `sess-${seed}-${index}`);
	const nodes = ids.map((id): WorkflowNode => ({
		id,
		title: `Stage ${id} of the work`,
		prompt: "p",
		stays: Array.from({ length: random.below(6) }, (): Stay => ({ session: random.pick(sessions), enteredAt: AT, ...(random.below(2) === 0 ? { leftAt: AT, outcome: random.pick(["done", "failed: no"]) } : {}) })),
	}));
	const tasks = Array.from({ length: random.below(10) }, (_, index): Task => {
		const state = random.pick(STATES);
		const node = random.pick(nodes);
		const session = node.stays.length > 0 && random.below(3) > 0 ? random.pick(node.stays).session : null;
		const worker = { slot: `slot-${index}`, session };
		const status: TaskState =
			state === "queued" || state === "cancelled" ? { state } :
			state === "releasing" ? { state, at: AT, kind: "spawn" } :
			state === "held" ? { state, reason: "r" } :
			state === "started" ? { state, worker } :
			{ state, worker, outcome: "o" };
		return { id: `task-${index}`, goal: "g", node: node.id, status };
	});
	const taskArrows = tasks.flatMap((task, index) => (index === 0 || random.below(2) === 0 ? [] : [{ from: tasks[random.below(index)]!.id, to: task.id, kind: random.pick(["move", "spawn"] as const) }]));
	return { owner: `sess-owner-${seed}`, board: "plan", name: "a workflow", nodes, edges, tasks, taskArrows, drawing: UNDRAWN, notes: [] };
};

const boundsOf = (layout: WorkflowLayout, id: string): Box => {
	const shape = layout.shapes.find((each) => each.id === id)!;
	if (shape.kind === "text") return { x: shape.x, y: shape.y, w: shape.text.length * 7, h: 16 };
	return shape as unknown as Box;
};

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const inside = (outer: Box, inner: Box): boolean => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

const boundaryToward = (box: Box, toward: Point): Point => {
	const c = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
	const dx = toward.x - c.x;
	const dy = toward.y - c.y;
	const t = Math.min(dx === 0 ? Infinity : box.w / 2 / Math.abs(dx), dy === 0 ? Infinity : box.h / 2 / Math.abs(dy), 1);
	return { x: c.x + dx * t, y: c.y + dy * t };
};

const routeOf = (layout: WorkflowLayout, arrow: WorkflowLayout["arrows"][number]): Point[] => {
	const from = boundsOf(layout, arrow.from);
	const to = boundsOf(layout, arrow.to);
	return [boundaryToward(from, arrow.points[0]!), ...arrow.points, boundaryToward(to, arrow.points.at(-1)!)];
};

const segmentEnters = (a: Point, b: Point, box: Box): boolean => {
	const e = 0.5;
	const inner = { x0: box.x + e, y0: box.y + e, x1: box.x + box.w - e, y1: box.y + box.h - e };
	let enter = 0;
	let leave = 1;
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	for (const [p, q] of [[-dx, a.x - inner.x0], [dx, inner.x1 - a.x], [-dy, a.y - inner.y0], [dy, inner.y1 - a.y]] as const) {
		if (p === 0) { if (q < 0) return false; continue; }
		const t = q / p;
		if (p < 0) enter = Math.max(enter, t);
		else leave = Math.min(leave, t);
	}
	return leave > enter;
};

const isAxisAligned = (route: readonly Point[]): boolean => route.every((point, index) => index === 0 || point.x === route[index - 1]!.x || point.y === route[index - 1]!.y);

const SEEDS = Array.from({ length: 300 }, (_, index) => index + 1);

test("for any workflow, no two cards overlap, every shape and every arrow lies inside the frame, and no arrow crosses a card", () => {
	for (const seed of SEEDS) {
		const record = randomRecord(seed);
		const layout = layoutWorkflow(record, { x: 120, y: -40 });
		const cards = layout.cards;
		const overlapping = cards.flatMap((a, index) => cards.slice(index + 1).filter((b) => overlaps(a, b)).map((b) => `${a.id} × ${b.id}`));
		expect({ seed, overlapping }).toEqual({ seed, overlapping: [] });
		const outside = layout.shapes.filter((shape) => shape.kind !== "arrow" && shape.kind !== "line" && !inside(layout.frame, boundsOf(layout, shape.id))).map((shape) => shape.id);
		expect({ seed, outside }).toEqual({ seed, outside: [] });
		for (const arrow of layout.arrows) {
			const route = routeOf(layout, arrow);
			expect({ seed, arrow: arrow.id, aligned: isAxisAligned(route) }).toEqual({ seed, arrow: arrow.id, aligned: true });
			expect({ seed, arrow: arrow.id, inFrame: route.every((point) => inside(layout.frame, { ...point, w: 0, h: 0 })) }).toEqual({ seed, arrow: arrow.id, inFrame: true });
			const crossed = cards.filter((card) => route.slice(1).some((point, index) => segmentEnters(route[index]!, point, card))).map((card) => card.id);
			expect({ seed, arrow: arrow.id, crossed }).toEqual({ seed, arrow: arrow.id, crossed: [] });
		}
	}
});

test("for any workflow, every card hangs off the orchestrator: a stage is reached along the drawn edges, a chip stands under a reached stage", () => {
	for (const seed of SEEDS) {
		const record = randomRecord(seed);
		const layout = layoutWorkflow(record, { x: 0, y: 0 });
		const reached = new Set([rootShapeId(record)]);
		for (let grew = true; grew;) {
			grew = false;
			for (const arrow of layout.arrows) if (reached.has(arrow.from) && !reached.has(arrow.to)) { reached.add(arrow.to); grew = true; }
		}
		const stages = new Map(record.nodes.map((node) => [stageShapeId(record, node.id), boundsOf(layout, stageShapeId(record, node.id))]));
		const hanging = layout.cards.filter((card) => {
			if (reached.has(card.id)) return false;
			const above = [...stages].find(([, stage]) => stage.x === card.x && stage.y < card.y);
			return above === undefined || !reached.has(above[0]);
		});
		expect({ seed, hanging: hanging.map((card) => card.id) }).toEqual({ seed, hanging: [] });
	}
});

test("layout is a pure function of the record and the place: the same input draws the same shapes", () => {
	const record = randomRecord(7);
	expect(layoutWorkflow(record, { x: 10, y: 20 })).toEqual(layoutWorkflow(structuredClone(record), { x: 10, y: 20 }));
	const moved = layoutWorkflow(record, { x: 110, y: 20 });
	expect(moved.cards.map((card) => card.x)).toEqual(layoutWorkflow(record, { x: 10, y: 20 }).cards.map((card) => card.x + 100));
});

test("the orchestrator's card sits top-left inside the frame, stages follow in a row by longest path, and each Worker that stood in a stage keeps one chip under it in stay order, queued tasks first and muted", () => {
	const stay = (session: string, over: Partial<Stay> = {}): Stay => ({ session, enteredAt: AT, ...over });
	const record: WorkflowRecord = {
		owner: "sess-owner",
		board: "plan",
		nodes: [
			{ id: "review", title: "Review", prompt: "p", stays: [stay("sess-v")] },
			{ id: "build", title: "Build", prompt: "p", stays: [stay("sess-a", { leftAt: AT, outcome: "built" }), stay("sess-b"), stay("sess-a")] },
		],
		edges: [{ from: ROOT, to: "build", kind: "spawn", taken: [] }, { from: "build", to: "review", kind: "spawn", taken: [] }, { from: "review", to: "build", kind: "spawn", taken: [] }],
		tasks: [{ id: "wire", goal: "g", node: "build", status: { state: "started", worker: { slot: "s1", session: "sess-b" } } }, { id: "ship", goal: "g", node: "build", status: { state: "queued" } }],
		taskArrows: [],
		drawing: UNDRAWN,
		notes: [],
	};
	const layout = layoutWorkflow(record, { x: 0, y: 0 });
	const at = (id: string) => layout.cards.find((card) => card.id === id)!;
	expect(at(rootShapeId(record))).toMatchObject({ x: 24, text: "workflow", link: { session: "sess-owner" } });
	expect(at(stageShapeId(record, "build")).x).toBeLessThan(at(stageShapeId(record, "review")).x);
	const column = layout.cards.filter((card) => card.x === at(stageShapeId(record, "build")).x && card.id !== stageShapeId(record, "build"));
	expect(column.map((card) => [card.id, card.text, card.color])).toEqual([
		[queuedShapeId(record, "ship"), "ship", "muted"],
		[chipShapeId(record, "build", "sess-a"), undefined, "accent"],
		[chipShapeId(record, "build", "sess-b"), "wire", "accent"],
	]);
	expect(column.map((card) => card.y)).toEqual([...column.map((card) => card.y)].sort((a, b) => a - b));
});

const segmentsOf = (route: readonly Point[]): [Point, Point][] => route.slice(1).map((point, index) => [route[index]!, point]);

const sharedRun = ([a, b]: [Point, Point], [c, d]: [Point, Point]): number => {
	if (a.y === b.y && c.y === d.y && a.y === c.y) return Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) - Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x));
	if (a.x === b.x && c.x === d.x && a.x === c.x) return Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) - Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y));
	return 0;
};

test("for any workflow, every arrow runs on its own tracks: no two arrows share a stretch of a lane, a gutter track or a port", () => {
	for (const seed of SEEDS) {
		const layout = layoutWorkflow(randomRecord(seed), { x: 0, y: 0 });
		const routes = layout.arrows.map((arrow) => ({ id: arrow.id, segments: segmentsOf(routeOf(layout, arrow)) }));
		const shared = routes.flatMap((a, index) => routes.slice(index + 1).filter((b) => a.segments.some((one) => b.segments.some((other) => sharedRun(one, other) > 0.5))).map((b) => `${a.id} = ${b.id}`));
		expect({ seed, shared }).toEqual({ seed, shared: [] });
	}
});

type Bounds = { x0: number; y0: number; x1: number; y1: number };

const meets = (a: Bounds, b: Bounds): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

const crosses = (a: Point, b: Point, box: Bounds): boolean => segmentEnters(a, b, { x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0 });

test("for any workflow, the board places every arrow's label clear of every other label, every card and every other arrow", () => {
	for (const seed of SEEDS.slice(0, 120)) {
		const layout = layoutWorkflow(randomRecord(seed), { x: 0, y: 0 });
		const shapes = layout.shapes as unknown as CoreShape[];
		const byId = new Map(shapes.map((shape) => [shape.id, shape]));
		const lines = shapes.filter((shape): shape is Extract<CoreShape, { kind: "arrow" }> => shape.kind === "arrow");
		const labels = lines.map((arrow) => {
			const label = boardArrowLabel(arrow, { x: 0, y: 0 }, shapes);
			return { id: arrow.id, bounds: { x0: label.x - label.width / 2, y0: label.y - label.height / 2, x1: label.x + label.width / 2, y1: label.y + label.height / 2 } };
		});
		const cards = layout.cards.map((card) => ({ id: card.id, bounds: { x0: card.x, y0: card.y, x1: card.x + card.w, y1: card.y + card.h } }));
		const clashes = labels.flatMap((label, index) => [
			...labels.slice(index + 1).filter((other) => meets(label.bounds, other.bounds)).map((other) => `${label.id} label × ${other.id} label`),
			...cards.filter((card) => meets(label.bounds, card.bounds)).map((card) => `${label.id} label × ${card.id}`),
			...lines.filter((other) => other.id !== label.id && segmentsOf(boardArrowRoute(other, byId)!).some(([a, b]) => crosses(a, b, label.bounds))).map((other) => `${label.id} label × ${other.id}`),
		]);
		expect({ seed, clashes }).toEqual({ seed, clashes: [] });
	}
});

test("hyphenated node and task ids never give two arrows one shape id", () => {
	const stage = (id: string): WorkflowNode => ({ id, title: id, prompt: "p", stays: [] });
	const queued = (id: string, node: string): Task => ({ id, goal: "g", node, status: { state: "queued" } });
	const spawn = (from: string, to: string): WorkflowEdge => ({ from, to, kind: "spawn", taken: [] });
	const record: WorkflowRecord = {
		owner: "sess-owner",
		board: "plan",
		nodes: ["a", "a-b", "b-c", "c"].map(stage),
		edges: [spawn(ROOT, "a"), spawn(ROOT, "a-b"), spawn("a-b", "c"), spawn("a", "b-c")],
		tasks: [queued("x", "a"), queued("x-y", "a-b"), queued("y-z", "b-c"), queued("z", "c")],
		taskArrows: [{ from: "x-y", to: "z", kind: "spawn" }, { from: "x", to: "y-z", kind: "spawn" }],
		drawing: UNDRAWN,
		notes: [],
	};
	const ids = layoutWorkflow(record, { x: 0, y: 0 }).shapes.map((shape) => shape.id);
	expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
});
