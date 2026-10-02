// delegate-requests.ts — one station asks Workers for a Worker: a `delegate`
// request to Workers (tend.requests, SDK-08). Workers' own pass launches the
// Worker as its own — the clone, the roster, the lifecycle are Workers' — and
// settles the request with the slot it stands in; the asking station reads
// the slot back off `ctx.asked` and finds the session through Workers' roster.
// Internal plumbing: no action hands a request to an agent.

import type { StationRequest } from "tend";

import { isRecord } from "./decode";
import { messageOf } from "./errors";
import { isStillPending, settleOnce, type Answer, type Held, type RequestPass } from "./request-pass";
import type { RosterEntry, WorkerLaunchRef } from "./worker-roster";

export const DELEGATE = "delegate";

/** What the asking station wants launched: the goal is the whole brief; the refs are what the Worker is on. */
export type Delegation = {
	role: "frontline";
	goal: string;
	refs: WorkerLaunchRef[];
	workspace: { mode: "isolated"; repository: string; branch: string } | { mode: "conversation" };
};

/** Workers' answer: the roster slot the Worker stands in. */
export type Launched = { slot: string };

const isWord = (value: unknown): value is string => typeof value === "string" && value !== "";
const isRef = (value: unknown): value is WorkerLaunchRef => isRecord(value) && isWord(value.kind) && isWord(value.id);
const isWorkspace = (value: unknown): value is Delegation["workspace"] =>
	isRecord(value) && (value.mode === "conversation"
		? Object.keys(value).length === 1
		: value.mode === "isolated" && isWord(value.repository) && isWord(value.branch));
const isDelegation = (value: unknown): value is Delegation =>
	isRecord(value) && value.role === "frontline" && isWord(value.goal) && Array.isArray(value.refs) && value.refs.every(isRef) && isWorkspace(value.workspace);

const decodeDelegation = (raw: unknown): Delegation => {
	if (!isDelegation(raw)) throw new Error("Invalid delegate request.");
	return raw;
};
const isLaunched = (value: unknown): value is Launched => isRecord(value) && isWord(value.slot);

export const withDelegation = (request: StationRequest): Held<Delegation, Launched> => ({ ...request, input: decodeDelegation(request.input) }) as Held<Delegation, Launched>;

/** The launched Worker's session, as the asking station reads it off Workers' roster by the slot the request settled to. */
export type Standing =
	| { state: "pending"; id: string }
	| { state: "refused"; id: string; refusal: string }
	| { state: "launched"; id: string; slot: string; entry: RosterEntry | null };

const standingOf = (request: StationRequest, entries: readonly RosterEntry[]): Standing => {
	const { outcome } = request;
	if (outcome.state === "pending") return { state: "pending", id: request.id };
	if (outcome.state === "refused") return { state: "refused", id: request.id, refusal: outcome.refusal };
	const slot = isLaunched(outcome.result) ? outcome.result.slot : null;
	if (slot === null) return { state: "refused", id: request.id, refusal: "Workers answered without a slot." };
	return { state: "launched", id: request.id, slot, entry: entries.find((entry) => entry.slot === slot) ?? null };
};

/** The asking station's side: open a request by id, and read where each
 *  stands off its own `ctx.asked`. A request opened or forgotten on this
 *  activation counts at once, before the next pass's props carry it. */
/** `now` stamps a request opened on this activation until the next pass's props carry it. */
export const delegations = (to: string, now: () => string) => {
	const opened = new Map<string, StationRequest>();
	const forgotten = new Set<string>();
	return {
		open: async (pass: RequestPass, id: string, delegation: Delegation): Promise<void> => {
			await pass.tend.requests.open({ to, kind: DELEGATE, input: delegation, id });
			opened.set(id, { id, from: { kind: "station", stationId: pass.ctx.id }, to, kind: DELEGATE, input: delegation, openedAt: now(), outcome: { state: "pending" } });
			forgotten.delete(id);
		},
		standing: (pass: RequestPass, entries: readonly RosterEntry[]): Standing[] => {
			const asked = pass.ctx.asked.filter((request) => request.to === to && request.kind === DELEGATE);
			const known = new Set(asked.map((request) => request.id));
			for (const id of opened.keys()) if (known.has(id)) opened.delete(id);
			for (const id of forgotten) if (!known.has(id)) forgotten.delete(id);
			return [...asked, ...opened.values()].filter((request) => !forgotten.has(request.id)).map((request) => standingOf(request, entries));
		},
		forget: async (pass: RequestPass, id: string): Promise<void> => {
			await pass.tend.requests.forget({ id });
			opened.delete(id);
			forgotten.add(id);
		},
	};
};

const answerOf = async (pending: StationRequest, launch: (request: Held<Delegation, Launched>) => Promise<Launched>): Promise<Answer<Launched>> => {
	try { return { result: await launch(withDelegation(pending)) }; }
	catch (error) { return { refusal: messageOf(error) }; }
};

/** A Worker launched for a request that another hand answered while it
 *  launched — the person's Refuse, or the person dropped it. The answer that
 *  stands is theirs; the Worker is Workers' own, and its caller says so. */
export type Unwanted = { id: string; slot: string; refusal: string | null };

/** One request answered, unless another pass — or the person's Refuse — answered it first: that answer stands, and this one is a no-op. Answers the Worker it launched when that other answer was not the same Worker (WC-13's second pass is). */
const answered = async (pass: RequestPass, pending: StationRequest, launch: (request: Held<Delegation, Launched>) => Promise<Launched>): Promise<Unwanted | null> => {
	if (!(await isStillPending(pass.tend.requests, pending.id))) return null;
	const answer = await answerOf(pending, launch);
	if (await settleOnce(pass.tend.requests, pending.id, answer)) return null;
	if (!("result" in answer)) return null;
	const [standing] = (await pass.tend.requests.list({ id: pending.id })).requests;
	if (standing?.outcome.state === "settled") return null;
	return { id: pending.id, slot: answer.result.slot, refusal: standing?.outcome.state === "refused" ? standing.outcome.refusal : null };
};

/** Workers' side: every delegate request waiting for this station is launched on this pass and settled with its slot, or refused with the reason — one at a time, oldest first. The launch is idempotent on the request's id (WC-13), so a request replayed after a crash, or read pending by two passes at once, answers with the one Worker it started. Answers the Workers launched for a request the person refused, or dropped, while it launched: the launch was already under way, so the caller says where each stands. */
export const launchRequested = async (pass: RequestPass, launch: (request: Held<Delegation, Launched>) => Promise<Launched>): Promise<Unwanted[]> => {
	const unwanted: Unwanted[] = [];
	for (const pending of pass.ctx.requests.filter((request) => request.kind === DELEGATE)) {
		const stray = await answered(pass, pending, launch);
		if (stray !== null) unwanted.push(stray);
	}
	return unwanted;
};
