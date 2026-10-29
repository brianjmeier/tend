import type { ActionSection, StationProps, Tend } from "tend";
import type { WorkflowMachineAuthoring } from "../lib/workflow-machine-authoring";

import { boundedProse } from "../lib/durable-file";
import { opt } from "../lib/decode";
import { countWord } from "../lib/text";
import { messageOf, quietly } from "../lib/errors";
import { chosen, DEFAULT, handoffOf, refuseDroppingOccupied, refuseDroppingPlanned, requireDistinct, requireEdges, requireRootEdge, titleOf, lineOf, carriageOf, type DefineEdgeInput, type DefineNodeInput, type PlanTasksInput } from "./workflow-arrows";
import { workflowDrawing, type DrawOutcome } from "./workflow-board";
import { ROOT } from "./workflow-graph";
import type { GivenHandoff } from "./workflow-handoff";
import { agentOf, workflowLaunch, type Checkouts, type Launcher } from "./workflow-launch";
import { writeNodeTree } from "./workflow-node-tree";
import { edgeOf, endedBy, left, nodeOf, nodeStationId, phaseOf, standingIn, UNDRAWN, withNode, withTaken, workflowName, type WorkflowEdge, type WorkflowNode, type WorkflowRecord, type WorkflowRecords } from "./workflow-record";
import { workflowStays, type Roster } from "./workflow-stays";
import { workflowTasks } from "./workflow-tasks";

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
	board: { type: "string" as const, description: "Your board Workers draws the workflow on, for you; it creates the board when you have none by that id. The rest of the board stays yours." },
	name: { type: "string" as const, description: "The workflow's name, one line of at most 60 characters; it heads your card at the root of the drawing." },
	nodes: {
		type: "array" as const,
		description: "One entry per stage, at most twelve. `prompt` is the stage's standing brief, never one task's specifics.",
		items: {
			type: "object" as const,
			properties: {
				id: { type: "string" as const, description: "1–24 lowercase letters, digits and hyphens, unique in this workflow; not \"orchestrator\", which names you." },
				title: { type: "string" as const, description: "What the stage box says: one line, at most 60 characters, no status." },
				prompt: { type: "string" as const, description: "What any sub-Worker does in this node." },
				program: { type: "string" as const, description: "The offered program a sub-Worker delegated here starts on, by catalog id, or \"default\" for Workers' default program." },
				model: { type: "string" as const, description: "An exact model id from `models` for that program, or \"default\" for the program's default. If the model you were asked for is not offered, ask the person which to use instead with sessions_ask; never pick a different one yourself." },
				thinkingLevel: { type: "string" as const, description: "The node's effort, or \"default\" for the program's default." },
				produces: { type: "array" as const, description: "The artefacts a sub-Worker here hands on; [] when it hands on none.", items: artefactInput },
			},
		},
	},
	edges: {
		type: "array" as const,
		description: "Every way into and between stages, each with its kind. Every node must be reached by a path of edges from \"orchestrator\" (you): an edge from \"orchestrator\" into a node is where you start work, by delegate or a task that waits on nothing. `move`: the same Worker goes on, keeping its conversation and checkout. `spawn`: a new background Worker of yours starts in `to`, handed what the edge carries, while the one that took it stays where it is, done. An edge from \"orchestrator\" always spawns and carries nothing.",
		items: {
			type: "object" as const,
			properties: {
				from: { type: "string" as const, description: "The node the edge leaves, or \"orchestrator\"." },
				to: { type: "string" as const, description: "The node it reaches." },
				kind: { type: "string" as const, enum: ["move", "spawn"], description: "move: the same Worker goes on. spawn: a new Worker starts in `to`." },
				carries: { type: "string" as const, description: "An artefact `from` produces, handed to the Worker that takes the edge; \"nothing\" when it carries none, always so from \"orchestrator\"." },
				path: { type: "string" as const, description: "For files: where they land in the receiver's own checkout, relative to its root; \"handoffs\" leaves them in the workflow's handoff store, and is the path of an edge that carries text or nothing." },
			},
		},
	},
} as const;

