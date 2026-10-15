import type { BoardReadBoard } from "tend";

import { ROOT, stageOrder } from "./workflow-graph";
import { nodeState, sessionHash, workflowName, type NodeState, type Stay, type Task, type TaskState, type WorkflowEdge, type WorkflowNode, type WorkflowRecord } from "./workflow-record";

export type BoardShape = Extract<BoardReadBoard, { shapes: unknown }>["shapes"][number];
export type BoardColor = NonNullable<BoardShape["color"]>;
type Point = { readonly x: number; readonly y: number };
export type Box = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
type Card = BoardShape & Box & { readonly kind: "rect" };
type Arrow = Extract<BoardShape, { kind: "arrow" }> & { readonly from: string; readonly to: string; readonly points: Point[] };

export type WorkflowLayout = {
	readonly frame: Box;
	readonly cards: readonly Card[];
	readonly arrows: readonly Arrow[];
	readonly shapes: readonly BoardShape[];
};

export const LAYOUT = {
	column: 224,
	gutter: 72,
	pad: 24,
	stage: 88,
	chip: 56,
	chipGap: 24,
	lane: 32,
	track: 12,
	channelPad: 28,
	corner: 6,
} as const;

const COLOUR_OF: Record<NodeState, BoardColor> = { working: "accent", failed: "brick", done: "green", pending: "muted" };

const TASK_COLOUR_OF: Record<TaskState["state"], BoardColor> = { queued: "muted", releasing: "accent", started: "accent", done: "green", failed: "brick", held: "brick", cancelled: "muted" };

export const shapePrefix = (record: Pick<WorkflowRecord, "owner">): string => `wf-${sessionHash(record.owner)}`;

const idOf = (record: Pick<WorkflowRecord, "owner">, ...parts: string[]): string => [shapePrefix(record), ...parts].join("-");

export type FrameSide = "top" | "right" | "bottom" | "left";

export const frameShapeId = (record: Pick<WorkflowRecord, "owner">): string => idOf(record, "frame");
export const frameSideShapeId = (record: Pick<WorkflowRecord, "owner">, side: FrameSide): string => idOf(record, "frame", side);
export const rootShapeId = (record: Pick<WorkflowRecord, "owner">): string => idOf(record, "root");
export const stageShapeId = (record: Pick<WorkflowRecord, "owner">, node: string): string => idOf(record, "n", node);
export const edgeShapeId = (record: Pick<WorkflowRecord, "owner">, edge: Pick<WorkflowEdge, "from" | "to">): string => idOf(record, "e", `${edge.from}_${edge.to}`);
export const chipShapeId = (record: Pick<WorkflowRecord, "owner">, node: string, session: string): string => idOf(record, "c", node, sessionHash(session));
export const queuedShapeId = (record: Pick<WorkflowRecord, "owner">, task: string): string => idOf(record, "t", task);
export const taskArrowShapeId = (record: Pick<WorkflowRecord, "owner">, arrow: { readonly from: string; readonly to: string }): string => idOf(record, "a", `${arrow.from}_${arrow.to}`);

type Chip = { readonly id: string; readonly session: string | null; readonly tasks: readonly Task[]; readonly stay: Stay | null };

const workerSessionOf = (task: Task): string | null => ("worker" in task.status ? task.status.worker.session : null);

const latestStays = (node: WorkflowNode): Stay[] => {
	const order: string[] = [];
	const latest = new Map<string, Stay>();
	for (const stay of node.stays) {
		if (!latest.has(stay.session)) order.push(stay.session);
		latest.set(stay.session, stay);
	}
	return order.map((session) => latest.get(session)!);
};

const isChippedIn = (node: WorkflowNode, task: Task): boolean => {
	const session = workerSessionOf(task);
	return task.node === node.id && session !== null && node.stays.some((stay) => stay.session === session);
};

