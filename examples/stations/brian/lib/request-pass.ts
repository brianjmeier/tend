
import type { StationRequest, StationProps, Tend } from "tend";

import { clipMiddle } from "./text";

type Verbs = Pick<Tend["requests"], "open" | "settle" | "forget" | "list">;

export type RequestPass = {
	tend: { requests: Verbs };
	ctx: Pick<StationProps, "id" | "requests" | "asked">;
};

export type Outcome<R> =
	| { state: "pending" }
	| { state: "settled"; result: R; at: string }
	| { state: "refused"; refusal: string; at: string };

export type Held<I, R = unknown> = Omit<StationRequest, "input" | "outcome"> & { input: I; outcome: Outcome<R> };

export type Answer<R> = { result: R } | { refusal: string };

const REFUSAL_MAX = 1000;
const REFUSAL_HEAD = 300;

export const answerFor = <R>(answer: Answer<R>): { result: R } | { refusal: string } => {
	if (!("refusal" in answer)) return { result: answer.result };
	const line = answer.refusal.replace(/\s*[\r\n\u0085\u2028\u2029]+\s*/g, " ").trim() || "Refused.";
	return { refusal: clipMiddle(line, REFUSAL_MAX, REFUSAL_HEAD) };
};

export const isStillPending = async (verbs: Verbs, id: string): Promise<boolean> => {
	const { requests } = await verbs.list({ id });
	return requests.some((request) => request.id === id && request.outcome.state === "pending");
};

export const settleOnce = async <R>(verbs: Verbs, id: string, answer: Answer<R>): Promise<boolean> => {
	try {
		await verbs.settle({ id, ...answerFor(answer) });
		return true;
	} catch (error) {
		if (await isStillPending(verbs, id)) throw error;
		return false;
	}
};

export const requestsOf = (pass: RequestPass, to: string, kind: string): StationRequest[] => {
	const seen = new Map<string, StationRequest>();
	const visible = pass.ctx.id === to ? [...pass.ctx.requests, ...pass.ctx.asked] : pass.ctx.asked;
	for (const request of visible) if (request.to === to && request.kind === kind && !seen.has(request.id)) seen.set(request.id, request);
	return [...seen.values()];
};

export const refuseUnread = async (pass: RequestPass, reads: readonly string[], name: string): Promise<void> => {
	for (const request of pass.ctx.requests) {
		if (reads.includes(request.kind)) continue;
		await settleOnce(pass.tend.requests, request.id, { refusal: `${name} reads no ${request.kind} requests.` });
	}
};
