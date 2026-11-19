
import { progressOf, REQUEST_PROGRESS_MAX_LENGTH, type StationProps, type StationRequest, type Tend } from "tend";

import { messageOf } from "./lib/errors";
import { PassStopped } from "./lib/pass-step";
import {
	configuredOf,
	configureRequestId,
	DATABASE_CONFIGURE,
	DATABASE_LOST,
	leaseAskOf,
	lostRequestId,
	MAIN_SLOT,
	MAX_SLOTS,
	PANTRY_LEASE,
	PANTRY_RELEASE,
	PANTRY_RENEW,
	releaseAskOf,
	renewAskOf,
	troubleTold,
	apiOf,
	covers,
	type Configured,
	type DatabaseConnect,
	type Holder,
	type LeaseAsk,
	type Leased,
	type LeaseMode,
	type LostNotice,
	type Need,
	type StorageCompanion,
} from "./lib/pantry-protocol";
import { refuseUnread, settleOnce, type RequestPass } from "./lib/request-pass";
import { clip, countWord, listOf, ordinal } from "./lib/text";
import { storagePortOf, storageProjectOf, storageUrlOf, type StorageDriver } from "./kinds/storage";
import { blockOfPort, databasePortOf, isPortTaken, NEED_OF, projectOf, troubleOf, volumeOf, type SupabaseDriver } from "./kinds/supabase";
import { goldenKeyOf, goldenProjectOf, goldenRemoving, recordOf, shortKeyOf, type Golden, type ReadyGolden } from "./golden";
import { configurationOf, diskOf, admitsStorage, changesStorage, freeableOf, isRunning, isUsable, leaseAdmissionOf, placementOf, readinessOf, roomOf, schemaOf, startOf, type Freeable } from "./lease-policy";
import type { Shown } from "./lib/rules-engine";
import { gigabytes, WAITING_WORDS, type Figures, type MachineWait, type PantryDraw, type PantryEvent, type Stray, type WaitingFor } from "./view";

export type { PantryDraw } from "./view";

/** What a pass is handed: Pantry also writes what a pending ask waits on as its progress. */
export type PantryPass = RequestPass & { tend: { requests: Pick<Tend["requests"], "progress"> }; ctx: Pick<StationProps, "signal"> };

const RETIRED_LEASE_WAITING = "lease-waiting";

export type InstanceState = "preparing" | "starting" | "ready" | "stopped" | "failed" | "removing";

export type Instance = {
	id: string;
	digest: string;
	golden: string | null;
	mode: LeaseMode;
	needs: Need;
	block: number;
	workdir: string;
	storage: StorageCompanion | null;
	state: InstanceState;
	dirty: boolean;
	connect?: DatabaseConnect;
	error?: string;
	createdAt: string;
	idleSince?: string;
	stoppedAt?: string;
	failedAt?: string;
	activity?: number;
	reclaimed?: Reclaimed;
};

export type Reclaimed = { sessionId: string; name: string; slot: string; mode: LeaseMode; at: string; why: string };

export type Lease = {
	id: string;
	instance: string;
	mode: LeaseMode;
	needs: Need;
	slot: string;
	holder: Holder;
	grantedAt: string;
	renewedAt: string;
	pausedAt: string | null;
	missingSince: string | null;
	kept: boolean;
	idleSince: string | null;
	lastUsedAt: string;
	request?: string;
	configured?: Configured | null;
};

export type PoolState = { since: string | null; goldens: Golden[]; instances: Instance[]; leases: Lease[]; events: PantryEvent[] };

export const EMPTY_POOL: PoolState = { since: null, goldens: [], instances: [], leases: [], events: [] };

export const KEPT_FROM_THE_START = new Date(0).toISOString();

export type Folder = { name: string; changedAt: number };

export type PoolSettings = {
	idleGraceMs: number;
	dataTtlMs: number;
	leaseTtlMs: number;
	goldenTtlMs: number;
	failedTtlMs: number;
	pausedTtlMs: number;
	unnamedGraceMs: number;
	diskFloorBytes: number;
	diskWaitMs: number;
	maxRunning: number;
	reclaimIdleMs: number;
};

export const DEFAULT_POOL_SETTINGS: PoolSettings = {
	idleGraceMs: 30 * 60_000,
	dataTtlMs: 24 * 60 * 60_000,
	leaseTtlMs: 30 * 60_000,
	goldenTtlMs: 24 * 60 * 60_000,
	failedTtlMs: 30 * 60_000,
	pausedTtlMs: 24 * 60 * 60_000,
	unnamedGraceMs: 10 * 60_000,
	diskFloorBytes: 15e9,
	diskWaitMs: 10 * 60_000,
	maxRunning: 8,
	reclaimIdleMs: 2 * 60 * 60_000,
};

export type PoolStore = { read(): Promise<PoolState>; write(state: PoolState): Promise<void> };

/** A waiting note names this many running holders, then counts the rest. */
const HOLDERS_NAMED = 3;

type MemoryAnswer = Awaited<ReturnType<Tend["memory"]["ask"]>>;

/** What a start waits for: CPU when the machine says so; a tend too old to say holds starts only for memory. */
const machineWaitOf = (answer: MemoryAnswer | null): MachineWait =>
	answer !== null && answer.state === "waiting" && "for" in answer && answer.for === "cpu" ? "cpu" : "memory";

const heldOf = (wait: MachineWait | undefined): { waitingForMemory?: true; waitingForCpu?: true } => {
	if (wait === undefined) return {};
	return wait === "cpu" ? { waitingForMemory: true, waitingForCpu: true } : { waitingForMemory: true };
};

export type PoolDeps = {
	store: PoolStore;
	driver: SupabaseDriver;
	storage: StorageDriver;
	preflight(source: string): Promise<string | null>;
	digest(source: string): Promise<string>;
	prepare(source: string, workdir: string, project: string, block: number): Promise<void>;
	reblock(workdir: string, project: string, block: number): Promise<void>;
	removeWorkdir(workdir: string): Promise<void>;
	workdirOf(instance: string): string;
	goldenWorkdirOf(shortKey: string): string;
	foldersOnDisk(): Promise<Folder[]>;
	goldenFoldersOnDisk(): Promise<Folder[]>;
	workers: string;
	settings: PoolSettings;
	newId(): string;
	now(): number;
	memory: Pick<Tend["memory"], "ask" | "withdraw" | "machines"> & { settle?: (input: { key: string }) => Promise<void> };
};

type BuildingGolden = Extract<Golden, { state: "building" }>;

const memoryKeyOf = (instance: string): string => `database ${instance}`;
const goldenJobOf = (key: string): string => `golden ${shortKeyOf(key)}`;

const EVENTS_KEPT = 20;
const LEFTOVERS_PER_PASS = 10;

const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const LAST_BLOCK = 99;
const ACTIVITY_EVERY_MS = 60_000;

const durationWords = (ms: number): string => (ms % 3_600_000 === 0 ? countWord(ms / 3_600_000, "hour") : countWord(Math.round(ms / 60_000), "minute"));

export const reclaimWhy = (settings: Pick<PoolSettings, "reclaimIdleMs">): string => `its holder sat idle and its database went unused for ${durationWords(settings.reclaimIdleMs)}`;
const PORT_ATTEMPTS = 3;

const once = <T>(read: () => Promise<T>): (() => Promise<T>) => {
	let reading: Promise<T> | null = null;
	return () => reading ??= read();
};

const explanationOf = <R>(shown: Shown<R>) => ({ matched: shown.matched, passedOver: shown.passedOver });

type Leftovers = { word: string; folders(): Promise<Folder[]>; named(state: PoolState): Promise<ReadonlySet<string>>; destroy(name: string): Promise<void> };