type DefineInput = { board: string; name: string; nodes: DefineNodeInput[]; edges: DefineEdgeInput[] };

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
		description: "Every task you want planned. A task is any piece of work: it starts in `node` and may go on through other nodes before its Worker leaves. Workers draws each one as a label on its Worker's chip under the node it stands in. Calling again replaces every task that has not started.",
		items: {
			type: "object" as const,
			properties: {
				id: { type: "string" as const, description: "1–24 lowercase letters, digits and hyphens, unique among your tasks." },
				node: { type: "string" as const, description: "The node the task starts in." },
				goal: { type: "string" as const, description: "What the task is for, as the Worker that takes it should read it." },
				after: {
					type: "array" as const,
					description: "The tasks this one waits on, each with its kind; [] starts it at once in `node`, which needs an edge from \"orchestrator\" into that node. A task waits until every task it is after is done. `move`: the Worker of the task before goes on into this task's node, keeping its conversation and checkout (at most one move into a task). `spawn`: a new Worker starts in this task's node on the pushed branch of the task before, handed its outcome.",
					items: {
						type: "object" as const,
						properties: {
							task: { type: "string" as const, description: "The task this one waits on." },
							kind: { type: "string" as const, enum: ["move", "spawn"], description: "move: the same Worker goes on. spawn: a new Worker starts." },
						},
					},
				},
			},
		},
	},
} as const;


const taskIdInput = {
	id: { type: "string" as const, description: "The task's id." },
} as const;

const endWorkflowInput = {
	workflow: { type: "string" as const, description: "The workflow to end: its orchestrator's session id, or the id of one of its stations (wf-…)." },
	confirmed: { type: "boolean" as const, description: "True once the person said to end it: its Workers come home and its stations go." },
} as const;

const leaveInput = {
	outcome: { type: "string" as const, description: "One line on what this stage came to; starting with “failed” marks it failed. Your orchestrator reads it." },
} as const;

export type WorkflowIo<Region, Card> = {
	readonly home: string;
	readonly prs: string;
	readonly authoring: WorkflowMachineAuthoring;
	readonly offeredPrograms: readonly string[];
	readonly records: WorkflowRecords;
	readonly roster: Roster;
	readonly now: () => string;
	readonly newId: () => string;
	readonly launch: Launcher<Region, Card>;
	readonly checkouts: Checkouts<Region, Card>;
};

const drawingSaid = (drawing: DrawOutcome): { redrew?: string; notDrawn?: string } => {
	if (drawing.kind === "refused") return { notDrawn: `Workers kept your workflow's structure but could not draw it on board "${drawing.record.board}": ${drawing.reason} It draws again as Workers move through the workflow, or when you call defineWorkflow.` };
	const count = drawing.redrew;
	return count === 0 ? {} : { redrew: `Workers drew back ${countWord(count, "shape")} of your workflow that had been changed by hand. The board is yours; the workflow's drawing follows its structure, so change it with defineWorkflow and planTasks.` };
};

