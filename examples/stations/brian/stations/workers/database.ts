// database.ts — a Worker's database, asked of the Pantry station
// (backlog/pantry/design.md). The Worker calls `database`; Workers opens a
// `lease` request to Pantry on its behalf and waits for the answer. Pantry
// asks back with a `configure` request once the database is up, and Workers —
// the clone's owner — points the clone at it through the clone's repository
// adapter. The `database` call itself answers its own `configure` while it
// waits, so a ready database costs one Pantry tick; the loop answers the
// rest, renews the leases of every holder still standing, and tells a holder
// whose answer came after its call stopped waiting. Each clone a configure
// touches keeps its baseline in Workers' private state (lib/database-writes);
// when its lease ends — released, archived, left, not renewed — every loop
// pass puts the clone back until it holds, and a clone that will not go back
// three passes running says so on its holder's card.

import { join } from "node:path";
import type { StationRequest, Tend } from "tend";

import { adapterFor, DATABASE_ADAPTERS, type DatabaseAdapter } from "./lib/database-adapters";
import { cloneStateOf, databaseConfigDrift, restoreDatabaseConfig } from "./lib/database-config";
import { configureClone, databaseRestoreChips, type CloneRecord, type DatabaseWritesStore } from "./lib/database-writes";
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
type Mail = { send(input: { id: string; body: string; delivery: "queue" }): Promise<unknown> };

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
	/** The pause between looks at a lease's answer. */
	sleep: (ms: number) => Promise<void>;
	/** The instant, in epoch milliseconds. */
	now: () => number;
	newId: () => string;
	waitMs?: number;
}) => {
	const adapters = deps.adapters ?? DATABASE_ADAPTERS;
	const { sleep, now } = deps;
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
			answer = { result: await configureClone(deps.writes, holder.sessionId, holder.cwd, adapterOf(holder), ask.lease, ask.connect, now, deps.newId) };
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

	/** The leases on these records are over: their clones go back now, or on a later pass. */
	const ended = async (records: readonly CloneRecord[]): Promise<void> => {
		for (const record of records.filter((candidate) => candidate.isLeased)) await deps.writes.put({ ...record, isLeased: false });
		for (const record of records) await putBack({ ...record, isLeased: false });
	};

	/** One clone whose lease is over: back to its baseline and forgotten, or one more failure counted. */
	const putBack = async (record: CloneRecord): Promise<void> => {
		try {
			if ((await cloneStateOf(record)) === "marked") await restoreDatabaseConfig(record);
			await deps.writes.drop(record.clone);
		} catch (error) {
			const failure = messageOf(error);
			const failures = record.failures + 1;
			await deps.writes.put({ ...record, failures, failure });
			report(`could not put ${record.clone}'s ${record.file} back (${failures} in a row): ${failure}`);
		}
	};

	const recordsOf = async (holder: string): Promise<CloneRecord[]> => (await deps.writes.list()).filter((record) => record.holder === holder);

	/** The holder's clones put back without asking Pantry anything — Pantry's switch is off. */
	const restore = (sessionId: string): Promise<void> => deps.writes.serial(async () => ended(await recordsOf(sessionId)));

	/** Every lease this holder has, and every ask it still waits on, let go, and its clones put back. */
	const release = (requests: Requests, sessionId: string): Promise<{ requested: true }> => deps.writes.serial(async () => {
		try {
			await requests.open({ id: `release-${deps.newId()}`, to: deps.pantry, kind: PANTRY_RELEASE, input: { holder: sessionId } });
		} finally {
			await ended(await recordsOf(sessionId));
		}
		return { requested: true };
	});

	/** A clone configured before `renew` was asked whose lease it did not keep: that lease is over. */
	const endUnrenewed = async (renew: StationRequest): Promise<void> => {
		if (renew.outcome.state !== "settled") return;
		const kept = new Set(renewedOf(renew.outcome.result).renewed);
		const askedAt = Date.parse(renew.openedAt);
		const isLapsed = (record: CloneRecord): boolean => record.isLeased && record.configuredAt < askedAt && !kept.has(record.lease);
		await deps.writes.serial(async () => ended((await deps.writes.list()).filter(isLapsed)));
	};

	/** Every recorded clone, each pass: a holder that left gives its leases back; a clone gone is forgotten; one whose lease is over goes back. */
	const sweep = async (requests: Requests): Promise<void> => {
		const observed = new Map((await deps.writes.list()).map((record) => [record.clone, record]));
		if (observed.size === 0) return;
		const standing = new Set(await deps.liveHolders());
		await deps.writes.serial(async () => {
			const isObserved = (record: CloneRecord): boolean => {
				const before = observed.get(record.clone);
				return before !== undefined && before.configurationToken === record.configurationToken;
			};
			const records = (await deps.writes.list()).filter(isObserved);
			const gone = [...new Set(records.filter((record) => record.isLeased && !standing.has(record.holder)).map((record) => record.holder))];
			for (const holder of gone) await requests.open({ id: `release-${deps.newId()}`, to: deps.pantry, kind: PANTRY_RELEASE, input: { holder } });
			const hasEnded = (record: CloneRecord): boolean => !record.isLeased || gone.includes(record.holder);
			for (const record of records) {
				if (hasEnded(record)) await ended([record]);
				else if ((await cloneStateOf(record)) === "missing") await deps.writes.drop(record.clone);
			}
		});
	};

	/** The loop's part: configure what waits, give back who left, renew who stands, sweep answers nobody waits for. */
	const tick = async (tend: { requests: Requests; sessions: Mail }, ctx: { requests: readonly StationRequest[]; asked: readonly StationRequest[] }): Promise<void> => {
		await configure(tend.requests, ctx.requests);
		await sweep(tend.requests).catch((error) => report(`could not go through the clones Pantry configured: ${messageOf(error)}`));
		if (now() - renewedAt >= RENEW_MS) {
			await tend.requests.open({ id: `renew-${deps.newId()}`, to: deps.pantry, kind: PANTRY_RENEW, input: { holders: await deps.liveHolders() } });
			renewedAt = now();
		}
		const isUnclaimed = (request: StationRequest): boolean => request.to === deps.pantry && request.outcome.state !== "pending" && !active.has(request.id);
		for (const request of ctx.asked.filter(isUnclaimed)) {
			try {
				if (request.kind === PANTRY_RENEW) await endUnrenewed(request);
				await tend.requests.forget({ id: request.id });
				const holder = request.kind === PANTRY_LEASE ? holderSessionOf(request) : undefined;
				if (holder !== undefined) {
					const { outcome } = request;
					const body = outcome.state === "refused"
						? `Pantry could not give you a database: ${outcome.refusal}`
						: "Pantry: your database is ready and your clone's .env points at it (call database to read the URLs).";
					await tend.sessions.send({ id: holder, body, delivery: "queue" }).catch((error) => report(`could not tell ${holder} about ${request.id} (${outcome.state}): ${messageOf(error)}`));
				}
			} catch (error) {
				report(`could not handle Pantry's ${request.kind} answer ${request.id}: ${messageOf(error)}`);
			}
		}
	};

	/** The chip a holder's card wears: a clone that will not go back, else its place among Workers' open asks. */
	const chips = async (asked: readonly StationRequest[]): Promise<ReadonlyMap<string, string>> => {
		const waiting = asked.filter((request) => request.to === deps.pantry && request.kind === PANTRY_LEASE && request.outcome.state === "pending");
		const worn = new Map<string, string>();
		waiting.forEach((request, index) => {
			const holder = holderSessionOf(request);
			if (holder !== undefined) worn.set(holder, index === 0 ? "waiting for a database" : `waiting for a database (${ordinal(index + 1)})`);
		});
		for (const [holder, chip] of databaseRestoreChips(await deps.writes.list())) worn.set(holder, chip);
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
