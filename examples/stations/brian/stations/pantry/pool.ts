
import type { StationRequest, Tend } from "tend";

import { messageOf } from "./lib/errors";
import {
	configuredOf,
	configureRequestId,
	DATABASE_CONFIGURE,
	leaseAskOf,
	PANTRY_LEASE,
	PANTRY_RELEASE,
	PANTRY_RENEW,
	releaseAskOf,
	renewAskOf,
	troubleTold,
	type Configured,
	type DatabaseConnect,
	type Holder,
	type LeaseAsk,
	type Leased,
	type LeaseMode,
} from "./lib/pantry-protocol";
import { refuseUnread, settleOnce, type RequestPass } from "./lib/request-pass";
import { countWord, listOf } from "./lib/text";
import { projectOf, type SupabaseDriver } from "./kinds/supabase";
import { configurationOf, isUsable, leaseAdmissionOf, placementOf, queueDecisionOf, readinessOf, startOf, type LeaseScenario } from "./lease-policy";
import type { Shown } from "./lib/rules-engine";
import type { PantryDraw, PantryEvent, Stray } from "./view";

export type { PantryDraw } from "./view";

export type InstanceState = "preparing" | "starting" | "ready" | "stopped" | "failed" | "removing";

export type Instance = {
	id: string;
	digest: string;
	mode: LeaseMode;
	block: number;
	workdir: string;
	state: InstanceState;
	dirty: boolean;
	connect?: DatabaseConnect;
	error?: string;
	createdAt: string;
	idleSince?: string;
	stoppedAt?: string;
};

export type Lease = {
	id: string;
	instance: string;
	mode: LeaseMode;
	holder: Holder;
	grantedAt: string;
	renewedAt: string;
	request?: string;
	configured?: Configured;
};

export type PoolState = { since: string | null; instances: Instance[]; leases: Lease[]; events: PantryEvent[] };

export const EMPTY_POOL: PoolState = { since: null, instances: [], leases: [], events: [] };

export const LEDGER_FROM_BEFORE_DATES = new Date(0).toISOString();

export type Folder = { name: string; madeAt: number };

export type PoolSettings = {
	maxInstances: number;
	idleGraceMs: number;
	dataTtlMs: number;
	leaseTtlMs: number;
	maxWaitMs: number;
};

export const DEFAULT_POOL_SETTINGS: PoolSettings = {
	maxInstances: 15,
	idleGraceMs: 30 * 60_000,
	dataTtlMs: 24 * 60 * 60_000,
	leaseTtlMs: 30 * 60_000,
	maxWaitMs: 10 * 60_000,
};

export type PoolStore = { read(): Promise<PoolState>; write(state: PoolState): Promise<void> };

export type PoolDeps = {
	store: PoolStore;
	driver: SupabaseDriver;
	preflight(source: string): Promise<string | null>;
	digest(source: string): Promise<string>;
	prepare(source: string, workdir: string, project: string, block: number): Promise<void>;
	removeWorkdir(workdir: string): Promise<void>;
	workdirOf(instance: string): string;
	foldersOnDisk(): Promise<Folder[]>;
	workers: string;
	settings: PoolSettings;
	newId(): string;
	now(): number;
	/** The machine's memory line a database start waits in. */
	memory: Pick<Tend["memory"], "ask" | "withdraw">;
};

/** What one Supabase stack holds running: measured 1.5–2.3 GB across its
 *  containers on dev-brian, with room for its first queries. */
export const DATABASE_BYTES = 2.5 * 1024 ** 3;

const memoryKeyOf = (instance: string): string => `database ${instance}`;


const EVENTS_KEPT = 20;
const LEFTOVERS_PER_PASS = 10;


const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const LAST_BLOCK = 99;

const explanationOf = <R>(shown: Shown<R>) => ({ matched: shown.matched, passedOver: shown.passedOver });

