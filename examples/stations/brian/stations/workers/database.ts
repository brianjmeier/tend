
import { join } from "node:path";
import type { StationRequest, Tend } from "tend";

import { adapterFor, type DatabaseAdapter } from "./lib/database-adapters";
import { cloneStateOf, databaseConfigDrift, restoreDatabaseConfig } from "./lib/database-config";
import { addCloneHolder, canonicalClone, configureClone, databaseRestoreChips, withoutCloneHolder, type CloneRecord, type DatabaseWritesStore } from "./lib/database-writes";
import { messageOf } from "./lib/errors";
import type { ManagedCommandRunner } from "./lib/managed-command";
import type { WorkerTend } from "./lib/worker-delegation";
import {
	configureAskOf,
	DATABASE_CONFIGURE,
	LEASE_WAITING,
	leaseAskOf,
	leaseWaitingOf,
	leasedOf,
	leaseRequestId,
	PANTRY_LEASE,
	PANTRY_RELEASE,
	PANTRY_RENEW,
	apiOf,
	covers,
	isSameConnect,
	renewedOf,
	WAITING_WORDS,
	type Configured,
	type DatabaseConnect,
	type LeaseMode,
	type Need,
	type LeaseWaiting,
} from "./lib/pantry-protocol";
import { settleOnce } from "./lib/request-pass";

export type DatabaseHolder = { sessionId: string; station: string; cwd: string; repository?: string };

type Requests = Pick<Tend["requests"], "open" | "list" | "forget" | "settle">;
type Mail = { send(input: { id: string; body: string; delivery: "queue"; when: "now"; requestId: string }): Promise<unknown> };

export const databaseInput = {
	mode: {
		type: "string",
		enum: ["shared", "isolated"],
		description: "shared: the one database every Worker on your exact schema uses. isolated: one nobody else touches, gone when you release it — for migrations, resets, truncation or bulk data.",
	},
	needs: {
		type: "string",
		enum: ["db", "auth", "full"],
		description: "db: Postgres only — migrations, db:codegen, Supabase security checks and SQL-only tests. auth: db plus kong, gotrue, PostgREST and Mailpit — integration tests (packages/db, dashboard, pred-eng) and db:seed. full: auth plus realtime — the dashboard dev server and Playwright e2e. Storage never runs.",
	},
} as const;

export type DatabaseAnswer =
	| { state: "ready"; lease: string; mode: LeaseMode; needs: Need; connect: DatabaseConnect; configured: Configured; text: string }
	| { state: "waiting"; text: string };

const POLL_MS = 2_000;
export const DATABASE_WAIT_MS = 8 * 60_000;
const RENEW_MS = 10 * 60_000;

