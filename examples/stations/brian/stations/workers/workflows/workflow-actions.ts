import type { ActionSection, StationProps, Tend } from "tend";
import type { WorkflowMachineAuthoring } from "../lib/workflow-machine-authoring";

import { boundedProse } from "../lib/durable-file";
import { opt } from "../lib/decode";
import { quietly } from "../lib/errors";
import { refuseDroppingOccupied, refuseDroppingPlanned, requireDistinct, requireEdges, titleOf, carriageOf, type DefineEdgeInput, type DefineNodeInput, type PlanTasksInput } from "./workflow-arrows";
import { readWorkflowBoard, workflowDrawing } from "./workflow-board";
import type { GivenHandoff } from "./workflow-handoff";
import { agentOf, workflowLaunch, type Launcher } from "./workflow-launch";
import { writeNodeTree } from "./workflow-node-tree";
import { edgeOf, endedBy, left, nodeOf, nodeStationId, phaseOf, standingIn, withNode, withTaken, workflowName, type WorkflowEdge, type WorkflowNode, type WorkflowRecord, type WorkflowRecords } from "./workflow-record";
import { workflowStays, type Roster } from "./workflow-stays";
import { workflowTasks, type Checkouts } from "./workflow-tasks";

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
				model: { type: "string" as const, optional: true, description: "An exact model id from `models` for that program. If the model you were asked for is not offered, ask the person which to use instead; never pick a different one yourself." },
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


const taskIdInput = {
	id: { type: "string" as const, description: "The task's id." },
} as const;

const leaveInput = {
	outcome: { type: "string" as const, description: "One line on what this stage came to; starting with “failed” marks it failed. Your orchestrator reads it." },
} as const;

export type WorkflowIo<Region, Card> = {
	readonly home: string;
	readonly authoring: WorkflowMachineAuthoring;
	readonly offeredPrograms: readonly string[];
	readonly records: WorkflowRecords;
	readonly roster: Roster;
	readonly now: () => string;
	readonly newId: () => string;
	readonly launch: Launcher<Region, Card>;
	readonly checkouts: Checkouts<Region, Card>;
};

