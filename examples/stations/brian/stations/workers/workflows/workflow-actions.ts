// workflow-actions.ts — Workers' workflow verbs. An orchestrator draws the
// stages as boxes on its board and `defineWorkflow` hosts one owned station
// per box. Its sub-Workers do the work in them: `delegate { node }` starts one
// straight in a node on the node's program, `enter` moves one it already has,
// and from inside a node a sub-Worker moves on with `next` or comes home with
// `leave`. The orchestrator itself stays in Workers, which is what lets
// Workers move the sessions standing in the stations it owns.
import type { ActionProps, ActionSection, MachineDeclaration, Tend } from "tend";

import { agentSessionOf } from "../lib/caller";
import { boundedProse } from "../lib/durable-file";
import { opt } from "../lib/decode";
import { quietly } from "../lib/errors";
import type { RosterEntry, WorkerLaunchWorkflow } from "../lib/roster-entry";
import { arrowShapeId, drawWorkflow, ownShapesAfter, readWorkflowBoard, type Board, type BoardShape } from "./workflow-board";
import { checkGiven, handoffId, handoffMail, handoffStore, type GivenHandoff, type StoredHandoff } from "./workflow-handoff";
import { writeNodeTree } from "./workflow-node-tree";
import {
	edgeOf,
	entered,
	left,
	NODE_ID,
	nodeStationId,
	nodeOf,
	occupantsOf,
	standingIn,
	withNode,
	withTaken,
	workflowName,
	type Artefact,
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
				program: { type: "string" as const, optional: true, description: "The program a sub-Worker delegated here starts on — pi, claude-code, codex, opencode. Absent: Workers' default." },
				model: { type: "string" as const, optional: true, description: "An exact model id from `models` for that program." },
				thinkingLevel: { type: "string" as const, optional: true, description: "The node's effort." },
				produces: { type: "array" as const, optional: true, description: "The artefacts a sub-Worker here hands on.", items: artefactInput },
			},
		},
	},
	edges: {
		type: "array" as const,
		optional: true,
		description: "What an arrow you drew between two node boxes carries. An arrow not listed carries nothing.",
		items: {
			type: "object" as const,
			properties: {
				from: { type: "string" as const, description: "The node the arrow leaves." },
				to: { type: "string" as const, description: "The node it reaches." },
				handoff: {
					type: "object" as const,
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
type DefineEdgeInput = { from: string; to: string; handoff: { name: string; path?: string } };
type DefineInput = { board: string; name?: string; nodes: DefineNodeInput[]; edges?: DefineEdgeInput[] };

const enterInput = {
	node: { type: "string" as const, description: "The node to move it into." },
	session: { type: "string" as const, description: "A background sub-Worker of yours standing in Workers." },
} as const;

const nextInput = {
	node: { type: "string" as const, description: "The node you move on to." },
	outcome: { type: "string" as const, optional: true, description: "One line on what this stage came to; starting with “failed” marks it failed." },
	handoff: handoffInput,
} as const;

const leaveInput = {
	outcome: { type: "string" as const, description: "One line on what this stage came to; starting with “failed” marks it failed. Your orchestrator reads it." },
} as const;

type WorkflowIo = {
	readonly home: string;
	readonly machine: MachineDeclaration;
	/** The programs Workers launches on: the node's program must be one. */
	readonly offeredPrograms: readonly string[];
	readonly records: WorkflowRecords;
	readonly roster: { entries(): Promise<readonly RosterEntry[]> };
	readonly now?: () => string;
};

/** What a hop carries along an arrow, checked and not yet stored. */
type Carriage = { readonly from: WorkflowNode; readonly to: WorkflowNode; readonly artefact: Artefact; readonly path?: string; readonly given: GivenHandoff };

/** The node and program a `delegate { node }` rides, settled before its launch is accepted. */
type NodeDelegation = {
	readonly owner: string;
	/** The session that delegated it: what it carries is that session's. */
	readonly caller: string;
	readonly node: WorkflowNode;
	/** The node it was delegated from, when a sub-Worker standing in one delegated it. */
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

/** What a hop from `from` into `to` carries, checked against the arrow: the declared artefact, or nothing when the arrow declares none. */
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

export const workflowActions = <Region, Card>(io: WorkflowIo) => {
	type Handle = Tend<Region, Card>;
	const now = io.now ?? (() => new Date().toISOString());
	const offered = new Set(io.offeredPrograms);
	const storeOf = (owner: string) => handoffStore(io.records.handoffs(owner));

	const liveEntry = async (session: string): Promise<RosterEntry | undefined> =>
		(await io.roster.entries()).find((candidate) => candidate.sessionId === session && candidate.archived !== true);

	/** Draw the record, and keep what the draw says of Workers' own shapes. */
	const draw = async (tend: Handle, record: WorkflowRecord, released: readonly WorkflowNode[] = []): Promise<WorkflowRecord> => {
		const drawn = await quietly(drawWorkflow(tend, record, released));
		if (drawn === undefined) return record;
		const own = ownShapesAfter(record, drawn.board, drawn.ops);
		return own.frame === record.frame && own.ownerCard === record.ownerCard ? record : io.records.write({ ...record, ...own });
	};

	/** The first record, in owner order, where `pick` finds something. */
	const findAcross = async <T>(pick: (record: WorkflowRecord) => T | null | undefined): Promise<{ readonly record: WorkflowRecord; readonly found: T } | null> => {
		for (const record of await io.records.all()) {
			const found = pick(record);
			if (found !== null && found !== undefined) return { record, found };
		}
		return null;
	};

	/** The record a session stands in, across every orchestrator's. */
	const standingAnywhere = async (session: string): Promise<{ readonly record: WorkflowRecord; readonly node: WorkflowNode } | null> => {
		const hit = await findAcross((record) => standingIn(record, session));
		return hit === null ? null : { record: hit.record, node: hit.found };
	};

	const store = (owner: string, carriage: Carriage, producedBy: string): StoredHandoff =>
		storeOf(owner).write({ id: handoffId(now), edge: { from: carriage.from.id, to: carriage.to.id }, artefact: carriage.artefact, ...opt("path", carriage.path), producedBy, at: now(), given: carriage.given });

	/** The artefact reaches the session: mail always, and files into its own isolated checkout when the arrow names a path. */
	const deliver = async (tend: Handle, owner: string, stored: StoredHandoff, session: string): Promise<void> => {
		const store = storeOf(owner);
		const workspace = (await liveEntry(session))?.workspace;
		const copied = stored.path !== undefined && workspace?.mode === "isolated" ? store.copyInto(stored.id, workspace.cwd, stored.path) : [];
		await tend.sessions.send({ id: session, body: handoffMail(stored, copied.length > 0 ? copied.join(", ") : `${store.directory(stored.id)}/files`), delivery: "queue", tags: ["handoff"] });
		store.deliver(stored.id, { session, at: now() });
	};

	/** What a sub-Worker is told on arriving: the node's standing brief. */
	const briefOf = (record: WorkflowRecord, node: WorkflowNode): string =>
		[`You are in "${node.title}", a stage of ${workflowName(record)}.`, node.prompt, "When this stage is done, call next { node } to move on along an arrow, or leave { outcome } to come home."].join("\n\n");

	/** Move a session into a node, then record the stay — with whatever else the hop changes — in one write, tell it the brief, and draw. */
	const moveIn = async (tend: Handle, owner: string, node: WorkflowNode, session: string, change: (record: WorkflowRecord) => WorkflowRecord = (record) => record): Promise<WorkflowRecord> => {
		await tend.sessions.move(session, nodeStationId(owner, node.id));
		const moved = await io.records.update(owner, (held) => withNode(change(held), node.id, (current) => entered(current, session, now())));
		await tend.sessions.send({ id: session, body: briefOf(moved, node), delivery: "queue", tags: ["brief"] });
		return draw(tend, moved);
	};

	const defineWorkflow: ActionSection<Region, Card> = {
		description:
			"Turn the stage boxes you drew on your board into a workflow: one node per box, each a station your sub-Workers work in. Give each node its standing prompt and, when it should differ from yours, the program, model and effort a sub-Worker delegated into it starts on — mix Claude Code, Codex, OpenCode and Pi freely. Draw the arrows between boxes first; `edges` says what an arrow carries. Call again to change it: a node nobody stands in may be dropped. Then delegate { role: \"background\", node } to start work in a node. See the worker-workflows skill.",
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
			const byId = new Map(input.nodes.map((node) => [node.id, node]));
			const dropped = (held?.nodes ?? []).filter((node) => !byId.has(node.id));
			const standing = dropped.find((node) => occupantsOf(node).length > 0);
			if (standing !== undefined) throw new Error(`Node "${standing.id}" has ${occupantsOf(standing).join(", ")} standing in it; bring them home before dropping it.`);
			for (const edge of input.edges ?? []) {
				const from = byId.get(edge.from);
				const to = byId.get(edge.to);
				if (from === undefined || to === undefined) throw new Error(`The edge ${edge.from} → ${edge.to} names a node this workflow does not define.`);
				if (!board.shapes.some(isArrowBetween(from.shape, to.shape))) throw new Error(`Draw an arrow from box "${from.shape}" to box "${to.shape}" first; the edge annotates it.`);
				if (!(from.produces ?? []).some((artefact) => artefact.name === edge.handoff.name)) throw new Error(`Node "${from.id}" produces no "${edge.handoff.name}"; add it to its produces.`);
			}
			const nodes = input.nodes.map((node): WorkflowNode => ({
				id: node.id,
				title: titleOf(board, node),
				shape: node.shape,
				prompt: node.prompt.trim(),
				...opt("program", node.program),
				...opt("model", node.model),
				...opt("thinkingLevel", node.thinkingLevel),
				...opt("produces", node.produces),
				stays: held?.nodes.find((candidate) => candidate.id === node.id)?.stays ?? [],
			}));
			const annotated = (from: string, to: string) => input.edges?.find((edge) => edge.from === from && edge.to === to)?.handoff;
			const edges = nodes.flatMap((from) =>
				nodes.flatMap((to): WorkflowEdge[] => {
					const arrow = board.shapes.find(isArrowBetween(from.shape, to.shape));
					const before = held === null ? undefined : edgeOf(held, from.id, to.id);
					if (arrow === undefined && before?.drawn !== "workers") return [];
					return [{ from: from.id, to: to.id, shape: arrow?.id ?? before!.shape, drawn: arrow === undefined ? "workers" : "board", ...opt("handoff", annotated(from.id, to.id)), taken: before?.taken ?? [] }];
				}),
			);
			const home = ctx.id;
			for (const node of dropped) await quietly(tend.stations.release({ stationId: nodeStationId(owner, node.id) }));
			for (const node of nodes) {
				const directory = io.records.nodeDirectory(owner, node.id);
				const stationId = nodeStationId(owner, node.id);
				writeNodeTree(directory, { stationId, title: node.title, home }, io.machine);
				await tend.stations.host({ directory, owner: { session: owner, stationId: home }, expectedStationId: stationId });
			}
			const record = await io.records.write({
				owner,
				board: input.board,
				...opt("name", input.name ?? held?.name),
				nodes,
				edges,
				...opt("frame", held?.frame),
				...opt("ownerCard", held?.ownerCard),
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

	const next: ActionSection<Region, Card> = {
		description: "From inside a workflow node: move on to another node along an arrow, keeping your conversation. Say in one line what this stage came to; hand over what the arrow carries. The next node's brief arrives as mail — act on it.",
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
			const carriage = carriageOf(record, from, to, input.handoff);
			const at = now();
			await moveIn(tend, record.owner, to, session, (held) => withTaken(withNode(held, from.id, (node) => left(node, session, at, input.outcome)), from.id, to.id, session, at, arrowShapeId(held, from.id, to.id)));
			/* Stored once the move stood: a refused move leaves no handoff nobody received. */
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

	/** `delegate { node, handoff? }`, before the launch is accepted: the node, the program it starts on, and what it carries in — checked here, stored by `carry`. */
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

	/* Slots a landing is taking into their node right now: the landing hook
	   and the loop's sweep may both see the same launch land. */
	const landing = new Set<string>();

	/** The destination an accepted launch carries: its handoff stored now, so the launch names it; `discard` undoes it when the launch is refused. */
	const carry = (delegation: NodeDelegation): WorkerLaunchWorkflow => {
		const stored = delegation.carriage === undefined ? null : store(delegation.owner, delegation.carriage, delegation.caller);
		return { owner: delegation.owner, node: delegation.node.id, ...opt("from", delegation.from), ...opt("handoff", stored?.id) };
	};

	const discard = (workflow: WorkerLaunchWorkflow): void => {
		if (workflow.handoff !== undefined) storeOf(workflow.owner).remove(workflow.handoff);
	};

	/** A launch landed: when it carries a workflow node and its Worker never stood there, into the node it goes, the arrow into it marked in the same write, its handoff delivered. */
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
			await moveIn(tend, record.owner, node, launched.sessionId, (held) => (from === undefined ? held : withTaken(held, from, node.id, launched.sessionId, now(), arrowShapeId(held, from, node.id))));
			const stored = workflow.handoff === undefined ? null : storeOf(record.owner).read(workflow.handoff);
			if (stored !== null) await deliver(tend, record.owner, stored, launched.sessionId);
		} finally {
			landing.delete(launched.slot);
		}
	};

	/** On the loop: a launch for a node whose session landed while no hook heard it — a reload in between — goes in now. */
	const settle = async (tend: Handle): Promise<void> => {
		for (const entry of await io.roster.entries()) {
			const isForANode = (entry.recipe ?? entry.launch)?.workflow !== undefined;
			if (isForANode && entry.sessionId !== undefined && entry.archived !== true) await quietly(landed(tend, { slot: entry.slot, sessionId: entry.sessionId }));
		}
	};

	/** Bring a session standing in a node home, closing its stay: the daemon archives only a session its own station holds. True when it moved. */
	const comeHome = async (tend: Handle, session: string): Promise<boolean> => {
		const standing = await standingAnywhere(session);
		if (standing === null) return false;
		await tend.sessions.move(session, io.home);
		const record = await io.records.update(standing.record.owner, (held) => withNode(held, standing.node.id, (node) => left(node, session, now(), "came home to be archived")));
		await draw(tend, record);
		return true;
	};

	/** The sessions standing in the nodes of a Worker's own workflow. */
	const standingUnder = async (owner: string): Promise<string[]> => {
		const record = await io.records.read(owner);
		return record === null ? [] : record.nodes.flatMap(occupantsOf);
	};

	/** A Worker leaving the canvas, by whatever path: the sub-Workers standing
	 *  in its own workflow come home, then that workflow goes, stations and
	 *  all; a stay it had open closes. */
	const removed = async (tend: Handle, session: string): Promise<void> => {
		const own = await io.records.read(session);
		for (const occupant of own?.nodes.flatMap(occupantsOf) ?? []) await quietly(comeHome(tend, occupant));
		for (const node of own?.nodes ?? []) await quietly(tend.stations.release({ stationId: nodeStationId(session, node.id) }));
		/* Whatever stands under its name goes — a version-1 record that reads as none included. */
		await io.records.remove(session);
		const standing = await standingAnywhere(session);
		if (standing === null) return;
		const record = await io.records.update(standing.record.owner, (held) => withNode(held, standing.node.id, (node) => left(node, session, now(), "archived")));
		await draw(tend, record);
	};

	return { defineWorkflow, enter, next, leave, delegating, carry, discard, landed, settle, comeHome, standingUnder, removed };
};
