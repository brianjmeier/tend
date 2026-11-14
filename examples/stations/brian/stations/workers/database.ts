
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { progressOf, type StationRequest, type Tend } from "tend";

import { adapterFor, type DatabaseAdapter } from "./lib/database-adapters";
import { cloneStateOf, databaseConfigDrift, removeLeaseEnv, restoreDatabaseConfig, writeLeaseEnv } from "./lib/database-config";
import { addCloneHolder, canonicalClone, configureClone, databaseRestoreChips, withoutCloneHolder, type CloneRecord, type DatabaseWritesStore } from "./lib/database-writes";
import { messageOf } from "./lib/errors";
import type { LeaseMigrationsStore } from "./lib/lease-migrations";
import { driftOf, migrationsDigestOf, migrationsIn, migrationsOf, recordedDigestOf, type Drift } from "./lib/migrations-fingerprint";
import { ordinal } from "./lib/text";
import { runChecked, type ManagedCommandRunner } from "./lib/managed-command";
import type { WorkerTend } from "./lib/worker-delegation";
import {
	configureAskOf,
	DATABASE_CONFIGURE,
	DATABASE_LOST,
	leaseAskOf,
	lostNoticeOf,
	leasedOf,
	leaseRequestId,
	PANTRY_LEASE,
	PANTRY_RELEASE,
	PANTRY_RENEW,
	apiOf,
	covers,
	isSameConnect,
	MAIN_SLOT,
	renewedOf,
	type Configured,
	type DatabaseConnect,
	type RenewAsk,
	type LeaseMode,
	type Need,
} from "./lib/pantry-protocol";
import { settleOnce } from "./lib/request-pass";
import { inAgentShell } from "./lib/shell-agent";
import { EXITED_GRACE_MS, isExited } from "./lib/session-life";
import { answeredGone, answeredRunning } from "./lib/session-gone";
import { laneAtRest } from "./lib/worker-projection";

type Seed = NonNullable<DatabaseAdapter["seed"]>;

export type DatabaseHolder = { sessionId: string; station: string; cwd: string; repository?: string };

type Requests = Pick<Tend["requests"], "open" | "list" | "forget" | "settle">;
type BoardSession = { id: string; alive: boolean; displayName?: string; callsign?: string; conversation?: { status: string; revision?: number; backgroundTasks?: number } };
type Mail = { send(input: { id: string; body: string; delivery: "steer"; when: "now"; requestId: string }): Promise<unknown> };

export const databaseInput = {
	needs: {
		type: "string",
		enum: ["db", "auth", "full"],
		description: "db: Postgres only — migrations, db:codegen, Supabase security checks and SQL-only tests. auth: db plus kong, gotrue, PostgREST and Mailpit — integration tests (packages/db, dashboard, pred-eng) and db:seed. full: auth plus realtime — the dashboard dev server and Playwright e2e.",
	},
	storage: {
		type: "string",
		enum: ["lease", "none"],
		optional: true,
		description: "lease (the default): an auth or full lease runs its own fake GCS, and its env file sets STORAGE_EMULATOR_HOST, which sends every GCS client run in the checkout to it. none: no fake GCS and no STORAGE_EMULATOR_HOST, for runs that must reach real GCS; asking an existing lease with none takes its fake GCS down.",
	},
	lease: {
		type: "string",
		optional: true,
		description: "Which of your databases, named in 1 to 24 lowercase letters, digits or dashes: main (the default) is the one your .env points at; any other name (a, b, pr-3974) is another database of your own, whose keys Workers writes to .pantry/<name>.env in your checkout. You hold up to 3.",
	},
	fresh: {
		type: "boolean",
		optional: true,
		description: "true starts a clean database of your own from the schema with the repository's standard seed, never the shared one and never one you held before.",
	},
} as const;

export type StorageChoice = "lease" | "none";
export type LeaseChoice = { slot: string; fresh: boolean; storage: StorageChoice };
export const MAIN_LEASE: LeaseChoice = { slot: MAIN_SLOT, fresh: false, storage: "lease" };

const STILL_WAITING = "Still waiting for Pantry; you will get a message when your database is ready.";
const ANSWERED_BY_MAIL = "Pantry answered while you waited; its answer came to you as a message.";
const SEEDING = "Workers is seeding your database, which can take minutes.";
const REBUILDING = "Your migrations changed since the database started building, so Workers is building it again from the current ones.";
const changedWhat = (files: readonly string[]): string => (files.length === 0 ? "your migrations changed" : `${files.join(", ")} changed`);
const staleLine = (files: readonly string[]): string =>
	`This database was built from older migrations: ${changedWhat(files)} in your checkout after it started building, so it does not hold those changes. Ask again with fresh: true to build it from the current ones.`;
