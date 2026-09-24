// workflow-moves.ts — sessions moving into and out of a workflow's nodes from
// Workers' side: `enter` (the Worker itself, or a sub-worker it delegated),
// `delegate { node, handoff? }` and the launch that lands in a node with its
// artefact delivered first, and a session standing in a node coming home
// before its dismissal. The kit's own `next` and `leave` reach Workers as
// inbox lines (workflow-inbox.ts).
import { join } from "node:path";

import type { ActionProps, ActionSection, ConversationTranscriptAnswer, Tend } from "tend";

import { callerOf } from "../lib/caller";
import { opt } from "../lib/decode";
import { messageOf, quietly } from "../lib/errors";
import type { WorkspaceChoice } from "../lib/worker-delegation";
import type { RosterEntry, WorkerRole, WorkerWorkspace } from "../lib/worker-roster";
import { enterInput, type EnterInput } from "./workflow-action-inputs";
import { agentOf, ownerOf, requireNode, requireRunning } from "./workflow-callers";
import { producedArtefact } from "./workflow-definition";
import { filesLine, handoffId, ledgerEntry, type Delivered, type GivenHandoff, type HandoffStore, type StoredHandoff } from "./workflow-handoff";
import type { WorkflowIo } from "./workflow-io";
import { closeStay, withEdge, withHandoff } from "./workflow-ledger";
import { KIT_VERBS } from "./workflow-node";
import { handoffSection, handoffSentences, isRunning } from "./workflow-plan";
import { entered, hasPassed, left, nodeOf, standingIn, withNode, type EdgeHandoff, type PassedEntry, type WorkflowNode, type WorkflowRecord } from "./workflow-record";

type Worn = { readonly model?: string; readonly thinkingLevel?: string };
/** The sessions standing here, as an action or the Worker controller sees them. */
type Standing = { readonly sessions: readonly { readonly id: string; readonly conversation?: { readonly revision: number } }[] };

const revisionOf = (ctx: Standing, id: string): number => ctx.sessions.find((session) => session.id === id)?.conversation?.revision ?? 0;

/** The value a program declared for a reserved setting id, when it is a string. */
const settingValueOf = (settings: readonly unknown[], id: string): string | undefined => {
	for (const setting of settings) {
		const record = setting as { readonly id?: unknown; readonly value?: unknown };
		if (record.id === id && typeof record.value === "string") return record.value;
	}
	return undefined;
};

const wear = async (tend: Tend<unknown, unknown>, id: string, worn: Worn): Promise<void> => {
	if (worn.model !== undefined) await tend.sessions.configure({ id, setting: "model", value: worn.model });
	if (worn.thinkingLevel !== undefined) await tend.sessions.configure({ id, setting: "effort", value: worn.thinkingLevel });
};

