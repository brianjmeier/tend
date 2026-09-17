// workflow-actions.ts — Workers' workflow verbs (workflows design v3 §3): a
// Worker draws stages on its board, `define` writes one owned context tree per
// box, `lock` activates them through the daemon, `enter`/`delegate { node }`
// move sessions in, the kit's `next`/`leave` lines in Workers' inbox record
// each traversal and draw it, and `promote` puts one node behind Brian's press
// as a permanent context. Every refusal names the verb that mends it.
import { rm } from "node:fs/promises";
import { join } from "node:path";

import type { ActionProps, ActionSection, MachineDeclaration, Tend } from "tend";

import type { Ask, Party } from "./asks";
import { callerOf } from "./caller";
import { digestTree, readDraft, writeDraft, type ContextDraftFile } from "./context-replacement";
import { boundedProse } from "./durable-file";
import { messageOf, quietly } from "./errors";
import { parseModelRoute } from "./model-route";
import { requestsRoot, type Inbox } from "./requests";
import { modelName } from "./worker-diagnostics";
import type { RosterEntry, WorkerRole } from "./worker-roster";
import { drawWorkflow, readWorkflowBoard, workersArrow, type BoardShape } from "./workflow-board";
import { KIT_VERBS, LEFT, TRAVERSED, nodeTreeFiles, type LeftLine, type NodeFile, type TraversedLine } from "./workflow-node";
import {
	entered,
	hasPassed,
	left,
	NODE_ID,
	nodeContextId,
	nodeOf,
	openStay,
	standingIn,
	withNode,
	workflowRecords,
	type PassedEntry,
	type WorkflowEdge,
	type WorkflowNode,
	type WorkflowRecord,
	type WorkflowRecords,
} from "./workflow-record";

const MAXIMUM_NODES = 12;
const PROMPT_CHARS = 8000;
const ACTIONS_BYTES = 32 * 1024;
const CONTEXT_NAME = /^[a-z][a-z0-9-]{0,63}$/;
const BOX_KINDS = new Set(["rect", "ellipse", "diamond"]);

type Worn = { readonly model?: string; readonly thinkingLevel?: string };
/** The sessions standing here, as an action or the Worker controller sees them. */
type Standing = { readonly sessions: readonly { readonly id: string; readonly conversation?: { readonly revision: number } }[] };

export const defineInput = {
	board: { type: "string" as const, description: "Your board holding the stage boxes." },
	nodes: {
		type: "array" as const,
		description: "One entry per box, at most twelve. A box's label becomes the node's title; `prompt` is the stage's standing brief, never this task's specifics.",
		items: {
			type: "object" as const,
			properties: {
				id: { type: "string" as const, description: "1–24 lowercase letters, digits and hyphens, unique in this workflow." },
				shape: { type: "string" as const, description: "The box's id on the board." },
				prompt: { type: "string" as const, description: "What any session does in this node, written so it still reads right promoted." },
				model: { type: "string" as const, optional: true, description: "An exact provider/model id from `models`." },
				thinkingLevel: { type: "string" as const, optional: true },
				actions: { type: "string" as const, optional: true, description: "A TypeScript module exporting default { name: { description, input, run } } — only when the node needs a tool of its own." },
			},
		},
	},
} as const;
export const lockInput = {} as const;
export const enterInput = {
	node: { type: "string" as const, description: "The node to move into." },
	session: { type: "string" as const, optional: true, description: "A background sub-worker you delegated; omit to move yourself." },
} as const;
export const promoteInput = {
	node: { type: "string" as const, description: "The node that turned out generic." },
	name: { type: "string" as const, description: "The permanent context's name and id: lowercase letters, digits, hyphens." },
	summary: { type: "string" as const, description: "One sentence for Brian: what the context does and why it should stay." },
	session: { type: "string" as const, optional: true, description: "The Worker whose node it is — only when Brian presses Promote on the node's panel; a Worker names itself by calling." },
} as const;
export const landPromotionInput = {
	askId: { type: "string" as const, description: "The ask promote returned, once Brian's answer reached you as mail." },
} as const;

export type DefineInput = { board: string; nodes: { id: string; shape: string; prompt: string; model?: string; thinkingLevel?: string; actions?: string }[] };
export type EnterInput = { node: string; session?: string };
export type PromoteInput = { node: string; name: string; summary: string; session?: string };
export type LandPromotionInput = { askId: string };

