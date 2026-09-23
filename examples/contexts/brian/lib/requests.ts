// requests.ts — how one context asks another for work, never by calling it:
// the setup's request API, now an adapter over Tend's durable requests
// (tend.requests.*, SDK-08). The protocols that stand on it
// (delegate-requests, babysit) keep the API they were written against; this
// file goes once each of them calls the verb and reads the props itself.
//
// Reads come synchronously from the pass's props — `ctx.requests` (what still
// waits for this context) and `ctx.asked` (what it opened). Writes answer at
// once with the request as it will stand, and queue the verb call; the pass
// that made them flushes the queue — `await inbox.flush()`, or the end of a
// `withRequests(...)` run — so a request is durable at the daemon's commit.
//
// One migration step rides the reads: a request the old on-disk queue still
// holds under `$XDG_STATE_HOME/tend/requests/<to>/` is re-opened through the
// verb by its sender, under the same id, and answered through the verb by
// its receiver when the file carries the answer; each file is removed once
// the daemon holds what it said.

import { AsyncLocalStorage } from "node:async_hooks";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import type { ContextRequest, MessageAuthor } from "tend";

import { isRecord, isTimestamp } from "./decode";
import { loadDurableFileSync } from "./durable-file";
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

/** What a pass hands the adapter: the context's hand on the verbs and the
 *  props it was called with. */
export type RequestSource = {
	tend: {
		requests: {
			open(input: { to: string; kind: string; input: unknown; id?: string }): Promise<{ id: string }>;
			settle(input: { id: string; result: unknown } | { id: string; refusal: string }): Promise<void>;
			forget(input: { id: string }): Promise<void>;
		};
	};
	ctx: { id: string; requests: readonly ContextRequest[]; asked: readonly ContextRequest[] };
	/** Where the old on-disk queue stood; `requestsRoot()` unless a test says. */
	root?: string;
	now?: () => string;
};

const ID = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
const NAME = /^[a-z][a-z0-9-]{0,63}$/;
/** A refusal is one line of at most this many characters (the verb's bound). */
const REFUSAL_MAX = 1000;

const isName = (value: unknown): value is string => typeof value === "string" && NAME.test(value);
const isId = (value: unknown): value is string => typeof value === "string" && ID.test(value);

const isOutcome = (value: unknown): value is Outcome<unknown> => {
	if (!isRecord(value)) return false;
	if (value.state === "pending") return Object.keys(value).length === 1;
	if (value.state === "settled") return "result" in value && isTimestamp(value.at);
	if (value.state === "refused") return typeof value.refusal === "string" && isTimestamp(value.at);
	return false;
};

const decodeFile = (path: string) => (raw: unknown): Request => {
	const invalid = () => new Error(`The request at ${path} does not read as one.`);
	if (!isRecord(raw)) throw invalid();
	if (!isId(raw.id) || !isName(raw.kind) || !isName(raw.from) || !isName(raw.to) || !isTimestamp(raw.openedAt) || !isOutcome(raw.outcome)) throw invalid();
	return { id: raw.id, kind: raw.kind, from: raw.from, to: raw.to, input: raw.input, openedAt: raw.openedAt, outcome: raw.outcome };
};

const isPending = (request: Request): boolean => request.outcome.state === "pending";

/** The sender as the old API named it: a context by its id. */
const fromOf = (author: MessageAuthor): string =>
	author.kind === "context" ? author.contextId : author.kind === "agent" ? `session:${author.sessionId}` : "user";

const legacyOf = (request: ContextRequest): Request => ({
	id: request.id,
	kind: request.kind,
	from: fromOf(request.from),
	to: request.to,
	input: request.input,
	openedAt: request.openedAt,
	outcome: request.outcome as Outcome<unknown>,
});

const outcomeOf = <R>(answer: Answer<R>, at: string): Outcome<R> =>
	"refusal" in answer ? { state: "refused", refusal: answer.refusal, at } : { state: "settled", result: answer.result, at };

