import { createHash } from "node:crypto";

import type { ActionProps, ActionSection, MachineDeclaration, StationProps, Tend } from "tend";

import { agentSessionOf } from "../lib/caller";
import { boundedProse } from "../lib/durable-file";
import { opt } from "../lib/decode";
import { messageOf, quietly } from "../lib/errors";
import type { RosterEntry, WorkerLaunchWorkflow } from "../lib/roster-entry";
import { drawWorkflow, ownShapesAfter, readWorkflowBoard, type Board, type BoardShape } from "./workflow-board";
import { checkGiven, handoffMail, handoffStore, type GivenHandoff, type StoredHandoff } from "./workflow-handoff";
import { writeNodeTree } from "./workflow-node-tree";
import {
	EDGE_KINDS,
	childFailed,
	childRetried,
	edgeOf,
	endedBy,
	entered,
	failedBy,
	hasStarted,
	isChildOf,
	isFailedChildOf,
	isStartedBy,
	left,
	NODE_ID,
	nodeStationId,
	nodeOf,
	occupantsOf,
	spawnedFrom,
	standingIn,
	withNode,
	withTaken,
	withTask,
	workflowName,
	type Artefact,
	type EdgeKind,
	type Task,
	type TaskArrow,
	type TaskState,
	type TaskWorker,
	type WorkflowEdge,
	type WorkflowNode,
	type WorkflowRecord,
	type WorkflowRecords,
} from "./workflow-record";

const ARCHIVED_BEFORE_LANDING = "archived before it landed";
const LAUNCH_FAILED = "failed to launch";

const MAXIMUM_NODES = 12;
const BOX_KINDS = new Set(["rect", "ellipse", "diamond"]);

const artefactInput = {
	type: "object" as const,
	properties: {
		name: { type: "string" as const, description: "1–40 characters, unique among what this node produces." },
		kind: { type: "string" as const, enum: ["text", "file", "files"], description: "A text handed over inline, one file, or a set of files." },
		description: { type: "string" as const, description: "One line: what it is." },
	},
} as const;

const handoffInput = {
	type: "object" as const,
	optional: true,
	description: "The artefact the arrow into the target declares: { name, text } for a text, { name, paths } for files (absolute paths).",
	properties: {
		name: { type: "string" as const },
		text: { type: "string" as const, optional: true },
		paths: { type: "array" as const, optional: true, items: { type: "string" as const } },
	},
} as const;

const defineInput = {
	board: { type: "string" as const, description: "Your board holding the stage boxes." },
	name: { type: "string" as const, optional: true, description: "The workflow's name when the board sheet has none." },
	nodes: {
		type: "array" as const,
		description: "One entry per box, at most twelve. A box's label becomes the node's title; `prompt` is the stage's standing brief, never one task's specifics.",
		items: {
			type: "object" as const,
			properties: {
				id: { type: "string" as const, description: "1–24 lowercase letters, digits and hyphens, unique in this workflow." },
				shape: { type: "string" as const, description: "The box's id on the board." },
				prompt: { type: "string" as const, description: "What any sub-Worker does in this node." },
				program: { type: "string" as const, optional: true, description: "The offered program a sub-Worker delegated here starts on, by catalog id. Absent: Workers' default." },
				model: { type: "string" as const, optional: true, description: "An exact model id from `models` for that program." },
				thinkingLevel: { type: "string" as const, optional: true, description: "The node's effort." },
				produces: { type: "array" as const, optional: true, description: "The artefacts a sub-Worker here hands on.", items: artefactInput },
			},
		},
	},
	edges: {
		type: "array" as const,
		description: "Every arrow you drew between two node boxes, each with its kind; an arrow left out refuses the define. `move`: the same Worker goes on, keeping its conversation and checkout. `spawn`: a new background Worker of yours starts in `to`, handed what the arrow carries, while the one that took it stays where it is, done.",
		items: {
			type: "object" as const,
			properties: {
				from: { type: "string" as const, description: "The node the arrow leaves." },
				to: { type: "string" as const, description: "The node it reaches." },
				kind: { type: "string" as const, enum: ["move", "spawn"], description: "move: the same Worker goes on. spawn: a new Worker starts in `to`." },
				handoff: {
					type: "object" as const,
					optional: true,
					description: "What the arrow carries.",
					properties: {
						name: { type: "string" as const, description: "An artefact `from` produces." },
						path: { type: "string" as const, optional: true, description: "For files: where they land in the receiver's own checkout, relative to its root." },
					},
				},
			},
		},
	},
} as const;

type DefineNodeInput = { id: string; shape: string; prompt: string; program?: string; model?: string; thinkingLevel?: string; produces?: Artefact[] };
type DefineEdgeInput = { from: string; to: string; kind: EdgeKind; handoff?: { name: string; path?: string } };
type DefineInput = { board: string; name?: string; nodes: DefineNodeInput[]; edges: DefineEdgeInput[] };

const enterInput = {
	node: { type: "string" as const, description: "The node to move it into." },
	session: { type: "string" as const, description: "A background sub-Worker of yours standing in Workers." },
} as const;

const nextInput = {
	node: { type: "string" as const, description: "The node the arrow you take reaches." },
	outcome: { type: "string" as const, optional: true, description: "One line on what this stage came to; starting with “failed” marks it failed." },
	handoff: handoffInput,
} as const;

const planTasksInput = {
	tasks: {
		type: "array" as const,
		description: "Every task you want planned, one per card you drew on your workflow board. A task is any piece of work: it starts in `node` and may go on through other nodes before its Worker leaves. Calling again replaces every task that has not started.",
		items: {
			type: "object" as const,
			properties: {
				id: { type: "string" as const, description: "1–24 lowercase letters, digits and hyphens, unique among your tasks." },
				shape: { type: "string" as const, description: "The card's id on the board: a box that is not a node box." },
				goal: { type: "string" as const, description: "What the task is for, as the Worker that takes it should read it." },
				node: { type: "string" as const, description: "The node the task starts in." },
			},
		},
	},
	arrows: {
		type: "array" as const,
		description: "Every arrow you drew between two task cards, each with its kind. A task waits until every task with an arrow into it is done. `move`: the Worker of the task before goes on into this task's node, keeping its conversation and checkout (at most one move arrow into a task). `spawn`: a new Worker starts in this task's node on the pushed branch of the task before, handed its outcome.",
		items: {
			type: "object" as const,
			properties: {
				from: { type: "string" as const, description: "The task the arrow leaves." },
				to: { type: "string" as const, description: "The task that waits on it." },
				kind: { type: "string" as const, enum: ["move", "spawn"], description: "move: the same Worker goes on. spawn: a new Worker starts." },
			},
		},
	},
} as const;

type PlanTaskInput = { id: string; shape: string; goal: string; node: string };
type PlanArrowInput = { from: string; to: string; kind: EdgeKind };
type PlanTasksInput = { tasks: PlanTaskInput[]; arrows: PlanArrowInput[] };

const taskIdInput = {
	id: { type: "string" as const, description: "The task's id." },
} as const;

