// workflow-node.ts — the kit a node tree is written from (workflows design v3
// §3). Every node `define` writes is a self-contained station directory: the
// kit below is copied in verbatim as `lib/workflow-node.ts`, the Worker's
// machine is re-declared in `lib/node-machine.ts`, and `node.json` carries
// what this node is. The tree imports nothing from the Worker's lib — the
// bundler has no text loader, so the copies live here as source strings, the
// way GCLOUD_AUTH_EXTENSION_SOURCE does. No backticks or dollar-braces inside
// the strings: they are template literals.
import { createHash } from "node:crypto";
import type { MachineDeclaration } from "tend";

import { DELIVERIES, DELIVERY_DESCRIPTION, DELIVERY_REFUSAL, type Delivery } from "../messaging/message-delivery";
import type { Artefact, EdgeHandoff, EdgeVia } from "./workflow-record";

/** Why a node's `hand` refuses steer: the daemon prompts and revives only a station's own sessions (session-host.ts, "a station prompts only its own sessions"), and every node is its own station. Said where the agent reads it, and thrown before anything is stored. */
export const NODE_STEER_REFUSAL =
	'steer does not cross a workflow\'s node stations yet — a sibling\'s occupant is another station\'s session, which the daemon prompts only for its own station; choose "queue", which reaches it as mail.';

/** What one node knows of another: enough for `next` to configure and answer, and what it produces for a handoff's section. */
export type NodeSibling = {
	readonly stationId: string;
	readonly title: string;
	readonly prompt: string;
	readonly model?: string;
	readonly thinkingLevel?: string;
	readonly actions: readonly string[];
	readonly produces?: readonly Artefact[];
};

/** An edge as the kit reads it: who traverses and what flows (v4 §1). */
export type NodeEdge = { readonly from: string; readonly to: string; readonly via: EdgeVia; readonly handoff?: EdgeHandoff };

/** `node.json`, as `define` writes it and the kit reads it. */
export type NodeFile = {
	readonly id: string;
	readonly stationId: string;
	readonly title: string;
	readonly prompt: string;
	readonly model?: string;
	readonly thinkingLevel?: string;
	/** The Worker whose node this is, and the station it goes home to. */
	readonly owner: string;
	readonly home: string;
	readonly siblings: Readonly<Record<string, NodeSibling>>;
	/** Every edge of the workflow, so `next`, `leave` and `hand` know what an edge declares. */
	readonly edges: readonly NodeEdge[];
	/** The owner's workflow record, read for what `leave` restores and who stands where. */
	readonly record: string;
	/** `workflows/<owner>/handoffs`: where the kit stores an artefact before it moves (R3.1). */
	readonly handoffs: string;
	/** False once promoted: no `next`, no `leave`, no owner to report to. */
	readonly owned: boolean;
};

export const KIT_VERBS: readonly string[] = ["next", "leave", "report", "hand"];

/** The request the kit opens to Workers when a session moves to a sibling. */
export type TraversedLine = {
	readonly owner: string;
	readonly from: string;
	readonly to: string;
	readonly session: string;
	readonly at: string;
	readonly restore: { readonly model?: string; readonly thinkingLevel?: string };
	readonly revision?: number;
	/** The stored handoff that rode along, by id. */
	readonly handoff?: string;
};

/** The request the kit opens to Workers when a session goes home. */
export type LeftLine = {
	readonly owner: string;
	readonly node: string;
	readonly session: string;
	readonly outcome?: string;
	readonly at: string;
	readonly revision?: number;
	/** An artefact stored on the way out, for a spawn the Worker names from home. */
	readonly handoff?: string;
};

/** The request the kit opens to Workers when `hand` mailed an artefact to a sibling's occupants. */
export type HandedLine = {
	readonly owner: string;
	readonly from: string;
	readonly to: string;
	readonly session: string;
	readonly handoff: string;
	readonly recipients: readonly string[];
	/** How the sender chose to reach them (lib/message-delivery); a line an
	 *  older kit wrote has none, and that kit only ever mailed. */
	readonly delivery?: Delivery;
	readonly at: string;
};