/** The verb takes one line; an error's message may run to several. */
const oneLine = (refusal: string): string => {
	const line = refusal.replace(/\s*[\r\n\u0085\u2028\u2029]+\s*/g, " ").trim() || "Refused.";
	return line.length <= REFUSAL_MAX ? line : `${line.slice(0, REFUSAL_MAX - 1)}…`;
};

const answerFor = <R>(answer: Answer<R>): { result: R } | { refusal: string } =>
	"refusal" in answer ? { refusal: oneLine(answer.refusal) } : { result: answer.result };

/** `$XDG_STATE_HOME/tend/requests` — where the old queue kept every context's requests. */
export const requestsRoot = (environment: Readonly<Record<string, string | undefined>> = process.env): string => stateRoot(environment, "requests");

/** One pass's writes: answered at once, committed at the flush. */
type Pass = {
	/** What this pass wrote over the props: a request as it now stands, or null once forgotten. */
	overlay: Map<string, Request | null>;
	queue: Array<() => Promise<unknown>>;
	/** The old queue's directories this pass already read. */
	primed: Set<string>;
};

const passes = new WeakMap<RequestSource, Pass>();
const passOf = (source: RequestSource): Pass => {
	let pass = passes.get(source);
	if (pass === undefined) passes.set(source, (pass = { overlay: new Map(), queue: [], primed: new Set() }));
	return pass;
};

const ambient = new AsyncLocalStorage<RequestSource>();

const flushPass = async (source: RequestSource): Promise<void> => {
	const pass = passOf(source);
	while (pass.queue.length > 0) {
		const next = pass.queue.shift()!;
		await next();
	}
};

/** Run a pass with its props bound: `requests(to)` inside reads them, and
 *  every write the pass made is committed through the verbs when it ends —
 *  a failed pass included, so what it decided before failing still lands. */
export const withRequests = async <T>(source: RequestSource, run: () => Promise<T>): Promise<T> => {
	let outcome: { ok: true; value: T } | { ok: false; error: unknown };
	try {
		outcome = { ok: true, value: await ambient.run(source, run) };
	} catch (error) {
		outcome = { ok: false, error };
	}
	await flushPass(source);
	if (!outcome.ok) throw outcome.error;
	return outcome.value;
};

export type Inbox = ReturnType<typeof requests>;

/** The requests addressed to `to`, as this context sees them: what waits for
 *  it when it is `to`, and what it asked of `to` either way. Bound to the
 *  pass given here, or to the one `withRequests` runs. */
