// requests.ts — how one context asks another for work, never by calling it.
//
// Context A's code opens a durable request in B's inbox; B's own tick reads
// what is pending and settles it; A's tick reads the answer back and forgets
// it. One directory per receiving context, one JSON per request, idempotent
// by id, alive across restarts. Internal plumbing: no action ever hands a
// request to an agent — the agent-facing tools are built on it.

import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import { isRecord, isTimestamp } from "./decode";
import { loadDurableFileSync, saveDurableFileSync } from "./durable-file";
import { isMissing, stateRoot } from "./private-state";

export type Outcome<R> =
	| { state: "pending" }
	| { state: "settled"; result: R; at: string }
	| { state: "refused"; refusal: string; at: string };

export type Request<I = unknown, R = unknown> = {
	id: string;
	kind: string;
	from: string;
	to: string;
	input: I;
	openedAt: string;
	outcome: Outcome<R>;
};

export type Answer<R> = { result: R } | { refusal: string };

const ID = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
const NAME = /^[a-z][a-z0-9-]{0,63}$/;

const isName = (value: unknown): value is string => typeof value === "string" && NAME.test(value);
const isId = (value: unknown): value is string => typeof value === "string" && ID.test(value);

const isOutcome = (value: unknown): value is Outcome<unknown> => {
	if (!isRecord(value)) return false;
	if (value.state === "pending") return Object.keys(value).length === 1;
	if (value.state === "settled") return "result" in value && isTimestamp(value.at);
	if (value.state === "refused") return typeof value.refusal === "string" && isTimestamp(value.at);
	return false;
};

const decode = (path: string) => (raw: unknown): Request => {
	const invalid = () => new Error(`The request at ${path} does not read as one.`);
	if (!isRecord(raw)) throw invalid();
	if (!isId(raw.id) || !isName(raw.kind) || !isName(raw.from) || !isName(raw.to) || !isTimestamp(raw.openedAt) || !isOutcome(raw.outcome)) throw invalid();
	return { id: raw.id, kind: raw.kind, from: raw.from, to: raw.to, input: raw.input, openedAt: raw.openedAt, outcome: raw.outcome };
};

const isPending = (request: Request): boolean => request.outcome.state === "pending";
const byOpening = (a: Request, b: Request): number => a.openedAt.localeCompare(b.openedAt) || a.id.localeCompare(b.id);
const isRequestFile = (name: string): boolean => name.endsWith(".json");

const outcomeOf = <R>(answer: Answer<R>, at: string): Outcome<R> =>
	"refusal" in answer ? { state: "refused", refusal: answer.refusal, at } : { state: "settled", result: answer.result, at };

/** `$XDG_STATE_HOME/tend/requests` — every context's inbox stands beside the others here. */
export const requestsRoot = (environment: Readonly<Record<string, string | undefined>> = process.env): string => stateRoot(environment, "requests");

export type Inbox = ReturnType<typeof requests>;

/** The inbox of the context `to` — opened by anyone, read and settled by `to`'s own tick. */
export const requests = (to: string, options: { root?: string; now?: () => string } = {}) => {
	if (!isName(to)) throw new Error(`A request goes to a context by its id; "${to}" is not one.`);
	const root = options.root ?? requestsRoot();
	const now = options.now ?? (() => new Date().toISOString());
	const directory = join(root, to);
	const file = (id: string) => join(directory, `${id}.json`);
	const read = (id: string): Request | null => {
		const loaded = loadDurableFileSync<Request | null>(file(id), { decode: decode(file(id)), missing: () => null });
		if (!loaded.ok) throw loaded.cause;
		return loaded.value;
	};
	/** The files in the inbox; an inbox nobody has written to holds none. */
	const names = (): string[] => {
		try {
			return readdirSync(directory);
		} catch (error) {
			if (isMissing(error)) return [];
			throw error;
		}
	};
	const entries = (): Request[] =>
		names().filter(isRequestFile).flatMap((name) => {
			const held = read(name.slice(0, -".json".length));
			return held === null ? [] : [held];
		}).sort(byOpening);
	const ofKind = (kind: string): Request[] => entries().filter((request) => request.kind === kind);
	const held = (id: string): Request => {
		if (!isId(id)) throw new Error(`"${id}" is not a request id.`);
		const request = read(id);
		if (request === null) throw new Error(`No request "${id}" stands in ${to}'s inbox.`);
		return request;
	};
	return {
		/** Open a request; the same id opened again answers the one that stands, unchanged. */
		open: <I>(kind: string, input: I, by: { id: string; from: string }): Request<I> => {
			if (!isName(kind)) throw new Error(`"${kind}" is not a request kind.`);
			if (!isName(by.from)) throw new Error(`A request comes from a context by its id; "${by.from}" is not one.`);
			if (!isId(by.id)) throw new Error(`"${by.id}" is not a request id.`);
			const standing = read(by.id);
			if (standing !== null && standing.kind !== kind) throw new Error(`Request "${by.id}" in ${to}'s inbox is a ${standing.kind}, not a ${kind}.`);
			if (standing !== null) return standing as Request<I>;
			const request: Request<I> = { id: by.id, kind, from: by.from, to, input, openedAt: now(), outcome: { state: "pending" } };
			saveDurableFileSync(file(by.id), request);
			return request;
		},
		/** Every request of a kind still waiting for an answer, oldest first. */
		pending: <I>(kind: string): Request<I>[] => ofKind(kind).filter(isPending) as Request<I>[],
		/** Every request of a kind that stands, answered or not, oldest first. */
		opened: <I, R = unknown>(kind: string): Request<I, R>[] => ofKind(kind) as Request<I, R>[],
		/** Answer a pending request — once. */
		settle: <R>(id: string, answer: Answer<R>): Request<unknown, R> => {
			const standing = held(id);
			if (!isPending(standing)) throw new Error(`Request "${id}" in ${to}'s inbox is already ${standing.outcome.state}.`);
			const settled: Request<unknown, R> = { ...standing, outcome: outcomeOf(answer, now()) };
			saveDurableFileSync(file(id), settled);
			return settled;
		},
		/** The request as it stands, or null once forgotten or never opened. */
		status: <I, R = unknown>(id: string): Request<I, R> | null => (isId(id) ? (read(id) as Request<I, R> | null) : null),
		/** Take a request off the inbox, its backup with it; forgetting nothing is fine. */
		forget: (id: string): void => {
			if (!isId(id)) return;
			rmSync(file(id), { force: true });
			rmSync(`${file(id)}.bak`, { force: true });
		},
	};
};