const chipsOf = (record: WorkflowRecord, node: WorkflowNode): Chip[] => {
	const queued = record.tasks.filter((task) => task.node === node.id && !isChippedIn(node, task)).map((task): Chip => ({ id: queuedShapeId(record, task.id), session: workerSessionOf(task), tasks: [task], stay: null }));
	const standing = latestStays(node).map((stay): Chip => ({ id: chipShapeId(record, node.id, stay.session), session: stay.session, tasks: record.tasks.filter((task) => isChippedIn(node, task) && workerSessionOf(task) === stay.session), stay }));
	return [...queued, ...standing];
};

const chipColour = (chip: Chip): BoardColor => {
	const task = chip.tasks[0];
	if (task !== undefined) return TASK_COLOUR_OF[task.status.state];
	return COLOUR_OF[nodeState({ stays: chip.stay === null ? [] : [chip.stay] })];
};

const chipLabel = (chip: Chip): string | null => {
	const [first, ...rest] = chip.tasks;
	if (first === undefined) return null;
	return rest.length === 0 ? first.id : `${first.id} +${rest.length}`;
};

const centre = (box: Box): Point => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });

const padCorners = (points: readonly Point[], by: number): Point[] => {
	if (points.length < 3) return [...points];
	const toward = (from: Point, to: Point, distance: number): Point => {
		const length = Math.hypot(to.x - from.x, to.y - from.y);
		const step = Math.min(distance, length / 2) / (length === 0 ? 1 : length);
		return { x: from.x + (to.x - from.x) * step, y: from.y + (to.y - from.y) * step };
	};
	return points.flatMap((point, index) => {
		if (index === 0 || index === points.length - 1) return [point];
		return [toward(point, points[index - 1]!, by), point, toward(point, points[index + 1]!, by)];
	});
};

const withoutRepeats = (points: readonly Point[]): Point[] => points.filter((point, index) => index === 0 || point.x !== points[index - 1]!.x || point.y !== points[index - 1]!.y);

type Side = "left" | "right";

type TaskEnd = { readonly chip: Chip; readonly column: number; readonly row: number };

type TaskRoute = {
	readonly arrow: WorkflowRecord["taskArrows"][number];
	readonly from: TaskEnd;
	readonly to: TaskEnd;
	readonly out: { readonly side: Side; readonly gutter: number };
	readonly into: { readonly side: Side; readonly gutter: number };
};

const spread = (start: number, length: number, index: number, count: number): number => start + ((index + 1) * length) / (count + 1);

const slotsOf = <K, T>(items: readonly T[], keysOf: (item: T) => readonly K[]): Map<K, T[]> => {
	const slots = new Map<K, T[]>();
	for (const item of items) for (const key of keysOf(item)) slots.set(key, [...(slots.get(key) ?? []), item]);
	return slots;
};