export const TRAVERSED = "traversed";
export const LEFT = "left";
export const HANDED = "handed";

/** The tree's `lib/workflow-node.ts`. */
const WORKFLOW_NODE_KIT_SOURCE = `import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { defineStation, type ActionProps, type ActionSection, type MachineDeclaration, type Tend } from "tend";

export type Artefact = { name: string; kind: "text" | "file" | "files"; description: string };
export type NodeSibling = { stationId: string; title: string; prompt: string; model?: string; thinkingLevel?: string; actions: string[]; produces?: Artefact[] };
export type EdgeHandoff = { name: string; inject: "prompt" | "mail" | "workspace"; path?: string };
export type NodeEdge = { from: string; to: string; via: "move" | "spawn" | "send"; handoff?: EdgeHandoff };
export type NodeFile = {
	id: string; stationId: string; title: string; prompt: string; model?: string; thinkingLevel?: string;
	owner: string; home: string; siblings: Record<string, NodeSibling>; edges: NodeEdge[]; record: string; handoffs: string; owned: boolean;
};
type Wear = { model?: string; thinkingLevel?: string };
type Handle = Tend<unknown, unknown>;
type Given = { name: string; text?: string; paths?: string[] };
type Delivered = { session: string; at: string; how: string };
type Stored = {
	id: string; edge: { from: string; to: string }; name: string; kind: Artefact["kind"]; description: string; inject: EdgeHandoff["inject"]; path?: string;
	producedBy: string; at: string; body?: string; paths?: string[]; target?: string; deliveredTo?: Delivered;
};

const KIT_VERBS = ["next", "leave", "report", "hand"];
type Delivery = ${DELIVERIES.map((delivery) => JSON.stringify(delivery)).join(" | ")};
const DELIVERIES: readonly Delivery[] = ${JSON.stringify(DELIVERIES)};
const DELIVERY_DESCRIPTION = ${JSON.stringify(DELIVERY_DESCRIPTION)};
const DELIVERY_REFUSAL = ${JSON.stringify(DELIVERY_REFUSAL)};
const TEXT_CHARS = 8000;
const FILES = 32;
const BYTES = 1024 * 1024;
const PER_EDGE = 8;
let sequence = 0;

const wear = async (tend: Handle, id: string, worn: Wear): Promise<void> => {
	if (worn.model !== undefined) await tend.sessions.configure({ id, setting: "model", value: worn.model });
	if (worn.thinkingLevel !== undefined) await tend.sessions.configure({ id, setting: "effort", value: worn.thinkingLevel });
};

const callerOf = (ctx: ActionProps): string => {
	if (ctx.caller.kind !== "agent") throw new Error("Only the session standing in this node moves through it; the person moves sessions from Workers.");
	if (!ctx.sessions.some((session) => session.id === ctx.caller.sessionId)) throw new Error("Your session is not in this node.");
	return ctx.caller.sessionId;
};

const revisionOf = (ctx: ActionProps, id: string): number | undefined => ctx.sessions.find((session) => session.id === id)?.conversation?.revision;

/* The tree imports nothing from the Worker's lib, so this is lib/message-delivery's table said again: the sender's choice, never defaulted. */
const isDelivery = (value: unknown): value is Delivery => DELIVERIES.includes(value as Delivery);
const deliveryOf = (value: unknown): Delivery => {
	if (!isDelivery(value)) throw new Error(DELIVERY_REFUSAL);
	return value;
};
/* Mail crosses stations; a prompt does not — the daemon revives and prompts only a station's own sessions, and a sibling's occupant is another node station's. Until the daemon opens that door, a node's hand mails. */
const NODE_STEER_REFUSAL = ${JSON.stringify(NODE_STEER_REFUSAL)};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const recordNodes = (node: NodeFile): Record<string, unknown>[] => {
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(node.record, "utf8"));
	} catch {
		return [];
	}
	const workflow = isRecord(parsed) && isRecord(parsed.workflow) ? parsed.workflow : null;
	return workflow !== null && Array.isArray(workflow.nodes) ? workflow.nodes.filter(isRecord) : [];
};

/** What the stay began with, read off the owner's record; nothing when the record cannot say. */
const restoreOf = (node: NodeFile, session: string): Wear => {
	const here = recordNodes(node).find((candidate) => candidate.id === node.id);
	const passed = here !== undefined && Array.isArray(here.passed) ? here.passed : [];
	const stay = [...passed].reverse().find((entry) => isRecord(entry) && entry.session === session && entry.leftAt === undefined);
	if (!isRecord(stay)) return {};
	return {
		...(typeof stay.model === "string" ? { model: stay.model } : {}),
		...(typeof stay.thinkingLevel === "string" ? { thinkingLevel: stay.thinkingLevel } : {}),
	};
};

/** Who stands in a sibling, as the owner's record has it. */
const occupantsOf = (node: NodeFile, sibling: string): string[] => {
	const there = recordNodes(node).find((candidate) => candidate.id === sibling);
	return there !== undefined && Array.isArray(there.occupants) ? there.occupants.filter((id): id is string => typeof id === "string") : [];
};

/** One line to Workers: a request the daemon holds for it (tend.requests), durable when this returns. The lines Workers already answered are forgotten first, so a node never holds more than it has said since. */
const mail = async (tend: Handle, ctx: ActionProps, node: NodeFile, kind: "traversed" | "left" | "handed", input: unknown): Promise<string> => {
	for (const said of ctx.asked) if (said.outcome.state !== "pending") await tend.requests.forget({ id: said.id });
	const { id } = await tend.requests.open({ to: node.home, kind, input });
	return id;
};

const catalogueOf = (sibling: NodeSibling): string[] => [...KIT_VERBS, ...sibling.actions, "delegate", "requestTunnel", "releaseTunnel"];

const siblingsOf = (node: NodeFile): string[] => Object.keys(node.siblings).filter((id) => id !== node.id);

const siblingOf = (node: NodeFile, id: string): NodeSibling => {
	const sibling = node.siblings[id];
	if (sibling === undefined || id === node.id) throw new Error('No sibling node "' + id + '" here; the nodes are ' + siblingsOf(node).join(", ") + ".");
	return sibling;
};

/* ————— the handoff: stored under the owner's handoffs directory BEFORE any move (R3.1) ————— */

const edgeTo = (node: NodeFile, to: string): NodeEdge | undefined => node.edges.find((edge) => edge.from === node.id && edge.to === to);

const producedHere = (node: NodeFile, name: string): Artefact => {
	const artefact = (node.siblings[node.id]?.produces ?? []).find((candidate) => candidate.name === name);
	if (artefact === undefined) throw new Error('node ' + node.id + ' does not produce "' + name + '"; define it under produces first.');
	return artefact;
};

/** The edge's declaration against what was given: what flows, or nothing; a mismatch either way is refused (v4 §1). */
const carriedOf = (node: NodeFile, to: string, given: Given | undefined): { artefact: Artefact; handoff: EdgeHandoff } | null => {
	const declared = edgeTo(node, to)?.handoff;
	if (declared === undefined) {
		if (given !== undefined) throw new Error('edge ' + node.id + ' → ' + to + ' declares no handoff "' + given.name + '"; it hands over nothing — define the edge with a handoff first.');
		return null;
	}
	if (given === undefined) throw new Error('edge ' + node.id + ' → ' + to + ' hands over "' + declared.name + '"; pass handoff: { name: "' + declared.name + '", text } (or paths for a file).');
	if (given.name !== declared.name) throw new Error('edge ' + node.id + ' → ' + to + ' declares no handoff "' + given.name + '"; it hands over "' + declared.name + '".');
	return { artefact: producedHere(node, declared.name), handoff: declared };
};

const checkGiven = (given: Given, artefact: Artefact): { body?: string; files?: string[] } => {
	const text = given.text?.trim();
	const paths = given.paths ?? [];
	if (artefact.kind === "text") {
		if (text === undefined || text === "") throw new Error('handoff "' + artefact.name + '" is a text: pass text.');
		if (paths.length > 0) throw new Error('handoff "' + artefact.name + '" is a text, not files: drop paths.');
		if (text.length > TEXT_CHARS) throw new Error('handoff "' + artefact.name + '" is ' + text.length + ' characters; a text hands over at most ' + TEXT_CHARS + '. Write the rest to a file and hand that over as files.');
		return { body: text };
	}
	if (paths.length === 0) throw new Error('handoff "' + artefact.name + '" is ' + (artefact.kind === "file" ? "a file" : "files") + ': pass paths.');
	if (artefact.kind === "file" && paths.length !== 1) throw new Error('handoff "' + artefact.name + '" is one file; ' + paths.length + ' paths were given.');
	if (paths.length > FILES) throw new Error('handoff "' + artefact.name + '" names ' + paths.length + ' paths; at most ' + FILES + ' flow.');
	const names = new Set<string>();
	let bytes = 0;
	for (const path of paths) {
		if (!path.startsWith("/")) throw new Error('handoff path "' + path + '" is not absolute.');
		if (!existsSync(path) || !statSync(path).isFile()) throw new Error('handoff path "' + path + '" is not a file.');
		const name = basename(path);
		if (names.has(name)) throw new Error('two handoff files are named "' + name + '"; hand them over under distinct names.');
		names.add(name);
		bytes += statSync(path).size;
	}
	if (bytes > BYTES) throw new Error('handoff "' + artefact.name + '" is ' + bytes + ' bytes; at most ' + BYTES + ' flow. Hand over a path instead.');
	return { files: paths };
};

const storedFile = (node: NodeFile, id: string): string => join(node.handoffs, id, "handoff.json");

const readStored = (node: NodeFile, id: string): Stored | null => (existsSync(storedFile(node, id)) ? (JSON.parse(readFileSync(storedFile(node, id), "utf8")) as Stored) : null);

const allStored = (node: NodeFile): Stored[] =>
	(existsSync(node.handoffs) ? readdirSync(node.handoffs) : [])
		.flatMap((id) => { const stored = readStored(node, id); return stored === null ? [] : [stored]; })
		.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));

const saveStored = (node: NodeFile, stored: Stored): Stored => {
	mkdirSync(join(node.handoffs, stored.id), { recursive: true });
	const temporary = storedFile(node, stored.id) + ".tmp-" + randomUUID();
	writeFileSync(temporary, JSON.stringify(stored, null, "\\t") + "\\n");
	renameSync(temporary, storedFile(node, stored.id));
	return stored;
};

type StoreInput = { to: string; artefact: Artefact; handoff: EdgeHandoff; given: Given; producedBy: string; at: string; target?: string; deliveredTo?: Delivered };

/** Checked, copied, written whole; the edge keeps its last eight. */
const store = (node: NodeFile, input: StoreInput): Stored => {
	const checked = checkGiven(input.given, input.artefact);
	const id = "hd-" + Date.parse(input.at).toString(36) + "-" + (sequence += 1).toString(36).padStart(4, "0") + "-" + Math.random().toString(36).slice(2, 8);
	const directory = join(node.handoffs, id);
	mkdirSync(directory, { recursive: true });
	if (checked.body !== undefined) writeFileSync(join(directory, "body.txt"), checked.body);
	for (const path of checked.files ?? []) {
		mkdirSync(join(directory, "files"), { recursive: true });
		copyFileSync(path, join(directory, "files", basename(path)));
	}
	const stored = saveStored(node, {
		id, edge: { from: node.id, to: input.to }, name: input.artefact.name, kind: input.artefact.kind, description: input.artefact.description,
		inject: input.handoff.inject, ...(input.handoff.path === undefined ? {} : { path: input.handoff.path }), producedBy: input.producedBy, at: input.at,
		...(checked.body === undefined ? {} : { body: checked.body }), ...(checked.files === undefined ? {} : { paths: checked.files.map((path) => basename(path)) }),
		...(input.target === undefined ? {} : { target: input.target }), ...(input.deliveredTo === undefined ? {} : { deliveredTo: input.deliveredTo }),
	});
	const standing = allStored(node).filter((candidate) => candidate.edge.from === node.id && candidate.edge.to === input.to);
	for (const old of standing.slice(0, Math.max(0, standing.length - PER_EDGE))) rmSync(join(node.handoffs, old.id), { recursive: true, force: true });
	return stored;
};

const deliver = (node: NodeFile, id: string, deliveredTo: Delivered): void => {
	const stored = readStored(node, id);
	if (stored !== null && stored.deliveredTo === undefined) saveStored(node, { ...stored, deliveredTo });
};

/** The section a prompt or a mail carries (R3.2): fenced, the description first; files name where their copies stand. */
const sectionOf = (node: NodeFile, stored: Stored): string => {
	const body = stored.body !== undefined ? stored.body : "Files: " + (stored.paths ?? []).join(", ") + ", written at " + join(node.handoffs, stored.id, "files");
	return '<handoff name="' + stored.name + '" from="' + stored.edge.from + '">\\n' + stored.description + "\\n" + body + "\\n</handoff>";
};

/** Mail addressed to this session that arrival still owes: a move's handoff injected as mail. */
const owedMail = (node: NodeFile, session: string): Stored[] =>
	allStored(node).filter((stored) => stored.target === session && stored.edge.to === node.id && stored.inject === "mail" && stored.deliveredTo === undefined);

const handoffInput = { type: "object", optional: true, description: "What this edge hands over, when it declares a handoff: { name, text } for a text, { name, paths } for a file or files (absolute paths).", properties: { name: { type: "string" }, text: { type: "string", optional: true }, paths: { type: "array", optional: true, items: { type: "string" } } } } as const;

export const defineNode = (node: NodeFile, machine: MachineDeclaration, actions: Record<string, ActionSection<unknown, unknown>> = {}) => {
	const next: ActionSection<unknown, unknown> = {
		description: "Move yourself to a sibling node of this workflow, keeping this conversation. Configures your model and thinking to the node's and answers its prompt — with the handoff's section when the edge injects into the prompt — model, thinking and the verbs you hold there: act on that, do not wait for mail. An edge that declares a handoff needs one; one that declares none takes none. Workers hears of the move and draws it.",
		access: "station",
		input: { node: { type: "string", description: "The sibling node's id, as define named it." }, handoff: handoffInput },
		run: async (tend: Handle, input: { node: string; handoff?: Given }, ctx: ActionProps) => {
			const session = callerOf(ctx);
			const target = siblingOf(node, input.node);
			const carried = carriedOf(node, input.node, input.handoff);
			const restore = restoreOf(node, session);
			const revision = revisionOf(ctx, session);
			const at = new Date().toISOString();
			const stored = carried === null ? null : store(node, {
				to: input.node, artefact: carried.artefact, handoff: carried.handoff, given: input.handoff!, producedBy: session, at, target: session,
				...(carried.handoff.inject === "mail" ? {} : { deliveredTo: { session, at, how: carried.handoff.inject } }),
			});
			await wear(tend, session, { model: target.model ?? restore.model, thinkingLevel: target.thinkingLevel ?? restore.thinkingLevel });
			try {
				await tend.sessions.move(session, target.stationId);
			} catch (error) {
				await wear(tend, session, { model: node.model ?? restore.model, thinkingLevel: node.thinkingLevel ?? restore.thinkingLevel }).catch(() => undefined);
				if (stored !== null) rmSync(join(node.handoffs, stored.id), { recursive: true, force: true });
				throw error;
			}
			await mail(tend, ctx, node, "traversed", { owner: node.owner, from: node.id, to: input.node, session, at, restore, ...(revision === undefined ? {} : { revision }), ...(stored === null ? {} : { handoff: stored.id }) });
			const prompt = stored === null || stored.inject === "mail" ? target.prompt : target.prompt + "\\n\\n" + sectionOf(node, stored);
			return { node: input.node, title: target.title, prompt, model: target.model ?? restore.model ?? null, thinkingLevel: target.thinkingLevel ?? restore.thinkingLevel ?? null, catalogue: catalogueOf(target), ...(stored === null ? {} : { handoff: stored.id }) };
		},
	};
	const leave: ActionSection<unknown, unknown> = {
		description: "Go home to Workers with the model and thinking you entered the workflow with, saying in a word or two how this node went (an outcome starting with 'failed' marks the node so). A handoff given here is stored without traversing: from Workers, delegate { node, handoff: { name } } sends a sub-worker in with it. Your Workers verbs return with you.",
		access: "station",
		input: { outcome: { type: "string", optional: true, description: "One line: what this node produced, or why it failed." }, handoff: handoffInput },
		run: async (tend: Handle, input: { outcome?: string; handoff?: Given }, ctx: ActionProps) => {
			const session = callerOf(ctx);
			const at = new Date().toISOString();
			let stored: Stored | null = null;
			if (input.handoff !== undefined) {
				const edge = node.edges.find((candidate) => candidate.from === node.id && candidate.handoff?.name === input.handoff!.name);
				if (edge === undefined) throw new Error('no edge from ' + node.id + ' hands over "' + input.handoff.name + '"; its edges declare ' + (node.edges.filter((candidate) => candidate.from === node.id && candidate.handoff !== undefined).map((candidate) => '"' + candidate.handoff!.name + '" → ' + candidate.to).join(', ') || 'nothing') + '.');
				stored = store(node, { to: edge.to, artefact: producedHere(node, input.handoff.name), handoff: edge.handoff!, given: input.handoff, producedBy: session, at });
			}
			const restore = restoreOf(node, session);
			const revision = revisionOf(ctx, session);
			await wear(tend, session, restore);
			await tend.sessions.move(session, node.home);
			const outcome = input.outcome?.trim();
			await mail(tend, ctx, node, "left", { owner: node.owner, node: node.id, session, at, ...(outcome === undefined || outcome === "" ? {} : { outcome: outcome.slice(0, 200) }), ...(revision === undefined ? {} : { revision }), ...(stored === null ? {} : { handoff: stored.id }) });
			return { home: node.home, restored: { model: restore.model ?? null, thinkingLevel: restore.thinkingLevel ?? null }, ...(stored === null ? {} : { handoff: stored.id }) };
		},
	};
	const report: ActionSection<unknown, unknown> = {
		description: "One sentence to the Worker that owns this workflow, delivered as mail. Never an artefact: hand gives a sibling's occupant what the edge declared.",
		access: "station",
		input: { summary: { type: "string", description: "What happened here, in one sentence." } },
		run: async (tend: Handle, input: { summary: string }, ctx: ActionProps) => {
			const session = callerOf(ctx);
			const summary = input.summary.trim();
			if (summary === "") throw new Error("Say what happened, in a sentence.");
			await tend.sessions.send({ id: node.owner, body: "[workflow " + node.id + "] " + session + ": " + summary.slice(0, 2000) });
			return { reported: true };
		},
	};
	const hand: ActionSection<unknown, unknown> = {
		description: "Give the artefact this edge declares to every session standing in a sibling node, headed [handoff <name> · <from> → <to>], staying where you are (the edge's via is send). Name the delivery every time, there is no default: queue lands as mail read at the recipient's next turn boundary. steer is refused from a node today — a sibling's occupant is another station's session, and a prompt does not cross stations — so choose queue. Refused when nobody stands there. Never call sessions.send or sessions.prompt for this.",
		access: "station",
		input: { to: { type: "string", description: "The sibling node whose occupants receive it." }, handoff: { ...handoffInput, optional: false }, delivery: { type: "string", enum: [...DELIVERIES], description: DELIVERY_DESCRIPTION + " From a node, " + NODE_STEER_REFUSAL } },
		run: async (tend: Handle, input: { to: string; handoff: Given; delivery: string }, ctx: ActionProps) => {
			const session = callerOf(ctx);
			const delivery = deliveryOf(input.delivery);
			if (delivery === "steer") throw new Error(NODE_STEER_REFUSAL);
			siblingOf(node, input.to);
			const carried = carriedOf(node, input.to, input.handoff)!;
			const recipients = occupantsOf(node, input.to);
			if (recipients.length === 0) throw new Error("hand needs a standing session in " + input.to + " — enter one or delegate into it first, or redefine the edge as spawn.");
			const at = new Date().toISOString();
			const stored = store(node, { to: input.to, artefact: carried.artefact, handoff: carried.handoff, given: input.handoff, producedBy: session, at });
			const body = "[handoff " + stored.name + " · " + node.id + " → " + input.to + "]\\n" + sectionOf(node, stored);
			for (const recipient of recipients) await tend.sessions.send({ id: recipient, body });
			deliver(node, stored.id, { session: recipients[0]!, at, how: "mail" });
			await mail(tend, ctx, node, "handed", { owner: node.owner, from: node.id, to: input.to, session, handoff: stored.id, recipients, delivery, at });
			return { handed: stored.id, to: input.to, recipients, delivery };
		},
	};
	return defineStation<unknown, unknown>({
		id: node.stationId,
		title: node.title,
		icon: "shapes",
		machine,
		sessionCapabilities: {
			forSession: () => {
				const local = [...Object.keys(actions), ...(node.owned ? KIT_VERBS : [])]
					.map((name) => "actions." + node.stationId + "." + name);
				const home = node.owned
					? ["delegate", "requestTunnel", "releaseTunnel"].map((name) => "actions." + node.home + "." + name)
					: [];
				const operations = [...new Set([...local, ...home])];
				return operations.length === 0 ? [] : [{ resources: ["@action"], operations }];
			},
		},
		arrival: {
			run: async (tend: Handle, session: { id: string }) => {
				await wear(tend, session.id, { model: node.model, thinkingLevel: node.thinkingLevel });
				await tend.sessions.send({ id: session.id, body: node.prompt });
				for (const owed of owedMail(node, session.id)) {
					await tend.sessions.send({ id: session.id, body: sectionOf(node, owed) });
					deliver(node, owed.id, { session: session.id, at: new Date().toISOString(), how: "mail" });
				}
			},
		},
		actions: { ...actions, ...(node.owned ? { next, leave, report, hand } : {}) },
	});
};
`;