const HELD_ELSEWHERE = "One .env serves one database, and another Worker standing in this checkout holds it. Call database again: if this checkout's database cannot serve you, Workers stands you in a clone of your own.";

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
	pantry: string;
	workers: string;
	holderOf(sessionId: string): Promise<DatabaseHolder | null>;
	liveHolders(): Promise<string[]>;
	/** Stands the Worker in a checkout of its own; the answer's sentence says where it stands and why. */
	ownCheckout(tend: WorkerTend, sessionId: string): Promise<{ note: string }>;
	writes: DatabaseWritesStore;
	adapters: readonly DatabaseAdapter[];
	report: (line: string) => void;
	sleep: (ms: number) => Promise<void>;
	now: () => number;
	newId: () => string;
	waitMs: number;
}) => {
	const { adapters, sleep, now, waitMs, report } = deps;
	const active = new Set<string>();
	let renewedAt = Number.NEGATIVE_INFINITY;

	const adapterOf = (holder: DatabaseHolder): DatabaseAdapter => {
		const adapter = holder.repository === undefined ? undefined : adapterFor(holder.repository, adapters);
		if (adapter === undefined) {
			throw new Error(holder.repository === undefined
				? "This checkout is not one of Tend's managed clones, so Workers cannot tell which repository's database keys to write. Delegate a Worker into a clone of its own and run this there."
				: `No database adapter for repository ${holder.repository}; add one beside lib/database-adapters/monorepo.ts.`);
		}
		return adapter;
	};

	const standingOthers = async (record: CloneRecord | undefined, clone: string, sessionId: string): Promise<string[]> => {
		if (record === undefined || !record.isLeased) return [];
		const others: string[] = [];
		for (const held of record.holders) {
			if (held.sessionId === sessionId) continue;
			const standing = await deps.holderOf(held.sessionId);
			if (standing !== null && (await canonicalClone(standing.cwd)) === clone) others.push(held.sessionId);
		}
		return others;
	};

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
			const clone = await canonicalClone(holder.cwd);
			const record = await deps.writes.of(clone);
			const others = await standingOthers(record, clone, holder.sessionId);
			if (others.length === 0) {
				answer = { result: await configureClone(deps.writes, holder.sessionId, holder.cwd, adapterOf(holder), ask.lease, ask.connect, ask.mode, now, deps.newId) };
			} else if (record !== undefined && record.mode === "shared" && record.connect !== null && isSameConnect(record.connect, ask.connect)) {
				await addCloneHolder(deps.writes, clone, { sessionId: holder.sessionId, lease: ask.lease }, now);
				answer = { result: { file: record.file, keys: [...adapterOf(holder).values(ask.connect).keys()] } };
			} else {
				throw new Error(HELD_ELSEWHERE);
			}
		} catch (error) {
			answer = { refusal: messageOf(error) };
		}
		await settleOnce(requests, request.id, answer);
	};

	const configure = async (requests: Requests, pending: readonly StationRequest[], only?: string): Promise<void> => {
		const isServed = (request: StationRequest): boolean =>
			request.kind === DATABASE_CONFIGURE && request.to === deps.workers && request.outcome.state === "pending" && (only === undefined || holderSessionOf(request) === only);
		for (const request of pending.filter(isServed)) await configureOne(requests, request);
	};

	const ask = async (tend: WorkerTend, sessionId: string, name: string, mode: LeaseMode, needs: Need): Promise<DatabaseAnswer> => {
		const requests = tend.requests;
		const holder = await deps.holderOf(sessionId);
		if (holder === null) throw new Error("Only a Worker standing in a checkout here asks for a database.");
		adapterOf(holder);
		const clone = await canonicalClone(holder.cwd);
		const record = await deps.writes.of(clone);
		const others = await standingOthers(record, clone, sessionId);
		const checkoutNeeds = others.length > 0 && mode === "shared" && record?.mode === "shared" && record.connect !== null ? record.connect.needs : null;
		const sharedNeeds = checkoutNeeds !== null && covers(checkoutNeeds, needs) ? checkoutNeeds : null;
		const sharing = sharedNeeds !== null;
		let served = holder;
		let note: string | undefined;
		if (others.length > 0 && !sharing) {
			note = (await deps.ownCheckout(tend, sessionId)).note;
			const moved = await deps.holderOf(sessionId);
			if (moved === null) throw new Error("The Worker stood in a clone of its own is not standing there.");
			served = moved;
			adapterOf(served);
		}
		const id = leaseRequestId(mode, sessionId);
		active.add(id);
		try {
			const [standing] = (await requests.list({ id })).requests;
			if (standing !== undefined && standing.outcome.state !== "pending") await requests.forget({ id });
			await requests.open({ id, to: deps.pantry, kind: PANTRY_LEASE, input: { kind: "supabase", source: join(served.cwd, "supabase"), mode, needs: sharedNeeds ?? needs, holder: { station: served.station, sessionId, name } } });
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
					const api = apiOf(leased.connect);
					const at = `${leased.connect.dbUrl}${api === null ? "" : ` (API ${api})`}`;
					const text = sharing
						? `Database ready (shared, ${leased.connect.needs}): ${leased.configured.file} already points at ${at} — the database every Worker standing in this checkout uses.`
						: `${note === undefined ? "" : `${note} `}Database ready (${leased.mode}, ${leased.connect.needs}): ${leased.configured.file} now points at ${at}.`;
					return { state: "ready", ...leased, text };
				}
				if (now() >= deadline) {
					const waiting = `Pantry has not answered in ${Math.round(waitMs / 60_000)} minutes: your database is still starting or waiting for room. Call database again to keep your place; if it comes first, you get a message.`;
					return { state: "waiting", text: note === undefined ? waiting : `${note} ${waiting}` };
				}
				await configure(requests, (await requests.list()).requests, sessionId);
				await sleep(POLL_MS);
			}
		} finally {
			active.delete(id);
		}
	};

	const ended = async (records: readonly CloneRecord[], sessionId: string): Promise<void> => {
		for (const record of records) {
			const rest = withoutCloneHolder(record, sessionId);
			if (rest === null) await endRecord(record);
			else await deps.writes.put(rest);
		}
	};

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

	const endRecord = async (record: CloneRecord): Promise<void> => {
		if (record.isLeased) await deps.writes.put({ ...record, isLeased: false });
		await putBack({ ...record, isLeased: false });
	};

	const recordsOf = async (holder: string): Promise<CloneRecord[]> => (await deps.writes.list()).filter((record) => record.holders.some((held) => held.sessionId === holder));

	const restore = (sessionId: string): Promise<void> => deps.writes.serial(async () => ended(await recordsOf(sessionId), sessionId));

	const release = (requests: Requests, sessionId: string): Promise<{ requested: true }> => deps.writes.serial(async () => {
		try {
			await requests.open({ id: `release-${deps.newId()}`, to: deps.pantry, kind: PANTRY_RELEASE, input: { holder: sessionId } });
		} finally {
			await ended(await recordsOf(sessionId), sessionId);
		}
		return { requested: true };
	});

	const endUnrenewed = async (renew: StationRequest): Promise<void> => {
		if (renew.outcome.state !== "settled") return;
		const kept = new Set(renewedOf(renew.outcome.result).renewed);
		const askedAt = Date.parse(renew.openedAt);
		const isLapsed = (record: CloneRecord): boolean => record.isLeased && record.configuredAt < askedAt;
		await deps.writes.serial(async () => {
			for (const record of (await deps.writes.list()).filter(isLapsed)) {
				const holders = record.holders.filter((holder) => kept.has(holder.lease));
				if (holders.length === 0) await endRecord(record);
				else await deps.writes.put({ ...record, holders });
			}
		});
	};

	const sweep = async (requests: Requests): Promise<void> => {
		const observed = new Map((await deps.writes.list()).map((record) => [record.clone, record]));
		if (observed.size === 0) return;
		const standing = new Set(await deps.liveHolders());
		await deps.writes.serial(async () => {
			const isObserved = (record: CloneRecord): boolean => {
				const before = observed.get(record.clone);
				return before !== undefined && before.configurationToken === record.configurationToken;
			};
			for (const record of (await deps.writes.list()).filter(isObserved)) {
				const gone = record.holders.filter((holder) => !standing.has(holder.sessionId));
				const kept = record.holders.filter((holder) => standing.has(holder.sessionId));
				if (record.isLeased) for (const holder of gone) await requests.open({ id: `release-${deps.newId()}`, to: deps.pantry, kind: PANTRY_RELEASE, input: { holder: holder.sessionId } });
				if (kept.length === 0 || !record.isLeased) await endRecord(record);
				else if ((await cloneStateOf(record)) === "missing") await deps.writes.drop(record.clone);
				else if (gone.length > 0) await deps.writes.put({ ...record, holders: kept });
			}
		});
	};

	const isPendingLease = (request: StationRequest): boolean => request.to === deps.pantry && request.kind === PANTRY_LEASE && request.outcome.state === "pending";

	const isFromPantry = (request: StationRequest): boolean => request.from.kind === "station" && request.from.stationId === deps.pantry;

	const waitsOf = (requests: readonly StationRequest[]): { request: StationRequest; wait: LeaseWaiting | null }[] =>
		requests.filter((request) => request.kind === LEASE_WAITING && request.to === deps.workers && request.outcome.state === "pending").map((request) => {
			try {
				return { request, wait: isFromPantry(request) ? leaseWaitingOf(request.input) : null };
			} catch {
				return { request, wait: null };
			}
		});

	const waitsSettled = async (requests: Requests, ctx: { requests: readonly StationRequest[]; asked: readonly StationRequest[] }): Promise<void> => {
		const waits = waitsOf(ctx.requests);
		const isStanding = (wait: LeaseWaiting, index: number): boolean =>
			ctx.asked.some((request) => request.id === wait.request && isPendingLease(request)) &&
			!waits.slice(index + 1).some((later) => later.wait?.request === wait.request);
		for (const [index, { request, wait }] of waits.entries()) {
			if (wait === null) await settleOnce(requests, request.id, { refusal: "Workers reads a lease wait only from the Pantry station, as { request, waitingFor }." });
			else if (!isStanding(wait, index)) await settleOnce(requests, request.id, { result: { seen: true } });
		}
	};

	const tick = async (tend: { requests: Requests; sessions: Mail }, ctx: { requests: readonly StationRequest[]; asked: readonly StationRequest[] }): Promise<void> => {
		await configure(tend.requests, ctx.requests);
		await waitsSettled(tend.requests, ctx);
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
					await tend.sessions.send({ id: holder, body, delivery: "queue", when: "now", requestId: `pantry-${request.id}-${outcome.state}` }).catch((error) => report(`could not tell ${holder} about ${request.id} (${outcome.state}): ${messageOf(error)}`));
				}
			} catch (error) {
				report(`could not handle Pantry's ${request.kind} answer ${request.id}: ${messageOf(error)}`);
			}
		}
	};

	const chips = async (ctx: { requests: readonly StationRequest[]; asked: readonly StationRequest[] }): Promise<ReadonlyMap<string, string>> => {
		const reasons = new Map(waitsOf(ctx.requests).flatMap(({ wait }) => (wait === null ? [] : [[wait.request, WAITING_WORDS[wait.waitingFor]] as const])));
		const worn = new Map<string, string>();
		ctx.asked.filter(isPendingLease).forEach((request, index) => {
			const holder = holderSessionOf(request);
			const word = reasons.get(request.id) ?? "waiting for a database";
			if (holder !== undefined) worn.set(holder, index === 0 ? word : `${word} (${ordinal(index + 1)})`);
		});
		for (const [holder, chip] of databaseRestoreChips(await deps.writes.list())) worn.set(holder, chip);
		return worn;
	};

	return { ask, release, restore, configure, tick, chips };
};

export type Databases = ReturnType<typeof createDatabases>;

export const refuseDatabaseDrift = async (runner: ManagedCommandRunner, holder: DatabaseHolder | null, adapters: readonly DatabaseAdapter[]): Promise<void> => {
	if (holder === null) return;
	const adapter = holder.repository === undefined ? undefined : adapterFor(holder.repository, adapters);
	const drift = await databaseConfigDrift(runner, holder.cwd, adapter);
	if (drift.length > 0) throw new Error(`Not done yet: ${drift.join(" ")}`);
};