/** What a conversation wears now, read off its transcript: the baseline `leave` restores. */
const wornOf = async (tend: Tend<unknown, unknown>, id: string): Promise<Worn> => {
	let answer: ConversationTranscriptAnswer;
	try {
		answer = await tend.sessions.transcript({ id });
	} catch (error) {
		throw new Error(`Only a conversation enters a node; "${id}" has no transcript: ${messageOf(error)}`);
	}
	const settings = answer.program.settings;
	return { ...opt("model", settingValueOf(settings, "model")), ...opt("thinkingLevel", settingValueOf(settings, "effort")) };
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

/** The section a target reads for a stored handoff; files name where they stand. */
const sectionOf = (stored: StoredHandoff, where: string): string =>
	handoffSection({ name: stored.name, from: stored.edge.from, description: stored.description, body: stored.body ?? filesLine(stored.paths ?? [], where) });

const isIsolated = (workspace: WorkerWorkspace | undefined): workspace is Extract<WorkerWorkspace, { mode: "isolated" }> => workspace?.mode === "isolated";

/** The copies' paths, or null when the checkout would not take them. */
const copyQuietly = (store: HandoffStore, id: string, checkout: string, path: string): string[] | null => {
	try {
		return store.copyInto(id, checkout, path);
	} catch {
		return null;
	}
};

const isSharedTarget = (workspace: WorkspaceChoice | undefined): boolean => workspace !== undefined && workspace.mode !== "isolated";

const isNamedOnly = (given: GivenHandoff): boolean => given.text === undefined && (given.paths === undefined || given.paths.length === 0);

/** From home, `handoff: { name }` alone: the latest a `leave` stored for the node that no launch took and nobody was sent. */
const storedByName = (store: HandoffStore, to: WorkflowNode, name: string): StoredHandoff => {
	const kept = store.all().filter((candidate) => candidate.name === name && candidate.edge.to === to.id && candidate.deliveredTo === undefined && candidate.target === undefined && candidate.reserved === undefined).at(-1);
	if (kept === undefined) throw new Error(`No stored handoff "${name}" waits for node "${to.id}": leave the producing node with handoff: { name: "${name}", text } first, or pass text or paths here.`);
	return kept;
};

/** The record a launched Worker's node lives in: its supervisor's own, or one the supervisor passed through. */
const recordFor = (all: readonly WorkflowRecord[], supervisor: string, node: string): WorkflowRecord | undefined =>
	all.find((candidate) => nodeOf(candidate, node) !== null && (candidate.owner === supervisor || hasPassed(candidate, supervisor)));

type Bound = { readonly session: string; readonly supervisor: string; readonly target: string; readonly handoff: string | undefined; readonly workspace: WorkerWorkspace | undefined };

/** A rostered launch bound for a node, its session here and its supervisor known. */
const boundForNode = (entry: RosterEntry, isHere: (id: string) => boolean): Bound[] => {
	const launch = entry.recipe ?? entry.launch;
	const target = launch?.node;
	if (target === undefined || entry.sessionId === undefined || entry.archived === true || entry.supervisor === null || !isHere(entry.sessionId)) return [];
	return [{ session: entry.sessionId, supervisor: entry.supervisor, target, handoff: launch?.handoff, workspace: entry.workspace }];
};

type Delegating = { role: WorkerRole; node?: string; goal?: string; workspace?: WorkspaceChoice; handoff?: GivenHandoff };

export const workflowMoves = <Region, Card>(io: WorkflowIo<Region, Card>) => {
	const { records, now, storeOf, draw } = io;

	/** The first move in: baseline read, model worn, moved, recorded, drawn; the stay opened is answered. */
	const enterSession = async (tend: Tend<Region, Card>, ctx: Standing, record: WorkflowRecord, node: WorkflowNode, session: string): Promise<PassedEntry> => {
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
		await draw(tend, await records.update(record.owner, (held) => withNode(held, node.id, (current) => entered(current, entry))));
		return entry;
	};

	/** The sub-worker `enter` may move besides the caller: a background one it delegated, standing in Workers. */
	const requireOwnSubWorker = async (ctx: ActionProps, owner: string, session: string): Promise<void> => {
		const entry = (await io.roster.entries()).find((candidate) => candidate.sessionId === session && candidate.archived !== true);
		if (entry === undefined || entry.role !== "background" || entry.supervisor !== owner) throw new Error(`enter moves you, or a background sub-worker you delegated; "${session}" is neither.`);
		if (!ctx.sessions.some((candidate) => candidate.id === session)) throw new Error(`Session "${session}" is not in Workers to be moved.`);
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
			if (session !== owner) await requireOwnSubWorker(ctx, owner, session);
			return answerOf(node, await enterSession(tend, ctx, record, node, session));
		},
	};

	/** A newly stored handoff, linked into the ledger at once; the inbox line that follows finds it standing. */
	const linkHandoff = async (owner: string, stored: StoredHandoff): Promise<WorkflowRecord> => records.update(owner, (held) => withHandoff(held, ledgerEntry(stored)));

	/** The section a spawned sub-worker's brief carries: files land at the edge's path in its checkout, the rest is inline. */
	const briefSection = (owner: string, stored: StoredHandoff): string => sectionOf(stored, stored.inject === "workspace" && stored.path !== undefined ? stored.path : join(storeOf(owner).directory(stored.id), "files"));

	/** The node a session stands in, across every record, and whose. */
	const standingAnywhere = async (sessionId: string): Promise<{ readonly record: WorkflowRecord; readonly node: WorkflowNode } | null> => {
		for (const record of await records.all()) {
			const node = standingIn(record, sessionId);
			if (node !== null) return { record, node };
		}
		return null;
	};

	/** The artefact a carrying verb was given, stored on the edge it rides. */
	const storeGiven = (store: HandoffStore, edge: { readonly from: WorkflowNode; readonly to: WorkflowNode; readonly handoff: EdgeHandoff }, producedBy: string, at: string, given: GivenHandoff): StoredHandoff =>
		store.write({ id: handoffId(now), edge: { from: edge.from.id, to: edge.to.id }, artefact: producedArtefact(edge.from, edge.handoff.name), inject: edge.handoff.inject, ...opt("path", edge.handoff.path), producedBy, at, given });

	/** From a sibling node: the edge from it declares a handoff or none, and what is given must match (v4 §1); a workspace inject may not land in a shared checkout. */
	const carriedAlongEdge = (record: WorkflowRecord, from: WorkflowNode, to: WorkflowNode, given: GivenHandoff | undefined, shared: boolean, caller: string, at: string): StoredHandoff | null => {
		const declared = record.edges.find((candidate) => candidate.from === from.id && candidate.to === to.id)?.handoff;
		if (declared === undefined && given !== undefined) throw new Error(handoffSentences.undeclared(from.id, to.id, given.name, undefined));
		if (declared === undefined) return null;
		if (given === undefined) throw new Error(handoffSentences.missing(from.id, to.id, declared.name));
		if (given.name !== declared.name) throw new Error(handoffSentences.undeclared(from.id, to.id, given.name, declared.name));
		if (declared.inject === "workspace" && shared) throw new Error(handoffSentences.shared(declared.name));
		return storeGiven(storeOf(record.owner), { from, to, handoff: declared }, caller, at, given);
	};

	/** From home with content: it rides the one edge into the node that declares the name. */
	const storedFromHome = (record: WorkflowRecord, to: WorkflowNode, given: GivenHandoff, caller: string, at: string): StoredHandoff => {
		const incoming = record.edges.filter((candidate) => candidate.to === to.id && candidate.handoff?.name === given.name);
		if (incoming.length === 0) throw new Error(`No edge into "${to.id}" hands over "${given.name}"; define one with edges: [{ from, to: "${to.id}", via: "spawn", handoff }].`);
		if (incoming.length > 1) throw new Error(`${incoming.length} edges into "${to.id}" hand over "${given.name}" (${incoming.map((edge) => edge.from).join(", ")}); enter the producing node and delegate from there.`);
		const edge = incoming[0]!;
		return storeGiven(storeOf(record.owner), { from: requireNode(record, edge.from), to, handoff: edge.handoff! }, caller, at, given);
	};

	/** `delegate { node, handoff? }`: the node the launch rides into and the artefact it carries — refused when the edge from the caller's node declares one and none is given, or one is given that no edge declares; from home, `handoff: { name }` names the latest a `leave` stored. */
	const delegating = async (tend: Tend<Region, Card>, ctx: ActionProps, input: Delegating): Promise<{ node?: string; goal?: string; handoff?: string }> => {
		if (input.node === undefined) {
			if (input.handoff !== undefined) throw new Error("A handoff rides a delegate into a node: pass node as well.");
			return {};
		}
		if (input.role !== "background") throw new Error("Everything sent into a node is background: a frontline Worker cannot be delegated into one.");
		const caller = agentOf(ctx);
		const standing = await standingAnywhere(caller);
		const record = standing?.record ?? (await records.held(caller));
		const node = requireRunning(requireNode(record, input.node));
		const from = standing?.node ?? null;
		const given = input.handoff;
		const at = now();
		const shared = isSharedTarget(input.workspace);
		const storedOf = async (): Promise<StoredHandoff | null> => {
			if (from !== null && from.id !== node.id) {
				const carried = carriedAlongEdge(record, from, node, given, shared, caller, at);
				await draw(tend, await records.write(withEdge(record, from, node, "spawned", null)));
				return carried;
			}
			if (given === undefined) return null;
			const stored = isNamedOnly(given) ? storedByName(storeOf(record.owner), node, given.name) : storedFromHome(record, node, given, caller, at);
			if (stored.inject === "workspace" && shared) throw new Error(handoffSentences.shared(stored.name));
			return stored;
		};
		const stored = await storedOf();
		if (stored === null) return { node: node.id };
		storeOf(record.owner).reserve(stored.id);
		await linkHandoff(record.owner, stored);
		const goal = input.goal === undefined || stored.inject === "mail" ? input.goal : `${input.goal}\n\n${briefSection(record.owner, stored)}`;
		return { node: node.id, ...opt("goal", goal), handoff: stored.id };
	};

	/** The artefact a landed launch carries reaches its session before it enters (R3.9): files into an isolated checkout at the edge's path, a mail section otherwise; a shared or foreign checkout is never written — the stored path is mailed instead. */
	const deliverOnLanding = async (tend: Tend<Region, Card>, owner: string, id: string, session: string, workspace: WorkerWorkspace | undefined): Promise<void> => {
		const store = storeOf(owner);
		const stored = store.read(id);
		if (stored === null || stored.deliveredTo !== undefined) return;
		const isCopied = (): boolean => isIsolated(workspace) && stored.path !== undefined && copyQuietly(store, id, workspace.cwd, stored.path) !== null;
		const howLanded = async (): Promise<Delivered["how"]> => {
			if (stored.inject === "prompt") return "prompt";
			if (stored.inject === "workspace" && isCopied()) return "workspace";
			await tend.sessions.send({ id: session, body: sectionOf(stored, join(store.directory(id), "files")) });
			return "mail";
		};
		const delivered = store.deliver(id, { session, at: now(), how: await howLanded() });
		if (delivered !== null) await records.update(owner, (held) => withHandoff(held, ledgerEntry(delivered)));
	};

	/** Launched Workers whose recipe names a node they have not passed through, standing here: each entered once, its handoff delivered first. */
	const enterArrivals = async (tend: Tend<Region, Card>, ctx: Standing, entries: readonly RosterEntry[], isHere: (id: string) => boolean): Promise<string[]> => {
		const bound = entries.flatMap((entry) => boundForNode(entry, isHere));
		if (bound.length === 0) return [];
		const all = await records.all();
		const arrivals = bound.flatMap((each) => {
			const record = recordFor(all, each.supervisor, each.target);
			const node = record === undefined ? null : nodeOf(record, each.target);
			if (record === undefined || node === null || hasPassed(record, each.session) || !isRunning(node)) return [];
			return [{ owner: record.owner, node, session: each.session, handoff: each.handoff, workspace: each.workspace }];
		});
		const landed: string[] = [];
		for (const arrival of arrivals) {
			if (arrival.handoff !== undefined) await quietly(deliverOnLanding(tend, arrival.owner, arrival.handoff, arrival.session, arrival.workspace));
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
		enterArrivals(tend, ctx, (await io.roster.entries()).filter((entry) => entry.sessionId === launched.sessionId), () => true);

	/** A session standing in a node comes home before its archive: the daemon refuses `archive` on a session another context holds — only `move` has the owner door — so the stay closes as dismissed and the ordinary archive follows in Workers. False when the session stands in no node. */
	const comeHome = async (tend: Tend<Region, Card>, ctx: ActionProps, sessionId: string): Promise<boolean> => {
		const standing = await standingAnywhere(sessionId);
		if (standing === null) return false;
		const caller = callerOf(ctx.caller);
		if (caller.kind === "agent") {
			const entry = (await io.roster.entries()).find((candidate) => candidate.archived !== true && candidate.sessionId === sessionId);
			if (entry === undefined || entry.role !== "background" || entry.supervisor !== caller.sessionId) throw new Error("A Worker supervisor can dismiss only its own direct background child.");
		}
		const { record, node } = standing;
		const at = now();
		await tend.sessions.move(sessionId, io.home);
		await draw(tend, await records.update(record.owner, (held) => closeStay(withNode(held, node.id, (current) => left(current, sessionId, at, undefined, "dismissed")), node.id, sessionId, at, null)));
		return true;
	};

	/** Every session standing in one of an owner's nodes — the owner and the sub-workers it sent in. */
	const standingUnder = async (owner: string): Promise<string[]> => ((await records.read(owner))?.nodes ?? []).flatMap((node) => [...node.occupants]);

	return { enter, delegating, land, landed, comeHome, standingUnder };
};