export const requests = (to: string, bound?: RequestSource) => {
	if (!isName(to)) throw new Error(`A request goes to a context by its id; "${to}" is not one.`);
	const source = (): RequestSource => {
		const held = bound ?? ambient.getStore();
		if (held === undefined) throw new Error(`The requests to ${to} are read inside withRequests({ tend, ctx }, …); nothing binds them here.`);
		return held;
	};
	const now = () => source().now?.() ?? new Date().toISOString();

	/** The old queue's files for `to`, read once per pass: a sender re-opens its
	 *  own through the verb; a receiver answers through the verb what a file
	 *  says was answered. */
	const prime = (held: RequestSource, pass: Pass): void => {
		const directory = join(held.root ?? requestsRoot(), to);
		if (pass.primed.has(directory)) return;
		pass.primed.add(directory);
		let names: string[];
		try {
			names = readdirSync(directory).filter((name) => name.endsWith(".json"));
		} catch (error) {
			if (isMissing(error)) return;
			throw error;
		}
		const me = held.ctx.id;
		for (const name of names.sort()) {
			const path = join(directory, name);
			const loaded = loadDurableFileSync<Request | null>(path, { decode: decodeFile(path), missing: () => null });
			if (!loaded.ok) throw loaded.cause;
			const file = loaded.value;
			if (file === null) continue;
			const remove = async () => {
				rmSync(path, { force: true });
				rmSync(`${path}.bak`, { force: true });
			};
			const asked = held.ctx.asked.find((request) => request.id === file.id);
			const waiting = held.ctx.requests.find((request) => request.id === file.id);
			if (file.from === me && asked === undefined) {
				pass.overlay.set(file.id, file);
				pass.queue.push(() => held.tend.requests.open({ to, kind: file.kind, input: file.input, id: file.id }));
				if (isPending(file)) pass.queue.push(remove);
			} else if (file.from === me && isPending(file)) {
				pass.queue.push(remove);
			} else if (file.from === me && asked?.outcome.state === "pending") {
				/* Re-opened, not yet answered through the verb: the file still
				   says how it was answered. */
				pass.overlay.set(file.id, file);
			} else if (to === me && !isPending(file) && waiting !== undefined) {
				pass.overlay.set(file.id, file);
				const outcome = file.outcome;
				pass.queue.push(() => held.tend.requests.settle({ id: file.id, ...(outcome.state === "refused" ? { refusal: oneLine(outcome.refusal) } : { result: (outcome as { result: unknown }).result }) }));
				pass.queue.push(remove);
			}
		}
	};

	/** Every request this context sees of `to`'s, the pass's own writes over them. */
	const entries = (): Request[] => {
		const held = source();
		const pass = passOf(held);
		prime(held, pass);
		const seen = new Map<string, Request>();
		const visible = to === held.ctx.id ? [...held.ctx.requests, ...held.ctx.asked] : held.ctx.asked;
		for (const request of visible) if (request.to === to && !seen.has(request.id)) seen.set(request.id, legacyOf(request));
		for (const [id, written] of pass.overlay) {
			if (written === null) seen.delete(id);
			else if (written.to === to) seen.set(id, written);
		}
		return [...seen.values()];
	};
	const ofKind = (kind: string): Request[] => entries().filter((request) => request.kind === kind);
	const find = (id: string): Request | null => entries().find((request) => request.id === id) ?? null;
	const held = (id: string): Request => {
		if (!isId(id)) throw new Error(`"${id}" is not a request id.`);
		const request = find(id);
		if (request === null) throw new Error(`No request "${id}" stands in ${to}'s inbox.`);
		return request;
	};
	/** Record a write over the props and queue the verb that commits it. */
	const write = (id: string, request: Request | null, commit: (tend: RequestSource["tend"]) => Promise<unknown>) => {
		const held = source();
		const pass = passOf(held);
		pass.overlay.set(id, request);
		pass.queue.push(() => commit(held.tend));
	};

	return {
		/** Open a request; the same id opened again answers the one that stands, unchanged. */
		open: <I>(kind: string, input: I, by: { id: string; from: string }): Request<I> => {
			if (!isName(kind)) throw new Error(`"${kind}" is not a request kind.`);
			if (!isName(by.from)) throw new Error(`A request comes from a context by its id; "${by.from}" is not one.`);
			if (!isId(by.id)) throw new Error(`"${by.id}" is not a request id.`);
			const standing = find(by.id);
			if (standing !== null && standing.kind !== kind) throw new Error(`Request "${by.id}" in ${to}'s inbox is a ${standing.kind}, not a ${kind}.`);
			if (standing !== null) return standing as Request<I>;
			const request: Request<I> = { id: by.id, kind, from: by.from, to, input, openedAt: now(), outcome: { state: "pending" } };
			write(by.id, request, (tend) => tend.requests.open({ to, kind, input, id: by.id }));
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
			write(id, settled, (tend) => tend.requests.settle({ id, ...answerFor(answer) }));
			return settled;
		},
		/** The request as it stands, or null once forgotten or never opened. */
		status: <I, R = unknown>(id: string): Request<I, R> | null => (isId(id) ? (find(id) as Request<I, R> | null) : null),
		/** Drop a request once it is answered; forgetting nothing is fine. A
		 *  request still waiting stands — the daemon forgets only answers, and
		 *  only for their sender: a receiver's forget drops the answer from its
		 *  own view, which the next pass no longer shows it anyway. */
		forget: (id: string): void => {
			if (!isId(id)) return;
			const standing = find(id);
			if (standing === null || isPending(standing)) return;
			const held = source();
			if (standing.from !== held.ctx.id) {
				passOf(held).overlay.set(id, null);
				return;
			}
			write(id, null, (tend) => tend.requests.forget({ id }));
		},
		/** Commit this pass's writes through the verbs, in the order they were made. */
		flush: (): Promise<void> => flushPass(source()),
	};
};
