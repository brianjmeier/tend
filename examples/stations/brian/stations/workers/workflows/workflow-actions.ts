import { createHash } from "node:crypto";

import type { ActionProps, ActionSection, MachineDeclaration, Tend } from "tend";

import { agentSessionOf } from "../lib/caller";
import { boundedProse } from "../lib/durable-file";
import { opt } from "../lib/decode";
import { quietly } from "../lib/errors";
import type { RosterEntry, WorkerLaunchWorkflow } from "../lib/roster-entry";
import { drawWorkflow, ownShapesAfter, readWorkflowBoard, type Board, type BoardShape } from "./workflow-board";
import { checkGiven, handoffMail, handoffStore, type GivenHandoff, type StoredHandoff } from "./workflow-handoff";
import { writeNodeTree } from "./workflow-node-tree";
import {
	EDGE_KINDS,
	edgeOf,
	entered,
	left,
	NODE_ID,
	nodeStationId,
	nodeOf,
	occupantsOf,
	spawnedFrom,
	standingIn,
	withNode,
	withTaken,
	workflowName,
	type Artefact,
	type EdgeKind,
	type WorkflowEdge,
	type WorkflowNode,
	type WorkflowRecord,
	type WorkflowRecords,
} from "./workflow-record";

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

const leaveInput = {
	outcome: { type: "string" as const, description: "One line on what this stage came to; starting with “failed” marks it failed. Your orchestrator reads it." },
} as const;

export type SpawnLaunch = {
	readonly requestId: string;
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
	readonly launch: (tend: Tend<Region, Card>, ctx: ActionProps, spawn: SpawnLaunch) => Promise<{ readonly slot: string }>;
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

const refuseDroppingOccupied = (held: WorkflowRecord | null, kept: ReadonlySet<string>): void => {
	const standing = (held?.nodes ?? []).find((node) => !kept.has(node.id) && occupantsOf(node).length > 0);
	if (standing !== undefined) throw new Error(`Node "${standing.id}" has ${occupantsOf(standing).join(", ")} standing in it; bring them home before dropping it.`);
};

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
				return {
					owner,
					board: input.board,
					...opt("name", input.name ?? current?.name),
					nodes: nodes.map((node) => ({ ...node, stays: current?.nodes.find((candidate) => candidate.id === node.id)?.stays ?? [] })),
					edges: edgesOver(current),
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
			const record = await io.records.update(standing.record.owner, (held) => withNode(held, standing.node.id, (node) => left(node, session, now(), outcome)));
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
			const launched = await io.launch(tend, ctx, { requestId, owner: record.owner, goal: `Work the "${node.title}" stage of ${workflowName(record)}.`, selection: { ...opt("program", node.program), ...opt("model", node.model), ...opt("thinkingLevel", node.thinkingLevel) }, workflow });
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
			const workflow = (entry?.recipe ?? entry?.launch)?.workflow;
			if (workflow === undefined) return;
			const record = await io.records.read(workflow.owner);
			const node = record === null ? null : nodeOf(record, workflow.node);
			if (record === null || node === null || node.stays.some((stay) => stay.session === launched.sessionId)) return;
			const from = workflow.from;
			await moveIn(tend, record.owner, node, launched.sessionId, (held) => (from === undefined ? held : withTaken(held, from, node.id, launched.sessionId, now())));
			const stored = workflow.handoff === undefined ? null : storeOf(record.owner).read(workflow.handoff);
			if (stored !== null) await deliver(tend, record.owner, stored, launched.sessionId);
		} finally {
			landing.delete(launched.slot);
		}
	};

	const settle = async (tend: Handle): Promise<void> => {
		for (const entry of await io.roster.entries()) {
			const isForANode = (entry.recipe ?? entry.launch)?.workflow !== undefined;
			if (isForANode && entry.sessionId !== undefined && entry.archived !== true) await quietly(landed(tend, { slot: entry.slot, sessionId: entry.sessionId }));
		}
	};

	const comeHome = async (tend: Handle, session: string): Promise<boolean> => {
		const standing = await standingAnywhere(session);
		if (standing === null) return false;
		await tend.sessions.move(session, io.home);
		const record = await io.records.update(standing.record.owner, (held) => withNode(held, standing.node.id, (node) => left(node, session, now(), "came home to be archived")));
		await draw(tend, record);
		return true;
	};

	const removed = async (tend: Handle, session: string): Promise<void> => {
		const own = await io.records.read(session);
		for (const occupant of own?.nodes.flatMap(occupantsOf) ?? []) await quietly(comeHome(tend, occupant));
		for (const node of own?.nodes ?? []) await quietly(tend.stations.release({ stationId: nodeStationId(session, node.id) }));
		await io.records.remove(session);
		const standing = await standingAnywhere(session);
		if (standing === null) return;
		const record = await io.records.update(standing.record.owner, (held) => withNode(held, standing.node.id, (node) => left(node, session, now(), "archived")));
		await draw(tend, record);
	};

	return { defineWorkflow, enter, next, leave, delegating, carry, discard, landed, settle, comeHome, removed };
};
