import { boundedProse } from "../lib/durable-file";
import { opt } from "../lib/decode";
import type { Board, BoardShape } from "./workflow-board";
import { checkGiven, type GivenHandoff } from "./workflow-handoff";
import { EDGE_KINDS, edgeOf, hasStarted, NODE_ID, nodeOf, occupantsOf, phaseOf, type Artefact, type EdgeKind, type TaskArrow, type WorkflowNode, type WorkflowRecord } from "./workflow-record";

const MAXIMUM_NODES = 12;
const MAXIMUM_TASKS = 24;
const BOX_KINDS = new Set(["rect", "ellipse", "diamond"]);

export type DefineNodeInput = { id: string; shape: string; prompt: string; program?: string; model?: string; thinkingLevel?: string; produces?: Artefact[] };
export type DefineEdgeInput = { from: string; to: string; kind: EdgeKind; handoff?: { name: string; path?: string } };
type PlanTaskInput = { id: string; shape: string; goal: string; node: string };
type PlanArrowInput = { from: string; to: string; kind: EdgeKind };
export type PlanTasksInput = { tasks: PlanTaskInput[]; arrows: PlanArrowInput[] };

export type Carriage = { readonly from: WorkflowNode; readonly to: WorkflowNode; readonly artefact: Artefact; readonly path?: string; readonly given: GivenHandoff };

const isArrowBetween = (from: string, to: string) => (shape: BoardShape): boolean =>
	shape.kind === "arrow" && "from" in shape && shape.from === from && "to" in shape && shape.to === to;

const boxAt = (board: Board, id: string): BoardShape | null => board.shapes.find((candidate) => candidate.id === id && BOX_KINDS.has(candidate.kind)) ?? null;

const requireId = (id: string, noun: string): void => {
	if (!NODE_ID.test(id)) throw new Error(`"${id}" is not a ${noun} id: 1–24 lowercase letters, digits and hyphens, starting with a letter.`);
};

export const titleOf = (board: Board, node: DefineNodeInput): string => {
	const shape = boxAt(board, node.shape);
	if (shape === null) throw new Error(`Shape "${node.shape}" is not a box on your board; draw it first.`);
	const title = ("text" in shape ? shape.text : undefined)?.trim() ?? "";
	if (title === "") throw new Error(`The box "${node.shape}" has no label; give it one — it becomes node "${node.id}"'s title.`);
	return title.split("\n")[0]!;
};

export const requireDistinct = (nodes: readonly DefineNodeInput[]): void => {
	if (nodes.length === 0 || nodes.length > MAXIMUM_NODES) throw new Error(`A workflow has 1–${MAXIMUM_NODES} nodes.`);
	const ids = new Set<string>();
	const shapes = new Set<string>();
	for (const node of nodes) {
		requireId(node.id, "node");
		if (ids.has(node.id)) throw new Error(`Node "${node.id}" is named twice.`);
		if (shapes.has(node.shape)) throw new Error(`Shape "${node.shape}" is named by two nodes.`);
		ids.add(node.id);
		shapes.add(node.shape);
	}
};

export const carriageOf = (record: WorkflowRecord, from: WorkflowNode | null, to: WorkflowNode, given: GivenHandoff | undefined): Carriage | null => {
	const declared = from === null ? undefined : edgeOf(record, from.id, to.id)?.handoff;
	if (from === null || declared === undefined) {
		if (given !== undefined) throw new Error(`No arrow into "${to.id}" from where you stand carries "${given.name}".`);
		return null;
	}
	if (given === undefined) throw new Error(`The arrow ${from.id} → ${to.id} carries "${declared.name}": pass handoff { name: "${declared.name}", … }.`);
	if (given.name !== declared.name) throw new Error(`The arrow ${from.id} → ${to.id} carries "${declared.name}", not "${given.name}".`);
	const artefact = from.produces?.find((each) => each.name === declared.name);
	if (artefact === undefined) throw new Error(`Node "${from.id}" declares no artefact "${declared.name}".`);
	checkGiven(given, artefact);
	return { from, to, artefact, ...opt("path", declared.path), given };
};

const edgeKey = (from: string, to: string): string => `${from}\n${to}`;

type ListedArrow = { readonly from: string; readonly to: string; readonly kind: EdgeKind };

type ArrowWords<Listed extends ListedArrow> = {
	readonly noun: string;
	readonly box: string;
	readonly annotation: string;
	readonly end: string;
	readonly list: string;
	readonly unknown: string;
	readonly named: (arrow: Listed) => void;
	readonly drawn: (arrow: Listed) => void;
};

const requireListedArrows = <Listed extends ListedArrow>(board: Board, shapeOf: ReadonlyMap<string, string>, listed: readonly Listed[], words: ArrowWords<Listed>): string[] => {
	const seen = new Set<string>();
	const drawn = listed.map((arrow) => {
		const from = shapeOf.get(arrow.from);
		const to = shapeOf.get(arrow.to);
		if (from === undefined || to === undefined) throw new Error(`The ${words.noun} ${arrow.from} → ${arrow.to} names ${words.unknown}.`);
		words.named(arrow);
		if (!EDGE_KINDS.includes(arrow.kind)) throw new Error(`The ${words.noun} ${arrow.from} → ${arrow.to} needs a kind: ${EDGE_KINDS.join(" or ")}.`);
		if (seen.has(edgeKey(arrow.from, arrow.to))) throw new Error(`The ${words.noun} ${arrow.from} → ${arrow.to} is listed twice.`);
		seen.add(edgeKey(arrow.from, arrow.to));
		const shape = board.shapes.find(isArrowBetween(from, to));
		if (shape === undefined) throw new Error(`Draw an arrow from ${words.box} "${from}" to ${words.box} "${to}" first; ${words.annotation} annotates it.`);
		words.drawn(arrow);
		return shape.id;
	});
	const ids = [...shapeOf.keys()];
	const unlisted = ids.flatMap((from) => ids.flatMap((to) => board.shapes.filter(isArrowBetween(shapeOf.get(from)!, shapeOf.get(to)!)).map((shape) => ({ shape, from, to })))).find(({ from, to }) => !seen.has(edgeKey(from, to)));
	if (unlisted !== undefined) throw new Error(`The arrow "${unlisted.shape.id}" from ${words.end}${unlisted.from} to ${words.end}${unlisted.to} is not in ${words.list}; list it with its kind (move or spawn), or erase it.`);
	return drawn;
};

