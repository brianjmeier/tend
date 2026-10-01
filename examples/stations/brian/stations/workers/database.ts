// database.ts — a Worker's database, asked of the Pantry station
// (backlog/pantry/design.md). The Worker calls `database`; Workers opens a
// `lease` request to Pantry on its behalf and waits for the answer. Pantry
// asks back with a `configure` request once the database is up, and Workers —
// the clone's owner — points the clone at it through the clone's repository
// adapter. The `database` call itself answers its own `configure` while it
// waits, so a ready database costs one Pantry tick; the loop answers the
// rest, renews the leases of every holder still standing, and tells a holder
// whose answer came after its call stopped waiting. What a configure changed
// in the clone is recorded in Workers' private state, and put back when the
// holder releases, is archived, or its lease is no longer renewed.

import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { StationRequest, Tend } from "tend";

import { adapterFor, DATABASE_ADAPTERS, type DatabaseAdapter } from "./lib/database-adapters";
import { databaseConfigDrift } from "./lib/database-config";
import { configureClone, restoreClone, type DatabaseWritesStore } from "./lib/database-writes";
import { messageOf } from "./lib/errors";
import type { ManagedCommandRunner } from "./lib/managed-command";
import {
	configureAskOf,
	DATABASE_CONFIGURE,
	leaseAskOf,
	leasedOf,
	leaseRequestId,
	PANTRY_LEASE,
	PANTRY_RELEASE,
	PANTRY_RENEW,
	renewedOf,
	type Configured,
	type DatabaseConnect,
	type LeaseMode,
} from "./lib/pantry-protocol";
import { settleOnce } from "./lib/request-pass";

/** A session that may hold a database: where its checkout is and what it is a clone of. */
export type DatabaseHolder = { sessionId: string; station: string; cwd: string; repository?: string };

type Requests = Pick<Tend["requests"], "open" | "list" | "forget" | "settle">;
type Mail = { send(input: { id: string; body: string }): Promise<unknown> };

export const databaseInput = {
	mode: {
		type: "string",
		enum: ["shared", "isolated"],
		optional: true,
		description: "shared (default): the one database every Worker on your exact schema uses. isolated: one nobody else touches, gone when you release it — for migrations, resets, truncation or bulk data.",
	},
} as const;

export type DatabaseAnswer =
	| { state: "ready"; lease: string; mode: LeaseMode; connect: DatabaseConnect; configured: Configured; text: string }
	| { state: "waiting"; text: string };

const POLL_MS = 2_000;
const WAIT_MS = 8 * 60_000;
const RENEW_MS = 10 * 60_000;

const ordinal = (n: number): string => {
	const teen = n % 100 >= 11 && n % 100 <= 13;
	const suffix = teen ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
	return `${n}${suffix}`;
};

const holderSessionOf = (request: StationRequest): string | undefined => {
	try {
		return request.kind === DATABASE_CONFIGURE ? configureAskOf(request.input).holder.sessionId : leaseAskOf(request.input).holder.sessionId;
	} catch {
		return undefined;
	}
};

