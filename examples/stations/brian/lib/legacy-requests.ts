
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import type { StationRequest } from "tend";

import { isRecord, isTimestamp } from "./decode";
import { messageOf } from "./errors";
import { loadDurableFileSync } from "./durable-file";
import { isMissing, stateRoot } from "./private-state";
import { settleOnce, type Outcome, type RequestPass } from "./request-pass";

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
	list(): LegacyRequest[];
	remove(id: string): void;
};

export const legacyRequestsRoot = (environment: Readonly<Record<string, string | undefined>>): string => stateRoot(environment, "requests");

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

export const asRequest = (file: LegacyRequest): StationRequest => ({
	id: file.id,
	from: { kind: "station", stationId: file.from },
	to: file.to,
	kind: file.kind,
	input: file.input,
	openedAt: file.openedAt,
	outcome: file.outcome,
});

export type Carried = { opened: StationRequest[]; refusal: string | null };

export const afterCarry = <C extends RequestPass["ctx"]>(ctx: C, carried: Carried): C =>
	carried.opened.length === 0 ? ctx : { ...ctx, asked: [...ctx.asked, ...carried.opened] };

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

export const answerCarried = async (pass: RequestPass, queue: LegacyQueue, kinds: readonly string[]): Promise<ReadonlySet<string>> => {
	const answered = new Set<string>();
	for (const file of queue.list()) {
		if (!kinds.includes(file.kind) || file.outcome.state === "pending") continue;
		if (!pass.ctx.requests.some((request) => request.id === file.id && request.kind === file.kind)) continue;
		const outcome = file.outcome;
		await settleOnce(pass.tend.requests, file.id, outcome.state === "refused" ? { refusal: outcome.refusal } : { result: outcome.result });
		queue.remove(file.id);
		answered.add(file.id);
	}
	return answered;
};