export type WorkflowActionsOptions = {
	/** Workers' own context id: where a session goes home to, and whose inbox the kit writes. */
	home: string;
	/** The Worker's machine as the profile declares it — copied into every node tree. */
	machine: MachineDeclaration;
	resolveModel: (route: string) => string;
	roster: { entries(): Promise<readonly RosterEntry[]> };
	asks: { find(id: string): Ask | null; open(ask: Omit<Ask, "askedAt" | "answer">): Ask };
	records?: WorkflowRecords;
	askIdFor?: () => string;
	environment?: Readonly<Record<string, string | undefined>>;
	now?: () => string;
};

const agentOf = (ctx: ActionProps): string => {
	const caller = callerOf(ctx.caller);
	if (caller.kind !== "agent") throw new Error("A workflow is a Worker's own: only a session defines, locks, enters or promotes its nodes.");
	return caller.sessionId;
};

/** The calling Worker, standing in Workers. */
const ownerOf = (ctx: ActionProps): string => {
	const owner = agentOf(ctx);
	if (!ctx.sessions.some((session) => session.id === owner)) throw new Error("Your session is not in Workers; leave your node first.");
	return owner;
};

/** The Worker a promotion is of: the caller, or — under Brian's press on the
 *  node's panel — the Worker the panel names, standing in Workers. */
const promotingOwnerOf = (ctx: ActionProps, named: string | undefined): string => {
	if (callerOf(ctx.caller).kind === "agent") return ownerOf(ctx);
	if (named === undefined) throw new Error("Promote from a node's panel names its Worker; a Worker names itself by calling.");
	if (!ctx.sessions.some((session) => session.id === named)) throw new Error(`Session "${named}" is not in Workers: it stands in a node, or has left.`);
	return named;
};

const isRunning = (node: WorkflowNode): boolean => node.activated !== null && node.activated.digest === node.digest;

const requireRunning = (node: WorkflowNode): WorkflowNode => {
	if (!isRunning(node)) throw new Error(`Node "${node.id}" is not running: call lock {}.`);
	return node;
};

const requireNode = (record: WorkflowRecord, id: string): WorkflowNode => {
	const node = nodeOf(record, id);
	if (node === null) throw new Error(`No node "${id}" in your workflow; the nodes are ${record.nodes.map((candidate) => candidate.id).join(", ") || "none — call define first"}.`);
	return node;
};

const encoded = (files: readonly { path: string; text: string }[]): ContextDraftFile[] => files.map((file) => ({ path: file.path, contents: Buffer.from(file.text, "utf8").toString("base64") }));
const bytesOf = (files: readonly { path: string; text: string }[]) => files.map((file) => ({ path: file.path, bytes: new Uint8Array(Buffer.from(file.text, "utf8")) }));