export const createPantry = (deps: PoolDeps) => {
	const { now } = deps;
	const iso = (at: number) => new Date(at).toISOString();
	const jobs = new Map<string, Promise<void>>();
	const waitingForMemory = new Map<string, MachineWait>();
	const waitingForRoom = new Set<string>();
	const unremovable = new Set<string>();
	const toldOnce = new Map<string, string>();
	const unnotedWaits = new Set<string>();
	let diskError: string | null = null;
	const olderTold = new Map<string, number>();
	let waiting = new Map<string, WaitingFor>();
	let diskNotes = new Map<string, string>();
	const diskWaits = new Map<string, number>();
	let isFirstPass = true;
	let unsent: LostNotice[] = [];
	let queue: Promise<unknown> = Promise.resolve();
	const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
		const next = queue.then(work, work);
		queue = next.catch(() => undefined);
		return next;
	};

	const reclaiming = reclaimWhy(deps.settings);
	const untold: ReadonlySet<string> = new Set(["you released it", "its holder was done with it", "its holder moved to its new database", reclaiming]);
	const probedAt = new Map<string, number>();

	const noted = (state: PoolState, text: string): PoolState => ({ ...state, events: [{ at: iso(now()), text }, ...state.events].slice(0, EVENTS_KEPT) });
	const leasesOn = (state: PoolState, instance: string): Lease[] => state.leases.filter((lease) => lease.instance === instance);
	const described = (state: PoolState, instance: Instance): string => {
		const holders = leasesOn(state, instance.id).map((lease) => lease.holder.name);
		const forWhom = holders.length === 0 ? "" : ` for ${listOf(holders)}`;
		const port = instance.connect === undefined ? "" : ` on :${new URL(apiOf(instance.connect) ?? instance.connect.dbUrl).port}`;
		return `the ${instance.mode} database${forWhom}${port}`;
	};
	const schemaNamed = (golden: Pick<Golden, "key">): string => `the schema ${shortKeyOf(golden.key)}`;
	const withInstance = (state: PoolState, id: string, change: (instance: Instance) => Instance): PoolState =>
		({ ...state, instances: state.instances.map((instance) => (instance.id === id ? change(instance) : instance)) });
	const withLease = (state: PoolState, id: string, change: (lease: Lease) => Lease): PoolState =>
		({ ...state, leases: state.leases.map((lease) => (lease.id === id ? change(lease) : lease)) });
	const withGolden = (state: PoolState, key: string, change: (golden: Golden) => Golden): PoolState =>
		({ ...state, goldens: state.goldens.map((golden) => (golden.key === key ? change(golden) : golden)) });
	const used = (state: PoolState, key: string): PoolState => withGolden(state, key, (golden) => ({ ...golden, lastUsedAt: iso(now()) }));

	const tellHolders = (state: PoolState, going: readonly Lease[], why: string): void => {
		for (const lease of going) {
			const instance = state.instances.find((candidate) => candidate.id === lease.instance);
			if (instance !== undefined) unsent.push({ lease: lease.id, holder: lease.holder, port: instance.connect === undefined ? databasePortOf(instance.block) : Number(new URL(instance.connect.dbUrl).port), why });
		}
	};

	const released = (state: PoolState, ids: readonly string[], why: string): PoolState => {
		const going = state.leases.filter((lease) => ids.includes(lease.id));
		if (going.length === 0) return state;
		const leases = state.leases.filter((lease) => !ids.includes(lease.id));
		const emptied = new Set(going.map((lease) => lease.instance).filter((instance) => !leases.some((lease) => lease.instance === instance)));
		const instances = state.instances.map((instance) => (emptied.has(instance.id) ? { ...instance, dirty: true, idleSince: iso(now()) } : instance));
		if (!untold.has(why)) tellHolders(state, going, why);
		const what = going.length === 1 ? "the database" : "the databases";
		return noted({ ...state, leases, instances }, `Released ${what} ${listOf(going.map((lease) => lease.holder.name))} held: ${why}.`);
	};

	const takenAway = async (workdir: string, project: string): Promise<void> => {
		await deps.driver.stop(workdir, project, { keepData: false });
		await deps.removeWorkdir(workdir);
	};
	const destroy = (id: string): Promise<void> => takenAway(deps.workdirOf(id), projectOf(id));
	const destroyGolden = (shortKey: string): Promise<void> => takenAway(deps.goldenWorkdirOf(shortKey), goldenProjectOf(shortKey));

	let volumesThisPass: Promise<ReadonlyMap<string, number>> | null = null;
	const volumeSizes = (): Promise<ReadonlyMap<string, number>> => volumesThisPass ??= deps.driver.volumeBytes().catch(() => new Map<string, number>());

	const withRemovalRecorded = (state: PoolState, going: ReadonlySet<string>, goldensGoing: ReadonlySet<string>): PoolState => {
		const isRecorded = (instance: Instance): boolean => going.has(instance.id) && instance.state !== "removing";
		const isGoldenRecorded = (golden: Golden): boolean => goldensGoing.has(golden.key) && golden.state !== "removing";
		if (!state.instances.some(isRecorded) && !state.goldens.some(isGoldenRecorded)) return state;
		return {
			...state,
			instances: state.instances.map((instance) => (isRecorded(instance) ? { ...instance, state: "removing", error: undefined } : instance)),
			goldens: state.goldens.map((golden) => (isGoldenRecorded(golden) ? goldenRemoving(golden) : golden)),
		};
	};

	const settledInto = async (change: (state: PoolState) => PoolState): Promise<void> => {
		await exclusive(async () => {
			await deps.store.write(change(await deps.store.read()));
		});
	};

	const goldenOf = (state: PoolState, key: string | null): ReadyGolden | null => {
		const golden = state.goldens.find((candidate) => candidate.key === key);
		return golden !== undefined && golden.state === "ready" ? golden : null;
	};

	const inBackground = (key: string, work: Promise<void>): void => {
		const job = work.catch((error: unknown) => {
			if (!(error instanceof PassStopped)) throw error;
		}).finally(() => jobs.delete(key));
		jobs.set(key, job);
	};

	const settled = (key: string): void => {
		if (typeof deps.memory.settle !== "function") return;
		deps.memory.settle({ key }).catch(() => {});
	};

	const startJob = (instance: Instance, golden: ReadyGolden | null): void => {
		inBackground(instance.id, (async () => {
			let change: (held: Instance) => Instance;
			let text: (whose: string) => string;
			try {
				if (instance.dirty) {
					if (golden === null) throw new Error("Pantry no longer holds the schema this database was cloned from.");
					await deps.driver.stop(instance.workdir, projectOf(instance.id), { keepData: false });
					await deps.driver.cloneVolume({ project: goldenProjectOf(golden.key), image: golden.image }, projectOf(instance.id));
				}
				let block = instance.block;
				const database = await onFreePorts(instance.block, () => deps.driver.bringUp(instance.workdir, projectOf(instance.id), { needs: instance.needs }), async (from, tried) => {
					block = await blockMoved(from, tried, instance.workdir, projectOf(instance.id), (state, to) => withInstance(state, instance.id, (held) => ({ ...held, block: to })));
					return block;
				});
				const connect = await withStorage(instance, block, database);
				settled(memoryKeyOf(instance.id));
				change = (held) => ({ ...held, state: "ready", connect, dirty: false, error: undefined });
				text = (whose) => `${sentence(whose)} is up${instance.dirty ? " with its data reset" : ""}.`;
			} catch (error) {
				settled(memoryKeyOf(instance.id));
				change = (held) => ({ ...held, state: "failed", error: messageOf(error), failedAt: iso(now()) });
				text = (whose) => `${sentence(whose)} failed to start: ${messageOf(error)}`;
			}
			await settledInto((state) => {
				const after = withInstance(state, instance.id, change);
				const standing = after.instances.find((held) => held.id === instance.id);
				return standing === undefined ? state : noted(after, text(described(after, standing)));
			});
		})());
	};

	const withStorage = async (instance: Instance, block: number, connect: DatabaseConnect): Promise<DatabaseConnect> => {
		if (instance.storage === null || connect.needs === "db") return connect;
		const port = storagePortOf(block);
		const project = storageProjectOf(instance.id);
		try {
			await deps.storage.up(project, instance.workdir, instance.storage, port);
		} catch (error) {
			await deps.storage.down(project).catch(() => undefined);
			throw new Error(`Its storage (${instance.storage.service}) did not start: ${messageOf(error)}`);
		}
		return { ...connect, storageUrl: storageUrlOf(port) };
	};

	const storageTakenDown = async (state: PoolState): Promise<PoolState> => {
		let running: ReadonlySet<string>;
		try {
			running = await deps.storage.running();
		} catch (error) {
			return toldOnceNoted(state, "storage", `Could not list the storage Pantry runs beside its databases: ${messageOf(error)}`);
		}
		const isHeld = (instance: Instance): boolean => instance.storage !== null && (jobs.has(instance.id) || ((instance.state === "ready" || instance.state === "starting") && leasesOn(state, instance.id).length > 0));
		const held = new Set(state.instances.filter(isHeld).map((instance) => storageProjectOf(instance.id)));
		let current = state;
		for (const project of [...running].filter((candidate) => !held.has(candidate))) {
			try {
				await deps.storage.down(project);
			} catch (error) {
				current = toldOnceNoted(current, `storage ${project}`, `Could not take down the storage ${project}: ${messageOf(error)}`);
			}
		}
		return current;
	};

	const toldOnceNoted = (state: PoolState, key: string, text: string): PoolState => {
		if (toldOnce.get(key) === text) return state;
		toldOnce.set(key, text);
		return noted(state, text);
	};

	const goldenJob = (golden: BuildingGolden): void => {
		const name = goldenJobOf(golden.key);
		inBackground(name, (async () => {
			let change: (held: Golden) => Golden;
			let text: string;
			try {
				const { image } = await onFreePorts(golden.block, () => deps.driver.buildGolden(golden.workdir, goldenProjectOf(golden.key)), (from, tried) =>
					blockMoved(from, tried, golden.workdir, goldenProjectOf(golden.key), (state, to) => withGolden(state, golden.key, (held) => (held.state === "building" ? { ...held, block: to } : held))));
				change = (held) => ({ ...recordOf(held), state: "ready", image, builtAt: iso(now()) });
				text = `Prepared ${schemaNamed(golden)}.`;
			} catch (error) {
				change = (held) => ({ ...recordOf(held), state: "failed", trouble: troubleOf(error), error: messageOf(error) });
				text = `${sentence(schemaNamed(golden))} failed to prepare: ${messageOf(error)}`;
			}
			settled(name);
			await settledInto((state) => (state.goldens.some((held) => held.key === golden.key) ? noted(withGolden(state, golden.key, change), text) : state));
		})());
	};

	type Start = { key: string; bytes: number; run(): void };
	const startsDue = (state: PoolState): Start[] => [
		...state.goldens
			.filter((golden): golden is BuildingGolden => golden.state === "building" && !jobs.has(goldenJobOf(golden.key)))
			.map((golden) => ({ key: goldenJobOf(golden.key), bytes: NEED_OF.db.bytes, run: () => goldenJob(golden) })),
		...state.instances
			.filter((instance) => instance.state === "starting" && !jobs.has(instance.id))
			.map((instance) => ({ key: memoryKeyOf(instance.id), bytes: NEED_OF[instance.needs].bytes, run: () => startJob(instance, goldenOf(state, instance.golden)) })),
	];

	const startWhenMemoryAllows = async (state: PoolState): Promise<void> => {
		const due = startsDue(state);
		let running = state.instances.filter((instance) => instance.state === "ready").length + jobs.size;
		const { maxRunning } = deps.settings;
		waitingForRoom.clear();
		for (const start of due) {
			const memory = running < maxRunning ? await deps.memory.ask({ key: start.key, bytes: start.bytes }) : null;
			const decision = startOf({ running, maxRunning, memory }).value;
			if (decision === "start") {
				waitingForMemory.delete(start.key);
				running += 1;
				start.run();
			} else if (decision === "wait for memory") {
				waitingForMemory.set(start.key, machineWaitOf(memory));
			} else {
				waitingForRoom.add(start.key);
			}
		}
		for (const key of [...waitingForMemory.keys()].filter((held) => !due.some((start) => start.key === held) || waitingForRoom.has(held))) {
			waitingForMemory.delete(key);
			await deps.memory.withdraw({ key });
		}
	};

	const roomMade = async (state: PoolState): Promise<PoolState> => {
		const decision = roomOf(state, waitingForMemory.size > 0 || waitingForRoom.size > 0, new Set(jobs.keys())).value;
		if (decision.kind === "wait") return state;
		const idle = decision.instance;
		try {
			await deps.driver.stop(idle.workdir, projectOf(idle.id), { keepData: true });
		} catch (error) {
			return putAwayFailed(state, idle, error);
		}
		return noted(withInstance(state, idle.id, (held) => ({ ...held, state: "stopped", stoppedAt: iso(now()), error: undefined })), `Stopped ${described(state, idle)}, the longest idle, to make room in memory; its data stays a day.`);
	};

	const freeBlock = async (state: PoolState, busy: ReadonlySet<number>): Promise<number> => {
		const bound = await deps.driver.boundPorts().catch(() => new Set<number>());
		const taken = new Set([
			...busy,
			...[...bound].map(blockOfPort),
			...state.instances.map((instance) => instance.block),
			...state.goldens.flatMap((golden) => (golden.state === "building" ? [golden.block] : [])),
		]);
		for (let block = 0; block <= LAST_BLOCK; block += 1) if (!taken.has(block)) return block;
		throw new Error("Pantry has no free port block left.");
	};

	const blockMoved = (from: number, tried: ReadonlySet<number>, workdir: string, project: string, moved: (state: PoolState, to: number) => PoolState): Promise<number> => exclusive(async () => {
		const state = await deps.store.read();
		const to = await freeBlock(state, tried);
		await deps.reblock(workdir, project, to);
		await deps.store.write(noted(moved(state, to), `Port block ${from} was in use by something outside Pantry; moved to block ${to}.`));
		return to;
	});

	const onFreePorts = async <T>(block: number, start: () => Promise<T>, move: (from: number, tried: ReadonlySet<number>) => Promise<number>): Promise<T> => {
		const tried = new Set<number>();
		let current = block;
		for (;;) {
			try {
				return await start();
			} catch (error) {
				tried.add(current);
				if (!isPortTaken(error) || tried.size >= PORT_ATTEMPTS) throw error;
				current = await move(current, tried);
			}
		}
	};

	const freeMemory = async (): Promise<number | null> => {
		try {
			return (await deps.memory.machines()).hosts.find((host) => host.local)?.memory.availableBytes ?? null;
		} catch {
			return null;
		}
	};

	const situationOf = async (state: PoolState): Promise<string> => {
		const running = state.instances.filter(isRunning);
		const leased = running.filter((instance) => leasesOn(state, instance.id).length > 0);
		const holders = [...new Set(leased.flatMap((instance) => leasesOn(state, instance.id).map((lease) => lease.holder.name)))];
		const leasedWords = leased.length === 0 ? ", none leased" : `, ${leased.length === running.length ? "" : `${leased.length} `}leased to ${listOf(holders)}`;
		const runs = running.length === 0 ? "Pantry runs no databases" : `Pantry runs ${countWord(running.length, "database")}${leasedWords}`;
		const [disk, memory] = await Promise.all([freeDisk(), freeMemory()]);
		const free = [disk === null ? [] : [`${gigabytes(disk)} disk`], memory === null ? [] : [`${gigabytes(memory)} memory`]].flat();
		return free.length === 0 ? `${runs}.` : `${runs}; ${free.join(", ")} free.`;
	};

	const refuse = async (pass: RequestPass, request: StationRequest, refusal: string): Promise<void> => {
		await settleOnce(pass.tend.requests, request.id, { refusal });
	};

	const isHeldBy = (lease: Lease, holder: Holder, slot: string, mode: LeaseMode): boolean => lease.holder.sessionId === holder.sessionId && lease.slot === slot && lease.mode === mode;

	const refuseAsking = async (pass: RequestPass, request: StationRequest, held: readonly Lease[], ask: Pick<Lease, "holder" | "slot" | "mode">, refusal: string): Promise<void> => {
		const kept = held.some((lease) => isHeldBy(lease, ask.holder, ask.slot, ask.mode)) ? " You keep the database you hold." : "";
		await refuse(pass, request, `${refusal}${kept}`);
	};

	const progress = async (pass: RequestPass, state: PoolState, lease: Lease, request: StationRequest): Promise<PoolState> => {
		const instance = state.instances.find((candidate) => candidate.id === lease.instance);
		const readiness = readinessOf(instance ?? null).value;
		if (readiness.kind === "wait") return state;
		const others = state.leases.filter((held) => held.id !== lease.id);
		if (readiness.kind === "refuse") {
			const reason = instance?.state === "failed" ? `${readiness.reason} ${await situationOf(state)}` : readiness.reason;
			await refuseAsking(pass, request, others, lease, reason);
			return released(state, [lease.id], "its database failed");
		}
		const configurationRequestId = configureRequestId(lease.id);
		const known = lease.slot === MAIN_SLOT ? lease.configured : null;
		const asked = known === undefined
			? (await pass.tend.requests.list({ id: configurationRequestId })).requests[0] ?? null
			: null;
		const configuration = configurationOf({ configured: known, request: asked, requestId: configurationRequestId }).value;
		let configured: Configured | null;
		switch (configuration.kind) {
			case "done":
				configured = configuration.configured;
				break;
			case "open":
				await pass.tend.requests.open({ id: configuration.requestId, to: deps.workers, kind: DATABASE_CONFIGURE, input: { lease: lease.id, mode: lease.mode, holder: lease.holder, connect: readiness.connection } });
				return state;
			case "wait":
				return state;
			case "refuse":
				await pass.tend.requests.forget({ id: configuration.requestId });
				await refuseAsking(pass, request, others, lease, `Workers could not point the clone at its database: ${configuration.refusal}`);
				return released(state, [lease.id], "its clone could not be configured");
			case "read-result":
				await pass.tend.requests.forget({ id: configuration.requestId });
				configured = configuredOf(configuration.result);
				break;
		}
		const answer: Leased = { lease: lease.id, instance: readiness.instance.id, mode: lease.mode, needs: lease.needs, connect: readiness.connection, configured };
		const isAnswered = await settleOnce(pass.tend.requests, request.id, { result: answer });
		if (!isAnswered) return released(state, [lease.id], "its request was answered elsewhere");
		const answered = withLease(state, lease.id, (held) => ({ ...held, configured, request: undefined, renewedAt: iso(now()) }));
		const replaced = others.filter((held) => isHeldBy(held, lease.holder, lease.slot, lease.mode)).map((held) => held.id);
		return released(answered, replaced, "its holder moved to its new database");
	};

	type PlacementResult = { kind: "placed"; state: PoolState; instance: Instance } | { kind: "unprepared"; state: PoolState; error: unknown };
	const placed = async (state: PoolState, ask: LeaseAsk, golden: ReadyGolden): Promise<PlacementResult> => {
		const decision = placementOf(state, ask, golden.key).value;
		if (decision.kind === "reuse") {
			const shared = decision.instance;
			const isNewGeneration = leasesOn(state, shared.id).length === 0 && shared.dirty;
			const wakes = shared.state === "stopped" || (shared.state === "ready" && isNewGeneration);
			const storage = ask.storage ?? shared.storage;
			const next: Instance = wakes ? { ...shared, storage, state: "starting", idleSince: undefined, stoppedAt: undefined, reclaimed: undefined } : { ...shared, storage, idleSince: undefined, reclaimed: undefined };
			return { kind: "placed", state: withInstance(state, shared.id, () => next), instance: next };
		}
		const id = deps.newId();
		const block = await freeBlock(state, new Set());
		const workdir = deps.workdirOf(id);
		const preparing: Instance = { id, digest: golden.digest, golden: golden.key, mode: ask.mode, needs: ask.needs, block, workdir, storage: ask.storage, state: "preparing", dirty: false, createdAt: iso(now()) };
		const recorded = { ...state, instances: [...state.instances, preparing] };
		await deps.store.write(recorded);
		try {
			await deps.prepare(ask.source, workdir, projectOf(id), block);
			await deps.driver.cloneVolume({ project: goldenProjectOf(golden.key), image: golden.image }, projectOf(id));
		} catch (error) {
			return { kind: "unprepared", state: withInstance(recorded, id, (held) => ({ ...held, state: "failed", error: messageOf(error), failedAt: iso(now()) })), error };
		}
		const instance: Instance = { ...preparing, state: "starting" };
		return { kind: "placed", state: noted(withInstance(recorded, id, () => instance), `Starting ${ask.mode === "shared" ? "a shared" : "an isolated"} database for ${ask.holder.name}.`), instance };
	};

	const requestState = (state: PoolState, ask: LeaseAsk, digest: string, requestId: string): { state: PoolState; lease: Lease | null } => {
		const isOnThisSchema = (lease: Lease): boolean => {
			const instance = state.instances.find((candidate) => candidate.id === lease.instance);
			return instance !== undefined && instance.golden !== null && instance.digest === digest && isUsable(instance);
		};
		const held = state.leases.find((lease) => isHeldBy(lease, ask.holder, ask.slot, ask.mode) && lease.needs === ask.needs && isOnThisSchema(lease));
		if (held === undefined || ask.fresh) return { state, lease: null };
		const instance = state.instances.find((candidate) => candidate.id === held.instance);
		const restarts = instance !== undefined && instance.mode === "isolated" && changesStorage(instance, ask);
		if (instance !== undefined && !restarts && !admitsStorage(instance, ask)) return { state, lease: null };
		const lease: Lease = { ...held, request: requestId, configured: undefined, renewedAt: iso(now()), pausedAt: null, missingSince: null, kept: false, idleSince: null, lastUsedAt: iso(now()) };
		const renewed = withLease(state, held.id, () => lease);
		if (!restarts) return { state: renewed, lease };
		return { state: withInstance(renewed, held.instance, (standing) => ({ ...standing, storage: ask.storage, state: "starting", idleSince: undefined, stoppedAt: undefined })), lease };
	};

	type PreparedRequest = { kind: "progress"; state: PoolState; lease: Lease } | { kind: "placement"; state: PoolState; digest: string };
	const prepareRequest = async (state: PoolState, ask: LeaseAsk, requestId: string): Promise<PreparedRequest> => {
		const serving = state.leases.find((lease) => lease.request === requestId);
		if (serving !== undefined) return { kind: "progress", state, lease: serving };
		const digest = await deps.digest(ask.source);
		const prepared = requestState(state, ask, digest, requestId);
		if (prepared.lease !== null) return { kind: "progress", state: prepared.state, lease: prepared.lease };
		return { kind: "placement", state: prepared.state, digest };
	};

	const goldenRecorded = async (state: PoolState, ask: LeaseAsk, digest: string, key: string, cli: string): Promise<{ state: PoolState; error: unknown }> => {
		const at = iso(now());
		const block = await freeBlock(state, new Set());
		const workdir = deps.goldenWorkdirOf(shortKeyOf(key));
		const building: Golden = { key, digest, cli, workdir, createdAt: at, lastUsedAt: at, state: "building", block };
		const recorded = { ...state, goldens: [...state.goldens, building] };
		await deps.store.write(recorded);
		try {
			await deps.prepare(ask.source, workdir, goldenProjectOf(key), block);
		} catch (error) {
			return { state: withGolden(recorded, key, goldenRemoving), error };
		}
		return { state: noted(recorded, `Preparing ${schemaNamed(building)} for ${ask.holder.name}.`), error: null };
	};

	const freeDisk = async (): Promise<number | null> => {
		try {
			const free = await deps.driver.diskFree();
			diskError = null;
			return free;
		} catch (error) {
			diskError = messageOf(error);
			return null;
		}
	};

	const freed = async (state: PoolState, freeable: Freeable): Promise<PoolState> => {
		if (freeable.kind === "database") {
			const instance = freeable.instance;
			let current = withInstance(state, instance.id, (held) => ({ ...held, state: "removing", error: undefined }));
			await deps.store.write(current);
			try {
				await destroy(instance.id);
			} catch (error) {
				return putAwayFailed(current, instance, error);
			}
			current = { ...current, instances: current.instances.filter((held) => held.id !== instance.id) };
			return noted(current, `Removed ${described(state, instance)} and its data to keep disk free.`);
		}
		const golden = freeable.golden;
		const current = withGolden(state, golden.key, goldenRemoving);
		await deps.store.write(current);
		try {
			await destroyGolden(shortKeyOf(golden.key));
		} catch (error) {
			return goldenPutAwayFailed(current, golden, error);
		}
		toldOnce.delete(golden.key);
		return noted({ ...current, goldens: current.goldens.filter((held) => held.key !== golden.key) }, `Removed ${schemaNamed(golden)} and its golden volume to keep disk free.`);
	};

	type Room = { kind: "go"; state: PoolState } | { kind: "held"; state: PoolState };
	const diskReady = async (pass: RequestPass, state: PoolState, request: StationRequest, ask: LeaseAsk, needed: number, keep: string | null): Promise<Room> => {
		let current = state;
		for (;;) {
			const free = await freeDisk();
			const busy = { instances: new Set(jobs.keys()), goldens: new Set(current.goldens.filter((golden) => jobs.has(goldenJobOf(golden.key))).map((golden) => golden.key)) };
			const since = diskWaits.get(request.id) ?? now();
			const decision = diskOf({ free, needed, floor: deps.settings.diskFloorBytes, freeable: freeableOf(current, busy, keep), waitedMs: now() - since, maxWaitMs: deps.settings.diskWaitMs }).value;
			switch (decision.kind) {
				case "proceed":
					diskWaits.delete(request.id);
					return { kind: "go", state: current };
				case "free":
					current = await freed(current, decision.freeable);
					break;
				case "wait":
					diskWaits.set(request.id, since);
					waiting.set(request.id, "disk");
					diskNotes.set(request.id, `waiting for disk: ${gigabytes(free ?? 0)} free, Pantry keeps ${gigabytes(deps.settings.diskFloorBytes)} free; it gives up after ${Math.round(deps.settings.diskWaitMs / 60_000)} minutes`);
					return { kind: "held", state: current };
				case "refuse":
					diskWaits.delete(request.id);
					await refuseAsking(pass, request, current.leases, ask, troubleTold("pantry", `Pantry's machine is low on disk: ${gigabytes(free ?? 0)} free, under the ${gigabytes(deps.settings.diskFloorBytes)} Pantry keeps free.`));
					return { kind: "held", state: current };
			}
		}
	};

	const reclaimedFor = (state: PoolState, ask: LeaseAsk, golden: string): Instance | null => {
		const isTheirs = (instance: Instance): boolean => {
			const { reclaimed } = instance;
			return reclaimed !== undefined && reclaimed.sessionId === ask.holder.sessionId && reclaimed.slot === ask.slot && reclaimed.mode === ask.mode && now() - Date.parse(reclaimed.at) <= deps.settings.dataTtlMs;
		};
		const fits = (instance: Instance): boolean => instance.golden === golden && isUsable(instance) && covers(instance.needs, ask.needs) && admitsStorage(instance, ask) && !jobs.has(instance.id);
		if (ask.fresh) return null;
		return state.instances.find((instance) => isTheirs(instance) && fits(instance) && leasesOn(state, instance.id).length === 0) ?? null;
	};

	const givenBack = (state: PoolState, instance: Instance): PlacementResult => {
		const next: Instance = { ...instance, state: instance.state === "stopped" ? "starting" : instance.state, idleSince: undefined, stoppedAt: undefined, reclaimed: undefined };
		return { kind: "placed", state: noted(withInstance(state, instance.id, () => next), `Giving ${instance.reclaimed?.name ?? "its holder"} back ${described(state, instance)}, data and all.`), instance: next };
	};

	const serveLease = async (pass: RequestPass, state: PoolState, request: StationRequest): Promise<PoolState> => {
		let ask: LeaseAsk;
		try {
			ask = leaseAskOf(request.input);
		} catch (error) {
			await refuse(pass, request, messageOf(error));
			return state;
		}
		let prepared: PreparedRequest;
		try {
			prepared = await prepareRequest(state, ask, request.id);
		} catch (error) {
			await refuse(pass, request, messageOf(error));
			return state;
		}
		if (prepared.kind === "progress") return progress(pass, prepared.state, prepared.lease, request);
		const current = prepared.state;
		const slots = [...new Set(current.leases.filter((lease) => lease.holder.sessionId === ask.holder.sessionId).map((lease) => lease.slot))];
		if (!slots.includes(ask.slot) && slots.length >= MAX_SLOTS) {
			await refuse(pass, request, `You hold ${slots.length} databases (${slots.join(", ")}); release one with releaseDatabase { lease }.`);
			return current;
		}
		let problem: string | null;
		let cli: string;
		try {
			problem = await deps.preflight(ask.source);
			cli = await deps.driver.cliVersion();
		} catch (error) {
			await refuseAsking(pass, request, current.leases, ask, troubleTold("pantry", `Pantry could not read the source or its Supabase CLI: ${messageOf(error)}`));
			return current;
		}
		if (problem !== null) {
			await refuseAsking(pass, request, current.leases, ask, troubleTold("source", problem));
			return current;
		}
		const key = goldenKeyOf(prepared.digest, cli);
		const schema = schemaOf(current.goldens.find((golden) => golden.key === key) ?? null).value;
		switch (schema.kind) {
			case "build": {
				const room = await diskReady(pass, current, request, ask, 0, null);
				if (room.kind === "held") return room.state;
				const recorded = await goldenRecorded(room.state, ask, prepared.digest, key, cli);
				if (recorded.error !== null) {
					await refuseAsking(pass, request, current.leases, ask, troubleTold("pantry", `Pantry could not prepare the schema: ${messageOf(recorded.error)}`));
					return recorded.state;
				}
				waiting.set(request.id, "schema");
				return recorded.state;
			}
			case "wait":
				waiting.set(request.id, "schema");
				return used(current, key);
			case "refuse":
				await refuseAsking(pass, request, current.leases, ask, schema.reason);
				return used(current, key);
			case "ready":
				break;
		}
		const back = reclaimedFor(current, ask, key);
		let room: Room = { kind: "go", state: used(current, key) };
		if (back === null && placementOf(current, ask, key).value.kind === "prepare") {
			room = await diskReady(pass, room.state, request, ask, (await volumeSizes()).get(volumeOf(goldenProjectOf(key))) ?? 0, key);
		}
		if (room.kind === "held") return room.state;
		const ready = room.state;
		const place = back === null
			? await placed(ready, ask, schema.golden).catch((error: unknown): PlacementResult => ({ kind: "unprepared", state: ready, error }))
			: givenBack(ready, back);
		if (place.kind === "unprepared") {
			await refuseAsking(pass, request, current.leases, ask, troubleTold("pantry", `Pantry could not prepare a database: ${messageOf(place.error)}`));
			return place.state;
		}
		const at = iso(now());
		const lease: Lease = { id: `l-${deps.newId()}`, instance: place.instance.id, mode: ask.mode, needs: ask.needs, slot: ask.slot, holder: ask.holder, grantedAt: at, renewedAt: at, pausedAt: null, missingSince: null, kept: false, idleSince: null, lastUsedAt: at, request: request.id };
		return progress(pass, { ...place.state, leases: [...place.state.leases, lease] }, lease, request);
	};

	const serveRelease = async (pass: RequestPass, state: PoolState, request: StationRequest, pending: readonly StationRequest[]): Promise<PoolState> => {
		let ask;
		try {
			ask = releaseAskOf(request.input);
		} catch (error) {
			await refuse(pass, request, messageOf(error));
			return state;
		}
		const isSlotAsked = (slot: string): boolean => !("slot" in ask) || ask.slot === slot;
		const going = state.leases.filter((lease) => ("lease" in ask ? lease.id === ask.lease : lease.holder.sessionId === ask.holder && isSlotAsked(lease.slot)));
		if ("holder" in ask) {
			const withdrawn = pending.filter((candidate) => {
				const asker = askerOf(candidate);
				return candidate.kind === PANTRY_LEASE && going.every((lease) => lease.request !== candidate.id) && asker !== undefined && asker.sessionId === ask.holder && isSlotAsked(asker.slot);
			});
			for (const request of withdrawn) await refuse(pass, request, "Its holder released its databases before one was ready.");
		}
		for (const lease of going.filter((candidate) => candidate.request !== undefined)) {
			const answering = pending.find((candidate) => candidate.id === lease.request);
			if (answering !== undefined) await refuse(pass, answering, "Released before it was ready.");
		}
		await settleOnce(pass.tend.requests, request.id, { result: { released: going.map((lease) => lease.id) } });
		return released(state, going.map((lease) => lease.id), "its holder was done with it");
	};

	const askerOf = (request: StationRequest): { sessionId: string; slot: string } | undefined => {
		try {
			const ask = leaseAskOf(request.input);
			return { sessionId: ask.holder.sessionId, slot: ask.slot };
		} catch {
			return undefined;
		}
	};

	const serveRenew = async (pass: RequestPass, state: PoolState, request: StationRequest): Promise<PoolState> => {
		let holders: ReadonlySet<string>;
		let paused: ReadonlySet<string>;
		let pausedSince: Readonly<Record<string, string>>;
		let names: Readonly<Record<string, string>> | null;
		let idle: ReadonlySet<string>;
		try {
			const ask = renewAskOf(request.input);
			idle = new Set(ask.idle);
			holders = new Set(ask.holders);
			paused = new Set(ask.paused);
			pausedSince = ask.pausedSince;
			names = ask.names;
		} catch (error) {
			await refuse(pass, request, messageOf(error));
			return state;
		}
		const at = iso(now());
		const askedAt = Date.parse(request.openedAt);
		const isNamed = (lease: Lease): boolean => holders.has(lease.holder.sessionId) || paused.has(lease.holder.sessionId);
		const isMissing = (lease: Lease): boolean => !isNamed(lease) && lease.request === undefined && Date.parse(lease.grantedAt) < askedAt;
		const isUnknown = (lease: Lease): boolean => lease.missingSince !== null && now() - Date.parse(lease.missingSince) >= deps.settings.unnamedGraceMs;
		const renewed = state.leases.filter(isNamed).map((lease) => lease.id);
		await settleOnce(pass.tend.requests, request.id, { result: { renewed } });
		const named = (lease: Lease): Lease => {
			if (names === null) return lease;
			const { sessionId } = lease.holder;
			const name = names[sessionId] ?? (lease.holder.name === sessionId ? `off the board · ${sessionId}` : lease.holder.name);
			return { ...lease, holder: { ...lease.holder, name } };
		};
		const kept = (lease: Lease): Lease => {
			if (holders.has(lease.holder.sessionId)) return named({ ...lease, renewedAt: at, pausedAt: null, missingSince: null, kept: false, idleSince: idle.has(lease.holder.sessionId) ? lease.idleSince ?? at : null });
			if (paused.has(lease.holder.sessionId)) return named({ ...lease, renewedAt: at, pausedAt: lease.pausedAt ?? pausedSince[lease.holder.sessionId] ?? at, missingSince: null, idleSince: null });
			if (isMissing(lease)) return { ...lease, missingSince: lease.missingSince ?? at };
			return lease;
		};
		const marked = { ...state, leases: state.leases.map(kept) };
		return released(marked, marked.leases.filter(isUnknown).map((lease) => lease.id), "Workers no longer names its holder");
	};

	const isPausedHere = (state: PoolState, instance: Instance): boolean => {
		const held = leasesOn(state, instance.id);
		return held.length > 0 && held.every((lease) => lease.pausedAt !== null);
	};

	const matchedToHolders = async (state: PoolState): Promise<PoolState> => {
		let current = state;
		for (const instance of state.instances.filter((candidate) => !jobs.has(candidate.id))) {
			const isPaused = isPausedHere(state, instance);
			if (instance.state === "stopped" && leasesOn(state, instance.id).length > 0 && !isPaused) {
				current = noted(withInstance(current, instance.id, (held) => ({ ...held, state: "starting", stoppedAt: undefined })), `Starting ${described(state, instance)} again: its holder is back.`);
			} else if (instance.state === "ready" && isPaused) {
				try {
					await deps.driver.stop(instance.workdir, projectOf(instance.id), { keepData: true });
					current = noted(withInstance(current, instance.id, (held) => ({ ...held, state: "stopped", stoppedAt: iso(now()), error: undefined })), `Stopped ${described(state, instance)}: its holders have exited; its data stays until they are back or done.`);
				} catch (error) {
					current = putAwayFailed(current, instance, error);
				}
			}
		}
		return current;
	};

	const activityRead = async (state: PoolState): Promise<PoolState> => {
		let current = state;
		const isDue = (instance: Instance): instance is Instance & { connect: DatabaseConnect } => instance.state === "ready" && instance.connect !== undefined && leasesOn(state, instance.id).length > 0 && now() - (probedAt.get(instance.id) ?? 0) >= ACTIVITY_EVERY_MS;
		for (const instance of state.instances.filter(isDue)) {
			probedAt.set(instance.id, now());
			let isUsed: boolean;
			let activity = instance.activity;
			try {
				const read = await deps.driver.activity(projectOf(instance.id), instance.connect);
				isUsed = read.connections > 0 || (instance.activity !== undefined && read.transactions !== instance.activity);
				activity = read.transactions;
				toldOnce.delete(`activity ${instance.id}`);
			} catch (error) {
				isUsed = true;
				current = toldOnceNoted(current, `activity ${instance.id}`, `Could not read whether ${described(current, instance)} is used, so Pantry counts it as used: ${messageOf(error)}`);
			}
			current = withInstance(current, instance.id, (held) => ({ ...held, activity }));
			if (isUsed) current = { ...current, leases: current.leases.map((lease) => (lease.instance === instance.id ? { ...lease, lastUsedAt: iso(now()) } : lease)) };
		}
		return current;
	};

	const takenBack = async (state: PoolState): Promise<PoolState> => {
		const limit = deps.settings.reclaimIdleMs;
		const isLongUnused = (lease: Lease): boolean =>
			lease.request === undefined && lease.pausedAt === null && lease.idleSince !== null && now() - Date.parse(lease.idleSince) >= limit && now() - Date.parse(lease.lastUsedAt) >= limit;
		const going = state.leases.filter(isLongUnused);
		if (going.length === 0) return state;
		let current = released(state, going.map((lease) => lease.id), reclaiming);
		const emptied = state.instances.filter((instance) => going.some((lease) => lease.instance === instance.id) && leasesOn(current, instance.id).length === 0);
		for (const instance of emptied) {
			const lease = going.find((candidate) => candidate.instance === instance.id)!;
			const record: Reclaimed = { sessionId: lease.holder.sessionId, name: lease.holder.name, slot: lease.slot, mode: lease.mode, at: iso(now()), why: reclaiming };
			current = withInstance(current, instance.id, (held) => ({ ...held, dirty: instance.dirty, reclaimed: record }));
			if (jobs.has(instance.id) || instance.state !== "ready") continue;
			try {
				await deps.driver.stop(instance.workdir, projectOf(instance.id), { keepData: true });
				current = noted(withInstance(current, instance.id, (held) => ({ ...held, state: "stopped", stoppedAt: iso(now()), error: undefined })), `Stopped ${described(state, instance)}; its data stays a day for ${lease.holder.name}.`);
			} catch (error) {
				current = putAwayFailed(current, instance, error);
			}
		}
		return current;
	};

	const expired = (state: PoolState): PoolState => {
		const cutoff = now() - deps.settings.leaseTtlMs;
		const stale = state.leases.filter((lease) => lease.request === undefined && Date.parse(lease.renewedAt) < cutoff).map((lease) => lease.id);
		return released(state, stale, "nobody renewed it");
	};

	const pausedEnded = async (state: PoolState): Promise<PoolState> => {
		const cutoff = now() - deps.settings.pausedTtlMs;
		const going = state.leases.filter((lease) => lease.pausedAt !== null && !lease.kept && lease.request === undefined && Date.parse(lease.pausedAt) < cutoff);
		if (going.length === 0) return state;
		const leases = state.leases.filter((lease) => !going.includes(lease));
		tellHolders(state, going, "its holder was paused for over a day");
		const emptied = state.instances.filter((instance) => going.some((lease) => lease.instance === instance.id) && !leases.some((lease) => lease.instance === instance.id) && !jobs.has(instance.id));
		let current = withRemovalRecorded({ ...state, leases }, new Set(emptied.map((instance) => instance.id)), new Set());
		await deps.store.write(current);
		for (const instance of emptied) {
			try {
				await destroy(instance.id);
				current = { ...current, instances: current.instances.filter((held) => held.id !== instance.id) };
			} catch (error) {
				current = putAwayFailed(current, instance, error);
			}
		}
		const whose = listOf(going.map((lease) => lease.holder.name));
		const told = going.length === 1
			? `Released the database ${whose} held, and dropped it with its data: its holder was paused for over a day.`
			: `Released the databases ${whose} held, and dropped them with their data: their holders were paused for over a day.`;
		return noted(current, told);
	};

	const failedAtOf = (instance: Instance): string => instance.failedAt ?? instance.createdAt;

	const failedRemoved = async (state: PoolState, instance: Instance): Promise<PoolState> => {
		await deps.driver.takeDown(projectOf(instance.id));
		await deps.removeWorkdir(instance.workdir);
		const firstLine = instance.error?.split("\n")[0];
		const why = firstLine === undefined ? "" : `: ${firstLine}`;
		const after = { ...state, instances: state.instances.filter((held) => held.id !== instance.id) };
		return noted(after, `Removed the failed database on :${databasePortOf(instance.block)} (failed at ${failedAtOf(instance).slice(11, 16)}${why})`);
	};

	const putAwayFailed = (state: PoolState, instance: Instance, error: unknown): PoolState => {
		const message = messageOf(error);
		if (instance.error === message) return state;
		return noted(withInstance(state, instance.id, (held) => ({ ...held, error: message })), `Could not put away ${described(state, instance)}: ${message}`);
	};

	const goldenPutAwayFailed = (state: PoolState, golden: Golden, error: unknown): PoolState => {
		const message = messageOf(error);
		if (toldOnce.get(golden.key) === message) return state;
		toldOnce.set(golden.key, message);
		return noted(state, `Could not put away ${schemaNamed(golden)}: ${message}`);
	};

	const tidied = async (state: PoolState, since: string): Promise<PoolState> => {
		const at = now();
		const isIdle = (instance: Instance): boolean => leasesOn(state, instance.id).length === 0 && !jobs.has(instance.id);
		const isDisposable = (instance: Instance): boolean =>
			instance.state === "removing" || instance.state === "preparing" || (instance.mode === "isolated" && instance.state !== "failed" && instance.reclaimed === undefined) || (instance.state === "stopped" && at - Date.parse(instance.stoppedAt ?? iso(at)) > deps.settings.dataTtlMs);
		const isFailedLongEnough = (instance: Instance): boolean => instance.state === "failed" && at - Date.parse(failedAtOf(instance)) > deps.settings.failedTtlMs;
		const going = new Set(state.instances.filter(isIdle).filter(isDisposable).map((instance) => instance.id));
		const isNamed = (golden: Golden): boolean => state.instances.some((instance) => instance.golden === golden.key && !going.has(instance.id));
		const isGoldenDisposable = (golden: Golden): boolean =>
			!jobs.has(goldenJobOf(golden.key)) && !isNamed(golden) &&
			(golden.state === "removing" || (golden.state === "failed" && golden.trouble === "pantry") || at - Date.parse(golden.lastUsedAt) > deps.settings.goldenTtlMs);
		const goldensGoing = new Set(state.goldens.filter(isGoldenDisposable).map((golden) => golden.key));
		let current = withRemovalRecorded(state, going, goldensGoing);
		if (current !== state) await deps.store.write(current);
		for (const instance of current.instances.filter(isIdle)) {
			try {
				if (going.has(instance.id)) {
					await destroy(instance.id);
					current = noted({ ...current, instances: current.instances.filter((held) => held.id !== instance.id) }, `Removed ${described(current, instance)} and its data.`);
				} else if (isFailedLongEnough(instance)) {
					current = await failedRemoved(current, instance);
				} else if (instance.state === "ready" && at - Date.parse(instance.idleSince ?? iso(at)) > deps.settings.idleGraceMs) {
					await deps.driver.stop(instance.workdir, projectOf(instance.id), { keepData: true });
					current = noted(withInstance(current, instance.id, (held) => ({ ...held, state: "stopped", stoppedAt: iso(at), error: undefined })), `Stopped ${described(current, instance)} after it sat idle; its data stays a day.`);
				}
			} catch (error) {
				current = putAwayFailed(current, instance, error);
			}
		}
		for (const golden of current.goldens.filter((candidate) => goldensGoing.has(candidate.key))) {
			try {
				await destroyGolden(shortKeyOf(golden.key));
				toldOnce.delete(golden.key);
				current = noted({ ...current, goldens: current.goldens.filter((held) => held.key !== golden.key) }, `Removed ${schemaNamed(golden)} and its golden volume.`);
			} catch (error) {
				current = goldenPutAwayFailed(current, golden, error);
			}
		}
		const instanceFolders = once(deps.foldersOnDisk);
		const goldenFolders = once(deps.goldenFoldersOnDisk);
		const databasesSwept = await leftoversRemoved(current, since, {
			word: "database folder",
			folders: instanceFolders,
			named: async (held) => new Set(held.instances.map((instance) => instance.id)),
			destroy,
		});
		const schemasSwept = await leftoversRemoved(databasesSwept, since, {
			word: "schema folder",
			folders: goldenFolders,
			named: async (held) => new Set(held.goldens.map((golden) => shortKeyOf(golden.key))),
			destroy: destroyGolden,
		});
		return leftoversRemoved(schemasSwept, since, {
			word: "volume",
			folders: deps.driver.pantryVolumes,
			named: async (held) => {
				const [instances, goldens] = await Promise.all([instanceFolders(), goldenFolders()]);
				return new Set([...ownProjects(held), ...instances.map((folder) => projectOf(folder.name)), ...goldens.map((folder) => goldenProjectOf(folder.name))]);
			},
			destroy: deps.driver.takeDown,
		});
	};

	const olderFoldersTold = (state: PoolState, word: string, older: number): PoolState => {
		if (older === (olderTold.get(word) ?? 0)) return state;
		olderTold.set(word, older);
		return older === 0 ? state : noted(state, `Pantry leaves ${countWord(older, word)} older than its record; it removes only what its own record lost.`);
	};

	const leftoversRemoved = async (state: PoolState, since: string, kind: Leftovers): Promise<PoolState> => {
		let folders: Folder[];
		let named: ReadonlySet<string>;
		try {
			[folders, named] = await Promise.all([kind.folders(), kind.named(state)]);
		} catch (error) {
			const message = messageOf(error);
			if (toldOnce.get(kind.word) === message) return state;
			toldOnce.set(kind.word, message);
			return noted(state, `Could not list the ${kind.word}s to find ones no record names: ${message}`);
		}
		toldOnce.delete(kind.word);
		const unnamed = folders.filter((folder) => !named.has(folder.name) && !unremovable.has(`${kind.word} ${folder.name}`));
		const sinceMs = Date.parse(since);
		const isOlder = (folder: Folder): boolean => folder.changedAt < sinceMs;
		const leftovers = unnamed.filter((folder) => !isOlder(folder)).slice(0, LEFTOVERS_PER_PASS).map((folder) => folder.name);
		let current = olderFoldersTold(state, kind.word, unnamed.filter(isOlder).length);
		let removed = 0;
		for (const folder of leftovers) {
			try {
				await kind.destroy(folder);
				removed += 1;
			} catch (error) {
				unremovable.add(`${kind.word} ${folder}`);
				current = noted(current, `Could not remove the ${kind.word} ${folder} no record named; Pantry leaves it until it restarts: ${messageOf(error)}`);
			}
		}
		return removed === 0 ? current : noted(current, `Removed ${countWord(removed, kind.word)} no record named, and their data.`);
	};

	const figuresOf = async (state: PoolState): Promise<Figures> => {
		const volumes = await volumeSizes();
		const sizeOf = (project: string): number => volumes.get(volumeOf(project)) ?? 0;
		return {
			memoryAsked: state.instances.filter(isRunning).reduce((sum, instance) => sum + NEED_OF[instance.needs].bytes, 0),
			databases: { count: state.instances.length, bytes: state.instances.reduce((sum, instance) => sum + sizeOf(projectOf(instance.id)), 0) },
			schemas: { count: state.goldens.length, bytes: state.goldens.reduce((sum, golden) => sum + sizeOf(goldenProjectOf(golden.key)), 0) },
			diskFree: await freeDisk(),
		};
	};

	const drawOf = (state: PoolState, figures: Figures, volumes: ReadonlyMap<string, number>, pending: readonly StationRequest[], strays: Stray[], strayError: string | undefined): PantryDraw => ({
		figures,
		schemas: state.goldens.map((golden) => ({
			key: shortKeyOf(golden.key), digest: golden.digest.slice(0, 12), state: golden.state, lastUsedAt: golden.lastUsedAt,
			databases: state.instances.filter((instance) => instance.golden === golden.key).length,
			...(golden.state === "failed" ? { error: golden.error } : {}),
			...heldOf(waitingForMemory.get(goldenJobOf(golden.key))),
		})),
		instances: state.instances.map((instance) => ({
			id: instance.id, mode: instance.mode, needs: instance.needs, state: instance.state, block: instance.block, dirty: instance.dirty,
			digest: instance.digest.slice(0, 12),
			bytes: volumes.get(volumeOf(projectOf(instance.id))) ?? 0,
			...(instance.connect === undefined ? {} : { address: new URL(instance.connect.dbUrl).host }),
			...(instance.idleSince === undefined ? {} : { idleSince: instance.idleSince }),
			...(instance.stoppedAt === undefined ? {} : { stoppedAt: instance.stoppedAt }),
			...(instance.state !== "failed" || instance.error === undefined ? {} : { error: instance.error }),
			...heldOf(waitingForMemory.get(memoryKeyOf(instance.id))),
			...(instance.reclaimed === undefined ? {} : { reclaimed: { name: instance.reclaimed.name, why: instance.reclaimed.why } }),
			leases: leasesOn(state, instance.id).map((lease) => ({ id: lease.id, holder: lease.holder.sessionId, name: lease.holder.name, station: lease.holder.station, since: lease.pausedAt ?? lease.grantedAt, configured: lease.configured !== undefined, paused: lease.pausedAt !== null, kept: lease.kept, lastUsedAt: lease.lastUsedAt })),
		})),
		queue: pending
			.filter((request) => request.kind === PANTRY_LEASE && !state.leases.some((lease) => lease.request === request.id))
			.flatMap((request) => {
				const waitingFor = waiting.get(request.id);
				if (waitingFor === undefined) return [];
				try {
					const ask = leaseAskOf(request.input);
					return [{ request: request.id, holder: ask.holder.sessionId, name: ask.holder.name, mode: ask.mode, needs: ask.needs, since: request.openedAt, waitingFor }];
				} catch {
					return [];
				}
			}),
		strays,
		events: state.events,
		...(strayError === undefined ? {} : { strayError }),
		...(diskError === null ? {} : { diskError }),
	});

	const startingFor = (state: PoolState, lease: Lease): [string, WaitingFor][] => {
		const instance = state.instances.find((candidate) => candidate.id === lease.instance);
		if (lease.request === undefined || instance === undefined || (instance.state !== "preparing" && instance.state !== "starting")) return [];
		const key = memoryKeyOf(instance.id);
		if (waitingForRoom.has(key)) return [[lease.request, "room"]];
		return [[lease.request, waitingForMemory.get(key) ?? "starting"]];
	};

	const minuteOf = (at: string): string => `${at.slice(0, 16).replace("T", " ")}Z`;
	const holdingWords = (state: PoolState): string => {
		const holding = state.leases.filter((lease) => lease.request === undefined && state.instances.some((instance) => instance.id === lease.instance && isRunning(instance)));
		const held = holding.map((lease) => `${lease.holder.name} (session ${lease.holder.sessionId}, ${lease.pausedAt === null ? `working since ${minuteOf(lease.grantedAt)}` : `paused since ${minuteOf(lease.pausedAt)}`})`);
		if (held.length === 0) return "no lease holds a running database";
		const named = held.slice(0, HOLDERS_NAMED);
		return `running for ${named.join(", ")}${held.length > named.length ? `, and ${held.length - named.length} more` : ""}`;
	};
	const roomWords = (state: PoolState, place: number): string => `${WAITING_WORDS.room}, ${ordinal(place)} in line; ${holdingWords(state)}`;

	const waitWords = (id: string, waitingFor: WaitingFor): string => (waitingFor === "disk" ? diskNotes.get(id) ?? WAITING_WORDS.disk : WAITING_WORDS[waitingFor]);

	const waitsNoted = async (requestPass: PantryPass, stillPending: readonly StationRequest[], state: PoolState): Promise<PoolState> => {
		const waits = new Map([...waiting, ...state.leases.flatMap((lease) => startingFor(state, lease))]);
		const asks = stillPending.filter((candidate) => candidate.kind === PANTRY_LEASE && isFromWorkers(candidate));
		const line = asks.filter((request) => waits.get(request.id) === "room").sort((one, other) => Date.parse(one.openedAt) - Date.parse(other.openedAt));
		for (const id of [...unnotedWaits].filter((held) => !asks.some((request) => request.id === held))) unnotedWaits.delete(id);
		let noting = state;
		for (const request of asks) {
			const waitingFor = waits.get(request.id);
			const note = waitingFor === undefined ? null : waitingFor === "room" ? roomWords(state, line.indexOf(request) + 1) : waitWords(request.id, waitingFor);
			const kept = note === null ? null : clip(note, REQUEST_PROGRESS_MAX_LENGTH);
			if (progressOf(request.outcome) === kept) continue;
			try {
				await requestPass.tend.requests.progress({ id: request.id, note: kept });
				unnotedWaits.delete(request.id);
			} catch (error) {
				requestPass.ctx.signal.throwIfAborted();
				if (unnotedWaits.has(request.id)) continue;
				unnotedWaits.add(request.id);
				noting = noted(noting, `Could not note what database request ${request.id} waits on: ${messageOf(error)}`);
			}
		}
		return noting;
	};

	/** Pantry no longer opens `lease-waiting`: an answer to one an older build opened is let go. */
	const retiredForgotten = async (requestPass: RequestPass, listed: readonly StationRequest[]): Promise<void> => {
		const isRetired = (request: StationRequest): boolean => request.kind === RETIRED_LEASE_WAITING && request.from.kind === "station" && request.from.stationId === requestPass.ctx.id && request.outcome.state !== "pending";
		for (const request of listed.filter(isRetired)) await requestPass.tend.requests.forget({ id: request.id });
	};

	const lostTold = async (requestPass: RequestPass, listed: readonly StationRequest[]): Promise<void> => {
		const isAnswered = (request: StationRequest): boolean => request.kind === DATABASE_LOST && request.from.kind === "station" && request.from.stationId === requestPass.ctx.id && request.outcome.state !== "pending";
		for (const request of listed.filter(isAnswered)) await requestPass.tend.requests.forget({ id: request.id });
		const telling = unsent;
		unsent = [];
		for (const notice of telling) await requestPass.tend.requests.open({ id: lostRequestId(notice.lease), to: deps.workers, kind: DATABASE_LOST, input: notice });
	};

	const isFromWorkers = (request: StationRequest): boolean => request.from.kind === "station" && request.from.stationId === deps.workers;
	const ofKind = (pending: readonly StationRequest[], kind: string) => pending.filter((request) => request.kind === kind);

	const activated = (state: PoolState): PoolState => ({
		...state,
		instances: state.instances.map((instance) => (instance.state === "ready" ? { ...instance, state: "starting" } : instance)),
		goldens: state.goldens.map((golden) => (golden.state === "building" ? goldenRemoving(golden) : golden)),
	});

	const ownProjects = (state: PoolState): Set<string> =>
		new Set([...state.instances.map((instance) => projectOf(instance.id)), ...state.goldens.map((golden) => goldenProjectOf(golden.key))]);

	const pass = (requestPass: PantryPass): Promise<PantryDraw> => exclusive(async () => {
		volumesThisPass = null;
		const stopped = (): void => requestPass.ctx.signal.throwIfAborted();
		const strangers = requestPass.ctx.requests.filter((request) => !isFromWorkers(request));
		for (const request of strangers) await refuse(requestPass, request, "Only the Workers station asks Pantry for databases.");
		const pending = requestPass.ctx.requests.filter(isFromWorkers);
		const stored = await deps.store.read();
		const since = stored.since ?? iso(now());
		let state: PoolState = { ...stored, since };
		if (isFirstPass) {
			state = activated(state);
			isFirstPass = false;
		}
		waiting = new Map();
		diskNotes = new Map();
		for (const request of ofKind(pending, PANTRY_RELEASE)) {
			stopped();
			state = await serveRelease(requestPass, state, request, pending);
		}
		for (const request of ofKind(pending, PANTRY_RENEW)) {
			stopped();
			state = await serveRenew(requestPass, state, request);
		}
		stopped();
		state = await activityRead(state);
		state = expired(state);
		state = await pausedEnded(state);
		state = await takenBack(state);
		stopped();
		const answered = new Set((await requestPass.tend.requests.list()).requests.filter((request) => request.outcome.state !== "pending").map((request) => request.id));
		for (const request of ofKind(pending, PANTRY_LEASE).filter((candidate) => leaseAdmissionOf(answered.has(candidate.id)).kind === "open")) {
			stopped();
			const before = state;
			state = await serveLease(requestPass, state, request).catch((error: unknown) => noted(before, `Could not serve a database request: ${messageOf(error)}`));
		}
		stopped();
		state = await matchedToHolders(state);
		state = await tidied(state, since);
		state = await storageTakenDown(state);
		stopped();
		await deps.store.write(state);
		await startWhenMemoryAllows(state);
		const roomy = await roomMade(state);
		if (roomy !== state) {
			state = roomy;
			await deps.store.write(state);
		}
		stopped();
		await refuseUnread({ ...requestPass, ctx: { ...requestPass.ctx, requests: pending } }, [PANTRY_LEASE, PANTRY_RELEASE, PANTRY_RENEW], "Pantry");
		const listed = (await requestPass.tend.requests.list()).requests;
		await retiredForgotten(requestPass, listed);
		await lostTold(requestPass, listed);
		const stillPending = listed.filter((request) => request.to === requestPass.ctx.id && request.outcome.state === "pending");
		const noting = await waitsNoted(requestPass, stillPending, state);
		if (noting !== state) {
			state = noting;
			await deps.store.write(state);
		}
		for (const id of [...diskWaits.keys()].filter((held) => !stillPending.some((request) => request.id === held))) diskWaits.delete(id);
		stopped();
		const figures = await figuresOf(state);
		const volumes = await volumeSizes();
		try {
			return drawOf(state, figures, volumes, stillPending, await deps.driver.strays(ownProjects(state)), undefined);
		} catch (error) {
			return drawOf(state, figures, volumes, stillPending, [], messageOf(error));
		}
	});

	const explain = (requestPass: RequestPass, requestId: string) => exclusive(async () => {
		const [request] = (await requestPass.tend.requests.list({ id: requestId })).requests;
		if (request === undefined || request.to !== requestPass.ctx.id || request.kind !== PANTRY_LEASE) throw new Error(`No Pantry lease request ${requestId} stands.`);
		if (!isFromWorkers(request)) throw new Error("Only the Workers station asks Pantry for databases.");
		const at = now();
		const admission = leaseAdmissionOf(request.outcome.state !== "pending");
		if (admission.kind === "held") return { request: requestId, at, phase: "request" as const, evaluation: admission };
		const ask = leaseAskOf(request.input);
		const state = await deps.store.read();
		const prepared = await prepareRequest(state, ask, requestId);
		if (prepared.kind === "progress") {
			const serving = prepared.lease;
			const instance = prepared.state.instances.find((candidate) => candidate.id === serving.instance);
			const readiness = readinessOf(instance ?? null);
			if (readiness.value.kind !== "ready") return { request: requestId, at, phase: "database" as const, evaluation: explanationOf(readiness) };
			const configurationRequestId = configureRequestId(serving.id);
			const requested = serving.configured === undefined ? (await requestPass.tend.requests.list({ id: configurationRequestId })).requests[0] ?? null : null;
			const configuration = configurationOf({ configured: serving.configured, request: requested, requestId: configurationRequestId });
			return { request: requestId, at, phase: "configuration" as const, evaluation: explanationOf(configuration) };
		}
		const key = goldenKeyOf(prepared.digest, await deps.driver.cliVersion());
		const schema = schemaOf(prepared.state.goldens.find((golden) => golden.key === key) ?? null);
		if (schema.value.kind !== "ready") return { request: requestId, at, phase: "schema" as const, evaluation: explanationOf(schema) };
		const placement = placementOf(prepared.state, ask, key);
		return { request: requestId, at, phase: "placement" as const, evaluation: explanationOf(placement) };
	});

	return {
		pass,
		explain,
		release: (lease: string): Promise<{ released: string[] }> => exclusive(async () => {
			const state = await deps.store.read();
			if (!state.leases.some((held) => held.id === lease)) throw new Error(`No lease ${lease} stands.`);
			await deps.store.write(released(state, [lease], "you released it"));
			return { released: [lease] };
		}),
		keep: (lease: string): Promise<{ kept: string[] }> => exclusive(async () => {
			const state = await deps.store.read();
			const held = state.leases.find((candidate) => candidate.id === lease);
			if (held === undefined) throw new Error(`No lease ${lease} stands.`);
			if (held.pausedAt === null) throw new Error(`${held.holder.name} is working; only a paused holder's database is kept.`);
			await deps.store.write(noted(withLease(state, lease, (kept) => ({ ...kept, kept: true })), `Keeping the database ${held.holder.name} holds, data and all, until its holder works again.`));
			return { kept: [lease] };
		}),
		stopStray: async (project: string): Promise<{ stopped: number }> => {
			const state = await deps.store.read();
			if (ownProjects(state).has(project)) throw new Error(`${project} is Pantry's own; release its leases instead.`);
			return { stopped: await deps.driver.stopProject(project) };
		},
		settled: async (): Promise<void> => {
			while (jobs.size > 0) await Promise.all([...jobs.values()]);
			await exclusive(async () => undefined);
		},
	};
};

export type Pantry = ReturnType<typeof createPantry>;
