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
	header: 40,
	stage: 88,
	chip: 56,
	chipGap: 12,
	lane: 14,
	channelPad: 16,
	corner: 6,
	captionInset: { x: 12, y: 10 },
	captionChar: 7,
} as const;

const COLOUR_OF: Record<NodeState, BoardColor> = { working: "accent", failed: "brick", done: "green", pending: "muted" };

const TASK_COLOUR_OF: Record<TaskState["state"], BoardColor> = { queued: "muted", releasing: "accent", started: "accent", done: "green", failed: "brick", held: "brick", cancelled: "muted" };

export const shapePrefix = (record: Pick<WorkflowRecord, "owner">): string => `wf-${sessionHash(record.owner)}`;

const idOf = (record: Pick<WorkflowRecord, "owner">, ...parts: string[]): string => [shapePrefix(record), ...parts].join("-");

export const frameShapeId = (record: Pick<WorkflowRecord, "owner">): string => idOf(record, "frame");
export const captionShapeId = (record: Pick<WorkflowRecord, "owner">): string => idOf(record, "caption");
export const rootShapeId = (record: Pick<WorkflowRecord, "owner">): string => idOf(record, "root");
export const stageShapeId = (record: Pick<WorkflowRecord, "owner">, node: string): string => idOf(record, "n", node);
export const edgeShapeId = (record: Pick<WorkflowRecord, "owner">, edge: Pick<WorkflowEdge, "from" | "to">): string => idOf(record, "e", edge.from, edge.to);
export const chipShapeId = (record: Pick<WorkflowRecord, "owner">, node: string, session: string): string => idOf(record, "c", node, sessionHash(session));
export const queuedShapeId = (record: Pick<WorkflowRecord, "owner">, task: string): string => idOf(record, "t", task);
export const taskArrowShapeId = (record: Pick<WorkflowRecord, "owner">, arrow: { readonly from: string; readonly to: string }): string => idOf(record, "a", arrow.from, arrow.to);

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

