// pool.ts — Pantry's whole policy: instances it started, leases Workers
// hold on them, and the pass that serves `lease`/`release`/`renew` requests,
// starts what is asked for in the background, and puts away what nobody
// holds. Everything it touches outside its own state is handed in, so a test
// runs the policy against a fake driver and Tend's request kit.

import type { StationRequest } from "tend";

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
	type Configured,
	type DatabaseConnect,
	type Holder,
	type LeaseAsk,
	type Leased,
	type LeaseMode,
} from "./lib/pantry-protocol";
import { refuseUnread, settleOnce, type RequestPass } from "./lib/request-pass";
import { projectOf, type SupabaseDriver } from "./kinds/supabase";
import type { PantryDraw, PantryEvent, Stray } from "./view";

export type { PantryDraw } from "./view";

export type InstanceState = "starting" | "ready" | "stopped" | "failed";

export type Instance = {
	id: string;
	digest: string;
	mode: LeaseMode;
	/** The port block (kinds/supabase.ts `portBase`). */
	block: number;
	workdir: string;
	state: InstanceState;
	/** A lease generation used its data: the next one starts from a reset. */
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
	/** The lease request still being answered. */
	request?: string;
	configured?: Configured;
};

export type PoolState = { instances: Instance[]; leases: Lease[]; events: PantryEvent[] };

export const EMPTY_POOL: PoolState = { instances: [], leases: [], events: [] };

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
	digest(source: string): Promise<string>;
	prepare(source: string, workdir: string, project: string, block: number): Promise<void>;
	removeWorkdir(workdir: string): Promise<void>;
	workdirOf(instance: string): string;
	/** The one station that may ask for databases, and is asked to configure them. */
	workers: string;
	settings: PoolSettings;
	newId(): string;
	now?: () => number;
};


const EVENTS_KEPT = 20;
const LAST_BLOCK = 99;

const isRunning = (instance: Instance): boolean => instance.state === "starting" || instance.state === "ready";