export const layoutWorkflow = (record: WorkflowRecord, at: Point): WorkflowLayout => {
	const L = LAYOUT;
	const ordered = stageOrder(record.nodes.map((node) => node.id), record.edges);
	const columnOf = new Map<string, number>([[ROOT, 0], ...ordered.map((id, index): [string, number] => [id, index + 1])]);
	const columns = ordered.length + 1;
	const nodes = new Map(record.nodes.map((node) => [node.id, node]));

	const stageEdges = record.edges.filter((edge) => columnOf.has(edge.from) && columnOf.has(edge.to) && edge.from !== edge.to);
	const isBack = (edge: WorkflowEdge): boolean => columnOf.get(edge.to)! <= columnOf.get(edge.from)!;
	const isAdjacent = (edge: WorkflowEdge): boolean => columnOf.get(edge.to)! === columnOf.get(edge.from)! + 1;
	const backEdges = stageEdges.filter(isBack);
	const lowerEdges = stageEdges.filter((edge) => !isBack(edge) && !isAdjacent(edge));

	const chips = new Map(ordered.map((id) => [id, chipsOf(record, nodes.get(id)!)]));
	const chipOfTask = new Map<string, TaskEnd>();
	for (const id of ordered) chips.get(id)!.forEach((chip, row) => { for (const task of chip.tasks) chipOfTask.set(task.id, { chip, column: columnOf.get(id)!, row }); });
	const taskRoutes = record.taskArrows.flatMap((arrow): TaskRoute[] => {
		const from = chipOfTask.get(arrow.from);
		const to = chipOfTask.get(arrow.to);
		if (from === undefined || to === undefined || from.chip.id === to.chip.id) return [];
		if (from.column === to.column) return [{ arrow, from, to, out: { side: "right", gutter: from.column }, into: { side: "right", gutter: to.column } }];
		if (from.column < to.column) return [{ arrow, from, to, out: { side: "right", gutter: from.column }, into: { side: "left", gutter: to.column - 1 } }];
		return [{ arrow, from, to, out: { side: "left", gutter: from.column - 1 }, into: { side: "right", gutter: to.column } }];
	});
	const isShared = (route: TaskRoute): boolean => route.out.gutter === route.into.gutter;
	const laneRoutes = taskRoutes.filter((route) => !isShared(route));

	const tracks = slotsOf(taskRoutes, (route) => (isShared(route) ? [route.out.gutter] : [route.out.gutter, route.into.gutter]));
	const gutter = Math.max(L.gutter, ...[...tracks.values()].map((held) => (held.length + 1) * L.track));
	const columnX = (column: number): number => at.x + L.pad + column * (L.column + gutter);
	const gutterStart = (index: number): number => columnX(index) + L.column;
	const trackX = (index: number, route: TaskRoute): number => {
		const held = tracks.get(index)!;
		return spread(gutterStart(index), gutter, held.indexOf(route), held.length);
	};

	const backHeight = backEdges.length === 0 ? L.channelPad : backEdges.length * L.lane + 2 * L.channelPad;
	const lowerLanes = lowerEdges.length + laneRoutes.length;
	const lowerHeight = Math.max(1, lowerLanes) * L.lane + 2 * L.channelPad;
	const backTop = at.y + L.pad;
	const stageY = backTop + backHeight;
	const lowerTop = stageY + L.stage;
	const membersTop = lowerTop + lowerHeight;
	const backLane = (index: number): number => backTop + L.channelPad + index * L.lane + L.lane / 2;
	const lowerLane = (index: number): number => lowerTop + L.channelPad + index * L.lane + L.lane / 2;
	const chipY = (row: number): number => membersTop + row * (L.chip + L.chipGap);

	const rootCard: Card = { id: rootShapeId(record), kind: "rect", x: columnX(0), y: stageY, w: L.column, h: L.stage, text: workflowName(record), color: "muted", link: { session: record.owner } };
	const stageCards = ordered.map((id): Card => ({ id: stageShapeId(record, id), kind: "rect", x: columnX(columnOf.get(id)!), y: stageY, w: L.column, h: L.stage, text: nodes.get(id)!.title, color: COLOUR_OF[nodeState(nodes.get(id)!)] }));
	const chipCards = ordered.flatMap((id) =>
		chips.get(id)!.map((chip, row): Card => {
			const label = chipLabel(chip);
			return {
				id: chip.id,
				kind: "rect",
				x: columnX(columnOf.get(id)!),
				y: chipY(row),
				w: L.column,
				h: L.chip,
				...(label === null ? {} : { text: label }),
				color: chipColour(chip),
				...(chip.session === null ? {} : { link: { session: chip.session } }),
			};
		}),
	);
	const boxOf = new Map([rootCard, ...stageCards].map((card) => [card.id, card]));
	const stageBox = (id: string): Card => boxOf.get(id === ROOT ? rootCard.id : stageShapeId(record, id))!;

	const bottomPorts = slotsOf(lowerEdges, (edge) => [edge.from, edge.to]);
	const topPorts = slotsOf(backEdges, (edge) => [edge.from, edge.to]);
	const portX = (ports: Map<string, WorkflowEdge[]>, node: string, edge: WorkflowEdge): number => {
		const held = ports.get(node)!;
		const box = stageBox(node);
		return spread(box.x, box.w, held.indexOf(edge), held.length);
	};

	const stageArrows = stageEdges.map((edge): Arrow => {
		const from = stageBox(edge.from);
		const to = stageBox(edge.to);
		const route = (): Point[] => {
			if (isAdjacent(edge)) return [{ x: gutterStart(columnOf.get(edge.from)!) + gutter / 2, y: centre(from).y }];
			if (isBack(edge)) {
				const lane = backLane(backEdges.indexOf(edge));
				const [out, into] = [portX(topPorts, edge.from, edge), portX(topPorts, edge.to, edge)];
				return [{ x: out, y: from.y }, { x: out, y: lane }, { x: into, y: lane }, { x: into, y: to.y }];
			}
			const lane = lowerLane(lowerEdges.indexOf(edge));
			const [out, into] = [portX(bottomPorts, edge.from, edge), portX(bottomPorts, edge.to, edge)];
			return [{ x: out, y: from.y + from.h }, { x: out, y: lane }, { x: into, y: lane }, { x: into, y: to.y + to.h }];
		};
		return {
			id: edgeShapeId(record, edge),
			kind: "arrow",
			from: from.id,
			to: to.id,
			points: route(),
			route: "hand",
			text: edge.kind,
			...(edge.taken.length > 0 ? { color: "green" as const } : {}),
		};
	});

	const sidePorts = slotsOf(taskRoutes, (route) => [`${route.from.chip.id}:${route.out.side}`, `${route.to.chip.id}:${route.into.side}`]);
	const sidePort = (end: TaskEnd, side: Side, route: TaskRoute): Point => {
		const held = sidePorts.get(`${end.chip.id}:${side}`)!;
		const half = L.chip / 2;
		return { x: side === "right" ? columnX(end.column) + L.column : columnX(end.column), y: spread(chipY(end.row) + (side === "right" ? 0 : half), half, held.indexOf(route), held.length) };
	};

	const chipArrows = taskRoutes.map((route): Arrow => {
		const source = sidePort(route.from, route.out.side, route);
		const target = sidePort(route.to, route.into.side, route);
		const out = trackX(route.out.gutter, route);
		const into = trackX(route.into.gutter, route);
		const points = isShared(route)
			? [source, { x: out, y: source.y }, { x: out, y: target.y }, target]
			: [source, { x: out, y: source.y }, { x: out, y: lowerLane(lowerEdges.length + laneRoutes.indexOf(route)) }, { x: into, y: lowerLane(lowerEdges.length + laneRoutes.indexOf(route)) }, { x: into, y: target.y }, target];
		return { id: taskArrowShapeId(record, route.arrow), kind: "arrow", from: route.from.chip.id, to: route.to.chip.id, points, route: "hand", text: route.arrow.kind };
	});

	const arrows = [...stageArrows, ...chipArrows].map((arrow) => ({ ...arrow, points: withoutRepeats(padCorners(arrow.points, L.corner)) }));
	const cards = [rootCard, ...stageCards, ...chipCards];
	const bottom = Math.max(lowerTop + lowerHeight, ...chipCards.map((card) => card.y + card.h)) + L.pad;
	const frame: Box = { x: at.x, y: at.y, w: L.pad + columns * (L.column + gutter), h: bottom - at.y };
	const corners = { tl: { x: frame.x, y: frame.y }, tr: { x: frame.x + frame.w, y: frame.y }, br: { x: frame.x + frame.w, y: frame.y + frame.h }, bl: { x: frame.x, y: frame.y + frame.h } };
	const edgeLine = (side: FrameSide, from: Point, to: Point): BoardShape => ({ id: frameSideShapeId(record, side), kind: "line", from, to, color: "muted" });
	const frameLines = [edgeLine("top", corners.tl, corners.tr), edgeLine("right", corners.tr, corners.br), edgeLine("bottom", corners.br, corners.bl), edgeLine("left", corners.bl, corners.tl)];
	return { frame, cards, arrows, shapes: [...frameLines, ...cards, ...arrows] };
};