/** The action names a module declares, read off its top-level keys for the catalogue answer; the daemon serves the real tools. */
const actionNamesOf = (source: string | undefined): string[] =>
	source === undefined ? [] : [...source.matchAll(/^\t([A-Za-z_][A-Za-z0-9_]*)\s*:\s*\{/gm)].map((match) => match[1]!).filter((name) => !KIT_VERBS.includes(name));

const revisionOf = (ctx: Standing, id: string): number => ctx.sessions.find((session) => session.id === id)?.conversation?.revision ?? 0;

const wear = async (tend: Tend<unknown, unknown>, id: string, worn: Worn): Promise<void> => {
	if (worn.model !== undefined) {
		const route = parseModelRoute(worn.model);
		if (route === undefined) throw new Error(`"${worn.model}" is not a provider/model route.`);
		await tend.sessions.configure({ id, model: route });
	}
	if (worn.thinkingLevel !== undefined) await tend.sessions.configure({ id, thinkingLevel: worn.thinkingLevel });
};

/** What a conversation wears now, read off its transcript: the baseline `leave` restores. */
const wornOf = async (tend: Tend<unknown, unknown>, id: string): Promise<Worn> => {
	let answer: { model?: unknown; thinkingLevel?: string | null };
	try {
		answer = await tend.sessions.transcript({ id });
	} catch (error) {
		throw new Error(`Only a conversation enters a node; "${id}" has no transcript: ${messageOf(error)}`);
	}
	const model = modelName(answer.model);
	return { ...(model === undefined ? {} : { model }), ...(typeof answer.thinkingLevel === "string" ? { thinkingLevel: answer.thinkingLevel } : {}) };
};

const catalogueOf = (node: WorkflowNode): string[] => [...KIT_VERBS, ...node.actions, "delegate", "requestTunnel", "releaseTunnel"];

const answerOf = (node: WorkflowNode, worn: Worn) => ({
	node: node.id,
	title: node.title,
	contextId: node.contextId,
	prompt: node.prompt,
	model: node.model ?? worn.model ?? null,
	thinkingLevel: node.thinkingLevel ?? worn.thinkingLevel ?? null,
	catalogue: catalogueOf(node),
});

const shortDigest = (digest: string): string => digest.slice(0, 12);
const requestIdOf = (askId: string): string => `promote-${askId.replace(/^ask:/, "").replace(/[^A-Za-z0-9_-]/g, "")}`;

/** One arrow per pair (rule 2): the edge that stands, or a new one Workers draws. */
const withEdge = (record: WorkflowRecord, from: WorkflowNode, to: WorkflowNode, text: "went" | "spawned", taken: { session: string; at: string } | null): WorkflowRecord => {
	const standing = record.edges.find((edge) => edge.from === from.id && edge.to === to.id);
	const edge: WorkflowEdge = standing ?? { from: from.id, to: to.id, shape: workersArrow(record, from, to, text).id, drawn: "workers", text, taken: [] };
	const walked: WorkflowEdge = taken === null ? edge : { ...edge, taken: [...edge.taken, taken] };
	return { ...record, edges: standing === undefined ? [...record.edges, walked] : record.edges.map((candidate) => (candidate === standing ? walked : candidate)) };
};

export const workflowActions = <Region, Card>(options: WorkflowActionsOptions) => {
	const records = options.records ?? workflowRecords();
	const now = options.now ?? records.now;
	const askIdFor = options.askIdFor ?? (() => `ask:${crypto.randomUUID()}`);
	const inboxDirectory = join(requestsRoot(options.environment), options.home);

	const nodeFile = (record: WorkflowRecord, node: WorkflowNode, promoted: { name: string } | null): NodeFile => ({
		id: node.id,
		contextId: promoted === null ? node.contextId : promoted.name,
		title: node.title,
		prompt: node.prompt,
		...(node.model === undefined ? {} : { model: node.model }),
		...(node.thinkingLevel === undefined ? {} : { thinkingLevel: node.thinkingLevel }),
		owner: record.owner,
		home: options.home,
		siblings: Object.fromEntries(record.nodes.map((sibling) => [sibling.id, {
			contextId: sibling.contextId, title: sibling.title, prompt: sibling.prompt, actions: sibling.actions,
			...(sibling.model === undefined ? {} : { model: sibling.model }),
			...(sibling.thinkingLevel === undefined ? {} : { thinkingLevel: sibling.thinkingLevel }),
		}])),
		inbox: inboxDirectory,
		record: records.path(record.owner),
		owned: promoted === null,
	});

	const draw = (tend: Tend<Region, Card>, record: WorkflowRecord, released: readonly string[] = []) => quietly(drawWorkflow(tend, record, released));

	/** The owned copy let go after a promotion; the daemon's refusal, when it has one, so the result can say the copy still stands. */
	const releaseRefusal = async (tend: Tend<Region, Card>, node: WorkflowNode): Promise<string | null> => {
		try {
			await tend.contexts.release({ contextId: node.contextId });
			return null;
		} catch (error) {
			return `The owned copy "${node.contextId}" still stands: ${messageOf(error)}`;
		}
	};

	/** The first move in: baseline read, model worn, moved, recorded, drawn. */
	const enterSession = async (tend: Tend<Region, Card>, ctx: Standing, record: WorkflowRecord, node: WorkflowNode, session: string): Promise<WorkflowRecord> => {
		requireRunning(node);
		const standing = standingIn(record, session);
		if (standing !== null) throw new Error(`Session "${session}" already stands in node "${standing.id}"; it moves on with next or leave from there.`);
		const worn = await wornOf(tend, session);
		const entry: PassedEntry = { session, ...worn, enteredAt: now(), messageRevisionAt: { entered: revisionOf(ctx, session) } };
		await wear(tend, session, { model: node.model, thinkingLevel: node.thinkingLevel });
		try {
			await tend.sessions.move(session, node.contextId);
		} catch (error) {
			await quietly(wear(tend, session, worn));
			throw error;
		}
		const written = await records.update(record.owner, (held) => withNode(held, node.id, (current) => entered(current, entry)));
		await draw(tend, written);
		return written;
	};

	const define: ActionSection<Region, Card> = {
		description:
			"Turn the boxes you drew into nodes: one owned context per box, its title the box's label, its prompt the stage's standing brief, its model and thinking yours to choose. Arrows between the boxes become the workflow's edges. Call again to change nodes: changed trees are rewritten (lock re-activates them), a node dropped from the list is removed unless a session stands in it. Nothing runs until lock {}. See the brian-worker-workflows skill.",
		access: "context",
		input: defineInput,
		run: async (tend: Tend<Region, Card>, input: DefineInput, ctx: ActionProps) => {
			const owner = ownerOf(ctx);
			const boardId = input.board.trim();
			if (boardId === "") throw new Error("Name the board holding the boxes.");
			if (input.nodes.length === 0 || input.nodes.length > MAXIMUM_NODES) throw new Error(`A workflow has 1–${MAXIMUM_NODES} nodes; one prompt is no workflow, more than six is a script wearing boxes.`);
			const ids = new Set<string>();
			const shapeIds = new Set<string>();
			for (const node of input.nodes) {
				if (!NODE_ID.test(node.id)) throw new Error(`"${node.id}" is not a node id: 1–24 lowercase letters, digits and hyphens, starting with a letter.`);
				if (ids.has(node.id)) throw new Error(`Node "${node.id}" is named twice.`);
				if (shapeIds.has(node.shape)) throw new Error(`Shape "${node.shape}" is named by two nodes.`);
				ids.add(node.id);
				shapeIds.add(node.shape);
			}
			const previous = (await records.read(owner)) ?? { owner, board: boardId, nodes: [], edges: [] };
			const removed = previous.nodes.filter((node) => !ids.has(node.id));
			const occupied = [...removed, ...(previous.board === boardId ? [] : previous.nodes)].find((node) => node.occupants.length > 0);
			if (occupied !== undefined) throw new Error(`Node "${occupied.id}" has ${occupied.occupants.length} session(s) standing in it (${occupied.occupants.join(", ")}); leave them first.`);
			const board = await readWorkflowBoard(tend, { owner, board: boardId });
			const shapes = new Map(board.shapes.map((shape) => [shape.id, shape]));
			const drafted = input.nodes.map((node): WorkflowNode & { actionsSource?: string } => {
				const shape = shapes.get(node.shape);
				if (shape === undefined || !BOX_KINDS.has(shape.kind)) throw new Error(`Shape "${node.shape}" is not a box on board "${boardId}"; draw it first.`);
				const title = ("text" in shape ? shape.text : undefined)?.trim() ?? "";
				if (title === "") throw new Error(`The box "${node.shape}" has no label; give it one — it becomes node "${node.id}"'s title.`);
				const actions = node.actions?.trim();
				if (actions !== undefined && Buffer.byteLength(actions, "utf8") > ACTIONS_BYTES) throw new Error(`Node "${node.id}"'s actions module exceeds ${ACTIONS_BYTES} bytes.`);
				const kept = nodeOf(previous, node.id);
				return {
					id: node.id,
					contextId: nodeContextId(owner, node.id),
					title,
					directory: records.nodeDirectory(owner, node.id),
					shape: node.shape,
					...(node.model === undefined ? {} : { model: options.resolveModel(node.model) }),
					...(node.thinkingLevel === undefined ? {} : { thinkingLevel: boundedProse(node.thinkingLevel, "thinking level", 80) }),
					prompt: boundedProse(node.prompt, "prompt", PROMPT_CHARS),
					actions: actionNamesOf(actions),
					digest: "",
					activated: kept?.activated ?? null,
					occupants: kept?.occupants ?? [],
					passed: kept?.passed ?? [],
					...(actions === undefined || actions === "" ? {} : { actionsSource: actions }),
				};
			});
			const standing: WorkflowRecord = { owner, board: boardId, nodes: drafted.map(({ actionsSource: _, ...node }) => node), edges: [] };
			const written: string[] = [];
			const nodes: WorkflowNode[] = [];
			for (const node of drafted) {
				const files = nodeTreeFiles(nodeFile(standing, node, null), options.machine, node.actionsSource);
				const digest = digestTree(bytesOf(files));
				const kept = nodeOf(previous, node.id);
				if (kept?.digest !== digest) {
					await writeDraft(node.directory, encoded(files));
					written.push(node.id);
				}
				const { actionsSource: _, ...plain } = node;
				nodes.push({ ...plain, digest: (await readDraft(node.directory)).sourceDigest });
			}
			for (const node of removed) {
				if (node.activated !== null) await tend.contexts.release({ contextId: node.contextId });
				await rm(node.directory, { recursive: true, force: true });
			}
			const byShape = new Map(nodes.map((node) => [node.shape, node]));
			const isBetweenNodes = (shape: BoardShape): shape is Extract<BoardShape, { kind: "arrow" }> =>
				shape.kind === "arrow" && typeof shape.from === "string" && typeof shape.to === "string" && byShape.has(shape.from) && byShape.has(shape.to);
			const isFirstOfPair = (edge: WorkflowEdge, index: number, all: readonly WorkflowEdge[]): boolean => all.findIndex((candidate) => candidate.from === edge.from && candidate.to === edge.to) === index;
			const boardEdges = board.shapes.filter(isBetweenNodes).map((arrow): WorkflowEdge => {
				const from = byShape.get(arrow.from as string)!;
				const to = byShape.get(arrow.to as string)!;
				const kept = previous.edges.find((edge) => edge.from === from.id && edge.to === to.id);
				return { from: from.id, to: to.id, shape: arrow.id, drawn: "board", taken: kept?.taken ?? [] };
			}).filter(isFirstOfPair);
			const isWorkersEdgeStillBetweenNodes = (edge: WorkflowEdge): boolean => edge.drawn === "workers" && ids.has(edge.from) && ids.has(edge.to);
			const edges = [...boardEdges, ...previous.edges.filter(isWorkersEdgeStillBetweenNodes)].filter(isFirstOfPair);
			const record = await records.write({ owner, board: boardId, nodes, edges });
			const replacedShapes = previous.nodes.filter((node) => node.shape !== nodeOf(record, node.id)?.shape).map((node) => node.shape);
			await draw(tend, record, replacedShapes);
			return {
				nodes: record.nodes.map((node) => ({ id: node.id, title: node.title, contextId: node.contextId, running: isRunning(node), written: written.includes(node.id) })),
				edges: record.edges.map((edge) => ({ from: edge.from, to: edge.to })),
				removed: removed.map((node) => node.id),
				next: "Call lock {} to activate the nodes, then enter { node }.",
			};
		},
	};

	const lock: ActionSection<Region, Card> = {
		description:
			"Activate every node whose tree is not running — first time, after a change, after any restart. Safe to repeat: a running node is left alone. A node that fails to build is named with the reason; fix it with define and lock again.",
		access: "context",
		input: lockInput,
		run: async (tend: Tend<Region, Card>, _input: Record<string, never>, ctx: ActionProps) => {
			const owner = ownerOf(ctx);
			const record = await records.held(owner);
			const failures: string[] = [];
			const activated: string[] = [];
			let held = record;
			for (const node of record.nodes.filter((candidate) => !isRunning(candidate))) {
				try {
					const receipt = await tend.contexts.host({ directory: node.directory, owner: { session: owner, contextId: ctx.id }, expectedContextId: node.contextId });
					held = await records.update(owner, (current) => withNode(current, node.id, (standing) => ({ ...standing, activated: { fingerprint: receipt.fingerprint, digest: node.digest, revision: receipt.revision } })));
					activated.push(node.id);
				} catch (error) {
					failures.push(`${node.id}: ${messageOf(error)}`);
				}
			}
			if (failures.length > 0) throw new Error(`These nodes did not build — ${failures.join("; ")}. Fix them with define and call lock {} again.`);
			return { activated, running: held.nodes.map((node) => node.id) };
		},
	};

	const enter: ActionSection<Region, Card> = {
		description:
			"Move into a node — yourself, or a background sub-worker you delegated — keeping the conversation. Configures the session to the node's model and thinking, records what it wore, and answers the node's prompt, model, thinking and the verbs held there: act on that, do not wait for mail. Inside, your tend catalogue is the node's (next, leave, report, delegate); Workers' verbs return with leave.",
		access: "context",
		input: enterInput,
		run: async (tend: Tend<Region, Card>, input: EnterInput, ctx: ActionProps) => {
			const owner = ownerOf(ctx);
			const record = await records.held(owner);
			const node = requireRunning(requireNode(record, input.node));
			const session = input.session ?? owner;
			if (session !== owner) {
				const entry = (await options.roster.entries()).find((candidate) => candidate.sessionId === session && candidate.archived !== true);
				if (entry === undefined || entry.role !== "background" || entry.supervisor !== owner) throw new Error(`enter moves you, or a background sub-worker you delegated; "${session}" is neither.`);
				if (!ctx.sessions.some((candidate) => candidate.id === session)) throw new Error(`Session "${session}" is not in Workers to be moved.`);
			}
			const written = await enterSession(tend, ctx, record, node, session);
			return answerOf(node, openStay(requireNode(written, node.id), session) ?? {});
		},
	};

	const promote: ActionSection<Region, Card> = {
		description:
			"Ask Brian to keep a node as a permanent context named `name`, with a view, in the sidebar, detached from you; its sessions move with it. Call it from Workers after leaving the node. Opens a confirm ask on your row with your summary — end your turn; his answer reaches you as mail, then call landPromotion with the askId. Nothing changes until he allows it.",
		access: "context",
		input: promoteInput,
		run: async (tend: Tend<Region, Card>, input: PromoteInput, ctx: ActionProps) => {
			const owner = promotingOwnerOf(ctx, input.session);
			const record = await records.held(owner);
			const node = requireNode(record, input.node);
			if (!CONTEXT_NAME.test(input.name)) throw new Error(`"${input.name}" is not a context name: lowercase letters, digits and hyphens, starting with a letter.`);
			const summary = boundedProse(input.summary, "summary", 400);
			const source = await readDraft(node.directory);
			const promotedNode = `${JSON.stringify(nodeFile(record, node, { name: input.name }), null, "\t")}\n`;
			const directory = join(records.trees(owner), `${node.id}-promoted`);
			await writeDraft(directory, source.files.map((file) => (file.path === "node.json" ? { path: file.path, contents: Buffer.from(promotedNode, "utf8").toString("base64") } : file)));
			const copy = await readDraft(directory);
			const askId = askIdFor();
			const from: Party = { kind: "session", id: owner };
			const question = `Promote node "${node.title}" to a permanent context "${input.name}"? ${summary} (${copy.manifest.files.length} files, ${shortDigest(copy.sourceDigest)}; its ${node.occupants.length} session(s) move with it; Tend builds it first and refuses a tree that does not compile.)`;
			options.asks.open({ id: askId, from, about: { kind: "context", id: node.contextId }, to: { kind: "you" }, question, kind: "confirm", options: [] });
			await records.update(owner, (held) => withNode(held, node.id, (current) => ({ ...current, promotion: { askId, name: input.name, directory, sourceDigest: copy.sourceDigest, manifest: copy.manifest, stagedAt: now() } })));
			return { askId, node: node.id, name: input.name, files: copy.manifest.files.length, digest: shortDigest(copy.sourceDigest), next: "End your turn. When Brian's answer arrives as mail, call landPromotion with this askId." };
		},
	};

	const landPromotion: ActionSection<Region, Card> = {
		description:
			"Land a promotion Brian allowed: checks his answer on the record, that the node's tree is still the bytes he saw, then publishes it as a permanent context, moves the node's sessions into it, releases the owned copy and drops the node. A refused ask, an open ask or a changed tree is refused with the reason; a release the daemon refuses leaves the copy standing and says so.",
		access: "context",
		input: landPromotionInput,
		run: async (tend: Tend<Region, Card>, input: LandPromotionInput, ctx: ActionProps) => {
			const owner = ownerOf(ctx);
			const record = await records.held(owner);
			const node = record.nodes.find((candidate) => candidate.promotion?.askId === input.askId);
			const staged = node?.promotion;
			if (node === undefined || staged === undefined) throw new Error(`No promotion of yours for ask "${input.askId}".`);
			const ask = options.asks.find(staged.askId);
			if (ask === null) throw new Error(`Ask "${staged.askId}" is gone from the record; promote again.`);
			if (ask.answer === null) throw new Error(`Ask "${staged.askId}" is still open: Brian has not pressed. End your turn and wait for his mail.`);
			if (ask.answer.by.kind !== "you" || ask.answer.confirmed !== true) throw new Error(`Brian refused promoting node "${node.id}" (ask ${staged.askId}). Say so and stop; a new attempt is a new promote and a new ask.`);
			const copy = await readDraft(staged.directory);
			if (copy.sourceDigest !== staged.sourceDigest) throw new Error(`The tree at ${staged.directory} changed since Brian saw it (${shortDigest(staged.sourceDigest)} → ${shortDigest(copy.sourceDigest)}). Promote again.`);
			const receipt = await tend.contexts.load({
				requestId: requestIdOf(staged.askId),
				source: { machine: ctx.machine, directory: staged.directory, expectedManifest: staged.manifest },
				destinationName: staged.name,
				operation: { kind: "create" },
			});
			const moved: string[] = [];
			for (const occupant of node.occupants) {
				await tend.sessions.move(occupant, receipt.contextId);
				moved.push(occupant);
			}
			const standing = await releaseRefusal(tend, node);
			const dropped = await records.update(owner, (held) => ({
				...held,
				nodes: held.nodes.filter((candidate) => candidate.id !== node.id),
				edges: held.edges.filter((edge) => edge.from !== node.id && edge.to !== node.id),
			}));
			await quietly(tend.board.patch({ session: owner, board: record.board, ops: [{ op: "unlink", id: node.shape }, { op: "set", id: node.shape, fields: { color: "green" } }] }));
			await draw(tend, dropped);
			return { ...receipt, moved, released: standing === null, ...(standing === null ? {} : { standing }) };
		},
	};

	/** `delegate { node }`: the node the launch rides into, or nothing; a frontline Worker is refused. */
	const delegating = async (tend: Tend<Region, Card>, ctx: ActionProps, input: { role: WorkerRole; node?: string }): Promise<{ node?: string }> => {
		if (input.node === undefined) return {};
		if (input.role !== "background") throw new Error("Everything sent into a node is background: a frontline Worker cannot be delegated into one.");
		const caller = agentOf(ctx);
		const record = (await records.all()).find((candidate) => standingIn(candidate, caller) !== null) ?? (await records.held(caller));
		const node = requireRunning(requireNode(record, input.node));
		const from = standingIn(record, caller);
		if (from !== null && from.id !== node.id) await draw(tend, await records.write(withEdge(record, from, node, "spawned", null)));
		return { node: node.id };
	};

	/** The record a launched Worker's node lives in: its supervisor's own, or one the supervisor passed through. */
	const recordFor = (all: readonly WorkflowRecord[], supervisor: string, node: string): WorkflowRecord | undefined =>
		all.find((candidate) => nodeOf(candidate, node) !== null && (candidate.owner === supervisor || hasPassed(candidate, supervisor)));

	/** Launched Workers whose recipe names a node they have not passed through, standing here: each entered once. */
	const enterArrivals = async (tend: Tend<Region, Card>, ctx: Standing, entries: readonly RosterEntry[], isHere: (id: string) => boolean): Promise<string[]> => {
		const all = await records.all();
		const arrivals = entries.flatMap((entry) => {
			const target = entry.recipe?.node ?? entry.launch?.node;
			if (target === undefined || entry.sessionId === undefined || entry.archived === true || entry.supervisor === null || !isHere(entry.sessionId)) return [];
			const record = recordFor(all, entry.supervisor, target);
			const node = record === undefined ? null : nodeOf(record, target);
			if (record === undefined || node === null || hasPassed(record, entry.sessionId) || !isRunning(node)) return [];
			return [{ owner: record.owner, node, session: entry.sessionId }];
		});
		const landed: string[] = [];
		for (const arrival of arrivals) {
			const fresh = await records.read(arrival.owner);
			if (fresh !== null) {
				await quietly(enterSession(tend, ctx, fresh, arrival.node, arrival.session));
				landed.push(arrival.session);
			}
		}
		return landed;
	};

	/** The tick's sweep: a launched Worker whose recipe names a node is entered the first tick its session is here — the fallback for a landing the controller's hook missed. */
	const land = (tend: Tend<Region, Card>, ctx: Standing, entries: readonly RosterEntry[]): Promise<string[]> =>
		enterArrivals(tend, ctx, entries, (id) => ctx.sessions.some((session) => session.id === id));

	/** The controller landed a launch: its session is here by that fact, and entered now rather than a tick later. */
	const landed = async (tend: Tend<Region, Card>, ctx: Standing, launched: { sessionId: string }): Promise<string[]> =>
		enterArrivals(tend, ctx, (await options.roster.entries()).filter((entry) => entry.sessionId === launched.sessionId), () => true);

	/** The kit's lines in Workers' inbox: each traversal recorded and drawn, then forgotten. */
	const settleInbox = async (tend: Tend<Region, Card>, inbox: Inbox): Promise<number> => {
		let settled = 0;
		for (const request of inbox.pending<TraversedLine>(TRAVERSED)) {
			const line = request.input;
			const record = await records.read(line.owner);
			const from = record === null ? null : nodeOf(record, line.from);
			const to = record === null ? null : nodeOf(record, line.to);
			if (record !== null && from !== null && to !== null) {
				const walked = withEdge(record, from, to, "went", { session: line.session, at: line.at });
				const moved = withNode(withNode(walked, from.id, (node) => left(node, line.session, line.at, line.revision, undefined)), to.id, (node) =>
					entered(node, { session: line.session, ...line.restore, enteredAt: line.at, messageRevisionAt: { entered: line.revision ?? 0 } }));
				await draw(tend, await records.write(moved));
			}
			inbox.settle(request.id, { result: {} });
			inbox.forget(request.id);
			settled += 1;
		}
		for (const request of inbox.pending<LeftLine>(LEFT)) {
			const line = request.input;
			const record = await records.read(line.owner);
			if (record !== null && nodeOf(record, line.node) !== null) {
				await draw(tend, await records.write(withNode(record, line.node, (node) => left(node, line.session, line.at, line.revision, line.outcome))));
			}
			inbox.settle(request.id, { result: {} });
			inbox.forget(request.id);
			settled += 1;
		}
		return settled;
	};

	/** `dismiss` of a rostered session standing in a node: home first (the owner rule), then the ordinary archive, so Workers' lifecycle hook fires. Null when the session stands in no node. */
	const dismissStanding = async (tend: Tend<Region, Card>, ctx: ActionProps, input: { workerId?: string; sessionId?: string }): Promise<{ slot: string; sessionId: string; role: WorkerRole } | null> => {
		const entries = await options.roster.entries();
		const entry = entries.find((candidate) => candidate.archived !== true && candidate.sessionId !== undefined && (candidate.sessionId === input.sessionId || candidate.slot === input.workerId || candidate.sessionId === input.workerId));
		if (entry?.sessionId === undefined) return null;
		const sessionId = entry.sessionId;
		const record = (await records.all()).find((candidate) => standingIn(candidate, sessionId) !== null);
		if (record === undefined) return null;
		const caller = callerOf(ctx.caller);
		if (caller.kind === "agent" && (entry.role !== "background" || entry.supervisor !== caller.sessionId)) throw new Error("A Worker supervisor can dismiss only its own direct background child.");
		const node = standingIn(record, sessionId)!;
		await tend.sessions.move(sessionId, options.home);
		await draw(tend, await records.update(record.owner, (held) => withNode(held, node.id, (current) => left(current, sessionId, now(), undefined, "dismissed"))));
		await tend.sessions.archive(sessionId);
		return { slot: entry.slot, sessionId, role: entry.role };
	};

	return {
		records,
		define,
		lock,
		enter,
		promote,
		landPromotion,
		delegating,
		land,
		landed,
		settleInbox,
		dismissStanding,
		/** Every record, for the region's draw. */
		facts: () => records.all(),
		/** The owner left: its record and trees go with it. */
		remove: (owner: string) => records.remove(owner),
	};
};