export const createPantry = (deps: PoolDeps) => {
	const now = deps.now ?? Date.now;
	const iso = (at: number) => new Date(at).toISOString();
	const jobs = new Map<string, Promise<void>>();
	/* A new activation — a reload, a reboot — trusts no "ready" it did not see come up. */
	let isFirstPass = true;
	let queue: Promise<unknown> = Promise.resolve();
	/** One pass or job completion at a time: each reads the state, changes it, writes it. */
	const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
		const next = queue.then(work, work);
		queue = next.catch(() => undefined);
		return next;
	};

	const noted = (state: PoolState, text: string): PoolState => ({ ...state, events: [{ at: iso(now()), text }, ...state.events].slice(0, EVENTS_KEPT) });
	const leasesOn = (state: PoolState, instance: string): Lease[] => state.leases.filter((lease) => lease.instance === instance);
	const withInstance = (state: PoolState, id: string, change: (instance: Instance) => Instance): PoolState =>
		({ ...state, instances: state.instances.map((instance) => (instance.id === id ? change(instance) : instance)) });
	const withLease = (state: PoolState, id: string, change: (lease: Lease) => Lease): PoolState =>
		({ ...state, leases: state.leases.map((lease) => (lease.id === id ? change(lease) : lease)) });

	/** Leases go; an instance they leave empty is dirty from then on, and idle. */
	const released = (state: PoolState, ids: readonly string[], why: string): PoolState => {
		const going = state.leases.filter((lease) => ids.includes(lease.id));
		if (going.length === 0) return state;
		const leases = state.leases.filter((lease) => !ids.includes(lease.id));
		const emptied = new Set(going.map((lease) => lease.instance).filter((instance) => !leases.some((lease) => lease.instance === instance)));
		const instances = state.instances.map((instance) => (emptied.has(instance.id) ? { ...instance, dirty: true, idleSince: iso(now()) } : instance));
		return noted({ ...state, leases, instances }, `Released ${going.map((lease) => `${lease.id} (${lease.holder.sessionId})`).join(", ")}: ${why}.`);
	};

	/** Stop an instance and drop its data and workdir. */
	const destroy = async (instance: Instance): Promise<void> => {
		await deps.driver.stop(instance.workdir, { keepData: false });
		await deps.removeWorkdir(instance.workdir);
	};

	const startJob = (instance: Instance): void => {
		const job = (async () => {
			let change: (held: Instance) => Instance;
			let text: string;
			try {
				const connect = await deps.driver.bringUp(instance.workdir, projectOf(instance.id), { reset: instance.dirty });
				change = (held) => ({ ...held, state: "ready", connect, dirty: false, error: undefined });
				text = `${instance.id} is up${instance.dirty ? " with its data reset" : ""}.`;
			} catch (error) {
				change = (held) => ({ ...held, state: "failed", error: messageOf(error) });
				text = `${instance.id} failed to start: ${messageOf(error)}`;
			}
			await exclusive(async () => {
				const state = await deps.store.read();
				if (!state.instances.some((held) => held.id === instance.id)) return;
				await deps.store.write(noted(withInstance(state, instance.id, change), text));
			});
		})().finally(() => jobs.delete(instance.id));
		jobs.set(instance.id, job);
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

	/** The lease request's answer once its instance is up and Workers has configured the clone. */
	const progress = async (pass: Pass, state: PoolState, lease: Lease, request: StationRequest): Promise<PoolState> => {
		const instance = state.instances.find((candidate) => candidate.id === lease.instance);
		if (instance === undefined || instance.state === "failed") {
			await refuse(pass, request, instance?.error === undefined ? "Pantry lost the database before it was ready." : `The database failed to start: ${instance.error}`);
			return released(state, [lease.id], "its database failed");
		}
		if (instance.state !== "ready" || instance.connect === undefined) return state;
		let configured = lease.configured;
		if (configured === undefined) {
			const id = configureRequestId(lease.id);
			const [asked] = (await pass.tend.requests.list({ id })).requests;
			if (asked === undefined) {
				await pass.tend.requests.open({ id, to: deps.workers, kind: DATABASE_CONFIGURE, input: { lease: lease.id, holder: lease.holder, connect: instance.connect } });
				return state;
			}
			if (asked.outcome.state === "pending") return state;
			await pass.tend.requests.forget({ id });
			if (asked.outcome.state === "refused") {
				await refuse(pass, request, `Workers could not point the clone at its database: ${asked.outcome.refusal}`);
				return released(state, [lease.id], "its clone could not be configured");
			}
			configured = configuredOf(asked.outcome.result);
		}
		const answer: Leased = { lease: lease.id, instance: instance.id, mode: lease.mode, connect: instance.connect, configured };
		const isAnswered = await settleOnce(pass.tend.requests, request.id, { result: answer });
		if (!isAnswered) return released(state, [lease.id], "its request was answered elsewhere");
		return withLease(state, lease.id, (held) => ({ ...held, configured, request: undefined, renewedAt: iso(now()) }));
	};

	/** Where a new lease goes: the shared instance of its digest, else a new instance, else nowhere yet. */
	const placed = async (state: PoolState, ask: LeaseAsk, digest: string): Promise<{ state: PoolState; instance: Instance | null }> => {
		const shared = ask.mode === "shared"
			? state.instances.find((instance) => instance.mode === "shared" && instance.digest === digest && instance.state !== "failed")
			: undefined;
		if (shared !== undefined) {
			const isNewGeneration = leasesOn(state, shared.id).length === 0 && shared.dirty;
			const wakes = shared.state === "stopped" || (shared.state === "ready" && isNewGeneration);
			const next: Instance = wakes ? { ...shared, state: "starting", idleSince: undefined, stoppedAt: undefined } : { ...shared, idleSince: undefined };
			return { state: withInstance(state, shared.id, () => next), instance: next };
		}
		let room = state;
		if (room.instances.filter(isRunning).length >= deps.settings.maxInstances) {
			const idle = room.instances
				.filter((instance) => instance.mode === "shared" && instance.state === "ready" && leasesOn(room, instance.id).length === 0 && !jobs.has(instance.id))
				.sort((left, right) => (left.idleSince ?? "").localeCompare(right.idleSince ?? ""))[0];
			if (idle === undefined) return { state, instance: null };
			await deps.driver.stop(idle.workdir, { keepData: true });
			room = noted(withInstance(room, idle.id, (held) => ({ ...held, state: "stopped", stoppedAt: iso(now()) })), `Stopped idle ${idle.id} to make room.`);
		}
		const id = deps.newId();
		const block = freeBlock(room);
		const workdir = deps.workdirOf(id);
		await deps.prepare(ask.source, workdir, projectOf(id), block);
		const instance: Instance = { id, digest, mode: ask.mode, block, workdir, state: "starting", dirty: false, createdAt: iso(now()) };
		return { state: noted({ ...room, instances: [...room.instances, instance] }, `Starting ${id} (${ask.mode}) for ${ask.holder.sessionId}.`), instance };
	};

	const serveLease = async (pass: Pass, state: PoolState, request: StationRequest): Promise<PoolState> => {
		let ask: LeaseAsk;
		try {
			ask = leaseAskOf(request.input);
		} catch (error) {
			await refuse(pass, request, messageOf(error));
			return state;
		}
		const serving = state.leases.find((lease) => lease.request === request.id);
		if (serving !== undefined) return progress(pass, state, serving, request);
		let digest: string;
		try {
			digest = await deps.digest(ask.source);
		} catch (error) {
			await refuse(pass, request, messageOf(error));
			return state;
		}
		let current = state;
		const held = current.leases.find((lease) => lease.holder.sessionId === ask.holder.sessionId && lease.mode === ask.mode);
		const heldOn = held === undefined ? undefined : current.instances.find((instance) => instance.id === held.instance);
		if (held !== undefined && heldOn !== undefined && heldOn.digest === digest && heldOn.state !== "failed") {
			current = withLease(current, held.id, (lease) => ({ ...lease, request: request.id, configured: undefined, renewedAt: iso(now()) }));
			return progress(pass, current, { ...held, request: request.id, configured: undefined }, request);
		}
		if (held !== undefined) current = released(current, [held.id], "its holder asked again with another schema");
		let place: { state: PoolState; instance: Instance | null };
		try {
			place = await placed(current, ask, digest);
		} catch (error) {
			await refuse(pass, request, `Pantry could not prepare a database: ${messageOf(error)}`);
			return current;
		}
		if (place.instance === null) {
			if (now() - Date.parse(request.openedAt) <= deps.settings.maxWaitMs) return current;
			await refuse(pass, request, `Pantry runs its ${deps.settings.maxInstances} databases and none came free within ${Math.round(deps.settings.maxWaitMs / 60_000)} minutes; release one you hold or ask again later.`);
			return current;
		}
		const at = iso(now());
		const lease: Lease = { id: `l-${deps.newId()}`, instance: place.instance.id, mode: ask.mode, holder: ask.holder, grantedAt: at, renewedAt: at, request: request.id };
		return progress(pass, { ...place.state, leases: [...place.state.leases, lease] }, lease, request);
	};

	/** A holder's release also withdraws what it still waits for. */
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
		return released(state, going.map((lease) => lease.id), "its holder let it go");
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

	/** Leases nobody renewed for `leaseTtlMs` go — the backstop for a missed release. */
	const expired = (state: PoolState): PoolState => {
		const cutoff = now() - deps.settings.leaseTtlMs;
		const stale = state.leases.filter((lease) => lease.request === undefined && Date.parse(lease.renewedAt) < cutoff).map((lease) => lease.id);
		return released(state, stale, "nobody renewed it");
	};

	/** What nobody holds is put away: an idle shared instance stopped after
	 *  its grace and its data dropped after a day; an isolated or failed one
	 *  at once. An instance with a running job is left alone. */
	const tidied = async (state: PoolState): Promise<PoolState> => {
		let current = state;
		const at = now();
		const isIdle = (instance: Instance): boolean => leasesOn(current, instance.id).length === 0 && !jobs.has(instance.id);
		for (const instance of state.instances.filter(isIdle)) {
			const idleFor = at - Date.parse(instance.idleSince ?? iso(at));
			const stoppedFor = at - Date.parse(instance.stoppedAt ?? iso(at));
			const isDisposable = instance.mode === "isolated" || instance.state === "failed" || (instance.state === "stopped" && stoppedFor > deps.settings.dataTtlMs);
			try {
				if (isDisposable) {
					await destroy(instance);
					current = noted({ ...current, instances: current.instances.filter((held) => held.id !== instance.id) }, `Removed ${instance.id} and its data.`);
				} else if (instance.state === "ready" && idleFor > deps.settings.idleGraceMs) {
					await deps.driver.stop(instance.workdir, { keepData: true });
					current = noted(withInstance(current, instance.id, (held) => ({ ...held, state: "stopped", stoppedAt: iso(at) })), `Stopped idle ${instance.id}; its data stays a day.`);
				}
			} catch (error) {
				current = noted(current, `Could not put away ${instance.id}: ${messageOf(error)}`);
			}
		}
		return current;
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
			leases: leasesOn(state, instance.id).map((lease) => ({ id: lease.id, holder: lease.holder.sessionId, station: lease.holder.station, since: lease.grantedAt, configured: lease.configured !== undefined })),
		})),
		queue: pending
			.filter((request) => request.kind === PANTRY_LEASE && !state.leases.some((lease) => lease.request === request.id))
			.flatMap((request) => {
				try {
					const ask = leaseAskOf(request.input);
					return [{ request: request.id, holder: ask.holder.sessionId, mode: ask.mode, since: request.openedAt }];
				} catch {
					return [];
				}
			}),
		strays,
		events: state.events,
		checkedAt: iso(now()),
		...(strayError === undefined ? {} : { strayError }),
	});

	const isFromWorkers = (request: StationRequest): boolean => request.from.kind === "station" && request.from.stationId === deps.workers;
	const ofKind = (pending: readonly StationRequest[], kind: string) => pending.filter((request) => request.kind === kind);

	/** One loop pass: answer what waits, start what was asked for, put away what nobody holds, and draw. */
	const pass = (requestPass: Pass): Promise<PantryDraw> => exclusive(async () => {
		const strangers = requestPass.ctx.requests.filter((request) => !isFromWorkers(request));
		for (const request of strangers) await refuse(requestPass, request, "Only the Workers station asks Pantry for databases.");
		const pending = requestPass.ctx.requests.filter(isFromWorkers);
		let state = await deps.store.read();
		if (isFirstPass) {
			state = { ...state, instances: state.instances.map((instance) => (instance.state === "ready" ? { ...instance, state: "starting" } : instance)) };
			isFirstPass = false;
		}
		for (const request of ofKind(pending, PANTRY_RELEASE)) state = await serveRelease(requestPass, state, request, pending);
		for (const request of ofKind(pending, PANTRY_RENEW)) state = await serveRenew(requestPass, state, request);
		state = expired(state);
		const answered = new Set((await requestPass.tend.requests.list()).requests.filter((request) => request.outcome.state !== "pending").map((request) => request.id));
		for (const request of ofKind(pending, PANTRY_LEASE).filter((candidate) => !answered.has(candidate.id))) {
			/* One lease that cannot be served this pass costs only itself: the state so far is kept. */
			const before = state;
			state = await serveLease(requestPass, state, request).catch((error: unknown) => noted(before, `Could not serve ${request.id}: ${messageOf(error)}`));
		}
		state = await tidied(state);
		for (const instance of state.instances.filter((candidate) => candidate.state === "starting" && !jobs.has(candidate.id))) startJob(instance);
		await deps.store.write(state);
		await refuseUnread({ ...requestPass, ctx: { ...requestPass.ctx, requests: pending } }, [PANTRY_LEASE, PANTRY_RELEASE, PANTRY_RENEW], "Pantry");
		const held = new Set(state.instances.map((instance) => projectOf(instance.id)));
		const stillPending = (await requestPass.tend.requests.list()).requests.filter((request) => request.to === requestPass.ctx.id && request.outcome.state === "pending");
		try {
			return drawOf(state, stillPending, await deps.driver.strays(held), undefined);
		} catch (error) {
			return drawOf(state, stillPending, [], messageOf(error));
		}
	});

	return {
		pass,
		/** The person's press: let a lease go now. */
		release: (lease: string): Promise<{ released: string[] }> => exclusive(async () => {
			const state = await deps.store.read();
			if (!state.leases.some((held) => held.id === lease)) throw new Error(`No lease ${lease} stands.`);
			await deps.store.write(released(state, [lease], "the person released it"));
			return { released: [lease] };
		}),
		/** The person's press on a stray: stop its containers, keep its data. */
		stopStray: async (project: string): Promise<{ stopped: number }> => {
			const state = await deps.store.read();
			if (state.instances.some((instance) => projectOf(instance.id) === project)) throw new Error(`${project} is Pantry's own; release its leases instead.`);
			return { stopped: await deps.driver.stopProject(project) };
		},
		/** Every background start this activation began, settled — for tests. */
		settled: async (): Promise<void> => {
			await Promise.all([...jobs.values()]);
			await exclusive(async () => undefined);
		},
	};
};

export type Pantry = ReturnType<typeof createPantry>;
