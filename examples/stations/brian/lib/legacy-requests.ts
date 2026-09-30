// legacy-requests.ts — the one-time carry-over of the request queue this
// setup kept on disk before Tend held requests (SDK-08):
// `$XDG_STATE_HOME/tend/requests/<to>/<id>.json`, one file per request, in
// the shape the old lib/requests wrote. A request standing there when the
// daemon's verb arrived would otherwise be orphaned: never launched, never
// adopted, its answer never read.
//
// Nothing here is a second queue. Each pass reads the files once and moves
// what they say into the daemon through the verb, then removes the file:
//
//   - a sender re-opens, under the same id, what it asked and is still
//     waiting on (`carryAsked`); the file goes once the daemon holds it;
//   - a request the old queue already answered is re-opened by its sender
//     (when the answer still matters to it) and answered through the verb by
//     its receiver from what the file says (`answerCarried`); the file goes
//     with that answer.
//
// A protocol whose old answers mean something else now (babysit's) or whose
// senders never migrate (the workflow kit's lines, written by node trees
// that predate the verb) reads the files itself through `legacyQueue`. Once
// the directories are empty this module has nothing to do.

import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import type { StationRequest } from "tend";

import { isRecord, isTimestamp } from "./decode";
import { messageOf } from "./errors";
import { loadDurableFileSync } from "./durable-file";
import { isMissing, stateRoot } from "./private-state";
import { settleOnce, type Outcome, type RequestPass } from "./request-pass";

/** One file of the old queue, as the old lib/requests wrote it: the sender is a station id. */
export type LegacyRequest = {
	id: string;
	kind: string;
	from: string;
	to: string;
	input: unknown;
	openedAt: string;
	outcome: Outcome<unknown>;
};

export type LegacyQueue = {
	/** The files still standing for this receiver, oldest first; one that does not read as a request is left alone. */
	list(): LegacyRequest[];
	/** Take a file off the queue, its backup with it. */
	remove(id: string): void;
};

/** `$XDG_STATE_HOME/tend/requests` — where the old queue kept every station's requests. */
export const legacyRequestsRoot = (environment: Readonly<Record<string, string | undefined>> = process.env): string => stateRoot(environment, "requests");

const isOutcome = (value: unknown): value is Outcome<unknown> => {
	if (!isRecord(value)) return false;
	if (value.state === "pending") return true;
	if (value.state === "settled") return "result" in value && isTimestamp(value.at);
	if (value.state === "refused") return typeof value.refusal === "string" && isTimestamp(value.at);
	return false;
};

const decode = (raw: unknown): LegacyRequest | null => {
	if (!isRecord(raw)) return null;
	const { id, kind, from, to, openedAt, outcome } = raw;
	if (typeof id !== "string" || typeof kind !== "string" || typeof from !== "string" || typeof to !== "string" || typeof openedAt !== "string" || !isOutcome(outcome)) return null;
	return { id, kind, from, to, input: raw.input, openedAt, outcome };
};

/** The old queue of the station `to`, under `root`. */
export const legacyQueue = (to: string, root: string): LegacyQueue => {
	const directory = join(root, to);
	const file = (id: string) => join(directory, `${id}.json`);
	return {
		list: () => {
			let names: string[];
			try {
				names = readdirSync(directory).filter((name) => name.endsWith(".json"));
			} catch (error) {
				if (isMissing(error)) return [];
				throw error;
			}
			return names.flatMap((name) => {
				const path = join(directory, name);
				const loaded = loadDurableFileSync<LegacyRequest | null>(path, { decode, missing: () => null });
				return loaded.ok && loaded.value !== null ? [loaded.value] : [];
			}).sort((a, b) => a.openedAt.localeCompare(b.openedAt) || a.id.localeCompare(b.id));
		},
		remove: (id) => {
			rmSync(file(id), { force: true });
			rmSync(`${file(id)}.bak`, { force: true });
		},
	};
};

/** A file as the request it stood for, sender stamped as the daemon would. */
export const asRequest = (file: LegacyRequest): StationRequest => ({
	id: file.id,
	from: { kind: "station", stationId: file.from },
	to: file.to,
	kind: file.kind,
	input: file.input,
	openedAt: file.openedAt,
	outcome: file.outcome,
});

