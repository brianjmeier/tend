// delegate-requests.ts — one context asks Workers for a Worker: a `delegate`
// request in Workers' inbox (lib/requests). Workers' own tick launches the
// Worker as its own — the clone, the roster, the lifecycle are Workers' —
// and settles the request with the slot it stands in; the asking context
// reads the slot back and finds the session through Workers' roster. Internal
// plumbing: no action hands a request to an agent.

import { messageOf } from "./errors";
import type { Answer, Inbox, Request } from "./requests";
import type { RosterEntry, WorkerLaunchRef } from "./worker-roster";

export const DELEGATE = "delegate";

/** What the asking context wants launched: the goal is the whole brief; the refs are what the Worker is on. */
export type Delegation = {
	role: "frontline";
	goal: string;
	refs: WorkerLaunchRef[];
	workspace: { mode: "isolated"; repository: string; branch: string };
};

/** Workers' answer: the roster slot the Worker stands in. */
export type Launched = { slot: string };

const isWord = (value: unknown): value is string => typeof value === "string" && value !== "";
const isRef = (value: unknown): value is WorkerLaunchRef =>
	typeof value === "object" && value !== null && isWord((value as WorkerLaunchRef).kind) && isWord((value as WorkerLaunchRef).id);

const decodeDelegation = (raw: unknown): Delegation => {
	if (typeof raw !== "object" || raw === null) throw new Error("Invalid delegate request.");
	const item = raw as Record<string, unknown>;
	const workspace = item.workspace as Record<string, unknown> | undefined;
	if (item.role !== "frontline" || !isWord(item.goal) || !Array.isArray(item.refs) || !item.refs.every(isRef) ||
		workspace === undefined || workspace.mode !== "isolated" || !isWord(workspace.repository) || !isWord(workspace.branch)) throw new Error("Invalid delegate request.");
	return item as Delegation;
};
const isLaunched = (value: unknown): value is Launched => typeof value === "object" && value !== null && isWord((value as Launched).slot);

export const withDelegation = (request: Request): Request<Delegation, Launched> => ({ ...request, input: decodeDelegation(request.input) }) as Request<Delegation, Launched>;

/** The launched Worker's session, as the asking context reads it off Workers' roster by the slot the request settled to. */
export type Standing =
	| { state: "pending"; id: string }
	| { state: "refused"; id: string; refusal: string }
	| { state: "launched"; id: string; slot: string; entry: RosterEntry | null };

/** The asking context's side: open a request by id, and read where each stands. */
export const delegations = (inbox: Inbox, from: string) => ({
	open: (id: string, delegation: Delegation): Request<Delegation, Launched> => withDelegation(inbox.open(DELEGATE, delegation, { id, from })),
	standing: (entries: readonly RosterEntry[]): Standing[] =>
		inbox.opened(DELEGATE).filter((request) => request.from === from).map((request) => {
			const { outcome } = request;
			if (outcome.state === "pending") return { state: "pending", id: request.id };
			if (outcome.state === "refused") return { state: "refused", id: request.id, refusal: outcome.refusal };
			const slot = isLaunched(outcome.result) ? outcome.result.slot : null;
			if (slot === null) return { state: "refused", id: request.id, refusal: "Workers answered without a slot." };
			return { state: "launched", id: request.id, slot, entry: entries.find((entry) => entry.slot === slot) ?? null };
		}),
	forget: inbox.forget,
});

const answerOf = async (pending: Request, launch: (request: Request<Delegation, Launched>) => Promise<Launched>): Promise<Answer<Launched>> => {
	try { return { result: await launch(withDelegation(pending)) }; }
	catch (error) { return { refusal: messageOf(error) }; }
};

/** Workers' side: every pending request is launched on this tick and settled with its slot, or refused with the reason — one at a time, oldest first. */
export const launchRequested = async (inbox: Inbox, launch: (request: Request<Delegation, Launched>) => Promise<Launched>): Promise<void> => {
	for (const pending of inbox.pending(DELEGATE)) inbox.settle(pending.id, await answerOf(pending, launch));
};