export const layoutWorkflow = (record: WorkflowRecord, at: Point): WorkflowLayout => {
	const L = LAYOUT;
	const ordered = stageOrder(record.nodes.map((node) => node.id), record.edges);
	const columnOf = new Map<string, number>([[ROOT, 0], ...ordered.map((id, index): [string, number] => [id, index + 1])]);
	const columns = ordered.length + 1;
	const columnX = (column: number): number => at.x + L.pad + column * (L.column + L.gutter);
	const gutterRight = (column: number): number => columnX(column) + L.column + L.gutter / 2;
	const gutterLeft = (column: number): number => columnX(column) - L.gutter / 2;
	const nodes = new Map(record.nodes.map((node) => [node.id, node]));

	const stageEdges = record.edges.filter((edge) => columnOf.has(edge.from) && columnOf.has(edge.to) && edge.from !== edge.to);
	const isBack = (edge: WorkflowEdge): boolean => columnOf.get(edge.to)! <= columnOf.get(edge.from)!;
	const isAdjacent = (edge: WorkflowEdge): boolean => columnOf.get(edge.to)! === columnOf.get(edge.from)! + 1;
	const backEdges = stageEdges.filter(isBack);
	const channelEdges = stageEdges.filter((edge) => !isBack(edge) && !isAdjacent(edge));

	const chips = new Map(ordered.map((id) => [id, chipsOf(record, nodes.get(id)!)]));
	const chipOfTask = new Map<string, { readonly chip: Chip; readonly column: number; readonly row: number }>();
	for (const id of ordered) chips.get(id)!.forEach((chip, row) => { for (const task of chip.tasks) chipOfTask.set(task.id, { chip, column: columnOf.get(id)!, row }); });
	const taskArrows = record.taskArrows.flatMap((arrow) => {
		const from = chipOfTask.get(arrow.from);
		const to = chipOfTask.get(arrow.to);
		return from === undefined || to === undefined || from.chip.id === to.chip.id ? [] : [{ arrow, from, to }];
	});
	const needsLane = ({ from, to }: (typeof taskArrows)[number]): boolean => from.column !== to.column && Math.abs(from.column - to.column) > 1;
	const laneArrows = taskArrows.filter(needsLane);

	const backHeight = backEdges.length === 0 ? L.channelPad : backEdges.length * L.lane + 2 * L.channelPad;
	const lowerLanes = channelEdges.length + laneArrows.length;
	const lowerHeight = Math.max(1, lowerLanes) * L.lane + 2 * L.channelPad;
	const backTop = at.y + L.header;
	const stageY = backTop + backHeight;
	const lowerTop = stageY + L.stage;
	const membersTop = lowerTop + lowerHeight;
	const backLane = (index: number): number => backTop + L.channelPad + index * L.lane + L.lane / 2;
	const lowerLane = (index: number): number => lowerTop + L.channelPad + index * L.lane + L.lane / 2;
	const chipY = (row: number): number => membersTop + row * (L.chip + L.chipGap);

	const rootCard: Card = { id: rootShapeId(record), kind: "rect", x: columnX(0), y: stageY, w: L.column, h: L.stage, text: ROOT, color: "muted", link: { session: record.owner } };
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

	const stageArrows = stageEdges.map((edge): Arrow => {
		const from = stageBox(edge.from);
		const to = stageBox(edge.to);
		const route = (): Point[] => {
			if (isAdjacent(edge)) return [{ x: gutterRight(columnOf.get(edge.from)!), y: centre(from).y }];
			if (isBack(edge)) {
				const lane = backLane(backEdges.indexOf(edge));
				return [{ x: centre(from).x, y: lane }, { x: centre(to).x, y: lane }];
			}
			const lane = lowerLane(channelEdges.indexOf(edge));
			return [{ x: centre(from).x, y: lane }, { x: centre(to).x, y: lane }];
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

	const chipArrows = taskArrows.map(({ arrow, from, to }): Arrow => {
		const source = { y: chipY(from.row) + L.chip / 2 };
		const target = { y: chipY(to.row) + L.chip / 2 };
		const route = (): Point[] => {
			if (from.column === to.column) return [{ x: gutterRight(from.column), y: source.y }, { x: gutterRight(to.column), y: target.y }];
			const out = from.column < to.column ? gutterRight(from.column) : gutterLeft(from.column);
			const into = from.column < to.column ? gutterLeft(to.column) : gutterRight(to.column);
			if (out === into) return [{ x: out, y: source.y }, { x: into, y: target.y }];
			const lane = lowerLane(channelEdges.length + laneArrows.findIndex((each) => each.arrow === arrow));
			return [{ x: out, y: source.y }, { x: out, y: lane }, { x: into, y: lane }, { x: into, y: target.y }];
		};
		return { id: taskArrowShapeId(record, arrow), kind: "arrow", from: from.chip.id, to: to.chip.id, points: route(), route: "hand", text: arrow.kind };
	});

	const arrows = [...stageArrows, ...chipArrows].map((arrow) => ({ ...arrow, points: withoutRepeats(padCorners(arrow.points, L.corner)) }));
	const cards = [rootCard, ...stageCards, ...chipCards];
	const name = workflowName(record);
	const bottom = Math.max(lowerTop + lowerHeight, ...chipCards.map((card) => card.y + card.h)) + L.pad;
	const width = Math.max(L.pad + columns * L.column + columns * L.gutter, 2 * L.captionInset.x + name.length * L.captionChar);
	const frame: Box = { x: at.x, y: at.y, w: width, h: bottom - at.y };
	const caption: BoardShape = { id: captionShapeId(record), kind: "text", x: at.x + L.captionInset.x, y: at.y + L.captionInset.y, text: name, color: "muted", size: "s" };
	const frameShape: BoardShape = { id: frameShapeId(record), kind: "rect", ...frame, color: "muted" };
	return { frame, cards, arrows, shapes: [frameShape, caption, ...cards, ...arrows] };
};
