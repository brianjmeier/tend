// request-pass.ts — what a protocol over Tend's durable requests
// (tend.requests, SDK-08) is handed on each pass: the context's hand on the
// verbs, and the props the pass was called with. A request's `kind` and
// `input` are the protocol's own; Tend carries them and reads neither.

import type { ContextRequest, StationProps, Tend } from "tend";

/** A context's hand on the request verbs. */
type Verbs = Pick<Tend["requests"], "open" | "settle" | "forget" | "list">;

export type RequestPass = {
	tend: { requests: Verbs };
	ctx: Pick<StationProps, "id" | "requests" | "asked">;
};

export type Outcome<R> =
	| { state: "pending" }
	| { state: "settled"; result: R; at: string }
	| { state: "refused"; refusal: string; at: string };

/** A request whose input the protocol decoded as `I`, answered with `R`. */
export type Held<I, R = unknown> = Omit<ContextRequest, "input" | "outcome"> & { input: I; outcome: Outcome<R> };

export type Answer<R> = { result: R } | { refusal: string };

/** A refusal is one line of at most this many characters (the verb's bound). */
const REFUSAL_MAX = 1000;

/** The verb takes one line; an error's message may run to several. */
export const answerFor = <R>(answer: Answer<R>): { result: R } | { refusal: string } => {
	if (!("refusal" in answer)) return { result: answer.result };
	const line = answer.refusal.replace(/\s*[\r\n\u0085\u2028\u2029]+\s*/g, " ").trim() || "Refused.";
	return { refusal: line.length <= REFUSAL_MAX ? line : `${line.slice(0, REFUSAL_MAX - 1)}…` };
};

/** Whether a request still waits for an answer as the daemon holds it now —
 *  not as this pass's props read it: the person may have refused it by hand
 *  meanwhile, or another pass answered it. */
export const isStillPending = async (verbs: Verbs, id: string): Promise<boolean> => {
	const { requests } = await verbs.list({ id });
	return requests.some((request) => request.id === id && request.outcome.state === "pending");
};

/** Answer a request unless it was answered meanwhile — by the person's
 *  Refuse, or another pass: that answer stands, this one is dropped, and the
 *  pass goes on. Answers whether this answer is the one that stands; any
 *  other failure, with the request still waiting, is thrown. */
export const settleOnce = async <R>(verbs: Verbs, id: string, answer: Answer<R>): Promise<boolean> => {
	try {
		await verbs.settle({ id, ...answerFor(answer) });
		return true;
	} catch (error) {
		if (await isStillPending(verbs, id)) throw error;
		return false;
	}
};

/** What this context sees of the requests of one kind addressed to `to`:
 *  those still waiting for it when it is `to`, and those it asked either way. */
export const requestsOf = (pass: RequestPass, to: string, kind: string): ContextRequest[] => {
	const seen = new Map<string, ContextRequest>();
	const visible = pass.ctx.id === to ? [...pass.ctx.requests, ...pass.ctx.asked] : pass.ctx.asked;
	for (const request of visible) if (request.to === to && request.kind === kind && !seen.has(request.id)) seen.set(request.id, request);
	return [...seen.values()];
};

/** A context's last word on what waits for it: every request of a kind none
 *  of its protocols reads is refused, saying so, so a stray or mistaken ask
 *  never holds the context's room for good. Run after the protocols this
 *  pass, over the same props. */
export const refuseUnread = async (pass: RequestPass, reads: readonly string[], name: string): Promise<void> => {
	for (const request of pass.ctx.requests) {
		if (reads.includes(request.kind)) continue;
		await settleOnce(pass.tend.requests, request.id, { refusal: `${name} reads no ${request.kind} requests.` });
	}
};
