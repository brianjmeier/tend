import { boundedProse } from "../lib/durable-file";
import { boundedLine, opt } from "../lib/decode";
import { checkGiven, type GivenHandoff } from "./workflow-handoff";
import { requireReachable, ROOT } from "./workflow-graph";
import { EDGE_KINDS, edgeOf, hasRootEdge, hasStarted, NODE_ID, nodeOf, occupantsOf, phaseOf, type Artefact, type EdgeKind, type TaskArrow, type WorkflowNode, type WorkflowRecord } from "./workflow-record";

const MAXIMUM_NODES = 12;
const MAXIMUM_TASKS = 24;
const MAXIMUM_TITLE = 60;

export const DEFAULT = "default";
export const NOTHING = "nothing";
export const HANDOFFS = "handoffs";

export type DefineNodeInput = { id: string; title: string; prompt: string; program: string; model: string; thinkingLevel: string; produces: Artefact[] };
export type DefineEdgeInput = { from: string; to: string; kind: EdgeKind; carries: string; path: string };

export const chosen = (value: string): string | undefined => (value === DEFAULT ? undefined : value);

export const handoffOf = (edge: DefineEdgeInput): { readonly name: string; readonly path?: string } | undefined =>
	edge.carries === NOTHING ? undefined : { name: edge.carries, ...opt("path", edge.path === HANDOFFS ? undefined : edge.path) };
type AfterInput = { task: string; kind: EdgeKind };
type PlanTaskInput = { id: string; node: string; goal: string; after: AfterInput[] };
export type PlanTasksInput = { tasks: PlanTaskInput[] };

export type Carriage = { readonly from: WorkflowNode; readonly to: WorkflowNode; readonly artefact: Artefact; readonly path?: string; readonly given: GivenHandoff };

const requireId = (id: string, noun: string): void => {
	if (typeof id !== "string" || !NODE_ID.test(id)) throw new Error(`"${id}" is not a ${noun} id: 1–24 lowercase letters, digits and hyphens, starting with a letter.`);
};

const requireKind = (kind: EdgeKind, what: string): void => {
	if (!EDGE_KINDS.includes(kind)) throw new Error(`${what} needs a kind: ${EDGE_KINDS.join(" or ")}.`);
};

export const lineOf = (value: unknown): string | null => {
	const line = typeof value === "string" ? value.trim() : "";
	return boundedLine(line, MAXIMUM_TITLE) ? line : null;
};

export const titleOf = (node: DefineNodeInput): string => {
	const title = lineOf(node.title);
	if (title === null) throw new Error(`Node "${node.id}" needs a title of one line, 1–${MAXIMUM_TITLE} characters: it is what its stage box says.`);
	return title;
};

export const requireDistinct = (nodes: readonly DefineNodeInput[]): void => {
	if (nodes.length === 0 || nodes.length > MAXIMUM_NODES) throw new Error(`A workflow has 1–${MAXIMUM_NODES} nodes.`);
	const ids = new Set<string>();
	for (const node of nodes) {
		requireId(node.id, "node");
		if (node.id === ROOT) throw new Error(`"${ROOT}" names you, the root every node hangs off; give the node another id.`);
		if (ids.has(node.id)) throw new Error(`Node "${node.id}" is named twice.`);
		ids.add(node.id);
		titleOf(node);
		for (const field of ["program", "model", "thinkingLevel"] as const) {
			if (typeof node[field] !== "string" || node[field].trim() === "") throw new Error(`Node "${node.id}" needs ${field}: an exact choice, or "${DEFAULT}" for Workers' default.`);
		}
		if (!Array.isArray(node.produces)) throw new Error(`Node "${node.id}" needs produces: the artefacts it hands on, or [].`);
		const named = node.produces.find((artefact) => artefact.name === NOTHING);
		if (named !== undefined) throw new Error(`Node "${node.id}" cannot name an artefact "${NOTHING}": that word says an edge carries none.`);
	}
};

export const carriageOf = (record: WorkflowRecord, from: WorkflowNode | null, to: WorkflowNode, given: GivenHandoff | undefined): Carriage | null => {
	const declared = from === null ? undefined : edgeOf(record, from.id, to.id)?.handoff;
	if (from === null || declared === undefined) {
		if (given !== undefined) throw new Error(`No edge into "${to.id}" from where you stand carries "${given.name}".`);
		return null;
	}
	if (given === undefined) throw new Error(`The edge ${from.id} → ${to.id} carries "${declared.name}": pass handoff { name: "${declared.name}", … }.`);
	if (given.name !== declared.name) throw new Error(`The edge ${from.id} → ${to.id} carries "${declared.name}", not "${given.name}".`);
	const artefact = from.produces?.find((each) => each.name === declared.name);
	if (artefact === undefined) throw new Error(`Node "${from.id}" declares no artefact "${declared.name}".`);
	checkGiven(given, artefact);
	return { from, to, artefact, ...opt("path", declared.path), given };
};

const edgeKey = (from: string, to: string): string => `${from}\n${to}`;