const leaveInput = {
	outcome: { type: "string" as const, description: "One line on what this stage came to; starting with “failed” marks it failed. Your orchestrator reads it." },
} as const;

export type LaunchWorkspace = { readonly mode: "default" } | { readonly mode: "isolated"; readonly repository: string; readonly branch: string };

export type SpawnLaunch = {
	readonly requestId: string;
	readonly workspace: LaunchWorkspace;
	readonly owner: string;
	readonly goal: string;
	readonly selection: Pick<WorkflowNode, "program" | "model" | "thinkingLevel">;
	readonly workflow: WorkerLaunchWorkflow;
};

type WorkflowIo<Region, Card> = {
	readonly home: string;
	readonly machine: MachineDeclaration;
	readonly offeredPrograms: readonly string[];
	readonly records: WorkflowRecords;
	readonly roster: { entries(): Promise<readonly RosterEntry[]> };
	readonly now: () => string;
	readonly newId: () => string;
	readonly launch: (tend: Tend<Region, Card>, ctx: StationProps, spawn: SpawnLaunch) => Promise<{ readonly slot: string }>;
	readonly checkouts: {
		branchOf(tend: Tend<Region, Card>, cwd: string): Promise<string | null>;
		isPushed(tend: Tend<Region, Card>, cwd: string, branch: string): Promise<boolean>;
	};
};

type Carriage = { readonly from: WorkflowNode; readonly to: WorkflowNode; readonly artefact: Artefact; readonly path?: string; readonly given: GivenHandoff };

type NodeDelegation = {
	readonly owner: string;
	readonly caller: string;
	readonly node: WorkflowNode;
	readonly from?: string;
	readonly program?: string;
	readonly model?: string;
	readonly thinkingLevel?: string;
	readonly carriage?: Carriage;
};

const agentOf = (ctx: ActionProps): string => agentSessionOf(ctx.caller, "Only an agent's session runs a workflow.");

const isArrowBetween = (from: string, to: string) => (shape: BoardShape): boolean =>
	shape.kind === "arrow" && "from" in shape && shape.from === from && "to" in shape && shape.to === to;

const titleOf = (board: Board, node: DefineNodeInput): string => {
	const shape = board.shapes.find((candidate) => candidate.id === node.shape);
	if (shape === undefined || !BOX_KINDS.has(shape.kind)) throw new Error(`Shape "${node.shape}" is not a box on your board; draw it first.`);
	const title = ("text" in shape ? shape.text : undefined)?.trim() ?? "";
	if (title === "") throw new Error(`The box "${node.shape}" has no label; give it one — it becomes node "${node.id}"'s title.`);
	return title.split("\n")[0]!;
};

const requireDistinct = (nodes: readonly DefineNodeInput[]): void => {
	if (nodes.length === 0 || nodes.length > MAXIMUM_NODES) throw new Error(`A workflow has 1–${MAXIMUM_NODES} nodes.`);
	const ids = new Set<string>();
	const shapes = new Set<string>();
	for (const node of nodes) {
		if (!NODE_ID.test(node.id)) throw new Error(`"${node.id}" is not a node id: 1–24 lowercase letters, digits and hyphens, starting with a letter.`);
		if (ids.has(node.id)) throw new Error(`Node "${node.id}" is named twice.`);
		if (shapes.has(node.shape)) throw new Error(`Shape "${node.shape}" is named by two nodes.`);
		ids.add(node.id);
		shapes.add(node.shape);
	}
};