const warnedOf = async (input: unknown, text: string): Promise<string> => {
	const drift: Drift = await driftOf(input);
	return drift.changed ? `${staleLine(drift.files)} ${text}` : text;
};
const readyOpening = async (input: unknown): Promise<string> => {
	const drift: Drift = await driftOf(input);
	return drift.changed ? `Pantry: ${staleLine(drift.files)}` : "Pantry: your database is ready.";
};
const KEPT_GRACE_MS = 60_000;

const waitingText = (request: StationRequest | undefined, note: string | undefined): string => {
	const progress = request === undefined ? null : progressOf(request.outcome);
	return [note, progress === null ? null : `Pantry is ${progress}.`, STILL_WAITING].filter((part) => part !== undefined && part !== null).join(" ");
};

const pointedAt = (leased: ReturnType<typeof leasedOf>): string => {
	const api = apiOf(leased.connect);
	return `${leased.connect.dbUrl}${api === null ? "" : ` (API ${api})`}`;
};
const SHARED_NOTE = "This is the shared database every Worker on this schema uses; it keeps what earlier work migrated or seeded. Ask with fresh: true for a clean one.";
const NAMED_NOTE = "Not written to .env (only your main database is); connect with these URLs.";
const storageUrlOf = (connect: DatabaseConnect): string | undefined => (connect.needs === "db" ? undefined : connect.storageUrl);
const GCS_NOT_EMULATED = "GCS is not emulated for this lease.";
const gcsRouteOf = (adapter: DatabaseAdapter | undefined, connect: DatabaseConnect, file: string): string => {
	const url = storageUrlOf(connect);
	if (url === undefined || adapter?.storage === undefined) return GCS_NOT_EMULATED;
	return `GCS goes to this lease's fake GCS at ${url} (${adapter.storage.key} in ${file}); ask with storage: "none" for runs that must reach real GCS.`;
};
const sharedNote = (leased: ReturnType<typeof leasedOf>): string => (leased.mode === "shared" ? ` ${SHARED_NOTE}` : "");
const namedLine = (leased: ReturnType<typeof leasedOf>, slot: string, file: string, adapter: DatabaseAdapter): string =>
	`Database ${slot} ready (${leased.mode}, ${leased.connect.needs}) at ${pointedAt(leased)}. ${gcsRouteOf(adapter, leased.connect, file)} Its keys are in ${file} (git-ignored); your .env stays on your main database, so load that file for what you run against this one: set -a; . ./${file}; set +a`;
const readyLine = (leased: ReturnType<typeof leasedOf>, slot: string, adapter: DatabaseAdapter | undefined): string =>
	leased.configured === null
		? `Database ${slot} ready (${leased.mode}, ${leased.connect.needs}) at ${pointedAt(leased)}. ${NAMED_NOTE}`
		: `Database ready (${leased.mode}, ${leased.connect.needs}): ${leased.configured.file} now points at ${pointedAt(leased)}. ${gcsRouteOf(adapter, leased.connect, leased.configured.file)}${sharedNote(leased)}`;
const isMissing = (path: string): Promise<boolean> => stat(path).then(() => false, () => true);
const unseedableIn = async (seed: Seed | undefined, cwd: string): Promise<string | null> =>
	seed !== undefined && (await isMissing(join(cwd, seed.requires.path)))
		? `Your checkout ${cwd} has no ${seed.requires.path}, so the seed (${seed.command.join(" ")}) cannot run. ${seed.requires.fix}`
		: null;
const seededLine = (seed: Seed | undefined): string => (seed === undefined ? "" : ` Seeded with ${seed.command.join(" ")}; do not seed it again.`);

export type DatabaseAnswer =
	| { state: "ready"; lease: string; slot: string; mode: LeaseMode; needs: Need; connect: DatabaseConnect; configured: Configured | null; text: string }
	| { state: "waiting"; text: string };

const POLL_MS = 2_000;
export const DATABASE_WAIT_MS = 45_000;
const RENEW_MS = 10 * 60_000;
export const PAUSE_GRACE_MS = EXITED_GRACE_MS;

const HELD_ELSEWHERE = "One .env serves one database, and another Worker standing in this checkout holds it. Call database again: if this checkout's database cannot serve you, Workers stands you in a clone of your own.";