export const requireEdges = (nodes: readonly DefineNodeInput[], edges: readonly DefineEdgeInput[]): void => {
	const byId = new Map(nodes.map((node) => [node.id, node]));
	const seen = new Set<string>();
	for (const edge of edges) {
		const named = `The edge ${edge.from} → ${edge.to}`;
		if (edge.from !== ROOT && !byId.has(edge.from)) throw new Error(`${named} leaves "${edge.from}", which is neither a node of this workflow nor "${ROOT}".`);
		if (!byId.has(edge.to)) throw new Error(`${named} reaches "${edge.to}", which is not a node of this workflow.`);
		if (edge.from === edge.to) throw new Error(`${named} leads back into its own node; a Worker staying there needs no edge.`);
		requireKind(edge.kind, named);
		if (seen.has(edgeKey(edge.from, edge.to))) throw new Error(`${named} is listed twice.`);
		seen.add(edgeKey(edge.from, edge.to));
		if (typeof edge.carries !== "string" || typeof edge.path !== "string") throw new Error(`${named} needs carries (an artefact of "${edge.from}", or "${NOTHING}") and path (where files land, or "${HANDOFFS}").`);
		if (edge.carries === NOTHING && edge.path !== HANDOFFS) throw new Error(`${named} carries nothing, so its path is "${HANDOFFS}".`);
		if (edge.from === ROOT) {
			if (edge.kind !== "spawn") throw new Error(`${named} must spawn: you stay in Workers and start a new Worker there.`);
			if (edge.carries !== NOTHING) throw new Error(`${named} carries "${NOTHING}": you brief the Worker you start there in its goal.`);
		} else {
			const from = byId.get(edge.from)!;
			if (edge.carries !== NOTHING && !from.produces.some((artefact) => artefact.name === edge.carries)) throw new Error(`Node "${from.id}" produces no "${edge.carries}"; add it to its produces.`);
		}
	}
	requireReachable(nodes.map((node) => node.id), edges);
};

export const requireSpawnArrow = (record: WorkflowRecord, from: WorkflowNode, to: WorkflowNode): void => {
	const edge = edgeOf(record, from.id, to.id);
	if (edge === undefined) throw new Error(`No edge leads from "${from.id}" to "${to.id}": your orchestrator adds one with defineWorkflow.`);
	if (edge.kind === "move") throw new Error(`The edge ${from.id} → ${to.id} moves you: call next { node: "${to.id}" }.`);
};

export const requireRootEdge = (record: WorkflowRecord, node: WorkflowNode): void => {
	if (!hasRootEdge(record, node.id)) throw new Error(`No edge leads from "${ROOT}" to "${node.id}", so you cannot start work there; add one with defineWorkflow, or start the work where an edge from "${ROOT}" leads.`);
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
		if (path.includes(id)) throw new Error(`The tasks wait on each other in a circle: ${[...path.slice(path.indexOf(id)), id].join(" → ")}.`);
		if (finished.has(id)) return;
		for (const arrow of arrows.filter((each) => each.from === id)) visit(arrow.to, [...path, id]);
		finished.add(id);
	};
	for (const id of ids) visit(id, []);
};

export const requireTasks = (record: WorkflowRecord, input: PlanTasksInput): readonly TaskArrow[] => {
	if (input.tasks.length > MAXIMUM_TASKS) throw new Error(`Plan at most ${MAXIMUM_TASKS} tasks at once.`);
	const started = new Set(record.tasks.filter(hasStarted).map((task) => task.id));
	const planned = new Set<string>();
	for (const task of input.tasks) {
		requireId(task.id, "task");
		if (started.has(task.id) || planned.has(task.id)) throw new Error(`Task "${task.id}" is named twice, or has started already; give the new one another id.`);
		const node = nodeOf(record, task.node);
		if (node === null) throw new Error(`Task "${task.id}" starts in "${task.node}", which your workflow does not define.`);
		boundedProse(task.goal, `task "${task.id}"'s goal`, 4000);
		if (!Array.isArray(task.after)) throw new Error(`Task "${task.id}" needs after: the tasks it waits on, each with its kind, or [] when it starts at once.`);
		if (task.after.length === 0 && !hasRootEdge(record, node.id)) throw new Error(`Task "${task.id}" waits on nothing, so you start it in "${node.id}", but no edge leads from "${ROOT}" to "${node.id}"; add one with defineWorkflow, or let the task wait on another.`);
		planned.add(task.id);
	}
	const known = new Set([...started, ...planned]);
	const arrows = input.tasks.flatMap((task) => {
		const seen = new Set<string>();
		return task.after.map((after): TaskArrow => {
			const named = `Task "${task.id}" after "${after.task}"`;
			if (!known.has(after.task)) throw new Error(`${named}: "${after.task}" is no task of yours.`);
			if (after.task === task.id) throw new Error(`${named}: a task cannot wait on itself.`);
			requireKind(after.kind, named);
			if (seen.has(after.task)) throw new Error(`${named} is listed twice.`);
			seen.add(after.task);
			return { from: after.task, to: task.id, kind: after.kind };
		});
	});
	const moving = input.tasks.find((task) => task.after.filter((after) => after.kind === "move").length > 1);
	if (moving !== undefined) throw new Error(`Task "${moving.id}" goes on from more than one task by move; one Worker can go on into it, so make the others spawn.`);
	refuseCycles([...known], arrows);
	return arrows;
};