/** What a sender's carry-over did: the requests it re-opened, as the daemon
 *  now holds them, and the files the daemon refused, said in one line. */
export type Carried = { opened: StationRequest[]; refusal: string | null };

/** The pass as it stands after the carry: the props were read before it, so
 *  what it re-opened joins what they say this station asked — a protocol
 *  that reads `ctx.asked` later in the same pass then counts it, never asking
 *  again for what the old queue already asked. */
export const afterCarry = <C extends RequestPass["ctx"]>(ctx: C, carried: Carried): C =>
	carried.opened.length === 0 ? ctx : { ...ctx, asked: [...ctx.asked, ...carried.opened] };

/** The sender's part: every request of `kinds` this station asked on the old
 *  queue is re-opened through the verb under its id. A pending one's file
 *  goes once the daemon holds it; an answered one's (when `answered`) stays
 *  for the receiver to answer through the verb, and goes with that answer.
 *  A file the daemon refuses — too big, a receiver full, an id taken — stays
 *  on disk and holds back none after it; once every file has been tried, the
 *  refusals are answered together, each naming its file. */
export const carryAsked = async (pass: RequestPass, queue: LegacyQueue, kinds: readonly string[], options: { answered: boolean }): Promise<Carried> => {
	const opened: StationRequest[] = [];
	const refused: string[] = [];
	for (const file of queue.list()) {
		if (file.from !== pass.ctx.id || !kinds.includes(file.kind)) continue;
		const pending = file.outcome.state === "pending";
		if (!pending && !options.answered) continue;
		try {
			if (!pass.ctx.asked.some((request) => request.id === file.id)) {
				await pass.tend.requests.open({ to: file.to, kind: file.kind, input: file.input, id: file.id });
				opened.push(...(await pass.tend.requests.list({ id: file.id })).requests);
			}
		} catch (error) {
			refused.push(`${file.id}: ${messageOf(error)}`);
			continue;
		}
		if (pending) queue.remove(file.id);
	}
	const refusal = refused.length === 0 ? null : `The old request queue's ${refused.length === 1 ? "request" : "requests"} could not be carried over — ${refused.join("; ")}`;
	return { opened, refusal };
};

/** A sender's carry-over run on every pass of its loop, answered requests
 *  included, never failing the pass: a file the daemon refuses stays on
 *  disk, and the refusal is logged under `name` once, as it changes.
 *  Answers the pass's props with what it re-opened among what it asked
 *  (`afterCarry`). */
export const carriedEachPass = (name: string, queue: () => LegacyQueue, kinds: readonly string[]) => {
	let said: string | null = null;
	return async <C extends RequestPass["ctx"]>(tend: RequestPass["tend"], ctx: C): Promise<C> => {
		let refusal: string | null;
		let carried = ctx;
		try {
			const done = await carryAsked({ tend, ctx }, queue(), kinds, { answered: true });
			refusal = done.refusal;
			carried = afterCarry(ctx, done);
		} catch (error) { refusal = messageOf(error); }
		if (refusal !== null && refusal !== said) console.error(`[${name}] ${refusal}`);
		said = refusal;
		return carried;
	};
};

/** The receiver's part: a request of `kinds` the old queue already answered,
 *  once its sender has re-opened it through the verb, is answered through
 *  the verb as the file says, and the file goes. Answers the ids it answered,
 *  which this pass's props still show as waiting. */
export const answerCarried = async (pass: RequestPass, queue: LegacyQueue, kinds: readonly string[]): Promise<ReadonlySet<string>> => {
	const answered = new Set<string>();
	for (const file of queue.list()) {
		if (!kinds.includes(file.kind) || file.outcome.state === "pending") continue;
		if (!pass.ctx.requests.some((request) => request.id === file.id && request.kind === file.kind)) continue;
		const outcome = file.outcome;
		/* Refused by hand meanwhile, the person's answer stands; the file goes either way. */
		await settleOnce(pass.tend.requests, file.id, outcome.state === "refused" ? { refusal: outcome.refusal } : { result: outcome.result });
		queue.remove(file.id);
		answered.add(file.id);
	}
	return answered;
};