const choiceOf = (request: StationRequest): LeaseChoice => {
	try {
		const asked = leaseAskOf(request.input);
		return { slot: asked.slot, fresh: asked.fresh, storage: asked.storage === null ? "none" : "lease" };
	} catch {
		return MAIN_LEASE;
	}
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
	/** Holders whose Workers record says their case is done or closed. */
	finishedHolders(): Promise<string[]>;
	monitorHolders(): Promise<ReadonlySet<string>>;
	commandsOf(tend: WorkerTend): ManagedCommandRunner;
	/** Stands the holder in a checkout of its own, in the station it stands in; the answer's sentence says where it stands and why. */
	ownCheckout(tend: WorkerTend, holder: DatabaseHolder): Promise<{ note: string }>;
	writes: DatabaseWritesStore;
	leaseMigrations: LeaseMigrationsStore;
	adapters: readonly DatabaseAdapter[];
	agentShell: string | null;
	report: (line: string) => void;
	sleep: (ms: number) => Promise<void>;
	now: () => number;
	newId: () => string;
	waitMs: number;
}) => {
	const { adapters, sleep, now, waitMs, report } = deps;
	const answeredInCall = new Set<string>();
	const answerKey = (request: StationRequest): string => `${request.id}@${request.openedAt}`;
	const seeding = new Map<string, { sessionId: string; slot: string; input: unknown }>();
	const seedingOf = (sessionId: string, slot: string) => [...seeding.values()].find((held) => held.sessionId === sessionId && held.slot === slot);
	const isSeedingFor = (sessionId: string, slot: string): boolean => seedingOf(sessionId, slot) !== undefined;
	const rebuilds = new Map<string, { sessionId: string; slot: string; input: unknown; release: string | null }>();
	const slotKey = (sessionId: string, slot: string): string => `${sessionId}/${slot}`;
	let renewedAt = Number.NEGATIVE_INFINITY;
	let renewedFor = "";
	const restingSince = new Map<string, number>();
	const goneHolders = new Set<string>();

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

	const openLease = async (requests: Requests, id: string, input: Record<string, unknown>, source: string, fresh: boolean): Promise<void> => {
		if (!fresh) {
			await requests.open({ id, to: deps.pantry, kind: PANTRY_LEASE, input });
			return;
		}
		const { migrations: _recorded, ...rest } = input;
		const migrations = await migrationsIn(source);
		await deps.leaseMigrations.put({ id, migrations, keptAt: now() });
		await requests.open({ id, to: deps.pantry, kind: PANTRY_LEASE, input: { ...rest, migrationsDigest: migrationsDigestOf(migrations) } });
	};

	const recordedOf = async (request: StationRequest): Promise<StationRequest> => {
		const digest = recordedDigestOf(request.input);
		if (migrationsOf(request.input) !== null || digest === null) return request;
		const kept = await deps.leaseMigrations.of(request.id);
		return kept === undefined || migrationsDigestOf(kept) !== digest ? request : { ...request, input: { ...(request.input as object), migrations: kept } };
	};

	const takeRecorded = async (request: StationRequest): Promise<StationRequest> => {
		const recorded = await recordedOf(request);
		await deps.leaseMigrations.drop(request.id);
		return recorded;
	};

	const keptPruned = async (asked: readonly StationRequest[]): Promise<void> => {
		const open = new Set(asked.filter((request) => request.kind === PANTRY_LEASE).map((request) => request.id));
		for (const kept of await deps.leaseMigrations.list()) if (!open.has(kept.id) && now() - kept.keptAt >= KEPT_GRACE_MS) await deps.leaseMigrations.drop(kept.id);
	};

	const freshAskOf = async (requests: Requests, mode: LeaseMode, sessionId: string): Promise<StationRequest | null> => {
		const [asked] = (await requests.list({ id: leaseRequestId(mode, sessionId) })).requests;
		try {
			return asked !== undefined && leaseAskOf(asked.input).fresh ? asked : null;
		} catch {
			return null;
		}
	};

	const seeded = async (tend: WorkerTend, seed: Seed, cwd: string, env?: Readonly<Record<string, string>>): Promise<void> => {
		const what = seed.command.join(" ");
		const run = () => runChecked(deps.commandsOf(tend), inAgentShell(seed.command, deps.agentShell), { cwd, timeoutMs: seed.timeoutMs, env });
		try {
			await run();
			return;
		} catch (error) {
			report(`the seed (${what}) in ${cwd} failed, so Workers runs it once more on the same database: ${messageOf(error)}`);
		}
		try {
			await run();
		} catch (error) {
			throw new Error(`The seed (${what}) failed again after one retry on the same database: ${messageOf(error)}`);
		}
	};

	const seedInBackground = (tend: WorkerTend, request: StationRequest, leaseInput: unknown, sessionId: string, seed: Seed, cwd: string, env: Readonly<Record<string, string>>, configure: () => Promise<Configured>): void => {
		const key = answerKey(request);
		const seededThenAnswered = async (): Promise<void> => {
			let answer: { result: Configured } | { refusal: string };
			try {
				await seeded(tend, seed, cwd, env);
				answer = { result: await configure() };
			} catch (error) {
				answer = { refusal: messageOf(error) };
			}
			await settleOnce(tend.requests, request.id, answer);
		};
		const start = () => {
			seeding.set(key, { sessionId, slot: MAIN_SLOT, input: leaseInput });
			return { result: seededThenAnswered().finally(() => seeding.delete(key)), teardown: () => {} };
		};
		void tend.manage(start).catch((error) => report(`could not finish seeding ${cwd} for ${request.id}: ${messageOf(error)}`));
	};

	const mailOf = (request: StationRequest, state: string): string => `pantry-${request.id}-${Date.parse(request.openedAt)}-${state}`;

	const seedNamedInBackground = (tend: WorkerTend & { sessions: Mail }, request: StationRequest, sessionId: string, slot: string, seed: Seed, cwd: string, env: Readonly<Record<string, string>>, written: () => Promise<string>): void => {
		const key = answerKey(request);
		const seededThenTold = async (): Promise<void> => {
			let body: string;
			try {
				await seeded(tend, seed, cwd, env);
				body = `${await readyOpening(request.input)} ${await written()}${seededLine(seed)}`;
			} catch (error) {
				await release(tend.requests, sessionId, slot);
				body = `Pantry could not give you a database: ${messageOf(error)}`;
			}
			if (rebuilds.has(slotKey(sessionId, slot))) return;
			await tend.sessions.send({ id: sessionId, body, delivery: "steer", when: "now", requestId: mailOf(request, "seeded") });
		};
		const start = () => {
			seeding.set(key, { sessionId, slot, input: request.input });
			return { result: seededThenTold().finally(() => seeding.delete(key)), teardown: () => {} };
		};
		void tend.manage(start).catch((error) => report(`could not finish seeding database ${slot} in ${cwd} for ${sessionId}: ${messageOf(error)}`));
	};

	const namedReady = async (tend: WorkerTend & { sessions: Mail }, request: StationRequest, sessionId: string, choice: LeaseChoice, leased: ReturnType<typeof leasedOf>): Promise<string | null> => {
		const holder = await deps.holderOf(sessionId);
		if (holder === null) throw new Error(`Session ${sessionId} is not a Worker standing in a checkout here.`);
		const adapter = adapterOf(holder);
		const values = adapter.values(leased.connect);
		const written = async () => namedLine(leased, choice.slot, await writeLeaseEnv(holder.cwd, choice.slot, values), adapter);
		if (!choice.fresh || adapter.seed === undefined) return written();
		seedNamedInBackground(tend, request, sessionId, choice.slot, adapter.seed, holder.cwd, Object.fromEntries(values), written);
		return null;
	};

	const configureOne = async (tend: WorkerTend, request: StationRequest): Promise<void> => {
		const requests = tend.requests;
		if (request.from.kind !== "station" || request.from.stationId !== deps.pantry) {
			await settleOnce(requests, request.id, { refusal: "Only the Pantry station configures a Worker's database." });
			return;
		}
		if (seeding.has(answerKey(request))) return;
		let answer: { result: Configured } | { refusal: string };
		try {
			const ask = configureAskOf(request.input);
			const holder = await deps.holderOf(ask.holder.sessionId);
			if (holder === null) throw new Error(`Session ${ask.holder.sessionId} is not a Worker standing in a checkout here.`);
			const clone = await canonicalClone(holder.cwd);
			const record = await deps.writes.of(clone);
			const others = await standingOthers(record, clone, holder.sessionId);
			if (others.length === 0) {
				const adapter = adapterOf(holder);
				const configured = () => configureClone(deps.writes, holder.sessionId, holder.cwd, adapter, ask.lease, ask.connect, ask.mode, now, deps.newId);
				const fresh = adapter.seed === undefined ? null : await freshAskOf(requests, ask.mode, holder.sessionId);
				if (adapter.seed !== undefined && fresh !== null) {
					seedInBackground(tend, request, (await recordedOf(fresh)).input, holder.sessionId, adapter.seed, holder.cwd, Object.fromEntries(adapter.values(ask.connect)), configured);
					return;
				}
				answer = { result: await configured() };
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

	const configure = async (tend: WorkerTend, pending: readonly StationRequest[], only?: string): Promise<void> => {
		const isServed = (request: StationRequest): boolean =>
			request.kind === DATABASE_CONFIGURE && request.to === deps.workers && request.outcome.state === "pending" && (only === undefined || holderSessionOf(request) === only);
		for (const request of pending.filter(isServed)) await configureOne(tend, request);
	};

	const ask = async (tend: WorkerTend & { sessions: Mail }, sessionId: string, name: string, derived: LeaseMode, asked: Need, lease: LeaseChoice = MAIN_LEASE): Promise<DatabaseAnswer> => {
		const requests = tend.requests;
		const deadline = now() + waitMs;
		const holder = await deps.holderOf(sessionId);
		if (holder === null) throw new Error("Only a Worker standing in a checkout here asks for a database.");
		const isMain = lease.slot === MAIN_SLOT;
		const mode: LeaseMode = lease.fresh || !isMain ? "isolated" : derived;
		const adapter = adapterOf(holder);
		const seed = lease.fresh ? adapter.seed : undefined;
		const needs = seed === undefined || covers(asked, seed.needs) ? asked : seed.needs;
		const asksOf = async (held: LeaseMode) => (await requests.list({ id: leaseRequestId(held, sessionId, lease.slot) })).requests[0];
		const standingAsk = await asksOf(mode);
		const otherAsk = await asksOf(mode === "shared" ? "isolated" : "shared");
		const pending = [standingAsk, otherAsk].find((request) => request?.outcome.state === "pending");
		if (rebuilds.has(slotKey(sessionId, lease.slot))) return { state: "waiting", text: REBUILDING };
		const building = pending === undefined ? seedingOf(sessionId, lease.slot)?.input : (await recordedOf(pending)).input;
		if (lease.fresh && building !== undefined && (await driftOf(building)).changed) {
			await rebuild(requests, sessionId, lease.slot, building, pending);
			return { state: "waiting", text: REBUILDING };
		}
		if (pending !== undefined) return { state: "waiting", text: waitingText(pending, isSeedingFor(sessionId, lease.slot) ? SEEDING : undefined) };
		if (isSeedingFor(sessionId, lease.slot)) return { state: "waiting", text: waitingText(undefined, SEEDING) };
		const clone = await canonicalClone(holder.cwd);
		const record = await deps.writes.of(clone);
		const others = isMain ? await standingOthers(record, clone, sessionId) : [];
		const checkoutNeeds = others.length > 0 && mode === "shared" && record?.mode === "shared" && record.connect !== null ? record.connect.needs : null;
		const sharesStorage = lease.storage === "lease" || record?.connect === null || record?.connect === undefined || storageUrlOf(record.connect) === undefined;
		const sharedNeeds = checkoutNeeds !== null && covers(checkoutNeeds, needs) && sharesStorage ? checkoutNeeds : null;
		const sharing = sharedNeeds !== null;
		let served = holder;
		let note: string | undefined;
		if (others.length > 0 && !sharing) {
			note = (await deps.ownCheckout(tend, holder)).note;
			const moved = await deps.holderOf(sessionId);
			if (moved === null) throw new Error("The Worker stood in a clone of its own is not standing there.");
			served = moved;
		}
		const unseedable = await unseedableIn(seed, served.cwd);
		if (unseedable !== null) throw new Error(note === undefined ? unseedable : `${note} ${unseedable}`);
		const companion = lease.storage === "none" ? undefined : adapterOf(served).storage;
		const storage = companion === undefined ? {} : { storage: { compose: join(served.cwd, companion.compose), service: companion.service, port: companion.port, ...(companion.advertise === undefined ? {} : { advertise: companion.advertise }) } };
		const id = leaseRequestId(mode, sessionId, lease.slot);
		if (standingAsk !== undefined) await requests.forget({ id });
		const source = join(served.cwd, "supabase");
		await openLease(requests, id, { kind: "supabase", source, mode, needs: sharedNeeds ?? needs, slot: lease.slot, fresh: lease.fresh, holder: { station: served.station, sessionId, name }, ...storage }, source, lease.fresh);
		for (;;) {
			const [listed] = (await requests.list({ id })).requests;
			const request = listed === undefined || listed.outcome.state === "pending" ? listed : await takeRecorded(listed);
			if (request === undefined) return { state: "waiting", text: note === undefined ? ANSWERED_BY_MAIL : `${note} ${ANSWERED_BY_MAIL}` };
			if (request.outcome.state === "refused") {
				answeredInCall.add(answerKey(request));
				await requests.forget({ id });
				throw new Error(request.outcome.refusal);
			}
			if (request.outcome.state === "settled") {
				answeredInCall.add(answerKey(request));
				await requests.forget({ id });
				const leased = leasedOf(request.outcome.result);
				if (!isMain) {
					const ready = await namedReady(tend, request, sessionId, lease, leased);
					if (ready === null) return { state: "waiting", text: waitingText(undefined, SEEDING) };
					return { state: "ready", ...leased, slot: lease.slot, text: await warnedOf(request.input, ready) };
				}
				const text = sharing
					? `Database ready (shared, ${leased.connect.needs}): ${adapterOf(served).file} already points at ${pointedAt(leased)} — the database every Worker standing in this checkout uses. ${gcsRouteOf(adapterOf(served), leased.connect, adapterOf(served).file)} ${SHARED_NOTE}`
					: `${note === undefined ? "" : `${note} `}${readyLine(leased, lease.slot, adapterOf(served))}${seededLine(seed)}`;
				return { state: "ready", ...leased, slot: lease.slot, text: await warnedOf(request.input, text) };
			}
			if (now() >= deadline) return { state: "waiting", text: waitingText(request, note) };
			await configure(tend, (await requests.list()).requests, sessionId);
			if (isMain && isSeedingFor(sessionId, MAIN_SLOT)) return { state: "waiting", text: waitingText(request, note === undefined ? SEEDING : `${note} ${SEEDING}`) };
			await sleep(POLL_MS);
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

	const releasing = (requests: Requests, sessionId: string, slot?: string): Promise<string> => deps.writes.serial(async () => {
		const id = `release-${deps.newId()}`;
		try {
			await requests.open({ id, to: deps.pantry, kind: PANTRY_RELEASE, input: slot === undefined ? { holder: sessionId } : { holder: sessionId, slot } });
		} finally {
			if (slot === undefined || slot === MAIN_SLOT) await ended(await recordsOf(sessionId), sessionId);
			const holder = slot === MAIN_SLOT ? null : await deps.holderOf(sessionId);
			if (holder !== null) await removeLeaseEnv(holder.cwd, slot);
		}
		return id;
	});

	const release = async (requests: Requests, sessionId: string, slot?: string): Promise<{ requested: true }> => {
		await releasing(requests, sessionId, slot);
		return { requested: true };
	};

	const rebuild = async (requests: Requests, sessionId: string, slot: string, input: unknown, pending: StationRequest | undefined): Promise<void> => {
		if (pending !== undefined) answeredInCall.add(answerKey(pending));
		const release = isSeedingFor(sessionId, slot) ? null : await releasing(requests, sessionId, slot);
		rebuilds.set(slotKey(sessionId, slot), { sessionId, slot, input, release });
	};

	const rebuildOne = async (requests: Requests, key: string, building: { sessionId: string; slot: string; input: unknown; release: string | null }): Promise<void> => {
		if (building.release === null) {
			if (!isSeedingFor(building.sessionId, building.slot)) rebuilds.set(key, { ...building, release: await releasing(requests, building.sessionId, building.slot) });
			return;
		}
		const [released] = (await requests.list({ id: building.release })).requests;
		if (released?.outcome.state === "pending") return;
		const ask = leaseAskOf(building.input);
		const id = leaseRequestId(ask.mode, building.sessionId, building.slot);
		const [old] = (await requests.list({ id })).requests;
		if (old?.outcome.state === "pending") return;
		if (old !== undefined) await requests.forget({ id });
		if (released !== undefined) await requests.forget({ id: building.release });
		await openLease(requests, id, building.input as Record<string, unknown>, ask.source, true);
		rebuilds.delete(key);
	};

	const rebuilt = async (requests: Requests): Promise<void> => {
		for (const [key, building] of [...rebuilds]) {
			try {
				await rebuildOne(requests, key, building);
			} catch (error) {
				rebuilds.delete(key);
				report(`could not build ${building.sessionId}'s database ${building.slot} again from its current migrations: ${messageOf(error)}`);
			}
		}
	};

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

	const freshSeedOf = async (sessionId: string, choice: LeaseChoice): Promise<Seed | undefined> => {
		const holder = choice.fresh ? await deps.holderOf(sessionId) : null;
		return holder?.repository === undefined ? undefined : adapterFor(holder.repository, adapters)?.seed;
	};

	const adapterOfHolder = async (sessionId: string): Promise<DatabaseAdapter | undefined> => {
		const standing = await deps.holderOf(sessionId);
		return standing?.repository === undefined ? undefined : adapterFor(standing.repository, adapters);
	};

	const settledBody = async (tend: WorkerTend & { sessions: Mail }, request: StationRequest, holder: string, result: unknown): Promise<string | null> => {
		const leased = leasedOf(result);
		const choice = choiceOf(request);
		if (choice.slot === MAIN_SLOT) return `${await readyOpening(request.input)} ${readyLine(leased, choice.slot, await adapterOfHolder(holder))}${seededLine(await freshSeedOf(holder, choice))}`;
		const ready = await namedReady(tend, request, holder, choice, leased);
		return ready === null ? null : `${await readyOpening(request.input)} ${ready}`;
	};

	const tell = async (tend: WorkerTend & { sessions: Mail }, asked: readonly StationRequest[]): Promise<void> => {
		const isAnswered = (request: StationRequest): boolean => request.to === deps.pantry && request.outcome.state !== "pending";
		for (const request of asked.filter(isAnswered)) {
			try {
				if (request.kind === PANTRY_RENEW) await endUnrenewed(request);
				const answeredRequest = request.kind === PANTRY_LEASE ? await takeRecorded(request) : request;
				await tend.requests.forget({ id: request.id });
				const holder = request.kind === PANTRY_LEASE ? holderSessionOf(request) : undefined;
				if (holder !== undefined && !answeredInCall.delete(answerKey(request))) {
					const { outcome } = request;
					const body = outcome.state === "settled" ? await settledBody(tend, answeredRequest, holder, outcome.result) : `Pantry could not give you a database: ${outcome.state === "refused" ? outcome.refusal : "its answer was lost"}`;
					if (body !== null) await tend.sessions.send({ id: holder, body, delivery: "steer", when: "now", requestId: mailOf(request, outcome.state) }).catch((error) => report(`could not tell ${holder} about ${request.id} (${outcome.state}): ${messageOf(error)}`));
				}
			} catch (error) {
				report(`could not handle Pantry's ${request.kind} answer ${request.id}: ${messageOf(error)}`);
			}
		}
	};

	const nameOf = (session: BoardSession): string | undefined => session.displayName?.trim() || session.callsign?.trim() || undefined;

	const isGone = async (tend: WorkerTend, holder: string): Promise<boolean> => {
		const sessionAwait = tend.sessions.await;
		if (!goneHolders.has(holder) && sessionAwait !== undefined && await answeredGone(sessionAwait, holder)) goneHolders.add(holder);
		return goneHolders.has(holder);
	};

	const isResting = async (tend: WorkerTend, holder: string, session: BoardSession | undefined, finished: ReadonlySet<string>): Promise<boolean> => {
		if (session === undefined) {
			const sessionAwait = tend.sessions.await;
			return sessionAwait === undefined || !(await answeredRunning(sessionAwait, holder));
		}
		return isExited(session) || (finished.has(holder) && session.conversation?.status !== "running");
	};

	const isIdle = (session: BoardSession | undefined, monitoring: ReadonlySet<string>): boolean =>
		session !== undefined && laneAtRest(session) && !monitoring.has(session.id);

	const renewAskOf = async (tend: WorkerTend, sessions: readonly BoardSession[]): Promise<RenewAsk> => {
		const board = new Map(sessions.map((session) => [session.id, session]));
		const finished = new Set(await deps.finishedHolders());
		const standing: string[] = [];
		for (const holder of await deps.liveHolders()) if (board.has(holder) || !(await isGone(tend, holder))) standing.push(holder);
		for (const holder of [...restingSince.keys()].filter((held) => !standing.includes(held))) restingSince.delete(holder);
		for (const holder of standing) {
			if (!(await isResting(tend, holder, board.get(holder), finished))) restingSince.delete(holder);
			else if (!restingSince.has(holder)) restingSince.set(holder, now());
		}
		const isPaused = (holder: string): boolean => {
			const since = restingSince.get(holder);
			return since !== undefined && now() - since >= PAUSE_GRACE_MS;
		};
		const paused = standing.filter(isPaused);
		const names = Object.fromEntries(standing.flatMap((holder) => {
			const session = board.get(holder);
			const name = session === undefined ? undefined : nameOf(session);
			return name === undefined ? [] : [[holder, name]];
		}));
		const pausedSince = Object.fromEntries(paused.map((holder) => [holder, new Date(restingSince.get(holder) ?? now()).toISOString()]));
		const holders = standing.filter((holder) => !isPaused(holder));
		const monitoring = await deps.monitorHolders();
		return { holders, paused, pausedSince, names, idle: holders.filter((holder) => isIdle(board.get(holder), monitoring)) };
	};

	const lostTold = async (tend: WorkerTend & { sessions: Mail }, pending: readonly StationRequest[]): Promise<void> => {
		const isNotice = (request: StationRequest): boolean => request.kind === DATABASE_LOST && request.to === deps.workers && request.outcome.state === "pending" && request.from.kind === "station" && request.from.stationId === deps.pantry;
		for (const request of pending.filter(isNotice)) {
			try {
				const notice = lostNoticeOf(request.input);
				const holder = notice.holder.sessionId;
				const body = `Pantry released your database ${notice.lease} on :${notice.port}: ${notice.why}. Its data is gone; call actions.workers.database for a new one.`;
				const isTold = !(await isGone(tend, holder)) && await tend.sessions.send({ id: holder, body, delivery: "steer", when: "now", requestId: request.id }).then(() => true, (error: unknown) => {
					report(`could not tell ${holder} Pantry released ${notice.lease}: ${messageOf(error)}`);
					return false;
				});
				await settleOnce(tend.requests, request.id, { result: { told: isTold } });
			} catch (error) {
				report(`could not tell a holder Pantry released its database (${request.id}): ${messageOf(error)}`);
			}
		}
	};

	const tick = async (tend: WorkerTend & { sessions: Mail }, ctx: { requests: readonly StationRequest[]; asked: readonly StationRequest[]; sessions: readonly BoardSession[] }): Promise<void> => {
		await tell(tend, ctx.asked);
		await rebuilt(tend.requests);
		await keptPruned(ctx.asked).catch((error) => report(`could not prune the migrations kept for fresh leases: ${messageOf(error)}`));
		await configure(tend, ctx.requests);
		await lostTold(tend, ctx.requests);
		await sweep(tend.requests).catch((error) => report(`could not go through the clones Pantry configured: ${messageOf(error)}`));
		const asked = await renewAskOf(tend, ctx.sessions);
		const askedFor = JSON.stringify(asked);
		if (now() - renewedAt >= RENEW_MS || askedFor !== renewedFor) {
			await tend.requests.open({ id: `renew-${deps.newId()}`, to: deps.pantry, kind: PANTRY_RENEW, input: asked });
			renewedAt = now();
			renewedFor = askedFor;
		}
	};

	const chips = async (ctx: { requests: readonly StationRequest[]; asked: readonly StationRequest[] }): Promise<ReadonlyMap<string, string>> => {
		const worn = new Map<string, string>();
		ctx.asked.filter(isPendingLease).forEach((request, index) => {
			const holder = holderSessionOf(request);
			const word = (progressOf(request.outcome) ?? "waiting for a database").split(";")[0]!;
			if (holder !== undefined) worn.set(holder, index === 0 ? word : `${word} (${ordinal(index + 1)})`);
		});
		for (const [holder, chip] of databaseRestoreChips(await deps.writes.list())) worn.set(holder, chip);
		return worn;
	};

	return { ask, release, restore, configure, tick, chips };
};

export type Databases = ReturnType<typeof createDatabases>;

type Supervised = { sessionId: string | null; supervisor: string | null };

export const holderReleaseRefusal = (caller: { kind: "user" } | { kind: "agent"; sessionId: string }, holder: string, workers: readonly Supervised[]): string | null => {
	const supervisor = workers.find((worker) => worker.sessionId === holder)?.supervisor ?? null;
	if (caller.kind === "user" || caller.sessionId === holder || caller.sessionId === supervisor) return null;
	return supervisor === null
		? `Only ${holder} itself or the person may release ${holder}'s databases.`
		: `Only ${holder} itself, its supervisor ${supervisor}, or the person may release ${holder}'s databases.`;
};

export const refuseDatabaseDrift = async (runner: ManagedCommandRunner, holder: DatabaseHolder | null, adapters: readonly DatabaseAdapter[]): Promise<void> => {
	if (holder === null) return;
	const adapter = holder.repository === undefined ? undefined : adapterFor(holder.repository, adapters);
	const drift = await databaseConfigDrift(runner, holder.cwd, adapter);
	if (drift.length > 0) throw new Error(`Not done yet: ${drift.join(" ")}`);
};