/** The tree's `tend.station.ts`. */
const nodeEntrySource = (options: { readonly actions: boolean }): string =>
	[
		'import { defineNode } from "./lib/workflow-node";',
		'import { nodeMachine } from "./lib/node-machine";',
		'import node from "./node.json";',
		...(options.actions ? ['import actions from "./actions";'] : []),
		"",
		`export default defineNode(node, nodeMachine()${options.actions ? ", actions" : ""});`,
		"",
	].join("\n");

/** The tree's default `tend.view.tsx`, read once promoted. */
const NODE_VIEW_SOURCE = `import { EmptyState, type RegionProps } from "tend/kit";

export default function NodeView({ sessions }: RegionProps) {
	if (sessions.length === 0) return <EmptyState icon="shapes">No session here</EmptyState>;
	return (
		<ul className="px-2 pb-2 pt-1">
			{sessions.map((session) => (
				<li key={session.id} className="py-1 text-sm">{session.displayName}</li>
			))}
		</ul>
	);
}
`;

const TERMINALS: Readonly<Record<string, string>> = { zellij: "zellij()", tmux: "tmux()" };
const STATE_DIR = "__TEND_STATE_DIR__";
const SESSION_FILE = "__TEND_SESSION_FILE__";

/** The tree's `lib/node-machine.ts`: the Worker's own machine, terminal and
 *  agent program declared again so a session moves legally (`requireLikeHomes`
 *  reads machine and agent id). The program's command is captured once with a
 *  placeholder state directory and session file, then replayed with the real
 *  state directory and the session file pi resolves from it. */