export const workflowActions = <Region, Card>(io: WorkflowIo<Region, Card>) => {
	type Handle = Tend<Region, Card>;
	const { now, records } = io;
	const offered = new Set(io.offeredPrograms);
	const drawing = workflowDrawing(records);
	const { draw, redraw } = drawing;
	const stays = workflowStays<Region, Card>({ home: io.home, records, roster: io.roster, now, drawing });
	const launching = workflowLaunch<Region, Card>({ records, roster: io.roster, now, newId: io.newId, launch: io.launch, stays, drawing });
	const tasks = workflowTasks<Region, Card>({ records, roster: io.roster, now, checkouts: io.checkouts, launching, stays, drawing });

	const defineWorkflow: ActionSection<Region, Card> = {
		description:
			"Turn the stage boxes you drew on your board into a workflow: one node per box, each a station your sub-Workers work in. Give each node its standing prompt and, when it should differ from yours, the program, model and effort a sub-Worker delegated into it starts on — mix Claude Code, Codex, OpenCode and Pi freely. Draw the arrows between boxes first and list every one in `edges` with its kind — `move` (the same Worker goes on) or `spawn` (a new background Worker of yours starts there, handed what the arrow carries) — and what it carries. Call again to change it: a node nobody stands in may be dropped. Then delegate { role: \"background\", node } to start work in a node. ",
		access: "station",
		input: defineInput,
		run: async (tend, input: DefineInput, ctx) => {
			const owner = agentOf(ctx);
			if ((await stays.standingAnywhere(owner)) !== null) throw new Error("You stand in a node; define from Workers, where you orchestrate.");
			requireDistinct(input.nodes);
			for (const node of input.nodes) {
				if (node.program !== undefined && !offered.has(node.program)) throw new Error(`Node "${node.id}" names the program "${node.program}"; Workers offers ${[...offered].join(", ")}.`);
				boundedProse(node.prompt, `node "${node.id}"'s prompt`, 4000);
			}
			const held = await records.read(owner);
			const board = await readWorkflowBoard(tend, { owner, board: input.board });
			const kept = new Set(input.nodes.map((node) => node.id));
			const dropped = (held?.nodes ?? []).filter((node) => !kept.has(node.id));
			refuseDroppingOccupied(held, kept);
			refuseDroppingPlanned(held, kept);
			const drawn = requireEdges(board, input.nodes, input.edges);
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
			const edgesOver = (current: WorkflowRecord | null): WorkflowEdge[] =>
				input.edges.map((edge, index) => ({
					from: edge.from,
					to: edge.to,
					shape: drawn[index]!,
					kind: edge.kind,
					...opt("handoff", edge.handoff),
					taken: (current === null ? undefined : edgeOf(current, edge.from, edge.to))?.taken ?? [],
				}));
			const home = ctx.id;
			for (const node of dropped) await quietly(tend.stations.release({ stationId: nodeStationId(owner, node.id) }));
			for (const node of nodes) {
				const directory = records.nodeDirectory(owner, node.id);
				const stationId = nodeStationId(owner, node.id);
				writeNodeTree(directory, { stationId, title: node.title, home }, io.authoring);
				await tend.stations.host({ directory, owner: { session: owner, stationId: home }, expectedStationId: stationId });
			}
			const record = await records.mutate(owner, (current) => {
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
			await redraw(tend, record, dropped);
			return { workflow: workflowName(record), nodes: nodes.map((node) => ({ id: node.id, title: node.title, ...opt("program", node.program) })), next: "delegate { role: \"background\", goal, node } starts a sub-Worker in a node." };
		},
	};

	const enter: ActionSection<Region, Card> = {
		description: "Move a background sub-Worker you delegated, standing in Workers, into one of your workflow's nodes. It keeps its conversation and its program, and is told the node's brief.",
		access: "station",
		input: enterInput,
		run: async (tend, input: { node: string; session: string }, ctx) => {
			const owner = agentOf(ctx);
			const record = await records.held(owner);
			const node = nodeOf(record, input.node);
			if (node === null) throw new Error(`Your workflow has no node "${input.node}".`);
			const entry = await stays.liveEntry(input.session);
			if (entry === undefined || entry.role !== "background" || entry.supervisor !== owner) throw new Error(`"${input.session}" is not a background sub-Worker of yours.`);
			if (standingIn(record, input.session) !== null) throw new Error(`"${input.session}" already stands in a node; it moves on with next.`);
			await stays.enterIn(tend, record, node, input.session, (held) => held);
			return { entered: node.id };
		},
	};

	const next: ActionSection<Region, Card> = {
		description: "From inside a workflow node: take an arrow out of it, saying in one line what this stage came to and handing over what the arrow carries. On a `move` arrow you go on into the node, keeping your conversation; its brief arrives as mail — act on it. On a `spawn` arrow a new Worker starts there instead, you stay where you are, done, and you end your turn. A node no arrow leads to is refused.",
		access: "all",
		input: nextInput,
		run: async (tend, input: { node: string; outcome?: string; handoff?: GivenHandoff }, ctx) => {
			const session = agentOf(ctx);
			const standing = await stays.standingAnywhere(session);
			if (standing === null) throw new Error("You stand in no workflow node.");
			const { record, node: from } = standing;
			const to = nodeOf(record, input.node);
			if (to === null) throw new Error(`This workflow has no node "${input.node}".`);
			if (to.id === from.id) throw new Error(`You already stand in "${to.id}".`);
			const edge = edgeOf(record, from.id, to.id);
			if (edge === undefined) throw new Error(`No arrow leads from "${from.id}" to "${to.id}": your orchestrator draws an arrow and defines it.`);
			const carriage = carriageOf(record, from, to, input.handoff);
			if (edge.kind === "spawn") return launching.spawnAlong(tend, ctx, record, from, to, session, input.outcome, carriage);
			const at = now();
			await stays.enterIn(tend, record, to, session, (held) => withTaken(withNode(held, from.id, (node) => left(node, session, at, input.outcome)), from.id, to.id, session, at));
			await launching.handOver(tend, record.owner, carriage, session);
			return { node: to.id, title: to.title, prompt: to.prompt };
		},
	};

	const leave: ActionSection<Region, Card> = {
		description: "From inside a workflow node: come home to Workers with one line on what this stage came to. Your orchestrator is told.",
		access: "all",
		input: leaveInput,
		run: async (tend, input: { outcome: string }, ctx) => {
			const session = agentOf(ctx);
			const standing = await stays.standingAnywhere(session);
			if (standing === null) throw new Error("You stand in no workflow node.");
			const outcome = boundedProse(input.outcome, "outcome", 400);
			await tend.sessions.move(session, io.home);
			const owner = standing.record.owner;
			await stays.depart(tend, owner, standing.node.id, session, outcome, endedBy(session, outcome));
			await tend.sessions.send({ id: owner, body: `${session} left "${standing.node.title}": ${outcome}`, delivery: "queue", tags: ["left"] });
			return { home: io.home };
		},
	};

	const planTasks: ActionSection<Region, Card> = {
		description:
			"Plan tasks on your workflow: any piece of work with a goal and the node it starts in. First draw one card (a box) per task on your workflow board and an arrow from each task to every task that waits on it; then list them here. A task with no arrow into it starts at once with a new background Worker in its node; one with arrows waits, muted, until every task before it is done. A `move` arrow carries the same Worker on, a `spawn` arrow starts a new Worker on the pushed branch of the task before. A Worker's `leave` outcome ends its task: done, or failed when it starts with “failed”. When a task before fails, the waiting task holds and you are mailed. Call again to replace every task that has not started.",
		access: "station",
		input: planTasksInput,
		run: async (tend, input: PlanTasksInput, ctx) => {
			const owner = agentOf(ctx);
			if ((await stays.standingAnywhere(owner)) !== null) throw new Error("You stand in a node; plan tasks from Workers, where you orchestrate.");
			const after = await tasks.plan(tend, ctx, owner, input);
			return { tasks: after.tasks.map((task) => ({ id: task.id, state: task.status.state })), next: "Tasks with no arrow into them have started; the others wait on their arrows. A held task waits for startTask or cancelTask." };
		},
	};

	const startTask: ActionSection<Region, Card> = {
		description: "Start a queued or held task of yours now, whatever the tasks before it came to: a new background Worker starts in its node on Workers' default workspace, handed what the tasks before it came to.",
		access: "station",
		input: taskIdInput,
		run: async (tend, input: { id: string }, ctx) => ({ id: input.id, state: await tasks.start(tend, ctx, agentOf(ctx), input.id) }),
	};

	const cancelTask: ActionSection<Region, Card> = {
		description: "Cancel a queued or held task of yours. It never starts, and the tasks waiting on it hold. A started task ends when its Worker leaves or is archived.",
		access: "station",
		input: taskIdInput,
		run: async (tend, input: { id: string }, ctx) => {
			await tasks.cancel(tend, agentOf(ctx), input.id);
			return { id: input.id, state: "cancelled" };
		},
	};

	const settle = async (tend: Handle, ctx: StationProps): Promise<void> => {
		const snapshot = await records.all();
		const isSettled = await launching.settleSlots(tend, snapshot);
		const current = isSettled ? await records.all() : snapshot;
		await Promise.allSettled(current.filter((record) => record.tasks.some((task) => phaseOf(task.status).isPending)).map((record) => tasks.release(tend, ctx, record)));
	};

	return { defineWorkflow, enter, next, leave, planTasks, startTask, cancelTask, delegate: launching.delegate, landed: launching.landed, settle, comeHome: stays.comeHome, removed: stays.removed, slotRetired: launching.slotRetired };
};
