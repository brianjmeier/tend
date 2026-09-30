// workflow-actions.ts — Workers' workflow verbs. An orchestrator draws the
// stages as boxes on its board and `defineWorkflow` hosts one owned station
// per box. Its sub-Workers do the work in them: `delegate { node }` starts one
// straight in a node on the node's program, `enter` moves one it already has,
// and from inside a node a sub-Worker moves on with `next` or comes home with
// `leave`. The orchestrator itself stays in Workers, which is what lets
// Workers move the sessions standing in the stations it owns.
import type { ActionProps, ActionSection, BoardReadBoard, MachineDeclaration, Tend } from "tend";
import { agentProgramsFor } from "tend/agents";

import { boundedProse } from "../lib/durable-file";
import { opt } from "../lib/decode";
import { quietly } from "../lib/errors";
import type { RosterEntry } from "../lib/roster-entry";
import { arrowShapeId, drawWorkflow, ownShapesAfter, readWorkflowBoard, type BoardShape } from "./workflow-board";
import { handoffId, handoffMail, handoffStore, ledgerEntry, type GivenHandoff, type StoredHandoff } from "./workflow-handoff";
import { writeNodeTree } from "./workflow-node-tree";
import {
	entered,
	left,
	NODE_ID,
	nodeStationId,
	nodeOf,
	occupantsOf,
	standingIn,
	withHandoff,
	withNode,
	withPending,
	withoutPending,
	withTaken,
	workflowName,
	type Artefact,
	type PendingLaunch,
	type WorkflowEdge,
	type WorkflowNode,
	type WorkflowRecord,
	type WorkflowRecords,
} from "./workflow-record";

export const MAXIMUM_NODES = 12;
const BOX_KINDS = new Set(["rect", "ellipse", "diamond"]);

type Board = Extract<BoardReadBoard, { shapes: unknown }>;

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