export const workflowActions = <Region, Card>(io: WorkflowIo<Region, Card>) => {
	type Handle = Tend<Region, Card>;
	const { now, records } = io;
	const offered = new Set(io.offeredPrograms);
	const drawing = workflowDrawing({ records, drawnBy: io.home });
	const { drawn, drawnAsDefined, adoptErasedEdges } = drawing;

	const leftBoard = async (tend: Handle, old: { readonly owner: string; readonly board: string }): Promise<{ readonly movedFrom: string }> => {
		try {
			const count = await drawing.cleared(tend, old);
			return { movedFrom: `Workers drew the workflow on this board and removed its old drawing (${countWord(count, "shape")}) from board "${old.board}"; what you drew there yourself stays.` };
		} catch (error) {
			return { movedFrom: `Workers drew the workflow on this board but could not remove its old drawing from board "${old.board}": ${messageOf(error)}` };
		}
	};
	const stays = workflowStays<Region, Card>({ home: io.home, records, roster: io.roster, now, drawing });
	const launching = workflowLaunch<Region, Card>({ records, roster: io.roster, now, newId: io.newId, launch: io.launch, checkouts: io.checkouts, stays, drawing });
	const tasks = workflowTasks<Region, Card>({ records, roster: io.roster, now, checkouts: io.checkouts, launching, stays, drawing });

	const defineWorkflow: ActionSection<Region, Card> = {
		description:
			"Your workflow tool: give it the structure — stages and the edges between them — and Workers draws the workflow on your board for you and keeps that drawing true as Workers move through it. Each node is a station your sub-Workers work in; give it a title, its standing prompt and, when it should differ from yours, the program, model and effort a sub-Worker delegated into it starts on — mix Claude Code, Codex, OpenCode and Pi freely. You are the root: list an edge from \"orchestrator\" into each node where you start work, and every node must be reached from you; a structure that leaves a node hanging off nothing is refused. Each edge is `move` (the same Worker goes on) or `spawn` (a new background Worker of yours starts there, handed what the edge carries). Call again to change the structure: a node nobody stands in may be dropped. Then delegate { role: \"background\", node } to start work where an edge from \"orchestrator\" leads. Change the workflow's drawing through this tool, not by hand: it draws back what it keeps, except an arrow you erase, which removes that edge unless a node would then hang off nothing.",
		access: "station",
		input: defineInput,
		run: async (tend, input: DefineInput, ctx) => {
			const owner = agentOf(ctx);
			if ((await stays.standingAnywhere(owner)) !== null) throw new Error("You stand in a node; define from Workers, where you orchestrate.");
			requireDistinct(input.nodes);
			const name = lineOf(input.name);
			if (name === null) throw new Error("A workflow's name is one line of 1–60 characters: it heads your card at the root of the drawing.");
			for (const node of input.nodes) {
				if (node.program !== DEFAULT && !offered.has(node.program)) throw new Error(`Node "${node.id}" names the program "${node.program}"; Workers offers ${[...offered].join(", ")}, or "${DEFAULT}".`);
				boundedProse(node.prompt, `node "${node.id}"'s prompt`, 4000);
			}
			const held = await records.read(owner);
			const kept = new Set(input.nodes.map((node) => node.id));
			const dropped = (held?.nodes ?? []).filter((node) => !kept.has(node.id));
			refuseDroppingOccupied(held, kept);
			refuseDroppingPlanned(held, kept);
			requireEdges(input.nodes, input.edges);
			const nodes = input.nodes.map((node): Omit<WorkflowNode, "stays"> => ({
				id: node.id,
				title: titleOf(node),
				prompt: node.prompt.trim(),
				...opt("program", chosen(node.program)),
				...opt("model", chosen(node.model)),
				...opt("thinkingLevel", chosen(node.thinkingLevel)),
				...opt("produces", node.produces.length === 0 ? undefined : node.produces),
			}));
			const edgesOver = (current: WorkflowRecord | null): WorkflowEdge[] =>
				input.edges.map((edge) => ({
					from: edge.from,
					to: edge.to,
					kind: edge.kind,
					...opt("handoff", handoffOf(edge)),
					taken: (current === null ? undefined : edgeOf(current, edge.from, edge.to))?.taken ?? [],
				}));
			const home = ctx.id;
			for (const node of dropped) await quietly(tend.stations.release({ stationId: nodeStationId(owner, node.id) }));
			for (const node of nodes) {
				const directory = records.nodeDirectory(owner, node.id);
				const stationId = nodeStationId(owner, node.id);
				writeNodeTree(directory, { stationId, title: node.title, home, prs: io.prs }, io.authoring);
				await tend.stations.host({ directory, owner: { session: owner, stationId: home }, expectedStationId: stationId });
			}
			const record = await records.mutate(owner, (current) => {
				refuseDroppingOccupied(current, kept);
				refuseDroppingPlanned(current, kept);
				return {
					owner,
					board: input.board,
					name,
					nodes: nodes.map((node) => ({ ...node, stays: current?.nodes.find((candidate) => candidate.id === node.id)?.stays ?? [] })),
					edges: edgesOver(current),
					tasks: current?.tasks ?? [],
					taskArrows: current?.taskArrows ?? [],
					drawing: current !== null && current.board === input.board ? current.drawing : UNDRAWN,
					notes: current?.notes ?? [],
				};
			});
			const drawnNow = await drawnAsDefined(tend, record);
			const left = held !== null && held.board !== record.board && drawnNow.kind === "drawn" ? await leftBoard(tend, { owner, board: held.board }) : {};
			const starts = input.edges.filter((edge) => edge.from === ROOT).map((edge) => `"${edge.to}"`);
			return {
				workflow: workflowName(record),
				board: record.board,
				nodes: nodes.map((node) => ({ id: node.id, title: node.title, ...opt("program", node.program) })),
				...drawingSaid(drawnNow),
				...left,
				next: `delegate { role: "background", goal, node } starts a sub-Worker in ${starts.join(", ")}.`,
			};
		},
	};

	const enter: ActionSection<Region, Card> = {
		description: "Move a background sub-Worker you delegated, standing in Workers, into one of your workflow's nodes. It keeps its conversation and its program, and is told the node's brief.",
		access: "station",
		input: enterInput,
		run: async (tend, input: { node: string; session: string }, ctx) => {
			const owner = agentOf(ctx);
			const record = await adoptErasedEdges(tend, await records.held(owner));
			const node = nodeOf(record, input.node);
			if (node === null) throw new Error(`Your workflow has no node "${input.node}".`);
			const entry = await stays.liveEntry(input.session);
			if (entry === undefined || entry.role !== "background" || entry.supervisor !== owner) throw new Error(`"${input.session}" is not a background sub-Worker of yours.`);
			if (standingIn(record, input.session) !== null) throw new Error(`"${input.session}" already stands in a node; it moves on with next.`);
			requireRootEdge(record, node);
			await stays.enterIn(tend, record, node, input.session, (held) => withTaken(held, ROOT, node.id, input.session, now()));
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
			const record = await adoptErasedEdges(tend, standing.record);
			const from = standing.node;
			const to = nodeOf(record, input.node);
			if (to === null) throw new Error(`This workflow has no node "${input.node}".`);
			if (to.id === from.id) throw new Error(`You already stand in "${to.id}".`);
			const edge = edgeOf(record, from.id, to.id);
			if (edge === undefined) throw new Error(`No edge leads from "${from.id}" to "${to.id}": your orchestrator adds one with defineWorkflow.`);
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
			await tend.sessions.send({ id: owner, body: `${session} left "${standing.node.title}": ${outcome}`, delivery: "steer", when: "now", tags: ["left"], requestId: `left-${session}-${io.newId()}` });
			return { home: io.home };
		},
	};

	const planTasks: ActionSection<Region, Card> = {
		description:
			"Plan tasks on your workflow: any piece of work with a goal, the node it starts in, and the tasks it waits on. Give structure only; Workers draws each task on your workflow board for you, as a label on its Worker's chip, with an arrow from every task it waits on. A task that waits on nothing starts at once with a new background Worker in its node, which needs an edge from \"orchestrator\" into that node; one that waits shows as a muted chip until every task before it is done. A `move` carries the same Worker on, a `spawn` starts a new Worker on the pushed branch of the task before. A Worker's `leave` outcome ends its task: done, or failed when it starts with “failed”. When a task before fails, the waiting task holds and you are mailed. Call again to replace every task that has not started.",
		access: "station",
		input: planTasksInput,
		run: async (tend, input: PlanTasksInput, ctx) => {
			const owner = agentOf(ctx);
			if ((await stays.standingAnywhere(owner)) !== null) throw new Error("You stand in a node; plan tasks from Workers, where you orchestrate.");
			const after = await tasks.plan(tend, ctx, owner, input);
			return {
				tasks: after.record.tasks.map((task) => ({ id: task.id, state: task.status.state })),
				...drawingSaid(after),
				next: "Tasks that wait on nothing have started; the others wait on the tasks they are after. A held task waits for startTask or cancelTask.",
			};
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

	const namedWorkflow = async (named: string): Promise<WorkflowRecord | undefined> => {
		const names = (record: WorkflowRecord): string[] => [record.owner, ...record.nodes.map((node) => nodeStationId(record.owner, node.id))];
		return (await records.all()).find((candidate) => names(candidate).includes(named));
	};

	const workflowOf = async (named: string): Promise<WorkflowRecord> => {
		const record = await namedWorkflow(named);
		if (record === undefined) throw new Error(`No workflow here answers to "${named}": name its orchestrator's session or one of its wf-… stations.`);
		return record;
	};

	const endWorkflow: ActionSection<Region, Card> = {
		description: "End a workflow on the person's word: every Worker standing in it comes home, its stations go and its record is forgotten. Name it by its orchestrator's session or one of its wf-… stations. Requires confirmed: true.",
		access: "user",
		delegable: true,
		confirm: "confirmed",
		input: endWorkflowInput,
		run: async (tend, input: { workflow: string; confirmed: boolean }) => {
			if (input.confirmed !== true) throw new Error("Confirm ending the workflow: its Workers come home and its stations go.");
			const record = await workflowOf(input.workflow);
			return { workflow: workflowName(record), owner: record.owner, released: await stays.ended(tend, record.owner) };
		},
	};

	const endedWithoutOwner = async (tend: Handle, ctx: StationProps): Promise<void> => {
		const entries = await io.roster.entries();
		const isLive = (owner: string): boolean => ctx.sessions.some((session) => session.id === owner) || entries.some((entry) => entry.sessionId === owner && entry.archived !== true);
		for (const record of await records.all()) if (!isLive(record.owner)) await quietly(stays.removed(tend, record.owner));
	};

	const settle = async (tend: Handle, ctx: StationProps): Promise<void> => {
		await endedWithoutOwner(tend, ctx);
		const snapshot = await records.all();
		const isSettled = await launching.settleSlots(tend, snapshot);
		const current = isSettled ? await records.all() : snapshot;
		await Promise.allSettled(current.filter((record) => record.tasks.some((task) => phaseOf(task.status).isPending)).map((record) => tasks.release(tend, ctx, record)));
		await Promise.allSettled(current.filter((record) => record.drawing.place.kind === "unplaced").map((record) => drawn(tend, record)));
	};

	return { defineWorkflow, endWorkflow, ownerOf: async (named: string): Promise<string> => (await namedWorkflow(named))?.owner ?? named, enter, next, leave, planTasks, startTask, cancelTask, delegate: launching.delegate, landed: launching.landed, settle, comeHome: stays.comeHome, removed: stays.removed, slotRetired: launching.slotRetired };
};