export const createDatabases = (deps: {
	/** The Pantry station's id and this station's. */
	pantry: string;
	workers: string;
	holderOf(sessionId: string): Promise<DatabaseHolder | null>;
	/** Every session still standing in a checkout: their leases are renewed. */
	liveHolders(): Promise<string[]>;
	/** What each configure changed in a clone, kept outside it. */
	writes: DatabaseWritesStore;
	adapters?: readonly DatabaseAdapter[];
	/** Where a failure nobody is waiting on is said. */
	report?: (line: string) => void;
	sleep?: (ms: number) => Promise<void>;
	now?: () => number;
	waitMs?: number;
}) => {
	const adapters = deps.adapters ?? DATABASE_ADAPTERS;
	const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
	const now = deps.now ?? Date.now;
	const waitMs = deps.waitMs ?? WAIT_MS;
	const report = deps.report ?? ((line: string) => console.error(`[${deps.workers}] ${line}`));
	/** Lease requests a `database` call is waiting on: the sweep leaves their answers to it. */
	const active = new Set<string>();
	let renewedAt = Number.NEGATIVE_INFINITY;

	const adapterOf = (holder: DatabaseHolder): DatabaseAdapter => {
		const adapter = holder.repository === undefined ? undefined : adapterFor(holder.repository, adapters);
		if (adapter === undefined) {
			throw new Error(holder.repository === undefined
				? "This Worker works in a shared checkout; Pantry databases are for Workers in their own clone."
				: `No database adapter for repository ${holder.repository}; add one beside lib/database-adapters/monorepo.ts.`);
		}
		return adapter;
	};

	/** Point the holder's clone at the database Pantry granted, or say why not. */
	const configureOne = async (requests: Requests, request: StationRequest): Promise<void> => {
		if (request.from.kind !== "station" || request.from.stationId !== deps.pantry) {
			await settleOnce(requests, request.id, { refusal: "Only the Pantry station configures a Worker's database." });
			return;
		}
		let answer: { result: Configured } | { refusal: string };
		try {
			const ask = configureAskOf(request.input);
			const holder = await deps.holderOf(ask.holder.sessionId);
			if (holder === null) throw new Error(`Session ${ask.holder.sessionId} is not a Worker standing in a checkout here.`);
			answer = { result: await configureClone(deps.writes, holder.sessionId, holder.cwd, adapterOf(holder), ask.lease, ask.connect, now()) };
		} catch (error) {
			answer = { refusal: messageOf(error) };
		}
		await settleOnce(requests, request.id, answer);
	};

	/** Answer the `configure` requests waiting for this station — one holder's, or all. */
	const configure = async (requests: Requests, pending: readonly StationRequest[], only?: string): Promise<void> => {
		const isServed = (request: StationRequest): boolean =>
			request.kind === DATABASE_CONFIGURE && request.to === deps.workers && request.outcome.state === "pending" && (only === undefined || holderSessionOf(request) === only);
		for (const request of pending.filter(isServed)) await configureOne(requests, request);
	};

	/** The `database` action: ask, then wait for Pantry's answer, configuring the clone meanwhile. */
	const ask = async (requests: Requests, sessionId: string, mode: LeaseMode): Promise<DatabaseAnswer> => {
		const holder = await deps.holderOf(sessionId);
		if (holder === null) throw new Error("Only a Worker standing in its own checkout asks for a database.");
		adapterOf(holder);
		const id = leaseRequestId(mode, sessionId);
		active.add(id);
		try {
			const [standing] = (await requests.list({ id })).requests;
			if (standing !== undefined && standing.outcome.state !== "pending") await requests.forget({ id });
			await requests.open({ id, to: deps.pantry, kind: PANTRY_LEASE, input: { kind: "supabase", source: join(holder.cwd, "supabase"), mode, holder: { station: holder.station, sessionId } } });
			const deadline = now() + waitMs;
			for (;;) {
				const [request] = (await requests.list({ id })).requests;
				if (request === undefined) throw new Error("The database request disappeared before Pantry answered it.");
				if (request.outcome.state === "refused") {
					await requests.forget({ id });
					throw new Error(request.outcome.refusal);
				}
				if (request.outcome.state === "settled") {
					await requests.forget({ id });
					const leased = leasedOf(request.outcome.result);
					return { state: "ready", ...leased, text: `Database ready (${leased.mode}): ${leased.configured.file} now points at ${leased.connect.dbUrl} (API ${leased.connect.apiUrl}).` };
				}
				if (now() >= deadline) {
					return { state: "waiting", text: `Pantry has not answered in ${Math.round(waitMs / 60_000)} minutes: your database is still starting or waiting for room. Call database again to keep your place; if it comes first, you get a message.` };
				}
				await configure(requests, (await requests.list()).requests, sessionId);
				await sleep(POLL_MS);
			}
		} finally {
			active.delete(id);
		}
	};

	const restore = (sessionId: string): Promise<void> => restoreClone(deps.writes, sessionId);

	/** Every lease this holder has, and every ask it still waits on, let go, and its clone put back. */
	const release = async (requests: Requests, sessionId: string): Promise<{ requested: true }> => {
		try {
			await requests.open({ id: `release-${randomUUID()}`, to: deps.pantry, kind: PANTRY_RELEASE, input: { holder: sessionId } });
		} finally {
			await restore(sessionId);
		}
		return { requested: true };
	};

	/** A clone configured before `renew` was asked whose lease it did not keep is put back. */
	const restoreUnrenewed = async (renew: StationRequest): Promise<void> => {
		if (renew.outcome.state !== "settled") return;
		const kept = new Set(renewedOf(renew.outcome.result).renewed);
		const askedAt = Date.parse(renew.openedAt);
		const isLapsed = (writes: { lease: string; configuredAt: number }): boolean => writes.configuredAt < askedAt && !kept.has(writes.lease);
		for (const writes of (await deps.writes.list()).filter(isLapsed)) await restore(writes.holder);
	};

	/** Holders with a record that no longer stand — a PRs lane archived, a hook missed — give their leases back. */
	const releaseGone = async (requests: Requests): Promise<void> => {
		const recorded = await deps.writes.list();
		if (recorded.length === 0) return;
		const standing = new Set(await deps.liveHolders());
		for (const writes of recorded.filter((candidate) => !standing.has(candidate.holder))) await release(requests, writes.holder);
	};

	/** The loop's part: configure what waits, give back who left, renew who stands, sweep answers nobody waits for. */
	const tick = async (tend: { requests: Requests; sessions: Mail }, ctx: { requests: readonly StationRequest[]; asked: readonly StationRequest[] }): Promise<void> => {
		await configure(tend.requests, ctx.requests);
		await releaseGone(tend.requests).catch((error) => report(`could not give back the databases of holders that left: ${messageOf(error)}`));
		if (now() - renewedAt >= RENEW_MS) {
			await tend.requests.open({ id: `renew-${randomUUID()}`, to: deps.pantry, kind: PANTRY_RENEW, input: { holders: await deps.liveHolders() } });
			renewedAt = now();
		}
		const isUnclaimed = (request: StationRequest): boolean => request.to === deps.pantry && request.outcome.state !== "pending" && !active.has(request.id);
		for (const request of ctx.asked.filter(isUnclaimed)) {
			await tend.requests.forget({ id: request.id });
			if (request.kind === PANTRY_RENEW) await restoreUnrenewed(request).catch((error) => report(`could not put back the clones of leases Pantry stopped renewing: ${messageOf(error)}`));
			const holder = request.kind === PANTRY_LEASE ? holderSessionOf(request) : undefined;
			const { outcome } = request;
			const body = outcome.state === "refused"
				? `Pantry could not give you a database: ${outcome.refusal}`
				: "Pantry: your database is ready and your clone's .env points at it (call database to read the URLs).";
			if (holder !== undefined) await tend.sessions.send({ id: holder, body }).catch((error) => report(`could not tell ${holder} about ${request.id} (${outcome.state}): ${messageOf(error)}`));
		}
	};

	/** The chip a waiting holder's card wears: its place among Workers' open asks. */
	const chips = (asked: readonly StationRequest[]): ReadonlyMap<string, string> => {
		const waiting = asked.filter((request) => request.to === deps.pantry && request.kind === PANTRY_LEASE && request.outcome.state === "pending");
		const worn = new Map<string, string>();
		waiting.forEach((request, index) => {
			const holder = holderSessionOf(request);
			if (holder !== undefined) worn.set(holder, index === 0 ? "waiting for a database" : `waiting for a database (${ordinal(index + 1)})`);
		});
		return worn;
	};

	return { ask, release, restore, configure, tick, chips };
};

export type Databases = ReturnType<typeof createDatabases>;

/** `done`'s gate: the Worker's diff may not carry a local database pointing. */
export const refuseDatabaseDrift = async (runner: ManagedCommandRunner, holder: DatabaseHolder | null, adapters: readonly DatabaseAdapter[] = DATABASE_ADAPTERS): Promise<void> => {
	if (holder === null) return;
	const adapter = holder.repository === undefined ? undefined : adapterFor(holder.repository, adapters);
	const drift = await databaseConfigDrift(runner, holder.cwd, adapter);
	if (drift.length > 0) throw new Error(`Not done yet: ${drift.join(" ")}`);
};