export const defineInput = {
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
				consumes: { type: "array" as const, optional: true, description: "Names of artefacts that arrive here along an arrow.", items: { type: "string" as const } },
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

type DefineNodeInput = { id: string; shape: string; prompt: string; program?: string; model?: string; thinkingLevel?: string; produces?: Artefact[]; consumes?: string[] };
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

export type WorkflowIo = {
	readonly home: string;
	readonly machine: MachineDeclaration;
	readonly records: WorkflowRecords;
	readonly roster: { entries(): Promise<readonly RosterEntry[]> };
	readonly now?: () => string;
};

/** The node and program a `delegate { node }` rides, settled before its launch is accepted. */
export type NodeDelegation = {
	readonly owner: string;
	readonly node: WorkflowNode;
	/** The node it was delegated from, when a sub-Worker standing in one delegated it. */
	readonly from?: string;
	readonly program?: string;
	readonly model?: string;
	readonly thinkingLevel?: string;
	readonly handoff?: StoredHandoff;
};

const agentOf = (ctx: ActionProps): string => {
	if (ctx.caller.kind !== "agent") throw new Error("Only an agent's session runs a workflow.");
	return ctx.caller.sessionId;
};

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

export const workflowActions = (io: WorkflowIo) => {
	const now = io.now ?? (() => new Date().toISOString());
	const offered = new Set(agentProgramsFor(io.machine).map((program) => program.id));
	const storeOf = (owner: string) => handoffStore(io.records.handoffs(owner));

	/** Draw the record, and keep what the draw says of Workers' own shapes. */
	const draw = async (tend: Tend<unknown, unknown>, record: WorkflowRecord, released: readonly WorkflowNode[] = []): Promise<WorkflowRecord> => {
		const drawn = await quietly(drawWorkflow(tend, record, released));
		if (drawn === undefined) return record;
		const own = ownShapesAfter(record, drawn.board, drawn.ops);
		return own.frame === record.frame && own.ownerCard === record.ownerCard ? record : io.records.write({ ...record, ...own });
	};

	/** The record a session stands in, across every orchestrator's. */
	const standingAnywhere = async (session: string): Promise<{ readonly record: WorkflowRecord; readonly node: WorkflowNode } | null> => {
		for (const record of await io.records.all()) {
			const node = standingIn(record, session);
			if (node !== null) return { record, node };
		}
		return null;
	};

	const edgeOf = (record: WorkflowRecord, from: string, to: string): WorkflowEdge | undefined => record.edges.find((edge) => edge.from === from && edge.to === to);

	/** What a hop from `from` into `to` carries: the declared artefact, stored; nothing when the arrow declares none. */
	const carried = (record: WorkflowRecord, from: WorkflowNode | null, to: WorkflowNode, given: GivenHandoff | undefined, producedBy: string): StoredHandoff | null => {
		const declared = from === null ? undefined : edgeOf(record, from.id, to.id)?.handoff;
		if (declared === undefined) {
			if (given !== undefined) throw new Error(`No arrow into "${to.id}" from where you stand carries "${given.name}".`);
			return null;
		}
		if (given === undefined) throw new Error(`The arrow ${from!.id} → ${to.id} carries "${declared.name}": pass handoff { name: "${declared.name}", … }.`);
		if (given.name !== declared.name) throw new Error(`The arrow ${from!.id} → ${to.id} carries "${declared.name}", not "${given.name}".`);
		const artefact = from!.produces?.find((each) => each.name === declared.name);
		if (artefact === undefined) throw new Error(`Node "${from!.id}" declares no artefact "${declared.name}".`);
		return storeOf(record.owner).write({ id: handoffId(now), edge: { from: from!.id, to: to.id }, artefact, ...opt("path", declared.path), producedBy, at: now(), given });
	};

	/** The artefact reaches the session: mail always, and files into its own isolated checkout when the arrow names a path. */
	const deliver = async (tend: Tend<unknown, unknown>, owner: string, stored: StoredHandoff, session: string): Promise<void> => {
		const store = storeOf(owner);
		const entry = (await io.roster.entries()).find((candidate) => candidate.sessionId === session && candidate.archived !== true);
		const workspace = entry?.workspace;
		const copied = stored.path !== undefined && workspace?.mode === "isolated" ? store.copyInto(stored.id, workspace.cwd, stored.path) : [];
		await tend.sessions.send({ id: session, body: handoffMail(stored, copied.length > 0 ? copied.join(", ") : `${store.directory(stored.id)}/files`) });
		const delivered = store.deliver(stored.id, { session, at: now() });
		if (delivered !== null) await io.records.update(owner, (held) => withHandoff(held, ledgerEntry(delivered)));
	};

	/** What a sub-Worker is told on arriving: the node's standing brief. */
	const briefOf = (record: WorkflowRecord, node: WorkflowNode): string =>
		[`You are in "${node.title}", a stage of ${workflowName(record)}.`, node.prompt, "When this stage is done, call next { node } to move on along an arrow, or leave { outcome } to come home."].join("\n\n");

	/** Move a session into a node, open its stay, tell it the brief, and draw. */
	const moveIn = async (tend: Tend<unknown, unknown>, record: WorkflowRecord, node: WorkflowNode, session: string): Promise<WorkflowRecord> => {
		await tend.sessions.move(session, node.stationId);
		const moved = await io.records.update(record.owner, (held) => withNode(held, node.id, (current) => entered(current, session, now())));
		await tend.sessions.send({ id: session, body: briefOf(moved, node) });
		return draw(tend, moved);
	};

	const defineWorkflow: ActionSection<unknown, unknown> = {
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
			const nodes = input.nodes.map((node): WorkflowNode => {
				const previous = held?.nodes.find((candidate) => candidate.id === node.id);
				return {
					id: node.id,
					stationId: nodeStationId(owner, node.id),
					title: titleOf(board, node),
					shape: node.shape,
					prompt: node.prompt.trim(),
					...opt("program", node.program),
					...opt("model", node.model),
					...opt("thinkingLevel", node.thinkingLevel),
					...opt("produces", node.produces),
					...opt("consumes", node.consumes),
					stays: previous?.stays ?? [],
				};
			});
			const annotated = new Map((input.edges ?? []).map((edge) => [`${edge.from}\u0000${edge.to}`, edge.handoff]));
			const edges = nodes.flatMap((from) =>
				nodes.flatMap((to): WorkflowEdge[] => {
					const arrow = board.shapes.find(isArrowBetween(from.shape, to.shape));
					const before = held === null ? undefined : edgeOf(held, from.id, to.id);
					if (arrow === undefined && before?.drawn !== "workers") return [];
					const handoff = annotated.get(`${from.id}\u0000${to.id}`);
					return [{ from: from.id, to: to.id, shape: arrow?.id ?? before!.shape, drawn: arrow === undefined ? "workers" : "board", ...opt("handoff", handoff), taken: before?.taken ?? [] }];
				}),
			);
			const home = ctx.id;
			for (const node of dropped) await quietly(tend.stations.release({ stationId: node.stationId }));
			for (const node of nodes) {
				const directory = io.records.nodeDirectory(owner, node.id);
				writeNodeTree(directory, { stationId: node.stationId, title: node.title, home }, io.machine);
				await tend.stations.host({ directory, owner: { session: owner, stationId: home }, expectedStationId: node.stationId });
			}
			const record = await io.records.write({
				owner,
				board: input.board,
				...opt("name", input.name ?? held?.name),
				nodes,
				edges,
				...opt("handoffs", held?.handoffs),
				...opt("pending", held?.pending?.filter((launch) => byId.has(launch.node))),
				...opt("frame", held?.frame),
				...opt("ownerCard", held?.ownerCard),
			});
			await draw(tend, record, dropped);
			return { workflow: workflowName(record), nodes: nodes.map((node) => ({ id: node.id, title: node.title, ...opt("program", node.program) })), next: "delegate { role: \"background\", goal, node } starts a sub-Worker in a node." };
		},
	};

	const enter: ActionSection<unknown, unknown> = {
		description: "Move a background sub-Worker you delegated, standing in Workers, into one of your workflow's nodes. It keeps its conversation and its program, and is told the node's brief.",
		access: "station",
		input: enterInput,
		run: async (tend, input: { node: string; session: string }, ctx) => {
			const owner = agentOf(ctx);
			const record = await io.records.held(owner);
			const node = nodeOf(record, input.node);
			if (node === null) throw new Error(`Your workflow has no node "${input.node}".`);
			const entry = (await io.roster.entries()).find((candidate) => candidate.sessionId === input.session && candidate.archived !== true);
			if (entry === undefined || entry.role !== "background" || entry.supervisor !== owner) throw new Error(`"${input.session}" is not a background sub-Worker of yours.`);
			if (standingIn(record, input.session) !== null) throw new Error(`"${input.session}" already stands in a node; it moves on with next.`);
			await moveIn(tend, record, node, input.session);
			return { entered: node.id };
		},
	};

	const next: ActionSection<unknown, unknown> = {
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
			const stored = carried(record, from, to, input.handoff, session);
			const at = now();
			await io.records.update(record.owner, (held) => withTaken(withNode(held, from.id, (node) => left(node, session, at, input.outcome)), from.id, to.id, session, at, arrowShapeId(held, from.id, to.id)));
			const moved = await moveIn(tend, await io.records.held(record.owner), to, session);
			if (stored !== null) await deliver(tend, moved.owner, stored, session);
			return { node: to.id, title: to.title, prompt: to.prompt };
		},
	};

	const leave: ActionSection<unknown, unknown> = {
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
			await tend.sessions.send({ id: record.owner, body: `${session} left "${standing.node.title}": ${outcome}` });
			await draw(tend, record);
			return { home: io.home };
		},
	};

	/** `delegate { node, handoff? }`, before the launch is accepted: the node, the program it starts on, and what it carries in. */
	const delegating = async (ctx: ActionProps, input: { role: string; node: string; program?: string; model?: string; thinkingLevel?: string; handoff?: GivenHandoff }): Promise<NodeDelegation> => {
		if (input.role !== "background") throw new Error("A sub-Worker delegated into a node is background.");
		const caller = agentOf(ctx);
		const standing = await standingAnywhere(caller);
		const record = standing?.record ?? (await io.records.held(caller));
		const node = nodeOf(record, input.node);
		if (node === null) throw new Error(`This workflow has no node "${input.node}".`);
		const stored = carried(record, standing?.node ?? null, node, input.handoff, caller);
		const program = input.program ?? node.program;
		return {
			owner: record.owner,
			node,
			...opt("from", standing?.node.id),
			...opt("program", program),
			...opt("model", input.model ?? (program === node.program ? node.model : undefined)),
			...opt("thinkingLevel", input.thinkingLevel ?? (program === node.program ? node.thinkingLevel : undefined)),
			...(stored === null ? {} : { handoff: stored }),
		};
	};

	/* Slots a landing is taking into their node right now: the landing hook
	   and the loop's sweep may both see the same launch land. */
	const landing = new Set<string>();

	/** Record where an accepted launch goes, and take it there if it has landed already. */
	const pend = async (tend: Tend<unknown, unknown>, slot: string, delegation: NodeDelegation): Promise<void> => {
		await io.records.update(delegation.owner, (held) => withPending(held, { slot, node: delegation.node.id, ...opt("from", delegation.from), ...opt("handoff", delegation.handoff?.id) }));
		const entry = (await io.roster.entries()).find((candidate) => candidate.slot === slot);
		if (entry?.sessionId !== undefined) await landed(tend, { slot, sessionId: entry.sessionId });
	};

	/** The record holding a slot's pending launch, and the launch. */
	const pendingOf = async (slot: string): Promise<{ readonly record: WorkflowRecord; readonly launch: PendingLaunch } | null> => {
		for (const record of await io.records.all()) {
			const launch = record.pending?.find((held) => held.slot === slot);
			if (launch !== undefined) return { record, launch };
		}
		return null;
	};

	/** A launch for a node landed: off the pending list, into the node, the arrow into it marked, its handoff delivered. */
	const landed = async (tend: Tend<unknown, unknown>, launched: { readonly slot: string; readonly sessionId: string }): Promise<void> => {
		if (landing.has(launched.slot)) return;
		landing.add(launched.slot);
		try {
			const found = await pendingOf(launched.slot);
			if (found === null) return;
			const { launch } = found;
			const record = await io.records.update(found.record.owner, (held) => withoutPending(held, launched.slot));
			const node = nodeOf(record, launch.node);
			if (node === null) return;
			const from = launch.from;
			const marked = from === undefined ? record : await io.records.write(withTaken(record, from, node.id, launched.sessionId, now(), arrowShapeId(record, from, node.id)));
			await moveIn(tend, marked, node, launched.sessionId);
			const stored = launch.handoff === undefined ? null : storeOf(record.owner).read(launch.handoff);
			if (stored !== null) await deliver(tend, record.owner, stored, launched.sessionId);
		} finally {
			landing.delete(launched.slot);
		}
	};

	/** Every pending launch against the roster, on the loop: one that landed while nobody was told — a reload between acceptance and landing — goes into its node now; one that failed or was archived before landing is forgotten. */
	const settle = async (tend: Tend<unknown, unknown>): Promise<void> => {
		const entries = await io.roster.entries();
		for (const record of await io.records.all()) {
			for (const launch of record.pending ?? []) {
				const entry = entries.find((candidate) => candidate.slot === launch.slot);
				if (entry === undefined || entry.archived === true || entry.launchFailure !== undefined) {
					await io.records.update(record.owner, (held) => withoutPending(held, launch.slot));
				} else if (entry.sessionId !== undefined) {
					await quietly(landed(tend, { slot: launch.slot, sessionId: entry.sessionId }));
				}
			}
		}
	};

	/** A Worker leaving the canvas: its own workflow goes, stations and all; a stay it had open closes. */
	const removed = async (tend: Tend<unknown, unknown>, session: string): Promise<void> => {
		const own = await io.records.read(session);
		if (own !== null) {
			for (const node of own.nodes) await quietly(tend.stations.release({ stationId: node.stationId }));
			await io.records.remove(session);
		}
		const standing = await standingAnywhere(session);
		if (standing === null) return;
		const record = await io.records.update(standing.record.owner, (held) => withNode(held, standing.node.id, (node) => left(node, session, now(), "archived")));
		await draw(tend, record);
	};

	return { defineWorkflow, enter, next, leave, delegating, pend, landed, settle, removed, facts: () => io.records.all() };
};