export const createPantry = (deps: PoolDeps) => {
	const { now } = deps;
	const iso = (at: number) => new Date(at).toISOString();
	const jobs = new Map<string, Promise<void>>();
	const waitingForMemory = new Set<string>();
	const unremovable = new Set<string>();
	let unlisted: string | null = null;
	let olderTold = 0;
	let isFirstPass = true;
	let queue: Promise<unknown> = Promise.resolve();
	const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
		const next = queue.then(work, work);
		queue = next.catch(() => undefined);
		return next;
	};

	const noted = (state: PoolState, text: string): PoolState => ({ ...state, events: [{ at: iso(now()), text }, ...state.events].slice(0, EVENTS_KEPT) });
	const leasesOn = (state: PoolState, instance: string): Lease[] => state.leases.filter((lease) => lease.instance === instance);
	const described = (state: PoolState, instance: Instance): string => {
		const holders = leasesOn(state, instance.id).map((lease) => lease.holder.name);
		const forWhom = holders.length === 0 ? "" : ` for ${listOf(holders)}`;
		const port = instance.connect === undefined ? "" : ` on :${new URL(instance.connect.apiUrl).port}`;
		return `the ${instance.mode} database${forWhom}${port}`;
	};
	const withInstance = (state: PoolState, id: string, change: (instance: Instance) => Instance): PoolState =>
		({ ...state, instances: state.instances.map((instance) => (instance.id === id ? change(instance) : instance)) });
	const withLease = (state: PoolState, id: string, change: (lease: Lease) => Lease): PoolState =>
		({ ...state, leases: state.leases.map((lease) => (lease.id === id ? change(lease) : lease)) });

	const released = (state: PoolState, ids: readonly string[], why: string): PoolState => {
		const going = state.leases.filter((lease) => ids.includes(lease.id));
		if (going.length === 0) return state;
		const leases = state.leases.filter((lease) => !ids.includes(lease.id));
		const emptied = new Set(going.map((lease) => lease.instance).filter((instance) => !leases.some((lease) => lease.instance === instance)));
		const instances = state.instances.map((instance) => (emptied.has(instance.id) ? { ...instance, dirty: true, idleSince: iso(now()) } : instance));
		const what = going.length === 1 ? "the database" : "the databases";
		return noted({ ...state, leases, instances }, `Released ${what} ${listOf(going.map((lease) => lease.holder.name))} held: ${why}.`);
	};

	const destroy = async (id: string): Promise<void> => {
		const workdir = deps.workdirOf(id);
		await deps.driver.stop(workdir, projectOf(id), { keepData: false });
		await deps.removeWorkdir(workdir);
	};

	const withRemovalRecorded = (state: PoolState, going: ReadonlySet<string>): PoolState => {
		const isRecorded = (instance: Instance): boolean => going.has(instance.id) && instance.state !== "removing";
		if (!state.instances.some(isRecorded)) return state;
		return { ...state, instances: state.instances.map((instance) => (isRecorded(instance) ? { ...instance, state: "removing", error: undefined } : instance)) };
	};

	const startJob = (instance: Instance): void => {
		const job = (async () => {
			let change: (held: Instance) => Instance;
			let text: (whose: string) => string;
			try {
				const connect = await deps.driver.bringUp(instance.workdir, projectOf(instance.id), { reset: instance.dirty });
				change = (held) => ({ ...held, state: "ready", connect, dirty: false, error: undefined });
				text = (whose) => `${sentence(whose)} is up${instance.dirty ? " with its data reset" : ""}.`;
			} catch (error) {
				change = (held) => ({ ...held, state: "failed", error: messageOf(error) });
				text = (whose) => `${sentence(whose)} failed to start: ${messageOf(error)}`;
			}
			await exclusive(async () => {
				const state = await deps.store.read();
				const after = withInstance(state, instance.id, change);
				const standing = after.instances.find((held) => held.id === instance.id);
				if (standing === undefined) return;
				await deps.store.write(noted(after, text(described(after, standing))));
			});
		})().finally(() => jobs.delete(instance.id));
		jobs.set(instance.id, job);
	};

	const startWhenMemoryAllows = async (state: PoolState): Promise<void> => {
		const due = state.instances.filter((candidate) => candidate.state === "starting" && !jobs.has(candidate.id));
		for (const instance of due) {
			const decision = startOf(await deps.memory.ask({ key: memoryKeyOf(instance.id), bytes: DATABASE_BYTES }));
			if (decision.value === "start") {
				waitingForMemory.delete(instance.id);
				startJob(instance);
			} else {
				waitingForMemory.add(instance.id);
			}
		}
		for (const id of [...waitingForMemory].filter((waiting) => !due.some((instance) => instance.id === waiting))) {
			waitingForMemory.delete(id);
			await deps.memory.withdraw({ key: memoryKeyOf(id) });
		}
	};

	const freeBlock = (state: PoolState): number => {
		const taken = new Set(state.instances.map((instance) => instance.block));
		for (let block = 0; block <= LAST_BLOCK; block += 1) if (!taken.has(block)) return block;
		throw new Error("Pantry has no free port block left.");
	};

	type Pass = RequestPass;

	const refuse = async (pass: Pass, request: StationRequest, refusal: string): Promise<void> => {
		await settleOnce(pass.tend.requests, request.id, { refusal });
	};

	const isHeldBy = (lease: Lease, holder: Holder, mode: LeaseMode): boolean => lease.holder.sessionId === holder.sessionId && lease.mode === mode;

	const refuseAsking = async (pass: Pass, request: StationRequest, held: readonly Lease[], ask: Pick<Lease, "holder" | "mode">, refusal: string): Promise<void> => {
		const kept = held.some((lease) => isHeldBy(lease, ask.holder, ask.mode)) ? " You keep the database you hold." : "";
		await refuse(pass, request, `${refusal}${kept}`);
	};

	const progress = async (pass: Pass, state: PoolState, lease: Lease, request: StationRequest): Promise<PoolState> => {
		const instance = state.instances.find((candidate) => candidate.id === lease.instance);
		const readiness = readinessOf(instance ?? null).value;
		if (readiness.kind === "wait") return state;
		const others = state.leases.filter((held) => held.id !== lease.id);
		if (readiness.kind === "refuse") {
			await refuseAsking(pass, request, others, lease, readiness.reason);
			return released(state, [lease.id], "its database failed");
		}
		const configurationRequestId = configureRequestId(lease.id);
		const asked = lease.configured === undefined
			? (await pass.tend.requests.list({ id: configurationRequestId })).requests[0] ?? null
			: null;
		const configuration = configurationOf({ configured: lease.configured, request: asked, requestId: configurationRequestId }).value;
		let configured: Configured;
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
		const answer: Leased = { lease: lease.id, instance: readiness.instance.id, mode: lease.mode, connect: readiness.connection, configured };
		const isAnswered = await settleOnce(pass.tend.requests, request.id, { result: answer });
		if (!isAnswered) return released(state, [lease.id], "its request was answered elsewhere");
		const answered = withLease(state, lease.id, (held) => ({ ...held, configured, request: undefined, renewedAt: iso(now()) }));
		const replaced = others.filter((held) => isHeldBy(held, lease.holder, lease.mode)).map((held) => held.id);
		return released(answered, replaced, "its holder moved to its new database");
	};

	type PlacementResult = { kind: "wait"; state: PoolState } | { kind: "placed"; state: PoolState; instance: Instance } | { kind: "unprepared"; state: PoolState; error: unknown };
	const placed = async (state: PoolState, ask: LeaseAsk, digest: string): Promise<PlacementResult> => {
		const decision = placementOf(state, ask.mode, digest, deps.settings.maxInstances, new Set(jobs.keys()), false).value;
		if (decision.kind === "reuse") {
			const shared = decision.instance;
			const isNewGeneration = leasesOn(state, shared.id).length === 0 && shared.dirty;
			const wakes = shared.state === "stopped" || (shared.state === "ready" && isNewGeneration);
			const next: Instance = wakes ? { ...shared, state: "starting", idleSince: undefined, stoppedAt: undefined } : { ...shared, idleSince: undefined };
			return { kind: "placed", state: withInstance(state, shared.id, () => next), instance: next };
		}
		if (decision.kind === "wait") return { kind: "wait", state };
		let room = state;
		if (decision.kind === "recycle") {
			const idle = decision.instance;
			await deps.driver.stop(idle.workdir, projectOf(idle.id), { keepData: true });
			room = noted(withInstance(room, idle.id, (held) => ({ ...held, state: "stopped", stoppedAt: iso(now()) })), `Stopped ${described(room, idle)} to make room.`);
		}
		const id = deps.newId();
		const block = freeBlock(room);
		const workdir = deps.workdirOf(id);
		const preparing: Instance = { id, digest, mode: ask.mode, block, workdir, state: "preparing", dirty: false, createdAt: iso(now()) };
		const recorded = { ...room, instances: [...room.instances, preparing] };
		await deps.store.write(recorded);
		try {
			await deps.prepare(ask.source, workdir, projectOf(id), block);
		} catch (error) {
			return { kind: "unprepared", state: withInstance(recorded, id, (held) => ({ ...held, state: "failed", error: messageOf(error) })), error };
		}
		const instance: Instance = { ...preparing, state: "starting" };
		return { kind: "placed", state: noted(withInstance(recorded, id, () => instance), `Starting ${ask.mode === "shared" ? "a shared" : "an isolated"} database for ${ask.holder.name}.`), instance };
	};

	const requestState = (state: PoolState, ask: LeaseAsk, digest: string, requestId: string): { state: PoolState; lease: Lease | null } => {
		const isOnThisSchema = (lease: Lease): boolean => {
			const instance = state.instances.find((candidate) => candidate.id === lease.instance);
			return instance !== undefined && instance.digest === digest && isUsable(instance);
		};
		const held = state.leases.find((lease) => isHeldBy(lease, ask.holder, ask.mode) && isOnThisSchema(lease));
		if (held === undefined) return { state, lease: null };
		const lease: Lease = { ...held, request: requestId, configured: undefined, renewedAt: iso(now()) };
		return { state: withLease(state, held.id, () => lease), lease };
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

	const serveLease = async (pass: Pass, state: PoolState, request: StationRequest): Promise<PoolState> => {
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
		let problem: string | null;
		try {
			problem = await deps.preflight(ask.source);
		} catch (error) {
			await refuseAsking(pass, request, current.leases, ask, troubleTold("pantry", `Pantry could not read the source: ${messageOf(error)}`));
			return current;
		}
		if (problem !== null) {
			await refuseAsking(pass, request, current.leases, ask, troubleTold("source", problem));
			return current;
		}
		let place: PlacementResult;
		try {
			place = await placed(current, ask, prepared.digest);
		} catch (error) {
			await refuseAsking(pass, request, current.leases, ask, troubleTold("pantry", `Pantry could not prepare a database: ${messageOf(error)}`));
			return current;
		}
		if (place.kind === "unprepared") {
			await refuseAsking(pass, request, current.leases, ask, troubleTold("pantry", `Pantry could not prepare a database: ${messageOf(place.error)}`));
			return place.state;
		}
		if (place.kind === "wait") {
			const queue = queueDecisionOf({ at: now(), openedAt: Date.parse(request.openedAt), maxWaitMs: deps.settings.maxWaitMs });
			if (queue.value === "wait") return current;
			await refuseAsking(pass, request, current.leases, ask, `Pantry runs its ${deps.settings.maxInstances} databases and none came free within ${Math.round(deps.settings.maxWaitMs / 60_000)} minutes; release one you hold or ask again later.`);
			return current;
		}
		const at = iso(now());
		const lease: Lease = { id: `l-${deps.newId()}`, instance: place.instance.id, mode: ask.mode, holder: ask.holder, grantedAt: at, renewedAt: at, request: request.id };
		return progress(pass, { ...place.state, leases: [...place.state.leases, lease] }, lease, request);
	};

	const serveRelease = async (pass: Pass, state: PoolState, request: StationRequest, pending: readonly StationRequest[]): Promise<PoolState> => {
		let ask;
		try {
			ask = releaseAskOf(request.input);
		} catch (error) {
			await refuse(pass, request, messageOf(error));
			return state;
		}
		const going = state.leases.filter((lease) => ("lease" in ask ? lease.id === ask.lease : lease.holder.sessionId === ask.holder));
		if ("holder" in ask) {
			const waiting = pending.filter((candidate) => candidate.kind === PANTRY_LEASE && going.every((lease) => lease.request !== candidate.id) && heldBy(candidate) === ask.holder);
			for (const withdrawn of waiting) await refuse(pass, withdrawn, "Its holder released its databases before one was ready.");
		}
		for (const lease of going.filter((candidate) => candidate.request !== undefined)) {
			const answering = pending.find((candidate) => candidate.id === lease.request);
			if (answering !== undefined) await refuse(pass, answering, "Released before it was ready.");
		}
		await settleOnce(pass.tend.requests, request.id, { result: { released: going.map((lease) => lease.id) } });
		return released(state, going.map((lease) => lease.id), "its holder was done with it");
	};

	const heldBy = (request: StationRequest): string | undefined => {
		try {
			return leaseAskOf(request.input).holder.sessionId;
		} catch {
			return undefined;
		}
	};

	const serveRenew = async (pass: Pass, state: PoolState, request: StationRequest): Promise<PoolState> => {
		let holders: ReadonlySet<string>;
		try {
			holders = new Set(renewAskOf(request.input).holders);
		} catch (error) {
			await refuse(pass, request, messageOf(error));
			return state;
		}
		const at = iso(now());
		const renewed = state.leases.filter((lease) => holders.has(lease.holder.sessionId)).map((lease) => lease.id);
		await settleOnce(pass.tend.requests, request.id, { result: { renewed } });
		return { ...state, leases: state.leases.map((lease) => (renewed.includes(lease.id) ? { ...lease, renewedAt: at } : lease)) };
	};

	const expired = (state: PoolState): PoolState => {
		const cutoff = now() - deps.settings.leaseTtlMs;
		const stale = state.leases.filter((lease) => lease.request === undefined && Date.parse(lease.renewedAt) < cutoff).map((lease) => lease.id);
		return released(state, stale, "nobody renewed it");
	};

	const putAwayFailed = (state: PoolState, instance: Instance, error: unknown): PoolState => {
		const message = messageOf(error);
		if (instance.error === message) return state;
		return noted(withInstance(state, instance.id, (held) => ({ ...held, error: message })), `Could not put away ${described(state, instance)}: ${message}`);
	};

	const tidied = async (state: PoolState, since: string): Promise<PoolState> => {
		const at = now();
		const isIdle = (instance: Instance): boolean => leasesOn(state, instance.id).length === 0 && !jobs.has(instance.id);
		const isDisposable = (instance: Instance): boolean =>
			instance.state === "removing" || instance.state === "preparing" || instance.mode === "isolated" || instance.state === "failed" || (instance.state === "stopped" && at - Date.parse(instance.stoppedAt ?? iso(at)) > deps.settings.dataTtlMs);
		const idle = state.instances.filter(isIdle);
		const going = new Set(idle.filter(isDisposable).map((instance) => instance.id));
		let current = withRemovalRecorded(state, going);
		if (current !== state) await deps.store.write(current);
		for (const instance of current.instances.filter(isIdle)) {
			try {
				if (going.has(instance.id)) {
					await destroy(instance.id);
					current = noted({ ...current, instances: current.instances.filter((held) => held.id !== instance.id) }, `Removed ${described(current, instance)} and its data.`);
				} else if (instance.state === "ready" && at - Date.parse(instance.idleSince ?? iso(at)) > deps.settings.idleGraceMs) {
					await deps.driver.stop(instance.workdir, projectOf(instance.id), { keepData: true });
					current = noted(withInstance(current, instance.id, (held) => ({ ...held, state: "stopped", stoppedAt: iso(at), error: undefined })), `Stopped ${described(current, instance)} after it sat idle; its data stays a day.`);
				}
			} catch (error) {
				current = putAwayFailed(current, instance, error);
			}
		}
		return leftoversRemoved(current, since);
	};

	const olderFoldersTold = (state: PoolState, older: number): PoolState => {
		if (older === olderTold) return state;
		olderTold = older;
		return older === 0 ? state : noted(state, `Pantry leaves ${countWord(older, "database folder")} older than its record; it removes only folders its own record lost.`);
	};

	const leftoversRemoved = async (state: PoolState, since: string): Promise<PoolState> => {
		const named = new Set(state.instances.map((instance) => instance.id));
		let folders: Folder[];
		try {
			folders = await deps.foldersOnDisk();
		} catch (error) {
			const message = messageOf(error);
			if (unlisted === message) return state;
			unlisted = message;
			return noted(state, `Could not list the database folders to find ones no record names: ${message}`);
		}
		unlisted = null;
		const unnamed = folders.filter((folder) => !named.has(folder.name) && !unremovable.has(folder.name));
		const isOlder = (folder: Folder): boolean => folder.madeAt < Date.parse(since);
		const leftovers = unnamed.filter((folder) => !isOlder(folder)).slice(0, LEFTOVERS_PER_PASS).map((folder) => folder.name);
		let current = olderFoldersTold(state, unnamed.filter(isOlder).length);
		let removed = 0;
		for (const folder of leftovers) {
			try {
				await destroy(folder);
				removed += 1;
			} catch (error) {
				unremovable.add(folder);
				current = noted(current, `Could not remove the database folder ${folder} no record named; Pantry leaves it until it restarts: ${messageOf(error)}`);
			}
		}
		return removed === 0 ? current : noted(current, `Removed ${countWord(removed, "database folder")} no record named, and their data.`);
	};

	const drawOf = (state: PoolState, pending: readonly StationRequest[], strays: Stray[], strayError: string | undefined): PantryDraw => ({
		max: deps.settings.maxInstances,
		instances: state.instances.map((instance) => ({
			id: instance.id, mode: instance.mode, state: instance.state, block: instance.block, dirty: instance.dirty,
			digest: instance.digest.slice(0, 12),
			...(instance.connect === undefined ? {} : { apiUrl: instance.connect.apiUrl }),
			...(instance.idleSince === undefined ? {} : { idleSince: instance.idleSince }),
			...(instance.stoppedAt === undefined ? {} : { stoppedAt: instance.stoppedAt }),
			...(instance.error === undefined ? {} : { error: instance.error }),
			...(waitingForMemory.has(instance.id) ? { waitingForMemory: true as const } : {}),
			leases: leasesOn(state, instance.id).map((lease) => ({ id: lease.id, holder: lease.holder.sessionId, name: lease.holder.name, station: lease.holder.station, since: lease.grantedAt, configured: lease.configured !== undefined })),
		})),
		queue: pending
			.filter((request) => request.kind === PANTRY_LEASE && !state.leases.some((lease) => lease.request === request.id))
			.flatMap((request) => {
				try {
					const ask = leaseAskOf(request.input);
					return [{ request: request.id, holder: ask.holder.sessionId, name: ask.holder.name, mode: ask.mode, since: request.openedAt }];
				} catch {
					return [];
				}
			}),
		strays,
		events: state.events,
		...(strayError === undefined ? {} : { strayError }),
	});

	const isFromWorkers = (request: StationRequest): boolean => request.from.kind === "station" && request.from.stationId === deps.workers;
	const ofKind = (pending: readonly StationRequest[], kind: string) => pending.filter((request) => request.kind === kind);

	const pass = (requestPass: Pass): Promise<PantryDraw> => exclusive(async () => {
		const strangers = requestPass.ctx.requests.filter((request) => !isFromWorkers(request));
		for (const request of strangers) await refuse(requestPass, request, "Only the Workers station asks Pantry for databases.");
		const pending = requestPass.ctx.requests.filter(isFromWorkers);
		const stored = await deps.store.read();
		const since = stored.since ?? iso(now());
		let state: PoolState = { ...stored, since };
		if (isFirstPass) {
			state = { ...state, instances: state.instances.map((instance) => (instance.state === "ready" ? { ...instance, state: "starting" } : instance)) };
			isFirstPass = false;
		}
		for (const request of ofKind(pending, PANTRY_RELEASE)) state = await serveRelease(requestPass, state, request, pending);
		for (const request of ofKind(pending, PANTRY_RENEW)) state = await serveRenew(requestPass, state, request);
		state = expired(state);
		const answered = new Set((await requestPass.tend.requests.list()).requests.filter((request) => request.outcome.state !== "pending").map((request) => request.id));
		for (const request of ofKind(pending, PANTRY_LEASE).filter((candidate) => leaseAdmissionOf(answered.has(candidate.id)).kind === "open")) {
			const before = state;
			state = await serveLease(requestPass, state, request).catch((error: unknown) => noted(before, `Could not serve a database request: ${messageOf(error)}`));
		}
		state = await tidied(state, since);
		await deps.store.write(state);
		await startWhenMemoryAllows(state);
		await refuseUnread({ ...requestPass, ctx: { ...requestPass.ctx, requests: pending } }, [PANTRY_LEASE, PANTRY_RELEASE, PANTRY_RENEW], "Pantry");
		const held = new Set(state.instances.map((instance) => projectOf(instance.id)));
		const stillPending = (await requestPass.tend.requests.list()).requests.filter((request) => request.to === requestPass.ctx.id && request.outcome.state === "pending");
		try {
			return drawOf(state, stillPending, await deps.driver.strays(held), undefined);
		} catch (error) {
			return drawOf(state, stillPending, [], messageOf(error));
		}
	});

	const explain = (requestPass: Pass, requestId: string, scenario: LeaseScenario) => exclusive(async () => {
		const [request] = (await requestPass.tend.requests.list({ id: requestId })).requests;
		if (request === undefined || request.to !== requestPass.ctx.id || request.kind !== PANTRY_LEASE) throw new Error(`No Pantry lease request ${requestId} stands.`);
		if (!isFromWorkers(request)) throw new Error("Only the Workers station asks Pantry for databases.");
		const at = now();
		const admission = leaseAdmissionOf(request.outcome.state !== "pending");
		if (admission.kind === "held") return { request: requestId, scenario, at, phase: "request" as const, evaluation: admission };
		const ask = leaseAskOf(request.input);
		const state = await deps.store.read();
		const prepared = await prepareRequest(state, ask, requestId);
		if (prepared.kind === "progress") {
			const serving = prepared.lease;
			const instance = prepared.state.instances.find((candidate) => candidate.id === serving.instance);
			const readiness = readinessOf(instance ?? null);
			if (readiness.value.kind !== "ready") return { request: requestId, scenario, at, phase: "database" as const, evaluation: explanationOf(readiness) };
			const configurationRequestId = configureRequestId(serving.id);
			const requested = serving.configured === undefined ? (await requestPass.tend.requests.list({ id: configurationRequestId })).requests[0] ?? null : null;
			const configuration = configurationOf({ configured: serving.configured, request: requested, requestId: configurationRequestId });
			return { request: requestId, scenario, at, phase: "configuration" as const, evaluation: explanationOf(configuration) };
		}
		const placement = placementOf(prepared.state, ask.mode, prepared.digest, deps.settings.maxInstances, new Set(jobs.keys()), scenario === "capacity-available");
		const queue = placement.value.kind === "wait" ? explanationOf(queueDecisionOf({ at, openedAt: Date.parse(request.openedAt), maxWaitMs: deps.settings.maxWaitMs })) : null;
		return { request: requestId, scenario, at, phase: "placement" as const, evaluation: explanationOf(placement), queue };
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
		stopStray: async (project: string): Promise<{ stopped: number }> => {
			const state = await deps.store.read();
			if (state.instances.some((instance) => projectOf(instance.id) === project)) throw new Error(`${project} is Pantry's own; release its leases instead.`);
			return { stopped: await deps.driver.stopProject(project) };
		},
		settled: async (): Promise<void> => {
			await Promise.all([...jobs.values()]);
			await exclusive(async () => undefined);
		},
	};
};

export type Pantry = ReturnType<typeof createPantry>;
