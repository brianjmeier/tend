
import type { StationRequest } from "tend";

import { isRecord } from "./decode";
import { validRefs } from "./delegation-admission";
import { messageOf } from "./errors";
import { isStillPending, settleOnce, type Answer, type Held, type RequestPass } from "./request-pass";
import type { RosterEntry, WorkerLaunchRef } from "./worker-roster";

export const DELEGATE = "delegate";

export type Delegation = {
	role: "frontline";
	goal: string;
	/** The person's own words for the worker, said after the goal as their
	 *  own turn; the goal is the asking station's. */
	instruction?: string;
	refs: WorkerLaunchRef[];
	workspace: { mode: "isolated"; repository: string; branch: string } | { mode: "conversation" };
	program?: string;
	model?: string;
	thinkingLevel?: string;
	/** Present for a small ticket: Workers queues it to an open batch Worker on this project and repository. */
	batch?: { project: string };
};

export type Launched = { slot: string };

const isWord = (value: unknown): value is string => typeof value === "string" && value !== "";
const isRef = (value: unknown): value is WorkerLaunchRef => isRecord(value) && isWord(value.kind) && isWord(value.id);
const isWorkspace = (value: unknown): value is Delegation["workspace"] =>
	isRecord(value) && (value.mode === "conversation"
		? Object.keys(value).length === 1
		: value.mode === "isolated" && isWord(value.repository) && isWord(value.branch));
const isAbsentOrWord = (value: unknown): boolean => value === undefined || isWord(value);
const isBatch = (value: unknown): boolean => value === undefined || (isRecord(value) && isWord(value.project) && Object.keys(value).length === 1);
const isDelegation = (value: unknown): value is Delegation =>
	isRecord(value) && value.role === "frontline" && isWord(value.goal) && Array.isArray(value.refs) && value.refs.every(isRef) && isWorkspace(value.workspace)
	&& isAbsentOrWord(value.instruction) && isAbsentOrWord(value.program) && isAbsentOrWord(value.model) && isAbsentOrWord(value.thinkingLevel) && isBatch(value.batch);

const decodeDelegation = (raw: unknown): Delegation => {
	if (!isDelegation(raw)) throw new Error("Invalid delegate request.");
	return raw;
};
const isLaunched = (value: unknown): value is Launched => isRecord(value) && isWord(value.slot);

/** The refs a delegate request asks for: a station's as it stamped them, any
 *  other sender's as a caller's, which never name a project. */
export const refsAsked = (request: Held<Delegation, Launched>): WorkerLaunchRef[] =>
	request.from.kind === "station" ? request.input.refs : validRefs(request.input.refs);

export const withDelegation = (request: StationRequest): Held<Delegation, Launched> => ({ ...request, input: decodeDelegation(request.input) }) as Held<Delegation, Launched>;

export type Standing =
	| { state: "pending"; id: string }
	| { state: "refused"; id: string; refusal: string }
	| { state: "launched"; id: string; slot: string; entry: RosterEntry | null };

const newestOf = (slot: string, entries: readonly RosterEntry[], followed: ReadonlySet<string> = new Set()): RosterEntry | null => {
	const entry = entries.find((candidate) => candidate.slot === slot) ?? null;
	const replacement = entries.filter((candidate) => candidate.retryOf === slot && !followed.has(candidate.slot)).at(-1);
	return replacement === undefined ? entry : newestOf(replacement.slot, entries, new Set([...followed, slot]));
};

const standingOf = (request: StationRequest, entries: readonly RosterEntry[]): Standing => {
	const { outcome } = request;
	if (outcome.state === "pending") return { state: "pending", id: request.id };
	if (outcome.state === "refused") return { state: "refused", id: request.id, refusal: outcome.refusal };
	const slot = isLaunched(outcome.result) ? outcome.result.slot : null;
	if (slot === null) return { state: "refused", id: request.id, refusal: "Workers answered without a slot." };
	return { state: "launched", id: request.id, slot, entry: newestOf(slot, entries) };
};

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

/** A launch answers its slot, or null to leave the request pending for a later pass. */
export type Launch = (request: Held<Delegation, Launched>) => Promise<Launched | null>;

const answerOf = async (pending: StationRequest, launch: Launch): Promise<Answer<Launched> | null> => {
	try {
		const launched = await launch(withDelegation(pending));
		return launched === null ? null : { result: launched };
	}
	catch (error) { return { refusal: messageOf(error) }; }
};

export type Unwanted = { id: string; slot: string; refusal: string | null };

const answered = async (pass: RequestPass, pending: StationRequest, launch: Launch): Promise<Unwanted | null> => {
	if (!(await isStillPending(pass.tend.requests, pending.id))) return null;
	const answer = await answerOf(pending, launch);
	if (answer === null) return null;
	if (await settleOnce(pass.tend.requests, pending.id, answer)) return null;
	if (!("result" in answer)) return null;
	const [standing] = (await pass.tend.requests.list({ id: pending.id })).requests;
	if (standing?.outcome.state === "settled") return null;
	return { id: pending.id, slot: answer.result.slot, refusal: standing?.outcome.state === "refused" ? standing.outcome.refusal : null };
};

export const launchRequested = async (pass: RequestPass, launch: Launch): Promise<Unwanted[]> => {
	const unwanted: Unwanted[] = [];
	for (const pending of pass.ctx.requests.filter((request) => request.kind === DELEGATE)) {
		const stray = await answered(pass, pending, launch);
		if (stray !== null) unwanted.push(stray);
	}
	return unwanted;
};