export const requireEdges = (board: Board, nodes: readonly DefineNodeInput[], edges: readonly DefineEdgeInput[]): string[] => {
	const byId = new Map(nodes.map((node) => [node.id, node]));
	return requireListedArrows(board, new Map(nodes.map((node) => [node.id, node.shape])), edges, {
		noun: "edge",
		box: "box",
		annotation: "the edge",
		end: "",
		list: "edges",
		unknown: "a node this workflow does not define",
		named: () => undefined,
		drawn: (edge) => {
			const from = byId.get(edge.from)!;
			const carried = edge.handoff?.name;
			if (carried !== undefined && !(from.produces ?? []).some((artefact) => artefact.name === carried)) throw new Error(`Node "${from.id}" produces no "${carried}"; add it to its produces.`);
		},
	});
};

export const requireSpawnArrow = (record: WorkflowRecord, from: WorkflowNode, to: WorkflowNode): void => {
	const edge = edgeOf(record, from.id, to.id);
	if (edge === undefined) throw new Error(`No arrow leads from "${from.id}" to "${to.id}": your orchestrator draws an arrow and defines it.`);
	if (edge.kind === "move") throw new Error(`The arrow ${from.id} → ${to.id} moves you: call next { node: "${to.id}" }.`);
};

export const refuseDroppingOccupied = (held: WorkflowRecord | null, kept: ReadonlySet<string>): void => {
	const standing = (held?.nodes ?? []).find((node) => !kept.has(node.id) && occupantsOf(node).length > 0);
	if (standing !== undefined) throw new Error(`Node "${standing.id}" has ${occupantsOf(standing).join(", ")} standing in it; bring them home before dropping it.`);
};

export const refuseDroppingPlanned = (held: WorkflowRecord | null, kept: ReadonlySet<string>): void => {
	const planned = (held?.tasks ?? []).find((task) => !kept.has(task.node) && phaseOf(task.status).isUnfinished);
	if (planned !== undefined) throw new Error(`Task "${planned.id}" starts in "${planned.node}"; cancel or finish it before dropping that node.`);
};

const refuseCycles = (ids: readonly string[], arrows: readonly TaskArrow[]): void => {
	const finished = new Set<string>();
	const visit = (id: string, path: readonly string[]): void => {
		if (path.includes(id)) throw new Error(`The arrows go round in a circle: ${[...path.slice(path.indexOf(id)), id].join(" → ")}.`);
		if (finished.has(id)) return;
		for (const arrow of arrows.filter((each) => each.from === id)) visit(arrow.to, [...path, id]);
		finished.add(id);
	};
	for (const id of ids) visit(id, []);
};

export const requireCardsAndArrows = (record: WorkflowRecord, board: Board, input: PlanTasksInput): readonly TaskArrow[] => {
	if (input.tasks.length > MAXIMUM_TASKS) throw new Error(`Plan at most ${MAXIMUM_TASKS} tasks at once.`);
	const started = record.tasks.filter(hasStarted);
	const nodeShapes = new Set(record.nodes.map((node) => node.shape));
	const cards = new Map(started.map((task) => [task.id, task.shape]));
	for (const task of input.tasks) {
		requireId(task.id, "task");
		if (cards.has(task.id)) throw new Error(`Task "${task.id}" is named twice, or has started already; give the new one another id.`);
		if (boxAt(board, task.shape) === null || nodeShapes.has(task.shape)) throw new Error(`Shape "${task.shape}" is not a task card on your board; draw a box for the task first.`);
		if ([...cards.values()].includes(task.shape)) throw new Error(`Shape "${task.shape}" is the card of two tasks.`);
		if (nodeOf(record, task.node) === null) throw new Error(`Task "${task.id}" starts in "${task.node}", which your workflow does not define.`);
		boundedProse(task.goal, `task "${task.id}"'s goal`, 4000);
		cards.set(task.id, task.shape);
	}
	const planned = new Set(input.tasks.map((task) => task.id));
	const drawn = requireListedArrows(board, cards, input.arrows, {
		noun: "arrow",
		box: "card",
		annotation: "the task arrow",
		end: "task ",
		list: "arrows",
		unknown: "a task you have not planned",
		named: (arrow) => {
			if (!planned.has(arrow.to)) throw new Error(`Task "${arrow.to}" has started; no arrow can lead into it now.`);
		},
		drawn: () => undefined,
	});
	const arrows = input.arrows.map((arrow, index): TaskArrow => ({ from: arrow.from, to: arrow.to, kind: arrow.kind, shape: drawn[index]! }));
	const moving = input.tasks.find((task) => arrows.filter((arrow) => arrow.to === task.id && arrow.kind === "move").length > 1);
	if (moving !== undefined) throw new Error(`Task "${moving.id}" has more than one move arrow into it; one Worker can go on into it, so make the others spawn.`);
	refuseCycles([...cards.keys()], arrows);
	return arrows;
};