const carriageOf = (record: WorkflowRecord, from: WorkflowNode | null, to: WorkflowNode, given: GivenHandoff | undefined): Carriage | null => {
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

const spawnRequestId = (owner: string, from: string, to: string, caller: string, enteredAt: string): string =>
	`spawn:${createHash("sha256").update([owner, from, to, caller, enteredAt].join("\n")).digest("hex")}`;

const edgeKey = (from: string, to: string): string => `${from}\n${to}`;

const requireEdges = (board: Board, nodes: readonly DefineNodeInput[], edges: readonly DefineEdgeInput[]): void => {
	const byId = new Map(nodes.map((node) => [node.id, node]));
	const listed = new Set<string>();
	for (const edge of edges) {
		const from = byId.get(edge.from);
		const to = byId.get(edge.to);
		if (from === undefined || to === undefined) throw new Error(`The edge ${edge.from} → ${edge.to} names a node this workflow does not define.`);
		if (!EDGE_KINDS.includes(edge.kind)) throw new Error(`The edge ${edge.from} → ${edge.to} needs a kind: ${EDGE_KINDS.join(" or ")}.`);
		if (listed.has(edgeKey(edge.from, edge.to))) throw new Error(`The edge ${edge.from} → ${edge.to} is listed twice.`);
		listed.add(edgeKey(edge.from, edge.to));
		if (!board.shapes.some(isArrowBetween(from.shape, to.shape))) throw new Error(`Draw an arrow from box "${from.shape}" to box "${to.shape}" first; the edge annotates it.`);
		const carried = edge.handoff?.name;
		if (carried !== undefined && !(from.produces ?? []).some((artefact) => artefact.name === carried)) throw new Error(`Node "${from.id}" produces no "${carried}"; add it to its produces.`);
	}
	const drawn = nodes.flatMap((from) => nodes.flatMap((to) => board.shapes.filter(isArrowBetween(from.shape, to.shape)).map((arrow) => ({ arrow, from, to }))));
	const unlisted = drawn.find(({ from, to }) => !listed.has(edgeKey(from.id, to.id)));
	if (unlisted !== undefined) throw new Error(`The arrow "${unlisted.arrow.id}" from ${unlisted.from.id} to ${unlisted.to.id} is not in edges; list it with its kind (move or spawn), or erase it.`);
};

const requireSpawnArrow = (record: WorkflowRecord, from: WorkflowNode, to: WorkflowNode): void => {
	const edge = edgeOf(record, from.id, to.id);
	if (edge === undefined) throw new Error(`No arrow leads from "${from.id}" to "${to.id}": your orchestrator draws an arrow and defines it.`);
	if (edge.kind === "move") throw new Error(`The arrow ${from.id} → ${to.id} moves you: call next { node: "${to.id}" }.`);
};

const refuseDroppingOccupied = (held: WorkflowRecord | null, kept: ReadonlySet<string>): void => {
	const standing = (held?.nodes ?? []).find((node) => !kept.has(node.id) && occupantsOf(node).length > 0);
	if (standing !== undefined) throw new Error(`Node "${standing.id}" has ${occupantsOf(standing).join(", ")} standing in it; bring them home before dropping it.`);
};

const isPending = (task: Task): boolean => task.status.state === "queued" || task.status.state === "releasing";

const isUnfinished = (task: Task): boolean => ["queued", "releasing", "started", "held"].includes(task.status.state);

const refuseDroppingPlanned = (held: WorkflowRecord | null, kept: ReadonlySet<string>): void => {
	const planned = (held?.tasks ?? []).find((task) => !kept.has(task.node) && isUnfinished(task));
	if (planned !== undefined) throw new Error(`Task "${planned.id}" starts in "${planned.node}"; cancel or finish it before dropping that node.`);
};

const MAXIMUM_TASKS = 24;

const taskRequestId = (owner: string, task: string): string => `task:${createHash("sha256").update([owner, task].join("\n")).digest("hex")}`;

const requireCardsAndArrows = (record: WorkflowRecord, board: Board, input: PlanTasksInput): readonly TaskArrow[] => {
	if (input.tasks.length > MAXIMUM_TASKS) throw new Error(`Plan at most ${MAXIMUM_TASKS} tasks at once.`);
	const started = record.tasks.filter(hasStarted);
	const nodeShapes = new Set(record.nodes.map((node) => node.shape));
	const cards = new Map(started.map((task) => [task.id, task.shape]));
	for (const task of input.tasks) {
		if (!NODE_ID.test(task.id)) throw new Error(`"${task.id}" is not a task id: 1–24 lowercase letters, digits and hyphens, starting with a letter.`);
		if (cards.has(task.id)) throw new Error(`Task "${task.id}" is named twice, or has started already; give the new one another id.`);
		const shape = board.shapes.find((candidate) => candidate.id === task.shape);
		if (shape === undefined || !BOX_KINDS.has(shape.kind) || nodeShapes.has(task.shape)) throw new Error(`Shape "${task.shape}" is not a task card on your board; draw a box for the task first.`);
		if ([...cards.values()].includes(task.shape)) throw new Error(`Shape "${task.shape}" is the card of two tasks.`);
		if (nodeOf(record, task.node) === null) throw new Error(`Task "${task.id}" starts in "${task.node}", which your workflow does not define.`);
		boundedProse(task.goal, `task "${task.id}"'s goal`, 4000);
		cards.set(task.id, task.shape);
	}
	const planned = new Set(input.tasks.map((task) => task.id));
	const listed = new Set<string>();
	const arrows = input.arrows.map((arrow): TaskArrow => {
		const from = cards.get(arrow.from);
		const to = cards.get(arrow.to);
		if (from === undefined || to === undefined) throw new Error(`The arrow ${arrow.from} → ${arrow.to} names a task you have not planned.`);
		if (!planned.has(arrow.to)) throw new Error(`Task "${arrow.to}" has started; no arrow can lead into it now.`);
		if (!EDGE_KINDS.includes(arrow.kind)) throw new Error(`The arrow ${arrow.from} → ${arrow.to} needs a kind: ${EDGE_KINDS.join(" or ")}.`);
		if (listed.has(edgeKey(arrow.from, arrow.to))) throw new Error(`The arrow ${arrow.from} → ${arrow.to} is listed twice.`);
		listed.add(edgeKey(arrow.from, arrow.to));
		const drawn = board.shapes.find(isArrowBetween(from, to));
		if (drawn === undefined) throw new Error(`Draw an arrow from card "${from}" to card "${to}" first; the task arrow annotates it.`);
		return { from: arrow.from, to: arrow.to, kind: arrow.kind, shape: drawn.id };
	});
	const ids = [...cards.keys()];
	const unlisted = ids.flatMap((from) => ids.flatMap((to) => board.shapes.filter(isArrowBetween(cards.get(from)!, cards.get(to)!)).map((arrow) => ({ arrow, from, to })))).find(({ from, to }) => !listed.has(edgeKey(from, to)));
	if (unlisted !== undefined) throw new Error(`The arrow "${unlisted.arrow.id}" from task ${unlisted.from} to task ${unlisted.to} is not in arrows; list it with its kind (move or spawn), or erase it.`);
	const moving = input.tasks.find((task) => arrows.filter((arrow) => arrow.to === task.id && arrow.kind === "move").length > 1);
	if (moving !== undefined) throw new Error(`Task "${moving.id}" has more than one move arrow into it; one Worker can go on into it, so make the others spawn.`);
	refuseCycles(ids, arrows);
	return arrows;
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

type Upstream = { readonly arrow: TaskArrow; readonly task: Task };

const upstreamsOf = (record: WorkflowRecord, task: Task): Upstream[] =>
	record.taskArrows.filter((arrow) => arrow.to === task.id).flatMap((arrow) => record.tasks.filter((candidate) => candidate.id === arrow.from).map((upstream) => ({ arrow, task: upstream })));

const hasFailed = (status: TaskState): boolean => status.state === "failed" || status.state === "cancelled";

const isDone = (status: TaskState): boolean => status.state === "done";

const failureOf = (task: Task): string => (task.status.state === "failed" ? `came to "${task.status.outcome}"` : `is ${task.status.state}`);

const heldOn = (upstream: Task): string => `upstream task "${upstream.id}" ${failureOf(upstream)}`;

const workerOf = (status: TaskState): TaskWorker | null => ("worker" in status ? status.worker : null);

type Readiness = "resting" | "busy" | "gone";

const GONE_STATUSES = new Set(["exited", "failed"]);

const readinessOf = (sessions: StationProps["sessions"], entries: readonly RosterEntry[], session: string): Readiness => {
	const entry = entries.find((candidate) => candidate.sessionId === session);
	const live = sessions.find((candidate) => candidate.id === session);
	if (entry === undefined || entry.archived === true || live === undefined || !live.alive) return "gone";
	const status = live.conversation?.status ?? "exited";
	if (GONE_STATUSES.has(status)) return "gone";
	return status === "idle" ? "resting" : "busy";
};

type Stacking = { readonly kind: "ready"; readonly workspace: LaunchWorkspace } | { readonly kind: "hold"; readonly reason: string };

const DEFAULT_WORKSPACE: LaunchWorkspace = { mode: "default" };

const waysOut = (id: string): string => `startTask { id: "${id}" } starts it now with a fresh Worker; cancelTask { id: "${id}" } drops it.`;

const isUnboundFor = (slot: string) => (task: Task): boolean => task.status.state === "started" && task.status.worker.slot === slot && task.status.worker.session === null;

export const workflowActions = <Region, Card>(io: WorkflowIo<Region, Card>) => {
	type Handle = Tend<Region, Card>;
	const { now } = io;
	const offered = new Set(io.offeredPrograms);
	const storeOf = (owner: string) => handoffStore(io.records.handoffs(owner));

	const liveEntry = async (session: string): Promise<RosterEntry | undefined> =>
		(await io.roster.entries()).find((candidate) => candidate.sessionId === session && candidate.archived !== true);

	const draw = async (tend: Handle, record: WorkflowRecord, released: readonly WorkflowNode[] = []): Promise<WorkflowRecord> => {
		const drawn = await quietly(drawWorkflow(tend, record, released));
		if (drawn === undefined) return record;
		const own = ownShapesAfter(record, drawn.board, drawn.ops);
		if (own.frame === record.frame && own.ownerCard === record.ownerCard) return record;
		return (await quietly(io.records.update(record.owner, (held) => ({ ...held, ...own })))) ?? record;
	};

	const findAcross = async <T>(pick: (record: WorkflowRecord) => T | null | undefined): Promise<{ readonly record: WorkflowRecord; readonly found: T } | null> => {
		for (const record of await io.records.all()) {
			const found = pick(record);
			if (found !== null && found !== undefined) return { record, found };
		}
		return null;
	};

	const standingAnywhere = async (session: string): Promise<{ readonly record: WorkflowRecord; readonly node: WorkflowNode } | null> => {
		const hit = await findAcross((record) => standingIn(record, session));
		return hit === null ? null : { record: hit.record, node: hit.found };
	};

	const store = (owner: string, carriage: Carriage, producedBy: string): StoredHandoff =>
		storeOf(owner).write({ id: `hd-${io.newId()}`, edge: { from: carriage.from.id, to: carriage.to.id }, artefact: carriage.artefact, ...opt("path", carriage.path), producedBy, at: now(), given: carriage.given });

	const deliver = async (tend: Handle, owner: string, stored: StoredHandoff, session: string): Promise<void> => {
		const store = storeOf(owner);
		const workspace = (await liveEntry(session))?.workspace;
		const copied = stored.path !== undefined && workspace?.mode === "isolated" ? store.copyInto(stored.id, workspace.cwd, stored.path) : [];
		await tend.sessions.send({ id: session, body: handoffMail(stored, copied.length > 0 ? copied.join(", ") : `${store.directory(stored.id)}/files`), delivery: "queue", tags: ["handoff"] });
		store.deliver(stored.id, { session, at: now() });
	};

	const briefOf = (record: WorkflowRecord, node: WorkflowNode): string =>
		[`You are in "${node.title}", a stage of ${workflowName(record)}.`, node.prompt, "When this stage is done, call next { node } to take an arrow out of this node, or leave { outcome } to come home."].join("\n\n");

	const moveIn = async (tend: Handle, owner: string, node: WorkflowNode, session: string, change: (record: WorkflowRecord) => WorkflowRecord = (record) => record): Promise<WorkflowRecord> => {
		await tend.sessions.move(session, nodeStationId(owner, node.id));
		const moved = await io.records.update(owner, (held) => withNode(change(held), node.id, (current) => entered(current, session, now())));
		await tend.sessions.send({ id: session, body: briefOf(moved, node), delivery: "queue", tags: ["brief"] });
		return draw(tend, moved);
	};

	const defineWorkflow: ActionSection<Region, Card> = {
		description:
			"Turn the stage boxes you drew on your board into a workflow: one node per box, each a station your sub-Workers work in. Give each node its standing prompt and, when it should differ from yours, the program, model and effort a sub-Worker delegated into it starts on — mix Claude Code, Codex, OpenCode and Pi freely. Draw the arrows between boxes first and list every one in `edges` with its kind — `move` (the same Worker goes on) or `spawn` (a new background Worker of yours starts there, handed what the arrow carries) — and what it carries. Call again to change it: a node nobody stands in may be dropped. Then delegate { role: \"background\", node } to start work in a node. ",
		access: "station",
		input: defineInput,
		run: async (tend, input: DefineInput, ctx) => {
			const owner = agentOf(ctx);
			if ((await standingAnywhere(owner)) !== null) throw new Error("You stand in a node; define from Workers, where you orchestrate.");
			requireDistinct(input.nodes);
			for (const node of input.nodes) {
				if (node.program !== undefined && !offered.has(node.program)) throw new Error(`Node "${node.id}" names the program "${node.program}"; Workers offers ${[...offered].join(", ")}.`);
				boundedProse(node.prompt, `node "${node.id}"'s prompt`, 4000);
			}
			const held = await io.records.read(owner);
			const board = await readWorkflowBoard(tend, { owner, board: input.board });
			const kept = new Set(input.nodes.map((node) => node.id));
			const dropped = (held?.nodes ?? []).filter((node) => !kept.has(node.id));
			refuseDroppingOccupied(held, kept);
			refuseDroppingPlanned(held, kept);
			requireEdges(board, input.nodes, input.edges);
			const nodes = input.nodes.map((node): Omit<WorkflowNode, "stays"> => ({
				id: node.id,
				title: titleOf(board, node),
				shape: node.shape,
				prompt: node.prompt.trim(),
				...opt("program", node.program),
				...opt("model", node.model),
				...opt("thinkingLevel", node.thinkingLevel),
				...opt("produces", node.produces),
			}));
			const shapeOf = new Map(input.nodes.map((node) => [node.id, node.shape]));
			const arrowOf = (edge: DefineEdgeInput): BoardShape => board.shapes.find(isArrowBetween(shapeOf.get(edge.from)!, shapeOf.get(edge.to)!))!;
			const edgesOver = (current: WorkflowRecord | null): WorkflowEdge[] =>
				input.edges.map((edge) => ({
					from: edge.from,
					to: edge.to,
					shape: arrowOf(edge).id,
					kind: edge.kind,
					...opt("handoff", edge.handoff),
					taken: (current === null ? undefined : edgeOf(current, edge.from, edge.to))?.taken ?? [],
				}));
			const home = ctx.id;
			for (const node of dropped) await quietly(tend.stations.release({ stationId: nodeStationId(owner, node.id) }));
			for (const node of nodes) {
				const directory = io.records.nodeDirectory(owner, node.id);
				const stationId = nodeStationId(owner, node.id);
				writeNodeTree(directory, { stationId, title: node.title, home }, io.machine);
				await tend.stations.host({ directory, owner: { session: owner, stationId: home }, expectedStationId: stationId });
			}
			const record = await io.records.mutate(owner, (current) => {
				refuseDroppingOccupied(current, kept);
				refuseDroppingPlanned(current, kept);
				return {
					owner,
					board: input.board,
					...opt("name", input.name ?? current?.name),
					nodes: nodes.map((node) => ({ ...node, stays: current?.nodes.find((candidate) => candidate.id === node.id)?.stays ?? [] })),
					edges: edgesOver(current),
					tasks: current?.tasks ?? [],
					taskArrows: current?.taskArrows ?? [],
					...opt("frame", current?.frame),
					...opt("ownerCard", current?.ownerCard),
				};
			});
			await draw(tend, record, dropped);
			return { workflow: workflowName(record), nodes: nodes.map((node) => ({ id: node.id, title: node.title, ...opt("program", node.program) })), next: "delegate { role: \"background\", goal, node } starts a sub-Worker in a node." };
		},
	};

	const enter: ActionSection<Region, Card> = {
		description: "Move a background sub-Worker you delegated, standing in Workers, into one of your workflow's nodes. It keeps its conversation and its program, and is told the node's brief.",
		access: "station",
		input: enterInput,
		run: async (tend, input: { node: string; session: string }, ctx) => {
			const owner = agentOf(ctx);
			const record = await io.records.held(owner);
			const node = nodeOf(record, input.node);
			if (node === null) throw new Error(`Your workflow has no node "${input.node}".`);
			const entry = await liveEntry(input.session);
			if (entry === undefined || entry.role !== "background" || entry.supervisor !== owner) throw new Error(`"${input.session}" is not a background sub-Worker of yours.`);
			if (standingIn(record, input.session) !== null) throw new Error(`"${input.session}" already stands in a node; it moves on with next.`);
			await moveIn(tend, owner, node, input.session);
			return { entered: node.id };
		},
	};

	const spawnAlong = async (tend: Handle, ctx: ActionProps, record: WorkflowRecord, from: WorkflowNode, to: WorkflowNode, session: string, outcome: string | undefined, carriage: Carriage | null) => {
		const stay = from.stays.find((candidate) => candidate.session === session && candidate.leftAt === undefined)!;
		if (stay.spawnFailed !== undefined) throw new Error(`You already started ${stay.spawned} from "${from.title}", and it came to "${stay.spawnFailed}"; your orchestrator decides what follows. End your turn.`);
		const requestId = spawnRequestId(record.owner, from.id, to.id, session, stay.enteredAt);
		const prior = (await io.roster.entries()).find((entry) => entry.requestId === requestId);
		if (prior === undefined && stay.spawned !== undefined) throw new Error(`You already started ${stay.spawned} from "${from.title}"; end your turn.`);
		const slot = prior?.slot ?? (await launchInto(tend, ctx, record, { owner: record.owner, caller: session, node: to, from: from.id, ...(carriage === null ? {} : { carriage }) }, requestId));
		const marked = await io.records.update(record.owner, (held) => withNode(held, from.id, (node) => spawnedFrom(node, session, slot, outcome)));
		await draw(tend, marked);
		return { spawned: slot, node: to.id, next: `${slot} starts in "${to.title}" with what the arrow carries. Your part here is done: end your turn.` };
	};

	const next: ActionSection<Region, Card> = {
		description: "From inside a workflow node: take an arrow out of it, saying in one line what this stage came to and handing over what the arrow carries. On a `move` arrow you go on into the node, keeping your conversation; its brief arrives as mail — act on it. On a `spawn` arrow a new Worker starts there instead, you stay where you are, done, and you end your turn. A node no arrow leads to is refused.",
		access: "all",
		input: nextInput,
		run: async (tend, input: { node: string; outcome?: string; handoff?: GivenHandoff }, ctx) => {
			const session = agentOf(ctx);
			const standing = await standingAnywhere(session);
			if (standing === null) throw new Error("You stand in no workflow node.");
			const { record, node: from } = standing;
			const to = nodeOf(record, input.node);
			if (to === null) throw new Error(`This workflow has no node "${input.node}".`);
			if (to.id === from.id) throw new Error(`You already stand in "${to.id}".`);
			const edge = edgeOf(record, from.id, to.id);
			if (edge === undefined) throw new Error(`No arrow leads from "${from.id}" to "${to.id}": your orchestrator draws an arrow and defines it.`);
			const carriage = carriageOf(record, from, to, input.handoff);
			if (edge.kind === "spawn") return spawnAlong(tend, ctx, record, from, to, session, input.outcome, carriage);
			const at = now();
			await moveIn(tend, record.owner, to, session, (held) => withTaken(withNode(held, from.id, (node) => left(node, session, at, input.outcome)), from.id, to.id, session, at));
			const stored = carriage === null ? null : store(record.owner, carriage, session);
			if (stored !== null) await deliver(tend, record.owner, stored, session);
			return { node: to.id, title: to.title, prompt: to.prompt };
		},
	};

	const leave: ActionSection<Region, Card> = {
		description: "From inside a workflow node: come home to Workers with one line on what this stage came to. Your orchestrator is told.",
		access: "all",
		input: leaveInput,
		run: async (tend, input: { outcome: string }, ctx) => {
			const session = agentOf(ctx);
			const standing = await standingAnywhere(session);
			if (standing === null) throw new Error("You stand in no workflow node.");
			const outcome = boundedProse(input.outcome, "outcome", 400);
			await tend.sessions.move(session, io.home);
			const record = await io.records.update(standing.record.owner, (held) => ({ ...withNode(held, standing.node.id, (node) => left(node, session, now(), outcome)), tasks: held.tasks.map(endedBy(session, outcome)) }));
			await tend.sessions.send({ id: record.owner, body: `${session} left "${standing.node.title}": ${outcome}`, delivery: "queue", tags: ["left"] });
			await draw(tend, record);
			return { home: io.home };
		},
	};

	const delegating = async (ctx: ActionProps, input: { role: string; node: string; program?: string; model?: string; thinkingLevel?: string; handoff?: GivenHandoff }): Promise<NodeDelegation> => {
		if (input.role !== "background") throw new Error("A sub-Worker delegated into a node is background.");
		const caller = agentOf(ctx);
		const standing = await standingAnywhere(caller);
		const record = standing?.record ?? (await io.records.held(caller));
		const node = nodeOf(record, input.node);
		if (node === null) throw new Error(`This workflow has no node "${input.node}".`);
		if (standing !== null) requireSpawnArrow(record, standing.node, node);
		const carriage = carriageOf(record, standing?.node ?? null, node, input.handoff);
		const program = input.program ?? node.program;
		const defaults: Pick<WorkflowNode, "model" | "thinkingLevel"> = program === node.program ? node : {};
		return {
			owner: record.owner,
			caller,
			node,
			...opt("from", standing?.node.id),
			...opt("program", program),
			...opt("model", input.model ?? defaults.model),
			...opt("thinkingLevel", input.thinkingLevel ?? defaults.thinkingLevel),
			...(carriage === null ? {} : { carriage }),
		};
	};

	const landing = new Set<string>();

	const carry = (delegation: NodeDelegation): WorkerLaunchWorkflow => {
		const stored = delegation.carriage === undefined ? null : store(delegation.owner, delegation.carriage, delegation.caller);
		return { owner: delegation.owner, node: delegation.node.id, ...opt("from", delegation.from), ...opt("handoff", stored?.id) };
	};

	const discard = (workflow: WorkerLaunchWorkflow): void => {
		if (workflow.handoff !== undefined) storeOf(workflow.owner).remove(workflow.handoff);
	};

	const launchInto = async (tend: Handle, ctx: ActionProps, record: WorkflowRecord, delegation: NodeDelegation, requestId: string): Promise<string> => {
		const workflow = carry(delegation);
		const { node } = delegation;
		try {
			const launched = await io.launch(tend, ctx, { requestId, workspace: DEFAULT_WORKSPACE, owner: record.owner, goal: `Work the "${node.title}" stage of ${workflowName(record)}.`, selection: { ...opt("program", node.program), ...opt("model", node.model), ...opt("thinkingLevel", node.thinkingLevel) }, workflow });
			return launched.slot;
		} catch (error) {
			discard(workflow);
			throw error;
		}
	};

	const landed = async (tend: Handle, launched: { readonly slot: string; readonly sessionId: string }): Promise<void> => {
		if (landing.has(launched.slot)) return;
		landing.add(launched.slot);
		try {
			const entry = (await io.roster.entries()).find((candidate) => candidate.slot === launched.slot);
			if (entry === undefined || entry.archived === true) return;
			const workflow = (entry.recipe ?? entry.launch)?.workflow;
			if (workflow === undefined) return;
			if (isLiveRetry(entry)) await takeBack(tend, entry);
			const record = await io.records.read(workflow.owner);
			const node = record === null ? null : nodeOf(record, workflow.node);
			if (record === null || node === null) return;
			if (record.tasks.some(isUnboundFor(launched.slot))) await io.records.update(record.owner, (held) => ({ ...held, tasks: held.tasks.map((task) => (isUnboundFor(launched.slot)(task) ? { ...task, status: { state: "started", worker: { slot: launched.slot, session: launched.sessionId } } } : task)) }));
			if (node.stays.some((stay) => stay.session === launched.sessionId)) return;
			const from = workflow.from;
			await moveIn(tend, record.owner, node, launched.sessionId, (held) => (from === undefined ? held : withTaken(held, from, node.id, launched.sessionId, now())));
			const stored = workflow.handoff === undefined ? null : storeOf(record.owner).read(workflow.handoff);
			if (stored !== null) await deliver(tend, record.owner, stored, launched.sessionId);
		} finally {
			landing.delete(launched.slot);
		}
	};

	const transition = async (owner: string, id: string, isFrom: (status: TaskState) => boolean, change: (record: WorkflowRecord, task: Task) => WorkflowRecord): Promise<boolean> => {
		const moved = { done: false };
		await io.records.update(owner, (held) => {
			const task = held.tasks.find((candidate) => candidate.id === id);
			if (task === undefined || !isFrom(task.status)) return held;
			moved.done = true;
			return change(held, task);
		});
		return moved.done;
	};

	const withStatus = (id: string, status: TaskState) => (record: WorkflowRecord): WorkflowRecord => withTask(record, id, (task) => ({ ...task, status }));

	const isReleasing = (status: TaskState): boolean => status.state === "releasing";

	const isWaiting = (status: TaskState): boolean => status.state === "queued" || status.state === "held";

	const hold = async (tend: Handle, owner: string, id: string, reason: string): Promise<void> => {
		const held = await transition(owner, id, (status) => status.state === "queued" || isReleasing(status), withStatus(id, { state: "held", reason }));
		if (!held) return;
		await tend.sessions.send({ id: owner, body: `Task "${id}" holds: ${reason}. ${waysOut(id)}`, delivery: "queue", tags: ["held"] });
	};

	const stackOn = async (tend: Handle, record: WorkflowRecord, task: Task): Promise<Stacking> => {
		const first = upstreamsOf(record, task)[0];
		const worker = first === undefined ? null : workerOf(first.task.status);
		if (worker === null) return { kind: "ready", workspace: DEFAULT_WORKSPACE };
		const workspace = (await io.roster.entries()).find((entry) => entry.slot === worker.slot)?.workspace;
		if (workspace?.mode !== "isolated" && workspace?.mode !== "inherited") return { kind: "ready", workspace: DEFAULT_WORKSPACE };
		const branch = await io.checkouts.branchOf(tend, workspace.cwd);
		if (branch === null) return { kind: "hold", reason: "upstream checkout is on no branch" };
		if (!(await io.checkouts.isPushed(tend, workspace.cwd, branch))) return { kind: "hold", reason: "upstream branch not pushed" };
		return { kind: "ready", workspace: { mode: "isolated", repository: workspace.repository, branch } };
	};

	const goalOf = (record: WorkflowRecord, task: Task): string => {
		const before = upstreamsOf(record, task).flatMap(({ task: upstream }) => (upstream.status.state === "done" ? [`- ${upstream.id}: ${upstream.status.outcome}`] : []));
		const goal = `Task "${task.id}" of ${workflowName(record)}: ${task.goal}`;
		return before.length === 0 ? goal : [goal, "What the tasks before it came to:", ...before].join("\n\n");
	};

	const acceptedWorker = async (owner: string, task: Task): Promise<TaskWorker | null> => {
		const requestId = taskRequestId(owner, task.id);
		const prior = (await io.roster.entries()).find((entry) => entry.requestId === requestId);
		return prior === undefined ? null : { slot: prior.slot, session: prior.sessionId ?? null };
	};

	const launchTask = async (tend: Handle, ctx: StationProps, record: WorkflowRecord, task: Task, workspace: LaunchWorkspace): Promise<TaskWorker> => {
		const requestId = taskRequestId(record.owner, task.id);
		const prior = await acceptedWorker(record.owner, task);
		if (prior !== null) return prior;
		const launched = await io.launch(tend, ctx, { requestId, workspace, owner: record.owner, goal: goalOf(record, task), selection: task.launch.selection, workflow: { owner: record.owner, node: task.node } });
		return { slot: launched.slot, session: null };
	};

	const spawnTask = async (tend: Handle, ctx: StationProps, record: WorkflowRecord, task: Task, stacking: boolean): Promise<void> => {
		try {
			const stacked = stacking ? await stackOn(tend, record, task) : { kind: "ready" as const, workspace: DEFAULT_WORKSPACE };
			if (stacked.kind === "hold") return await hold(tend, record.owner, task.id, stacked.reason);
			const worker = await launchTask(tend, ctx, record, task, stacked.workspace);
			await transition(record.owner, task.id, isReleasing, withStatus(task.id, { state: "started", worker }));
		} catch (error) {
			const accepted = await acceptedWorker(record.owner, task);
			if (accepted === null) return await hold(tend, record.owner, task.id, messageOf(error));
			await transition(record.owner, task.id, isReleasing, withStatus(task.id, { state: "started", worker: accepted }));
		}
	};

	const taskBriefOf = (record: WorkflowRecord, node: WorkflowNode, task: Task): string =>
		[`You are in "${node.title}", a stage of ${workflowName(record)}, for the task "${task.id}".`, node.prompt, `The task: ${task.goal}`, "When this stage is done, call next { node } to take an arrow out of this node, or leave { outcome } to come home: your outcome ends the task."].join("\n\n");

	const moveTask = async (tend: Handle, ctx: StationProps, record: WorkflowRecord, task: Task): Promise<void> => {
		const mover = upstreamsOf(record, task).find((upstream) => upstream.arrow.kind === "move")!;
		const worker = workerOf(mover.task.status);
		const node = nodeOf(record, task.node);
		if (worker === null || worker.session === null || node === null) return hold(tend, record.owner, task.id, "upstream Worker is gone");
		const session = worker.session;
		const readiness = readinessOf(ctx.sessions, await io.roster.entries(), session);
		if (readiness === "gone") return hold(tend, record.owner, task.id, "upstream Worker is gone");
		if (readiness === "busy" || standingIn(record, session) !== null) return;
		await tend.sessions.move(session, nodeStationId(record.owner, node.id));
		const started = await transition(record.owner, task.id, isReleasing, (held) => withStatus(task.id, { state: "started", worker })(withNode(held, node.id, (current) => entered(current, session, now()))));
		if (started) await tend.sessions.send({ id: session, body: taskBriefOf(record, node, task), delivery: "queue", tags: ["brief"] });
	};

	const complete = async (tend: Handle, ctx: StationProps, record: WorkflowRecord, task: Task): Promise<void> => {
		if (task.status.state !== "releasing") return;
		if (task.status.kind === "move") return moveTask(tend, ctx, record, task);
		return spawnTask(tend, ctx, record, task, task.status.kind === "spawn");
	};

	const kindOfRelease = (upstreams: readonly Upstream[]): EdgeKind => (upstreams.some((upstream) => upstream.arrow.kind === "move") ? "move" : "spawn");

	const moverReadiness = async (ctx: StationProps, upstreams: readonly Upstream[]): Promise<Readiness> => {
		const session = upstreams.flatMap((upstream) => (upstream.arrow.kind === "move" ? [workerOf(upstream.task.status)?.session ?? null] : []))[0];
		if (session === undefined) return "resting";
		if (session === null) return "gone";
		return readinessOf(ctx.sessions, await io.roster.entries(), session);
	};

	const advance = async (tend: Handle, ctx: StationProps, record: WorkflowRecord, task: Task): Promise<void> => {
		if (task.status.state === "releasing") return complete(tend, ctx, record, task);
		if (task.status.state !== "queued") return;
		const upstreams = upstreamsOf(record, task);
		const failed = upstreams.find((upstream) => hasFailed(upstream.task.status));
		if (failed !== undefined) return hold(tend, record.owner, task.id, heldOn(failed.task));
		if (!upstreams.every((upstream) => isDone(upstream.task.status))) return;
		const readiness = await moverReadiness(ctx, upstreams);
		if (readiness === "gone") return hold(tend, record.owner, task.id, "upstream Worker is gone");
		if (readiness === "busy") return;
		const status: TaskState = { state: "releasing", at: now(), kind: kindOfRelease(upstreams) };
		if (!(await transition(record.owner, task.id, (current) => current.state === "queued", withStatus(task.id, status)))) return;
		await complete(tend, ctx, record, { ...task, status });
	};

	const releaseTasks = async (tend: Handle, ctx: StationProps, owner: string): Promise<void> => {
		const record = await io.records.read(owner);
		if (record === null) return;
		for (const task of record.tasks) await quietly(advance(tend, ctx, (await io.records.read(owner)) ?? record, task));
		const after = await io.records.read(owner);
		if (after !== null) await draw(tend, after);
	};

	const settle = async (tend: Handle, ctx: StationProps): Promise<void> => {
		for (const entry of (await io.roster.entries()).filter(isLiveRetry).filter((each) => each.sessionId === undefined)) await quietly(takeBack(tend, entry));
		for (const entry of await io.roster.entries()) {
			const isForANode = (entry.recipe ?? entry.launch)?.workflow !== undefined;
			if (isForANode && entry.sessionId !== undefined && entry.archived !== true) await quietly(landed(tend, { slot: entry.slot, sessionId: entry.sessionId }));
		}
		for (const entry of (await io.roster.entries()).filter(hasFailedToLaunch)) await quietly(endSlot(tend, entry, LAUNCH_FAILED));
		for (const record of await io.records.all()) if (record.tasks.some(isPending)) await quietly(releaseTasks(tend, ctx, record.owner));
	};

	const planTasks: ActionSection<Region, Card> = {
		description:
			"Plan tasks on your workflow: any piece of work with a goal and the node it starts in. First draw one card (a box) per task on your workflow board and an arrow from each task to every task that waits on it; then list them here. A task with no arrow into it starts at once with a new background Worker in its node; one with arrows waits, muted, until every task before it is done. A `move` arrow carries the same Worker on, a `spawn` arrow starts a new Worker on the pushed branch of the task before. A Worker's `leave` outcome ends its task: done, or failed when it starts with “failed”. When a task before fails, the waiting task holds and you are mailed. Call again to replace every task that has not started.",
		access: "station",
		input: planTasksInput,
		run: async (tend, input: PlanTasksInput, ctx) => {
			const owner = agentOf(ctx);
			if ((await standingAnywhere(owner)) !== null) throw new Error("You stand in a node; plan tasks from Workers, where you orchestrate.");
			const record = await io.records.held(owner);
			const board = await readWorkflowBoard(tend, record);
			const arrows = requireCardsAndArrows(record, board, input);
			const queued = input.tasks.map((task): Task => {
				const node = nodeOf(record, task.node)!;
				return { id: task.id, shape: task.shape, goal: task.goal.trim(), node: task.node, launch: { selection: { ...opt("program", node.program), ...opt("model", node.model), ...opt("thinkingLevel", node.thinkingLevel) } }, status: { state: "queued" } };
			});
			const planned = await io.records.update(owner, (held) => {
				const started = held.tasks.filter(hasStarted);
				const clash = queued.find((task) => started.some((each) => each.id === task.id));
				if (clash !== undefined) throw new Error(`Task "${clash.id}" has started; give the new one another id.`);
				const kept = new Set(started.map((task) => task.id));
				return { ...held, tasks: [...started, ...queued], taskArrows: [...held.taskArrows.filter((arrow) => kept.has(arrow.to)), ...arrows] };
			});
			for (const task of queued) if (upstreamsOf(planned, task).length === 0) await advance(tend, ctx, (await io.records.held(owner)), task);
			const after = await draw(tend, await io.records.held(owner));
			return { tasks: after.tasks.map((task) => ({ id: task.id, state: task.status.state })), next: "Tasks with no arrow into them have started; the others wait on their arrows. A held task waits for startTask or cancelTask." };
		},
	};

	const startTask: ActionSection<Region, Card> = {
		description: "Start a queued or held task of yours now, whatever the tasks before it came to: a new background Worker starts in its node on Workers' default workspace, handed what the tasks before it came to.",
		access: "station",
		input: taskIdInput,
		run: async (tend, input: { id: string }, ctx) => {
			const owner = agentOf(ctx);
			const status: TaskState = { state: "releasing", at: now(), kind: "start" };
			const released = await transition(owner, input.id, isWaiting, withStatus(input.id, status));
			if (!released) throw new Error(`Task "${input.id}" is not queued or held; only one that waits can be started.`);
			const record = await io.records.held(owner);
			const task = record.tasks.find((candidate) => candidate.id === input.id)!;
			await spawnTask(tend, ctx, record, task, false);
			const after = await draw(tend, await io.records.held(owner));
			return { id: input.id, state: after.tasks.find((candidate) => candidate.id === input.id)!.status.state };
		},
	};

	const cancelTask: ActionSection<Region, Card> = {
		description: "Cancel a queued or held task of yours. It never starts, and the tasks waiting on it hold. A started task ends when its Worker leaves or is archived.",
		access: "station",
		input: taskIdInput,
		run: async (tend, input: { id: string }, ctx) => {
			const owner = agentOf(ctx);
			const cancelled = await transition(owner, input.id, isWaiting, withStatus(input.id, { state: "cancelled" }));
			if (!cancelled) throw new Error(`Task "${input.id}" is not queued or held; only one that waits can be cancelled.`);
			await draw(tend, await io.records.held(owner));
			return { id: input.id, state: "cancelled" };
		},
	};

	const workerIs = async (session: string): Promise<(worker: TaskWorker) => boolean> => {
		const slots = new Set((await io.roster.entries()).filter((entry) => entry.sessionId === session).map((entry) => entry.slot));
		return (worker) => worker.session === session || slots.has(worker.slot);
	};

	const comeHome = async (tend: Handle, session: string): Promise<boolean> => {
		const standing = await standingAnywhere(session);
		if (standing === null) return false;
		await tend.sessions.move(session, io.home);
		const isOf = await workerIs(session);
		const record = await io.records.update(standing.record.owner, (held) => ({ ...withNode(held, standing.node.id, (node) => left(node, session, now(), "came home to be archived")), tasks: held.tasks.map(failedBy(isOf, "came home to be archived")) }));
		await draw(tend, record);
		return true;
	};

	const removed = async (tend: Handle, session: string): Promise<void> => {
		const own = await io.records.read(session);
		for (const occupant of own?.nodes.flatMap(occupantsOf) ?? []) await quietly(comeHome(tend, occupant));
		for (const node of own?.nodes ?? []) await quietly(tend.stations.release({ stationId: nodeStationId(session, node.id) }));
		await io.records.remove(session);
		const isOf = await workerIs(session);
		const standing = await standingAnywhere(session);
		const isLeaving = (record: WorkflowRecord): boolean => standing !== null && standing.record.owner === record.owner;
		const leaving = (held: WorkflowRecord): WorkflowRecord => (standing !== null && isLeaving(held) ? withNode(held, standing.node.id, (node) => left(node, session, now(), "archived")) : held);
		const touched = (await io.records.all()).filter((record) => isLeaving(record) || record.tasks.some(isStartedBy(isOf)));
		for (const record of touched) await draw(tend, await io.records.update(record.owner, (held) => ({ ...leaving(held), tasks: held.tasks.map(failedBy(isOf, "archived")) })));
	};

	const isTaskOfSlot = (owner: string, entry: RosterEntry) => (task: Task): boolean => {
		if (task.status.state === "started") return task.status.worker.slot === entry.slot;
		return task.status.state === "releasing" && entry.requestId === taskRequestId(owner, task.id);
	};

	const failedForSlot = (owner: string, entry: RosterEntry, outcome: string) => (task: Task): Task => {
		if (!isTaskOfSlot(owner, entry)(task)) return task;
		const worker = task.status.state === "started" ? task.status.worker : { slot: entry.slot, session: null };
		return { ...task, status: { state: "failed", worker, outcome } };
	};

	type Spawner = { readonly node: WorkflowNode; readonly session: string };

	const spawnersOf = (record: WorkflowRecord, slot: string): Spawner[] =>
		record.nodes.flatMap((node) => node.stays.filter(isChildOf(slot)).map((stay) => ({ node, session: stay.session })));

	const endSlotIn = async (tend: Handle, owner: string, entry: RosterEntry, outcome: string): Promise<void> => {
		const told: { spawners: Spawner[] } = { spawners: [] };
		const record = await io.records.update(owner, (held) => {
			told.spawners = spawnersOf(held, entry.slot);
			const failed: WorkflowRecord = { ...held, tasks: held.tasks.map(failedForSlot(owner, entry, outcome)) };
			return told.spawners.reduce<WorkflowRecord>((current, { node }) => withNode(current, node.id, (each) => childFailed(each, entry.slot, outcome)), failed);
		});
		for (const { node, session } of told.spawners) {
			await tend.sessions.send({ id: owner, body: `${entry.slot}, which ${session} started from "${node.title}" along a spawn arrow, came to "${outcome}". ${session} still stands in "${node.title}".`, delivery: "queue", tags: ["spawn-failed"] });
		}
		await draw(tend, record);
	};

	const endSlot = async (tend: Handle, entry: RosterEntry, outcome: string): Promise<void> => {
		const isTouched = (record: WorkflowRecord): boolean => record.tasks.some(isTaskOfSlot(record.owner, entry)) || spawnersOf(record, entry.slot).length > 0;
		for (const record of (await io.records.all()).filter(isTouched)) await quietly(endSlotIn(tend, record.owner, entry, outcome));
	};

	const slotRetired = async (tend: Handle, slot: string): Promise<void> => {
		const entry = (await io.roster.entries()).find((candidate) => candidate.slot === slot);
		if (entry === undefined) return;
		const workflow = (entry.launch ?? entry.recipe)?.workflow;
		const carriesTheHandoff = (other: RosterEntry): boolean => other.slot !== slot && other.archived !== true && (other.launch ?? other.recipe)?.workflow?.handoff === workflow?.handoff;
		const isShared = workflow?.handoff !== undefined && (await io.roster.entries()).some(carriesTheHandoff);
		if (workflow !== undefined && !isShared) discard(workflow);
		await endSlot(tend, entry, ARCHIVED_BEFORE_LANDING);
	};

	type Retry = RosterEntry & { readonly retryOf: string };

	const isLiveRetry = (entry: RosterEntry): entry is Retry =>
		entry.retryOf !== undefined && entry.archived !== true && entry.launchFailure === undefined && (entry.launch ?? entry.recipe)?.workflow !== undefined;

	const isTakenBackBy = (retry: Retry) => (task: Task): boolean =>
		task.status.state === "failed" && task.status.outcome === LAUNCH_FAILED && task.status.worker.slot === retry.retryOf;

	const takenBack = (held: WorkflowRecord, retry: Retry): WorkflowRecord => {
		const reasons = new Set(held.tasks.filter(isTakenBackBy(retry)).map(heldOn));
		const rebound: WorkflowRecord = { ...held, tasks: held.tasks.map((task) => (isTakenBackBy(retry)(task) ? { ...task, status: { state: "started", worker: { slot: retry.slot, session: null } } } : task)) };
		const isWaitingOnlyOnRetry = (task: Task): boolean => task.status.state === "held" && reasons.has(task.status.reason) && !upstreamsOf(rebound, task).some((upstream) => hasFailed(upstream.task.status));
		return {
			...rebound,
			tasks: rebound.tasks.map((task) => (isWaitingOnlyOnRetry(task) ? { ...task, status: { state: "queued" } } : task)),
			nodes: rebound.nodes.map((node) => childRetried(node, retry.retryOf, retry.slot, LAUNCH_FAILED)),
		};
	};

	const takeBack = async (tend: Handle, retry: Retry): Promise<void> => {
		const isTouched = (record: WorkflowRecord): boolean => record.tasks.some(isTakenBackBy(retry)) || record.nodes.some((node) => node.stays.some(isFailedChildOf(retry.retryOf, LAUNCH_FAILED)));
		for (const record of (await io.records.all()).filter(isTouched)) await draw(tend, await io.records.update(record.owner, (held) => takenBack(held, retry)));
	};

	const hasFailedToLaunch = (entry: RosterEntry): boolean =>
		entry.launchFailure !== undefined && entry.sessionId === undefined && entry.archived !== true && (entry.launch ?? entry.recipe)?.workflow !== undefined;

	return { defineWorkflow, enter, next, leave, planTasks, startTask, cancelTask, delegating, carry, discard, landed, settle, comeHome, removed, slotRetired };
};
