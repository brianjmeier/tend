// delegate-requests.ts — one context asks Workers for a Worker: a `delegate`
// request in Workers' inbox (lib/requests). Workers' own tick launches the
// Worker as its own — the clone, the roster, the lifecycle are Workers' —
// and settles the request with the slot it stands in; the asking context
// reads the slot back and finds the session through Workers' roster. Internal
// plumbing: no action hands a request to an agent.

import { isRecord } from "./decode";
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
const isRef = (value: unknown): value is WorkerLaunchRef => isRecord(value) && isWord(value.kind) && isWord(value.id);
const isIsolatedWorkspace = (value: unknown): value is Delegation["workspace"] =>
	isRecord(value) && value.mode === "isolated" && isWord(value.repository) && isWord(value.branch);
const isDelegation = (value: unknown): value is Delegation =>
	isRecord(value) && value.role === "frontline" && isWord(value.goal) && Array.isArray(value.refs) && value.refs.every(isRef) && isIsolatedWorkspace(value.workspace);

const decodeDelegation = (raw: unknown): Delegation => {
	if (!isDelegation(raw)) throw new Error("Invalid delegate request.");
	return raw;
};
const isLaunched = (value: unknown): value is Launched => isRecord(value) && isWord(value.slot);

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

const isStillPending = (inbox: Inbox, id: string): boolean => inbox.status(id)?.outcome.state === "pending";

/** One request answered, unless another tick answered it first: that answer stands, and this one is a no-op. */
const answered = async (inbox: Inbox, pending: Request, launch: (request: Request<Delegation, Launched>) => Promise<Launched>): Promise<void> => {
	if (!isStillPending(inbox, pending.id)) return;
	const answer = await answerOf(pending, launch);
	if (isStillPending(inbox, pending.id)) inbox.settle(pending.id, answer);
};

/** Workers' side: every pending request is launched on this tick and settled with its slot, or refused with the reason — one at a time, oldest first. The launch is idempotent on the request's id (WC-13), so a request replayed after a crash, or read pending by two ticks at once, answers with the one Worker it started. */
export const launchRequested = async (inbox: Inbox, launch: (request: Request<Delegation, Launched>) => Promise<Launched>): Promise<void> => {
	for (const pending of inbox.pending(DELEGATE)) await answered(inbox, pending, launch);
};