export const nodeMachineSource = (machine: MachineDeclaration): string => {
	const terminal = TERMINALS[machine.terminal.id];
	if (terminal === undefined) throw new Error(`The node kit declares zellij or tmux terminals; this machine's is "${machine.terminal.id}".`);
	const agent = machine.agent;
	if (agent === undefined) throw new Error("A node needs the Worker's agent program; this machine declares none.");
	/* A node is another station, so Tend prepares its own immutable copy of
	   each authored program file. Capture the command with hash-shaped stand-ins
	   and substitute only the node's verified prepared paths at launch. */
	const files = agent.files ?? {};
	const prepared = Object.fromEntries(Object.entries(files).map(([name, source]) =>
		[name, `/__tend_node_prepared__/${createHash("sha256").update(source).digest("hex")}-${name}`]));
	const command = agent.command({ stateDir: STATE_DIR, resume: { sessionFile: SESSION_FILE }, files: prepared });
	const declaration = machine.transport === "local" ? "local({ terminal: TERMINAL, agent: agent() })" : `ssh({ host: ${JSON.stringify(machine.host)}, terminal: TERMINAL, agent: agent() })`;
	return [
		`import { basename } from "node:path";`,
		`import { ${machine.transport}, type AgentLaunchInput, type AgentProgram, type MachineDeclaration } from "tend";`,
		`import { piSessionFileOf, piTransport } from "tend/agents";`,
		`import { ${machine.terminal.id} } from "tend/terminals";`,
		"",
		`const STATE_DIR = ${JSON.stringify(STATE_DIR)};`,
		`const SESSION_FILE = ${JSON.stringify(SESSION_FILE)};`,
		`const FILES = ${JSON.stringify(files)};`,
		`const PREPARED = ${JSON.stringify(prepared)};`,
		`const COMMAND = ${JSON.stringify({ executable: command.executable, args: command.args, ...(command.env === undefined ? {} : { env: command.env }) })};`,
		"const fill = (value: string, stateDir: string, name: string, paths: Readonly<Record<string, string>>): string => {",
		"	let filled = value.split(STATE_DIR).join(stateDir).split(SESSION_FILE).join(name);",
		"	for (const [placeholder, path] of Object.entries(paths)) filled = filled.split(placeholder).join(path);",
		"	return filled;",
		"};",
		"",
		"const agent = (): AgentProgram => ({",
		`	id: ${JSON.stringify(agent.id)},`,
		"	transport: piTransport(),",
		"	files: FILES,",
		"	command: ({ stateDir, resume, files }: AgentLaunchInput) => {",
		"		const name = basename(piSessionFileOf(stateDir, resume));",
		"		const paths = Object.fromEntries(Object.entries(PREPARED).map(([file, placeholder]) => {",
		"			const path = files?.[file];",
		"			if (path === undefined || basename(path) !== basename(placeholder)) throw new Error(`The node's prepared program file \"${file}\" is outdated.`);",
		"			return [placeholder, path];",
		"		}));",
		"		return {",
		"			executable: fill(COMMAND.executable, stateDir, name, paths),",
		"			args: COMMAND.args.map((arg) => fill(arg, stateDir, name, paths)),",
		'			...("env" in COMMAND && COMMAND.env !== undefined ? { env: Object.fromEntries(Object.entries(COMMAND.env).map(([key, value]) => [key, fill(value, stateDir, name, paths)])) } : {}),',
		"		};",
		"	},",
		"});",
		"",
		`const TERMINAL = ${terminal};`,
		"",
		`export const nodeMachine = (): MachineDeclaration => ${declaration};`,
		"",
	].join("\n");
};

export type NodeTreeFile = { readonly path: string; readonly text: string };

/** Every file of a node tree, in the order `readDraft` will list them. */
export const nodeTreeFiles = (node: NodeFile, machine: MachineDeclaration, actions: string | undefined): NodeTreeFile[] => [
	...(actions === undefined ? [] : [{ path: "actions.ts", text: actions }]),
	{ path: "lib/node-machine.ts", text: nodeMachineSource(machine) },
	{ path: "lib/workflow-node.ts", text: WORKFLOW_NODE_KIT_SOURCE },
	{ path: "node.json", text: `${JSON.stringify(node, null, "\t")}\n` },
	{ path: "tend.station.ts", text: nodeEntrySource({ actions: actions !== undefined }) },
	{ path: "tend.view.tsx", text: NODE_VIEW_SOURCE },
];
