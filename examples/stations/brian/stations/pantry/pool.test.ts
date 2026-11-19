
import { describe, expect, test } from "bun:test";

import { requestTestKit } from "tend/testing";
import { progressOf, REQUEST_PROGRESS_MAX_LENGTH, type Tend } from "tend";

import { leaseRequestId, leasedOf, type LeaseMode, type Need } from "./lib/pantry-protocol";
import type { DatabaseConnect } from "./lib/pantry-protocol";
import { ToldFailure, type Stray, type SupabaseDriver } from "./kinds/supabase";
import type { StorageCompanion, StorageDriver } from "./kinds/storage";
import { goldenKeyOf, shortKeyOf } from "./golden";
import { createPantry, DEFAULT_POOL_SETTINGS, EMPTY_POOL, KEPT_FROM_THE_START, type PoolSettings, type PoolState } from "./pool";
import { poolStateOf } from "./store";
import { subtitleOf } from "./view";
import { PassStopped } from "./lib/pass-step";

const MINUTE = 60_000;

const world = (settings: Partial<PoolSettings> = {}, strays: Stray[] = [], tend: { settles: boolean } = { settles: true }) => {
	let at = Date.parse("2026-10-01T10:00:00.000Z");
	const clock = () => at;
	const kit = requestTestKit({ stations: ["workers", "pantry", "backlog"], now: () => new Date(at).toISOString() });
	const calls: string[] = [];
	let failing: string | null = null;
	let stopFailure: string | null = null;
	let interruptAfterRemoval = false;
	let interrupting = false;
	const disk = new Map<string, number>();
	const goldenDisk = new Map<string, number>();
	const goldenCalls: string[] = [];
	let cli = "2.105.0";
	let goldenFailure: Error | null = null;
	let free = 100e9;
	let diskUnreadable: string | null = null;
	const volumes = new Map<string, number>();
	const volumesAt = new Map<string, number>();
	const MB = 1e6;
	let prepareFailure: string | null = null;
	const recordedAtPrepare: PoolState["instances"][] = [];
	const recordedAtGolden: PoolState["goldens"][] = [];
	let unlistable: string | null = null;
	let bound = new Set<number>();
	const goldenFailuresQueued: Error[] = [];
	const upFailuresQueued: string[] = [];
	let upHeld: Promise<void> | null = null;
	let writesStopped: unknown = null;
	const storageCalls: string[] = [];
	const activityOf = new Map<string, { transactions: number; connections: number }>();
	const storageRunning = new Set<string>();
	const storageUpFailuresQueued: string[] = [];
	const storage: StorageDriver = {
		up: async (project, workdir, companion, port) => {
			storageCalls.push(`up ${project} ${companion.compose} ${companion.service} ${port}->${companion.port} in ${workdir}`);
			const queued = storageUpFailuresQueued.shift();
			if (queued !== undefined) throw new Error(queued);
			storageRunning.add(project);
		},
		down: async (project) => {
			storageCalls.push(`down ${project}`);
			storageRunning.delete(project);
		},
		running: async () => new Set(storageRunning),
	};
	const driver: SupabaseDriver = {
		cliVersion: async () => cli,
		buildGolden: async (_workdir, project) => {
			goldenCalls.push(`build ${project}`);
			const queued = goldenFailuresQueued.shift();
			if (queued !== undefined) throw queued;
			if (goldenFailure !== null) throw goldenFailure;
			volumes.set(`supabase_db_${project}`, 105 * MB);
			free -= 105 * MB;
			return { image: "public.ecr.aws/supabase/postgres:17.6.1.132" };
		},
		cloneVolume: async (golden, project) => {
			calls.push(`clone ${project}`);
			volumes.set(`supabase_db_${project}`, volumes.get(`supabase_db_${golden.project}`) ?? 0);
			free -= volumes.get(`supabase_db_${golden.project}`) ?? 0;
			goldenCalls.push(`clone ${golden.project} ${golden.image} ${project}`);
		},
		bringUp: async (workdir, project, { needs }) => {
			calls.push(`up ${project}${needs === "full" ? "" : ` ${needs}`}`);
			if (upHeld !== null) await upHeld;
			const queued = upFailuresQueued.shift();
			if (queued !== undefined) throw new Error(queued);
			if (failing !== null) throw new Error(failing);
			const port = 55_021 + Number(project.replace(/\D/g, "")) * 100;
			const dbUrl = `postgresql://postgres:postgres@127.0.0.1:${port + 1}/postgres`;
			if (needs === "db") return { needs, dbUrl } satisfies DatabaseConnect;
			return { needs, apiUrl: `http://127.0.0.1:${port}`, dbUrl, anonKey: `anon-${project}`, serviceRoleKey: "service" } satisfies DatabaseConnect;
		},
		stop: async (workdir, project, { keepData }) => {
			(workdir.startsWith("/pantry/golden/") ? goldenCalls : calls).push(`stop ${workdir}${keepData ? "" : " --no-backup"}`);
			if (stopFailure !== null) throw new Error(stopFailure);
			if (!keepData) {
				free += volumes.get(`supabase_db_${project}`) ?? 0;
				volumes.delete(`supabase_db_${project}`);
			}
		},
		diskFree: async () => {
			if (diskUnreadable !== null) throw new Error(diskUnreadable);
			return free;
		},
		volumeBytes: async () => new Map(volumes),
		pantryVolumes: async () => [...volumes.keys()].map((name) => ({ name: name.replace("supabase_db_", ""), changedAt: volumesAt.get(name) ?? at })),
		takeDown: async (project) => {
			calls.push(`take down ${project}`);
			volumes.delete(`supabase_db_${project}`);
		},
		strays: async (held) => strays.filter((stray) => !held.has(stray.project)),
		stopProject: async (project) => { calls.push(`stop-project ${project}`); return 2; },
		boundPorts: async () => new Set(bound),
		activity: async (project) => {
			calls.push(`probe ${project}`);
			return activityOf.get(project) ?? { transactions: 0, connections: 0 };
		},
	};
	let state: PoolState = EMPTY_POOL;
	let minted = 0;
	let memoryFree = true;
	let memoryFor: "memory" | "cpu" | "an older tend" = "an older tend";
	const memoryLine: string[] = [];
	const memoryFailures = new Set<string>();
	const memoryAsks: { key: string; bytes: number }[] = [];
	const memorySettled: string[] = [];
	const devboxMemory = { totalBytes: 64e9, availableBytes: 19e9, floorBytes: 16e9, floor: "derived" as const, waiting: 0, reservedBytes: 0, cpuPressurePercent: null, cpuLimitPercent: 60 };
	const memory: Parameters<typeof createPantry>[0]["memory"] = {
		...(tend.settles ? { settle: async ({ key }: { key: string }) => { memorySettled.push(key); } } : {}),
		ask: async ({ key, bytes }) => {
			memoryAsks.push({ key, bytes });
			if (memoryFailures.delete(key)) throw new Error("The memory line is unreachable.");
			if (memoryFree) return { state: "admitted" };
			if (!memoryLine.includes(key)) memoryLine.push(key);
			const ahead = memoryLine.indexOf(key);
			const answer = memoryFor === "an older tend" ? { state: "waiting", ahead } : { state: "waiting", ahead, for: memoryFor };
			return answer as Awaited<ReturnType<Tend["memory"]["ask"]>>;
		},
		withdraw: async ({ key }) => { memoryLine.splice(0, memoryLine.length, ...memoryLine.filter((waiting) => waiting !== key)); },
		machines: async () => ({ hosts: [{ machine: "devbox", local: true, memory: devboxMemory }], unreachable: [] }),
	};
	const deps: Parameters<typeof createPantry>[0] = {
		store: {
			read: async () => structuredClone(state),
			write: async (next) => {
				if (writesStopped !== null) throw new PassStopped("writing the pool", writesStopped);
				if (interrupting) {
					interrupting = false;
					throw new Error("The daemon stopped.");
				}
				state = structuredClone(next);
			},
		},
		driver,
		storage,
		preflight: async (source) => (source.includes("duplicate") ? "supabase/migrations has more than one migration with version 1." : null),
		digest: async (source) => {
			if (source.includes("missing")) throw new Error(`There is no supabase/config.toml at ${source}.`);
			return `digest-of-${source.split("/").pop()}`;
		},
		prepare: async (_source, workdir, project, block) => {
			if (workdir.startsWith("/pantry/golden/")) {
				goldenCalls.push(`prepare ${project}`);
				recordedAtGolden.push(structuredClone(state.goldens));
				goldenDisk.set(workdir.replace("/pantry/golden/", ""), at);
				if (prepareFailure !== null) throw new Error(prepareFailure);
				return;
			}
			calls.push(`prepare ${project} block ${block}`);
			recordedAtPrepare.push(structuredClone(state.instances));
			disk.set(workdir.replace("/pantry/", ""), at);
			if (prepareFailure !== null) throw new Error(prepareFailure);
		},
		reblock: async (workdir, project, block) => {
			(workdir.startsWith("/pantry/golden/") ? goldenCalls : calls).push(`reblock ${project} block ${block}`);
		},
		removeWorkdir: async (workdir) => {
			if (workdir.startsWith("/pantry/golden/")) {
				goldenCalls.push(`rm ${workdir}`);
				goldenDisk.delete(workdir.replace("/pantry/golden/", ""));
				return;
			}
			calls.push(`rm ${workdir}`);
			disk.delete(workdir.replace("/pantry/", ""));
			interrupting = interruptAfterRemoval;
			interruptAfterRemoval = false;
		},
		workdirOf: (id) => `/pantry/${id}`,
		goldenWorkdirOf: (key) => `/pantry/golden/${key}`,
		foldersOnDisk: async () => {
			if (unlistable !== null) throw new Error(unlistable);
			return [...disk].map(([name, changedAt]) => ({ name, changedAt }));
		},
		goldenFoldersOnDisk: async () => [...goldenDisk].map(([name, changedAt]) => ({ name, changedAt })),
		workers: "workers",
		settings: { ...DEFAULT_POOL_SETTINGS, ...settings },
		newId: () => String(++minted),
		now: clock,
		memory,
	};
	const pantry = createPantry(deps);
	const workers = kit.handle("workers");
	const pass = async () => {
		const draw = await pantry.pass({ tend: { requests: kit.handle("pantry") }, ctx: { id: "pantry", ...kit.props("pantry"), signal: new AbortController().signal } });
		await pantry.settled();
		return draw;
	};
	const ask = (session: string, schema: string, mode: LeaseMode = "shared", needs: Need = "full", slot = "main", fresh = false, companion?: StorageCompanion) =>
		workers.open({ id: leaseRequestId(mode, session, slot), to: "pantry", kind: "lease", input: { kind: "supabase", source: `/clones/${session}/${schema}`, mode, needs, slot, fresh, holder: { station: "workers", sessionId: session, name: `${session} name` }, ...(companion === undefined ? {} : { storage: companion }) } });
	const configure = async (refusal?: string) => {
		for (const request of kit.props("workers").requests.filter((candidate) => candidate.kind === "configure")) {
			await workers.settle(refusal === undefined ? { id: request.id, result: { file: ".env", keys: ["SUPABASE_DB_URL"] } } : { id: request.id, refusal });
		}
	};
	const outcomeOf = (session: string, mode: LeaseMode = "shared", slot = "main") => kit.props("workers").asked.find((request) => request.id === leaseRequestId(mode, session, slot))?.outcome;
	const granted = async (session: string, mode: LeaseMode = "shared") => {
		await pass();
		await pass();
		await pass();
		await configure();
		await pass();
		return outcomeOf(session, mode);
	};
	const release = (holder: string) => workers.open({ id: `release-${holder}-${at}`, to: "pantry", kind: "release", input: { holder } });
	let renews = 0;
	const renew = (holders: string[], paused: string[] = [], names?: Record<string, string>, pausedSince?: Record<string, string>) => workers.open({ id: `renew-${++renews}`, to: "pantry", kind: "renew", input: { holders, paused, ...(names === undefined ? {} : { names }), ...(pausedSince === undefined ? {} : { pausedSince }) } });
	const renewIdle = (holders: string[], idle: string[]) => workers.open({ id: `renew-${++renews}`, to: "pantry", kind: "renew", input: { holders, paused: [], idle } });
	const useDatabase = (project: string) => {
		const standing = activityOf.get(project) ?? { transactions: 0, connections: 0 };
		activityOf.set(project, { ...standing, transactions: standing.transactions + 3 });
	};
	const connectTo = (project: string, connections: number) => {
		activityOf.set(project, { ...(activityOf.get(project) ?? { transactions: 0, connections: 0 }), connections });
	};
	const reload = () => {
		const fresh = createPantry({ ...deps, newId: () => String(++minted) });
		return { pass: async () => { const draw = await fresh.pass({ tend: { requests: kit.handle("pantry") }, ctx: { id: "pantry", ...kit.props("pantry"), signal: new AbortController().signal } }); await fresh.settled(); return draw; } };
	};
	const explain = (session: string, mode: LeaseMode = "shared") =>
		pantry.explain({ tend: { requests: kit.handle("pantry") }, ctx: { id: "pantry", ...kit.props("pantry") } }, leaseRequestId(mode, session));
	const schemas = (...names: string[]) => {
		const stamp = new Date(at).toISOString();
		const ready = names.map((name) => {
			const key = goldenKeyOf(`digest-of-${name}`, cli);
			goldenDisk.set(shortKeyOf(key), at);
			volumes.set(`supabase_db_pantry-g-${shortKeyOf(key)}`, 105 * MB);
			return { key, digest: `digest-of-${name}`, cli, workdir: `/pantry/golden/${shortKeyOf(key)}`, createdAt: stamp, lastUsedAt: stamp, state: "ready" as const, image: "public.ecr.aws/supabase/postgres:17.6.1.132", builtAt: stamp };
		});
		state = { ...state, goldens: [...state.goldens, ...ready] };
	};
	const memoryRuns = (free: boolean, waitsFor: "memory" | "cpu" | "an older tend" = "an older tend") => { memoryFree = free; memoryFor = waitsFor; if (free) memoryLine.length = 0; };
	return { kit, calls, storageCalls, schemas, volumes, freeDisk: (bytes: number) => { free = bytes; }, diskFree: () => free, unreadableDisk: (message: string | null) => { diskUnreadable = message; }, goldenCalls, recordedAtGolden, goldenDisk, upgradeCli: (version: string) => { cli = version; }, failGolden: (error: Error | null) => { goldenFailure = error; }, memoryAsks, memorySettled, pass, ask, configure, outcomeOf, granted, release, renew, renewIdle, useDatabase, connectTo, pantry, reload, explain, memoryRuns, memoryLine, state: () => state, later: (ms: number) => { at += ms; }, fail: (message: string | null) => { failing = message; }, failStop: (message: string | null) => { stopFailure = message; }, interruptAfterRemoval: () => { interruptAfterRemoval = true; }, leaveFolders: (ids: string[], changedAt = at) => { for (const id of ids) disk.set(id, changedAt); }, leaveVolumes: (projects: string[], changedAt = at) => { for (const project of projects) { volumes.set(`supabase_db_${project}`, 1e8); volumesAt.set(`supabase_db_${project}`, changedAt); } }, failPrepare: (message: string | null) => { prepareFailure = message; }, recordedAtPrepare, seed: (next: PoolState) => { state = structuredClone(next); }, failMemoryOnce: (key: string) => { memoryFailures.add(key); }, failListing: (message: string | null) => { unlistable = message; }, bindPorts: (ports: number[]) => { bound = new Set(ports); }, failGoldenOnce: (...errors: Error[]) => { goldenFailuresQueued.push(...errors); }, failUpOnce: (...messages: string[]) => { upFailuresQueued.push(...messages); }, failStorageUpOnce: (...messages: string[]) => { storageUpFailuresQueued.push(...messages); }, leaveStorage: (...projects: string[]) => { for (const project of projects) storageRunning.add(project); }, holdUp: () => { const held = Promise.withResolvers<void>(); upHeld = held.promise; return () => { upHeld = null; held.resolve(); }; }, stopWrites: (reason: unknown) => { writesStopped = reason; } };
};

test("a database start still running when the pass is stopped ends quietly: its refused final write is no unhandled rejection", async () => {
	const w = world();
	w.schemas("schema-1");
	await w.ask("a", "schema-1");
	const release = w.holdUp();
	const passOnly = () => w.pantry.pass({ tend: { requests: w.kit.handle("pantry") }, ctx: { id: "pantry", ...w.kit.props("pantry"), signal: new AbortController().signal } });
	for (let pass = 0; pass < 4 && !w.calls.some((call) => call.startsWith("up ")); pass += 1) await passOnly();
	expect(w.calls.some((call) => call.startsWith("up "))).toBe(true);
	w.stopWrites(new DOMException("The operation was aborted.", "AbortError"));
	release();
	await w.pantry.settled();
	for (let turn = 0; turn < 5; turn += 1) await Bun.sleep(0);
});

describe("a holder's named leases", () => {
	const isolatedOf = async (w: ReturnType<typeof world>, slot: string, fresh = false) => {
		await w.ask("a", "schema-1", "isolated", "db", slot, fresh);
		await w.pass();
		await w.pass();
		await w.configure();
		await w.pass();
		return w.outcomeOf("a", "isolated", slot);
	};

	test("a named lease settles with configured: null and asks Workers to configure nothing", async () => {
		const w = world();
		w.schemas("schema-1");
		expect(await isolatedOf(w, "x")).toMatchObject({ state: "settled", result: { mode: "isolated", configured: null } });
		expect(w.kit.props("workers").requests.filter((request) => request.kind === "configure")).toEqual([]);
		expect(w.state().leases).toMatchObject([{ slot: "x" }]);
	});

	test("a holder answered on two leases keeps both", async () => {
		const w = world();
		w.schemas("schema-1");
		const main = await isolatedOf(w, "main");
		const named = await isolatedOf(w, "x");
		expect(main).toMatchObject({ state: "settled", result: { configured: { file: ".env" } } });
		expect(named).toMatchObject({ state: "settled" });
		expect(w.state().leases.map((lease) => lease.slot).sort()).toEqual(["main", "x"]);
		expect(new Set(w.state().leases.map((lease) => lease.instance)).size).toBe(2);
	});

	test("a fourth lease is refused, naming the three the holder keeps", async () => {
		const w = world();
		w.schemas("schema-1");
		for (const slot of ["main", "a", "b"]) await isolatedOf(w, slot);
		expect(await isolatedOf(w, "c")).toMatchObject({ state: "refused", refusal: "You hold 3 databases (main, a, b); release one with releaseDatabase { lease }." });
		expect(w.state().leases.map((lease) => lease.slot)).toEqual(["main", "a", "b"]);
	});

	test("a fresh ask while holding a ready isolated lease places a new instance from the golden and lets the old one go", async () => {
		const w = world();
		w.schemas("schema-1");
		const first = (await isolatedOf(w, "main")) as { result: { instance: string } };
		await w.kit.handle("workers").forget({ id: leaseRequestId("isolated", "a") });
		const fresh = (await isolatedOf(w, "main", true)) as { result: { instance: string } };
		expect(fresh.result.instance).not.toBe(first.result.instance);
		expect(new Set(w.calls.filter((call) => call.startsWith("clone "))).size).toBe(2);
		expect(w.state().leases.map((lease) => lease.instance)).toEqual([fresh.result.instance]);
	});

	test("releasing one lease by holder and slot leaves the others", async () => {
		const w = world();
		w.schemas("schema-1");
		await isolatedOf(w, "main");
		await isolatedOf(w, "x");
		await w.kit.handle("workers").open({ id: "release-a-x", to: "pantry", kind: "release", input: { holder: "a", slot: "x" } });
		await w.pass();
		expect(w.state().leases.map((lease) => lease.slot)).toEqual(["main"]);
	});
});

describe("explaining a lease", () => {
	test("explaining reads the decision and changes neither the pool nor the waiting request", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1");
		const before = structuredClone(w.state());
		expect(await w.explain("a")).toMatchObject({ phase: "placement", evaluation: { matched: "prepare", passedOver: [{ row: "reuse", failed: { reason: "No shared database has this schema and what it needs." } }] } });
		expect(w.state()).toEqual(before);
		expect(w.outcomeOf("a")).toEqual({ state: "pending" });
	});

	test("a matching shared database is reused, and explaining that reveals no connection", async () => {
		const w = world();
		await w.ask("a", "schema-1");
		const first = await w.granted("a");
		if (first === undefined || first.state !== "settled") throw new Error("The first lease was not granted.");
		const granted = leasedOf(first.result);
		const { connect } = granted;
		if (connect.needs === "db") throw new Error("The first lease asked full.");
		await w.ask("b", "schema-1");
		const reuse = JSON.stringify(await w.explain("b"));
		expect(reuse).toContain('"matched":"reuse"');
		for (const secret of [connect.dbUrl, connect.anonKey, connect.serviceRoleKey]) expect(reuse).not.toContain(secret);
		expect(await w.granted("b")).toMatchObject({ state: "settled", result: { instance: granted.instance } });
	});
});

describe("a lease", () => {
	test("Pantry starts an instance from its own workdir and a copy of its schema's golden volume, asks Workers to configure the clone, and answers with the database", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("worker-a", "schema-1");
		const queued = await w.pass();
		expect(w.calls).toEqual(["prepare pantry-1 block 0", "clone pantry-1", "up pantry-1"]);
		expect(w.goldenCalls).toEqual([`clone pantry-g-${shortKeyOf(goldenKeyOf("digest-of-schema-1", "2.105.0"))} public.ecr.aws/supabase/postgres:17.6.1.132 pantry-1`]);
		expect(queued.instances).toMatchObject([{ id: "1", mode: "shared", state: "starting" }]);
		await w.pass();
		expect(w.kit.props("workers").requests.filter((request) => request.kind === "configure")).toMatchObject([{ kind: "configure", from: { kind: "station", stationId: "pantry" }, input: { mode: "shared", holder: { sessionId: "worker-a" }, connect: { apiUrl: "http://127.0.0.1:55121" } } }]);
		expect(w.outcomeOf("worker-a")).toEqual({ state: "pending" });
		await w.configure();
		await w.pass();
		expect(w.outcomeOf("worker-a")).toMatchObject({ state: "settled", result: { instance: "1", mode: "shared", connect: { dbUrl: "postgresql://postgres:postgres@127.0.0.1:55122/postgres" }, configured: { file: ".env" } } });
		expect(w.kit.props("pantry").asked.filter((request) => request.kind === "configure")).toEqual([]);
	});

	test("two Workers on the same schema share one instance; another schema, or isolated, gets its own", async () => {
		const w = world();
		await w.ask("a", "schema-1");
		await w.ask("b", "schema-1");
		await w.ask("c", "schema-2");
		await w.ask("d", "schema-1", "isolated");
		const instanceOf = (session: string, mode: LeaseMode = "shared") => (w.outcomeOf(session, mode) as { result: { instance: string } }).result.instance;
		expect(await w.granted("a")).toMatchObject({ state: "settled" });
		expect(instanceOf("b")).toBe(instanceOf("a"));
		expect(new Set([instanceOf("a"), instanceOf("c"), instanceOf("d", "isolated")]).size).toBe(3);
		expect(w.outcomeOf("d", "isolated")).toMatchObject({ result: { mode: "isolated" } });
		expect(w.calls.filter((call) => call.startsWith("prepare")).map((call) => call.split(" block ")[1])).toEqual(["0", "1", "2"]);
	});

	test("asking again on the same schema answers the lease that stands and configures the clone again", async () => {
		const w = world();
		await w.ask("a", "schema-1");
		const first = await w.granted("a");
		await w.kit.handle("workers").forget({ id: leaseRequestId("shared", "a") });
		await w.ask("a", "schema-1");
		expect(await w.granted("a")).toMatchObject({ result: { lease: (first as { result: { lease: string } }).result.lease } });
	});

	test("asking on another schema keeps the database the holder works on until the new one is up, then lets the old one go", async () => {
		const w = world();
		w.schemas("schema-1", "schema-2");
		await w.ask("a", "schema-1");
		const first = (await w.granted("a")) as { result: { instance: string } };
		await w.kit.handle("workers").forget({ id: leaseRequestId("shared", "a") });
		await w.ask("a", "schema-2");
		await w.pass();
		await w.pass();
		const [kept, coming] = w.state().leases.map((lease) => lease.instance);
		expect(kept).toBe(first.result.instance);
		expect(coming).not.toBe(first.result.instance);
		await w.configure();
		const draw = await w.pass();
		expect(w.outcomeOf("a")).toMatchObject({ state: "settled", result: { instance: coming } });
		expect(w.state().leases.map((lease) => lease.instance)).toEqual([coming]);
		expect(draw.events[0]!.text).toBe("Released the database a name held: its holder moved to its new database.");
	});

	test("a new schema that fails to start leaves the holder its database, and the refusal says so", async () => {
		const w = world();
		w.schemas("schema-1", "schema-2");
		await w.ask("a", "schema-1");
		await w.granted("a");
		await w.kit.handle("workers").forget({ id: leaseRequestId("shared", "a") });
		w.fail("ERROR: the migration broke");
		await w.ask("a", "schema-2");
		await w.pass();
		await w.pass();
		expect(w.outcomeOf("a")).toMatchObject({ state: "refused", refusal: "The database failed to start (ERROR: the migration broke). Pantry runs 1 database, leased to a name; 99.8 GB disk, 19.0 GB memory free. You keep the database you hold." });
		expect(w.state().leases.map((lease) => lease.instance)).toEqual(["1"]);
	});

	test("a clone Workers cannot configure, a schema that is missing, or a start that fails answers with the reason", async () => {
		const w = world();
		w.schemas("schema-1", "schema-9");
		await w.ask("a", "schema-1");
		await w.pass();
		await w.pass();
		await w.configure("No database adapter for repository tend.");
		await w.pass();
		expect(w.outcomeOf("a")).toMatchObject({ state: "refused", refusal: "Workers could not point the clone at its database: No database adapter for repository tend." });
		expect(w.state().leases).toEqual([]);

		await w.ask("b", "missing");
		await w.pass();
		expect(w.outcomeOf("b")).toMatchObject({ state: "refused", refusal: expect.stringContaining("no supabase/config.toml") });

		w.fail("docker: Cannot connect to the Docker daemon");
		await w.ask("c", "schema-9");
		await w.pass();
		await w.pass();
		expect(w.outcomeOf("c")).toMatchObject({ state: "refused", refusal: "The database failed to start (docker: Cannot connect to the Docker daemon). Pantry runs 1 database, none leased; 99.8 GB disk, 19.0 GB memory free." });
	});

	test("a source that cannot come up is refused at once as the source's to fix, and no database is started for it", async () => {
		const w = world();
		await w.ask("a", "schema-duplicate");
		await w.pass();
		expect(w.outcomeOf("a")).toMatchObject({ state: "refused", refusal: "supabase/migrations has more than one migration with version 1. Your source is broken: fix it, then ask again; asking again without a fix fails the same way." });
		expect(w.calls).toEqual([]);
		expect(w.state().instances).toEqual([]);
	});

	test("only Workers asks Pantry for databases, and Pantry reads no other kind", async () => {
		const w = world();
		await w.kit.handle("backlog").open({ id: "x", to: "pantry", kind: "lease", input: {} });
		await w.kit.handle("workers").open({ id: "y", to: "pantry", kind: "vacuum", input: {} });
		await w.pass();
		expect(w.kit.props("backlog").asked[0]!.outcome).toMatchObject({ refusal: "Only the Workers station asks Pantry for databases." });
		expect(w.kit.props("workers").asked[0]!.outcome).toMatchObject({ refusal: "Pantry reads no vacuum requests." });
	});
});

describe("what a database needs", () => {
	test("a shared ask reuses a database whose need covers it, never a weaker one", async () => {
		const w = world();
		await w.ask("a", "schema-1", "shared", "auth");
		const auth = await w.granted("a");
		await w.ask("b", "schema-1", "shared", "db");
		const db = await w.granted("b");
		await w.ask("c", "schema-1", "shared", "full");
		const full = await w.granted("c");
		const instanceOf = (outcome: typeof auth) => (outcome as { result: { instance: string } }).result.instance;
		expect(instanceOf(db)).toBe(instanceOf(auth));
		expect(instanceOf(full)).not.toBe(instanceOf(auth));
		expect(w.outcomeOf("b")).toMatchObject({ result: { needs: "db", connect: { needs: "auth" } } });
		expect(w.state().instances.map((instance) => instance.needs)).toEqual(["auth", "full"]);
	});

	test("each start asks its machine for the memory its need takes", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated", "db");
		await w.ask("b", "schema-1", "isolated", "auth");
		await w.ask("c", "schema-1", "isolated", "full");
		await w.pass();
		expect(w.memoryAsks.map((asked) => asked.bytes / 1024 ** 2)).toEqual([512, 768, 1280]);
		expect(w.calls.filter((call) => call.startsWith("up"))).toEqual(["up pantry-1 db", "up pantry-3 auth", "up pantry-5"]);
	});

	test("a database start stops holding memory in the line once its job reports it started", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated", "db");
		await w.pass();
		expect(w.calls.filter((call) => call.startsWith("up"))).toEqual(["up pantry-1 db"]);
		expect(w.memorySettled).toEqual(["database 1"]);
	});

	test("on a tend whose memory line cannot settle, a database still starts", async () => {
		const w = world({}, [], { settles: false });
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated", "db");
		await w.pass();
		expect(w.calls.filter((call) => call.startsWith("up"))).toEqual(["up pantry-1 db"]);
		expect(w.memorySettled).toEqual([]);
	});

	test("asking with another need keeps the database the holder works on until the new one is up, then lets the old one go", async () => {
		const w = world();
		await w.ask("a", "schema-1", "isolated", "full");
		const first = (await w.granted("a", "isolated")) as { result: { instance: string } };
		await w.kit.handle("workers").forget({ id: leaseRequestId("isolated", "a") });
		await w.ask("a", "schema-1", "isolated", "db");
		await w.pass();
		await w.pass();
		const [kept, coming] = w.state().leases;
		expect([kept!.instance, kept!.needs, coming!.needs]).toEqual([first.result.instance, "full", "db"]);
		await w.configure();
		await w.pass();
		expect(w.outcomeOf("a", "isolated")).toMatchObject({ state: "settled", result: { instance: coming!.instance, needs: "db", connect: { needs: "db" } } });
		expect(w.state().leases.map((lease) => lease.instance)).toEqual([coming!.instance]);
	});
});

describe("the golden volume", () => {
	const KEY = shortKeyOf(goldenKeyOf("digest-of-schema-1", "2.105.0"));
	const SOURCE_BROKEN = "Your source is broken: fix it, then ask again; asking again without a fix fails the same way.";

	test("two asks on a schema Pantry has not prepared wait on one build, recorded before its folder, then share one database", async () => {
		const w = world();
		await w.ask("a", "schema-1");
		await w.ask("b", "schema-1");
		const waiting = await w.pantry.pass({ tend: { requests: w.kit.handle("pantry") }, ctx: { id: "pantry", ...w.kit.props("pantry"), signal: new AbortController().signal } });
		expect(waiting.queue.map((asked) => [asked.holder, asked.waitingFor])).toEqual([["a", "schema"], ["b", "schema"]]);
		expect(waiting.schemas).toMatchObject([{ key: KEY, state: "building" }]);
		expect(w.recordedAtGolden).toEqual([[expect.objectContaining({ key: goldenKeyOf("digest-of-schema-1", "2.105.0"), state: "building" })]]);
		await w.pantry.settled();
		expect(w.goldenCalls).toEqual([`prepare pantry-g-${KEY}`, `build pantry-g-${KEY}`]);
		expect(await w.granted("a")).toMatchObject({ state: "settled" });
		expect(await w.granted("b")).toMatchObject({ state: "settled" });
		expect(w.state().instances).toHaveLength(1);
		expect(w.state().goldens).toMatchObject([{ state: "ready", image: "public.ecr.aws/supabase/postgres:17.6.1.132" }]);
	});

	test("Workers reads what an ask waits on — its schema, memory, its start — on the ask itself, each time that changes", async () => {
		const w = world();
		const notes: (string | null)[] = [];
		const passNoting = async () => {
			await w.pass();
			const outcome = w.outcomeOf("a");
			const note = outcome === undefined ? null : progressOf(outcome);
			if (notes.at(-1) !== note) notes.push(note);
		};
		w.memoryRuns(false);
		await w.ask("a", "schema-1");
		await passNoting();
		await passNoting();
		expect(notes).toEqual(["preparing its schema"]);
		w.memoryRuns(true);
		await passNoting();
		w.memoryRuns(false);
		await passNoting();
		await passNoting();
		w.memoryRuns(true);
		await passNoting();
		expect(notes).toEqual(["preparing its schema", "waiting for memory", "starting its database"]);
		expect(w.kit.props("workers").requests).toEqual([]);
	});

	test("an answer to a lease-waiting request an older Pantry opened is let go", async () => {
		const w = world();
		await w.kit.handle("pantry").open({ id: "stray-1", to: "workers", kind: "lease-waiting", input: {} });
		await w.kit.handle("workers").settle({ id: "stray-1", refusal: "Workers does not read lease-waiting." });
		await w.pass();
		expect(w.kit.props("pantry").asked).toEqual([]);
	});

	test("a build the source breaks refuses every ask waiting on it with the source's sentence, and an unchanged re-ask is refused again without building", async () => {
		const w = world();
		w.failGolden(new ToldFailure("source", "Applying migration 20261014030926_a.sql... ERROR: column \"x\" does not exist (SQLSTATE 42703)"));
		await w.ask("a", "schema-1");
		await w.ask("b", "schema-1");
		await w.pass();
		await w.pass();
		for (const session of ["a", "b"]) expect(w.outcomeOf(session)).toMatchObject({ state: "refused", refusal: expect.stringContaining(SOURCE_BROKEN) });
		expect(w.outcomeOf("a")).toMatchObject({ refusal: expect.stringMatching(/^The schema failed to prepare: Applying migration 20261014030926_a.sql/) });
		await w.kit.handle("workers").forget({ id: leaseRequestId("shared", "a") });
		await w.ask("a", "schema-1");
		await w.pass();
		expect(w.outcomeOf("a")).toMatchObject({ state: "refused", refusal: expect.stringContaining(SOURCE_BROKEN) });
		expect(w.goldenCalls.filter((call) => call.startsWith("build"))).toHaveLength(1);
		expect(w.calls).toEqual([]);
	});

	test("a build that is Pantry's trouble is refused once, put away, and built again on the next ask", async () => {
		const w = world();
		w.failGolden(new ToldFailure("pantry", "The database said: FATAL: could not map anonymous shared memory"));
		await w.ask("a", "schema-1");
		await w.pass();
		await w.pass();
		expect(w.outcomeOf("a")).toMatchObject({ state: "refused", refusal: expect.stringContaining("This is Pantry's trouble") });
		expect(w.state().goldens).toEqual([]);
		expect(w.goldenCalls).toContain(`stop /pantry/golden/${KEY} --no-backup`);
		w.failGolden(null);
		await w.kit.handle("workers").forget({ id: leaseRequestId("shared", "a") });
		await w.ask("a", "schema-1");
		expect(await w.granted("a")).toMatchObject({ state: "settled" });
		expect(w.goldenCalls.filter((call) => call.startsWith("build"))).toHaveLength(2);
	});

	test("a golden left building when Pantry stopped is put away through its record, and the next ask builds it again", async () => {
		const w = world();
		await w.ask("a", "schema-1");
		await w.pantry.pass({ tend: { requests: w.kit.handle("pantry") }, ctx: { id: "pantry", ...w.kit.props("pantry"), signal: new AbortController().signal } });
		const left = structuredClone(w.state());
		await w.pantry.settled();
		w.seed(left);
		const reloaded = w.reload();
		await reloaded.pass();
		expect(w.goldenCalls).toContain(`stop /pantry/golden/${KEY} --no-backup`);
		expect(w.goldenCalls).toContain(`rm /pantry/golden/${KEY}`);
		await reloaded.pass();
		await reloaded.pass();
		expect(w.state().goldens).toMatchObject([{ state: "ready" }]);
		expect(w.goldenCalls.filter((call) => call.startsWith("build"))).toHaveLength(2);
	});

	test("a schema no database names goes after a day unused; one a database names stays", async () => {
		const w = world();
		w.schemas("schema-1", "schema-2");
		await w.ask("a", "schema-1");
		await w.granted("a");
		w.later(25 * 60 * MINUTE);
		await w.kit.handle("workers").open({ id: "renew-1", to: "pantry", kind: "renew", input: { holders: ["a"] } });
		const draw = await w.pass();
		expect(w.state().goldens.map((golden) => golden.digest)).toEqual(["digest-of-schema-1"]);
		expect(draw.events.map((event) => event.text)).toContain(`Removed the schema ${shortKeyOf(goldenKeyOf("digest-of-schema-2", "2.105.0"))} and its golden volume.`);
	});

	test("a new Supabase CLI prepares the schema again, and the old golden's databases are not reused", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1");
		await w.granted("a");
		w.upgradeCli("2.110.0");
		await w.ask("b", "schema-1");
		await w.pass();
		expect(w.goldenCalls).toContain(`build pantry-g-${shortKeyOf(goldenKeyOf("digest-of-schema-1", "2.110.0"))}`);
		expect(await w.granted("b")).toMatchObject({ state: "settled" });
		expect(w.state().instances).toHaveLength(2);
	});

	test("schema folders no record names are swept like database folders, and Pantry's own schemas are never strays", async () => {
		const w = world({}, [{ project: `pantry-g-${KEY}`, containers: 1, running: 1 }]);
		w.schemas("schema-1");
		w.goldenDisk.set("left-behind", Date.parse("2026-10-01T10:00:00.000Z"));
		const draw = await w.pass();
		expect(w.goldenCalls).toEqual(["stop /pantry/golden/left-behind --no-backup", "rm /pantry/golden/left-behind"]);
		expect(draw.strays).toEqual([]);
		await expect(w.pantry.stopStray(`pantry-g-${KEY}`)).rejects.toThrow("is Pantry's own");
	});
});

describe("the disk floor", () => {
	const GB = 1e9;

	test("a database that would leave less than the floor first removes stopped shared data, oldest first, and only as much as it needs", async () => {
		const w = world();
		w.schemas("schema-1", "schema-2", "schema-3");
		for (const [session, schema] of [["a", "schema-1"], ["b", "schema-2"]] as const) {
			await w.ask(session, schema);
			await w.granted(session);
			await w.release(session);
			await w.pass();
			w.later(MINUTE);
		}
		w.later(31 * MINUTE);
		await w.pass();
		expect(w.state().instances.map((instance) => [instance.id, instance.state])).toEqual([["1", "stopped"], ["3", "stopped"]]);
		w.volumes.set("supabase_db_pantry-1", 2 * GB);
		w.volumes.set("supabase_db_pantry-3", 2 * GB);
		w.freeDisk(15 * GB + 50e6);
		await w.ask("c", "schema-3", "isolated");
		const draw = await w.pass();
		expect(draw.events.map((event) => event.text).filter((text) => text.includes("to keep disk free"))).toEqual(["Removed the shared database on :55121 and its data to keep disk free."]);
		expect(w.state().instances.map((instance) => [instance.id, instance.state])).toEqual([["3", "stopped"], ["5", "ready"]]);
	});

	test("with no stopped data left, it removes the schema nothing uses that was used longest ago, never the one it clones nor one a database names", async () => {
		const w = world();
		w.schemas("schema-4");
		w.later(MINUTE);
		w.schemas("schema-1", "schema-2", "schema-3");
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		w.freeDisk(15 * GB + 50e6);
		await w.ask("b", "schema-3", "isolated");
		const draw = await w.pass();
		expect(draw.events.map((event) => event.text).filter((text) => text.includes("to keep disk free"))).toEqual([`Removed the schema ${shortKeyOf(goldenKeyOf("digest-of-schema-4", "2.105.0"))} and its golden volume to keep disk free.`]);
		expect(w.state().goldens.map((golden) => golden.digest)).toEqual(["digest-of-schema-1", "digest-of-schema-2", "digest-of-schema-3"]);
		expect(w.calls.filter((call) => call.startsWith("up"))).toEqual(["up pantry-1", "up pantry-3"]);
	});

	test("when nothing of Pantry's can go, the ask waits for disk, drawn so, and is refused after ten minutes as Pantry's trouble", async () => {
		const w = world();
		w.schemas("schema-1");
		w.freeDisk(14 * GB);
		await w.ask("a", "schema-1", "isolated", "db");
		const waiting = await w.pass();
		expect(waiting.queue).toMatchObject([{ holder: "a", waitingFor: "disk" }]);
		expect(w.calls).toEqual([]);
		w.later(10 * MINUTE);
		await w.pass();
		expect(w.outcomeOf("a", "isolated")).toEqual({ state: "pending", progress: "waiting for disk: 14.0 GB free, Pantry keeps 15.0 GB free; it gives up after 10 minutes" });
		w.later(1);
		await w.pass();
		expect(w.outcomeOf("a", "isolated")).toMatchObject({ state: "refused", refusal: "Pantry's machine is low on disk: 14.0 GB free, under the 15.0 GB Pantry keeps free. This is Pantry's trouble, not your source's: ask again, and report it if it repeats." });
	});

	test("a new schema is not built below the floor either, and the ask goes on once disk frees", async () => {
		const w = world();
		w.freeDisk(10 * GB);
		await w.ask("a", "schema-1");
		await w.pass();
		expect(w.goldenCalls).toEqual([]);
		w.freeDisk(40 * GB);
		expect(await w.granted("a")).toMatchObject({ state: "settled" });
	});

	test("the page counts memory asked, databases and schemas with their disk, and the free disk", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "shared", "auth");
		await w.granted("a");
		const draw = await w.pass();
		expect(draw.figures).toEqual({ memoryAsked: 768 * 1024 ** 2, databases: { count: 1, bytes: 105e6 }, schemas: { count: 1, bytes: 105e6 }, diskFree: 100e9 - 105e6 });
		w.unreadableDisk("Cannot connect to the Docker daemon");
		expect(await w.pass()).toMatchObject({ figures: { diskFree: null }, diskError: "Cannot connect to the Docker daemon" });
	});
});

describe("moving the old pool over", () => {
	test("dev-brian's pool as the old build left it — 3 running, 9 stopped, 6 failed with no folder — keeps the 3 and their leases, and takes down the rest with their data", async () => {
		const w = world();
		const connect = (block: number) => ({ apiUrl: `http://127.0.0.1:${55021 + 100 * block}`, dbUrl: `postgresql://postgres:postgres@127.0.0.1:${55022 + 100 * block}/postgres`, anonKey: "anon", serviceRoleKey: "service" });
		const old = (id: string, mode: string, state: string, block: number) => ({
			id, digest: "d".repeat(64), mode, block, workdir: `/home/brian/.local/state/tend/pantry/instances/${id}`, state, dirty: state !== "ready", createdAt: "2026-10-15T18:00:00.000Z", connect: connect(block),
			...(state === "ready" ? {} : { idleSince: "2026-10-15T19:00:00.000Z" }),
			...(state === "stopped" ? { stoppedAt: "2026-10-15T19:30:00.000Z" } : {}),
			...(state === "failed" ? { error: "failed to change workdir" } : {}),
		});
		const running = ["r1", "r2", "r3"].map((id, index) => old(id, "isolated", "ready", 12 + index));
		const stopped = Array.from({ length: 9 }, (_, index) => old(`s${index}`, "shared", "stopped", 2 + index));
		const failed = Array.from({ length: 6 }, (_, index) => ({ ...old(`f${index}`, index % 2 === 0 ? "isolated" : "shared", "failed", 20 + index), createdAt: "2026-10-01T09:00:00.000Z" }));
		const leases = running.map((instance, index) => ({ id: `l-${instance.id}`, instance: instance.id, mode: "isolated", slot: "main", holder: { station: "workers", sessionId: `held-${index}`, name: `Worker ${index}` }, grantedAt: "2026-10-16T09:00:00.000Z", renewedAt: "2026-10-01T09:59:00.000Z", configured: { file: ".env", keys: ["SUPABASE_DB_URL"] } }));
		w.seed(poolStateOf({ instances: [...failed, ...stopped, ...running], leases, events: [] }));
		w.leaveFolders([...stopped, ...running].map((instance) => instance.id), Date.parse("2026-10-15T18:00:00.000Z"));
		await w.reload().pass();
		expect(w.state().instances.map((instance) => [instance.id, instance.state, instance.needs])).toEqual(running.map((instance) => [instance.id, "ready", "full"]));
		expect(w.state().leases.map((lease) => [lease.id, lease.needs])).toEqual(leases.map((lease) => [lease.id, "full"]));
		expect(w.state().goldens).toEqual([]);
		expect(w.calls.filter((call) => call.startsWith("stop ")).sort()).toEqual(stopped.map((instance) => `stop /pantry/${instance.id} --no-backup`).sort());
		expect(w.calls.filter((call) => call.startsWith("take down ")).sort()).toEqual(failed.map((instance) => `take down pantry-${instance.id}`).sort());
		expect(w.calls.filter((call) => call.startsWith("up "))).toEqual(running.map((instance) => `up pantry-${instance.id}`));
		const again = await w.reload().pass();
		expect(again.instances.map((instance) => instance.id)).toEqual(running.map((instance) => instance.id));
	});

	test("a database from before goldens finishes its lease, is never handed to a new ask, and its holder's next ask lands on a golden", async () => {
		const w = world();
		w.seed({
			...EMPTY_POOL,
			since: "2026-10-01T09:00:00.000Z",
			instances: [{ id: "old", digest: "digest-of-schema-1", golden: null, mode: "isolated", needs: "full", block: 0, workdir: "/pantry/old", storage: null, state: "ready", dirty: false, createdAt: "2026-10-01T09:00:00.000Z", connect: { needs: "full", apiUrl: "http://127.0.0.1:55021", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55022/postgres", anonKey: "a", serviceRoleKey: "s" } }],
			leases: [{ id: "l-old", instance: "old", mode: "isolated", needs: "full", slot: "main", holder: { station: "workers", sessionId: "a", name: "a name" }, grantedAt: "2026-10-01T09:00:00.000Z", renewedAt: "2026-10-01T10:00:00.000Z", pausedAt: null, missingSince: null, kept: false, idleSince: null, lastUsedAt: "2026-10-01T10:00:00.000Z" }],
		});
		w.schemas("schema-1");
		await w.reload().pass();
		expect(w.state().instances).toMatchObject([{ id: "old", state: "ready" }]);
		await w.ask("a", "schema-1", "isolated");
		expect(await w.granted("a", "isolated")).toMatchObject({ state: "settled", result: { instance: "1" } });
		expect(w.state().instances.map((instance) => instance.id)).toEqual(["1"]);
		expect(w.calls).toContain("stop /pantry/old --no-backup");
	});
});

describe("a new activation", () => {
	test("trusts no ready instance it did not see come up: each is checked, and started again if it went down", async () => {
		const w = world();
		await w.ask("a", "schema-1");
		await w.granted("a");
		const reloaded = w.reload();
		await reloaded.pass();
		expect(w.calls.filter((call) => call.startsWith("up"))).toEqual(["up pantry-1", "up pantry-1"]);
		expect(w.state().instances[0]!.state).toBe("ready");
		expect(w.state().leases).toHaveLength(1);
	});
});

describe("no cap", () => {
	test("twenty asks with memory to spare and room for twenty all start", async () => {
		const w = world({ maxRunning: 20 });
		w.schemas(...Array.from({ length: 20 }, (_, index) => `schema-${index}`));
		for (let index = 0; index < 20; index += 1) await w.ask(`s-${index}`, `schema-${index}`, "isolated", "db");
		const draw = await w.pass();
		expect(w.calls.filter((call) => call.startsWith("up "))).toHaveLength(20);
		expect(draw.queue).toEqual([]);
		expect(subtitleOf(await w.pass())).toBe("20 databases running · 97.9 GB free");
	});

	test("a start that waits for memory stops the longest-idle shared database, keeping its data, and starts once memory frees", async () => {
		const w = world();
		w.schemas("schema-1", "schema-2", "schema-3");
		await w.ask("a", "schema-1");
		await w.ask("b", "schema-2");
		await w.granted("a");
		await w.granted("b");
		await w.release("b");
		await w.pass();
		w.later(1);
		await w.release("a");
		await w.pass();
		const [first, second] = w.state().instances;
		w.memoryRuns(false);
		await w.ask("c", "schema-3");
		const waiting = await w.pass();
		expect(waiting.instances.find((instance) => instance.waitingForMemory === true)).toBeDefined();
		expect(w.calls).toContain(`stop /pantry/${second!.id}`);
		expect(w.state().instances.find((instance) => instance.id === second!.id)).toMatchObject({ state: "stopped" });
		expect(w.state().instances.find((instance) => instance.id === first!.id)).toMatchObject({ state: "ready" });
		expect(waiting.events.map((event) => event.text)).toContain("Stopped the shared database on :55321, the longest idle, to make room in memory; its data stays a day.");
		w.memoryRuns(true);
		expect(await w.granted("c")).toMatchObject({ state: "settled" });
	});
});

describe("the running cap", () => {
	test("at maxRunning a start waits for room, drawn so, rather than starting, and starts once a database stops", async () => {
		const w = world({ maxRunning: 2 });
		w.schemas("schema-1", "schema-2", "schema-3");
		await w.ask("a", "schema-1", "isolated", "db");
		await w.ask("b", "schema-2", "isolated", "db");
		await w.granted("a", "isolated");
		await w.granted("b", "isolated");
		await w.ask("c", "schema-3", "isolated", "db");
		await w.pass();
		expect(w.calls.filter((call) => call.startsWith("up "))).toEqual(["up pantry-1 db", "up pantry-3 db"]);
		expect(w.memoryAsks.map((asked) => asked.key)).not.toContain("database 5");
		expect(w.outcomeOf("c", "isolated")).toMatchObject({ state: "pending", progress: expect.stringMatching(/^waiting for another database to stop, 1st in line/) });
		await w.release("a");
		expect(await w.granted("c", "isolated")).toMatchObject({ state: "settled" });
		expect(w.calls.filter((call) => call.startsWith("up "))).toEqual(["up pantry-1 db", "up pantry-3 db", "up pantry-5 db"]);
	});

	test("a start waiting for room names its place in line and who holds the running databases, working or paused, and since when", async () => {
		const w = world({ maxRunning: 2 });
		w.schemas("schema-1", "schema-2", "schema-3", "schema-4");
		await w.ask("a", "schema-1", "isolated", "db");
		await w.ask("b", "schema-2", "isolated", "db");
		await w.granted("a", "isolated");
		await w.granted("b", "isolated");
		w.later(MINUTE);
		await w.ask("c", "schema-3", "isolated", "db");
		await w.pass();
		w.later(MINUTE);
		await w.ask("d", "schema-4", "isolated", "db");
		await w.pass();
		const holders = "running for a name (session a, working since 2026-10-01 10:00Z), b name (session b, working since 2026-10-01 10:00Z)";
		expect(w.outcomeOf("c", "isolated")).toEqual({ state: "pending", progress: `waiting for another database to stop, 1st in line; ${holders}` });
		expect(w.outcomeOf("d", "isolated")).toEqual({ state: "pending", progress: `waiting for another database to stop, 2nd in line; ${holders}` });
	});

	test("a start waiting for room names three holders and counts the rest, so its note stays within what requests.progress keeps", async () => {
		const w = world({ maxRunning: 5 });
		w.schemas("schema-1", "schema-2", "schema-3", "schema-4", "schema-5", "schema-6");
		for (const [id, schema] of [["a", "schema-1"], ["b", "schema-2"], ["c", "schema-3"], ["d", "schema-4"], ["e", "schema-5"]] as const) {
			await w.ask(id, schema, "isolated", "db");
			await w.granted(id, "isolated");
		}
		await w.ask("f", "schema-6", "isolated", "db");
		await w.pass();
		const progress = (w.outcomeOf("f", "isolated") as { progress: string }).progress;
		expect(progress).toEndWith(", and 2 more");
		expect(progress).not.toContain("session d");
		expect(progress.length).toBeLessThanOrEqual(1000);
	});

	test("a waiting note longer than requests.progress keeps is clipped to it, so the ask carries the note", async () => {
		const w = world({ maxRunning: 3 });
		w.schemas("schema-1", "schema-2", "schema-3", "schema-4");
		const long = "w".repeat(400);
		for (const [id, schema] of [["a", "schema-1"], ["b", "schema-2"], ["c", "schema-3"]] as const) {
			await w.ask(id, schema, "isolated", "db");
			await w.granted(id, "isolated");
			await w.renew([id], [], { [id]: `${long}${id}` });
		}
		await w.ask("d", "schema-4", "isolated", "db");
		await w.pass();
		const progress = (w.outcomeOf("d", "isolated") as { progress: string }).progress;
		expect([...progress].length).toBe(REQUEST_PROGRESS_MAX_LENGTH);
		expect(progress).toStartWith("waiting for another database to stop, 1st in line; running for ");
	});

	test("a refused waiting note leaves the pass whole and the ask pending, and is noted once however many passes repeat it", async () => {
		const w = world({ maxRunning: 1 });
		w.schemas("schema-1", "schema-2");
		await w.ask("a", "schema-1", "isolated", "db");
		await w.granted("a", "isolated");
		await w.ask("b", "schema-2", "isolated", "db");
		const handle = w.kit.handle("pantry");
		const refusing = { ...handle, progress: async () => { throw new Error("requests.progress.note is 1294 characters; it keeps at most 1000."); } };
		const passRefused = () => w.pantry.pass({ tend: { requests: refusing }, ctx: { id: "pantry", ...w.kit.props("pantry"), signal: new AbortController().signal } });
		await passRefused();
		const second = await passRefused();
		const refusedNotes = second.events.filter((event) => event.text.startsWith("Could not note what database request"));
		expect(refusedNotes.map((event) => event.text)).toEqual([`Could not note what database request ${leaseRequestId("isolated", "b", "main")} waits on: requests.progress.note is 1294 characters; it keeps at most 1000.`]);
		expect(w.outcomeOf("b", "isolated")).toEqual({ state: "pending" });
		await w.pass();
		expect(w.outcomeOf("b", "isolated")).toMatchObject({ state: "pending", progress: expect.stringMatching(/^waiting for another database to stop/) });
	});

	test("a start at maxRunning stops the longest-idle shared database to make room", async () => {
		const w = world({ maxRunning: 1 });
		w.schemas("schema-1", "schema-2");
		await w.ask("a", "schema-1");
		await w.granted("a");
		await w.release("a");
		await w.pass();
		await w.ask("b", "schema-2");
		expect(await w.granted("b")).toMatchObject({ state: "settled" });
		expect(w.state().instances.map((instance) => [instance.id, instance.state])).toEqual([["1", "stopped"], ["3", "ready"]]);
	});
});

describe("a holder gone from Workers", () => {
	test("its lease is released once Workers has not named it for the grace, and its running database is freed when disk runs short", async () => {
		const w = world();
		w.schemas("schema-1", "schema-2");
		await w.ask("a", "schema-1");
		await w.granted("a");
		w.later(MINUTE);
		await w.renew([]);
		await w.pass();
		w.later(10 * MINUTE);
		await w.renew([]);
		await w.pass();
		expect(w.state().leases).toEqual([]);
		expect(w.state().instances).toMatchObject([{ id: "1", state: "ready" }]);
		w.volumes.set("supabase_db_pantry-1", 2e9);
		w.freeDisk(15e9 + 50e6);
		await w.ask("b", "schema-2");
		const draw = await w.pass();
		expect(draw.events.map((event) => event.text)).toContain("Removed the shared database on :55121 and its data to keep disk free.");
		expect(w.calls).toContain("stop /pantry/1 --no-backup");
		expect(w.state().instances.map((instance) => instance.id)).not.toContain("1");
	});
});

describe("a holder Workers pauses off its board", () => {
	test("its database is stopped with its data kept, its row reads paused since it left, it is not renewed as working, and it is dropped a day after it left", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		const left = "2026-10-01T10:00:00.000Z";
		w.later(30 * MINUTE);
		await w.renew([], ["a"], {}, { a: left });
		const draw = await w.pass();
		expect(w.state().instances).toMatchObject([{ id: "1", state: "stopped" }]);
		expect(w.volumes.has("supabase_db_pantry-1")).toBe(true);
		expect(w.state().leases).toMatchObject([{ pausedAt: left }]);
		expect(draw.instances[0]!.leases).toMatchObject([{ name: "a name", paused: true, since: left }]);
		w.later(23 * HOUR);
		await w.renew([], ["a"], {}, { a: left });
		await w.pass();
		expect(w.state().leases).toMatchObject([{ pausedAt: left }]);
		w.later(31 * MINUTE);
		await w.renew([], ["a"], {}, { a: left });
		await w.pass();
		expect(w.state().leases).toEqual([]);
		expect(w.state().instances).toEqual([]);
	});
});

describe("between lease generations", () => {
	test("a shared instance whose holders all left is cloned again from its golden volume before the next one is let in, never reset by replaying migrations", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1");
		await w.granted("a");
		await w.release("a");
		await w.pass();
		expect(w.state().instances[0]).toMatchObject({ dirty: true, state: "ready" });
		await w.ask("b", "schema-1");
		await w.granted("b");
		expect(w.calls.filter((call) => /^(up|clone|stop)/.test(call))).toEqual(["clone pantry-1", "up pantry-1", "stop /pantry/1 --no-backup", "clone pantry-1", "up pantry-1"]);
		expect(w.state().events.map((event) => event.text)).toContain("The shared database for b name on :55121 is up with its data reset.");
		expect(w.state().instances[0]).toMatchObject({ dirty: false, state: "ready" });
	});

	test("a holder that joins one still in use shares the data as it stands", async () => {
		const w = world();
		await w.ask("a", "schema-1");
		await w.granted("a");
		await w.ask("b", "schema-1");
		await w.granted("b");
		expect(w.calls.filter((call) => call.startsWith("up"))).toEqual(["up pantry-1"]);
	});
});

describe("putting away what nobody holds", () => {
	test("an isolated instance goes, data and workdir, with its lease", async () => {
		const w = world();
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		await w.release("a");
		await w.pass();
		expect(w.calls.slice(-2)).toEqual(["stop /pantry/1 --no-backup", "rm /pantry/1"]);
		expect(w.state().instances).toEqual([]);
	});

	test("a pass stopped after it deleted a database's folder has already recorded the removal, and the next activation finishes it once", async () => {
		const w = world();
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		await w.release("a");
		w.interruptAfterRemoval();
		await expect(w.pass()).rejects.toThrow("The daemon stopped.");
		expect(w.state().leases).toEqual([]);
		expect(w.state().instances).toMatchObject([{ id: "1", state: "removing" }]);
		const draw = await w.reload().pass();
		expect(w.state().instances).toEqual([]);
		expect(w.calls.slice(-4)).toEqual(["stop /pantry/1 --no-backup", "rm /pantry/1", "stop /pantry/1 --no-backup", "rm /pantry/1"]);
		expect(draw.events.map((event) => event.text).filter((text) => text.startsWith("Removed"))).toEqual(["Removed the isolated database on :55121 and its data."]);
	});

	test("a removal that keeps failing is told once, never drawn as the row's error while it is not failed, then goes when it can", async () => {
		const w = world();
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		await w.release("a");
		w.failStop("supabase stop exited with status 1. Cannot connect to the Docker daemon.");
		await w.pass();
		await w.pass();
		const draw = await w.pass();
		expect(draw.events.map((event) => event.text).filter((text) => text.startsWith("Could not"))).toEqual(["Could not put away the isolated database on :55121: supabase stop exited with status 1. Cannot connect to the Docker daemon."]);
		expect(draw.instances).toMatchObject([{ id: "1", state: "removing" }]);
		expect(draw.instances[0]!.error).toBeUndefined();
		w.failStop(null);
		await w.pass();
		expect(w.state().instances).toEqual([]);
	});

	test("a database is recorded before it starts, so a pass that fails after starting it never leaves it for the folder sweep", async () => {
		const w = world();
		w.schemas("schema-1", "schema-2");
		await w.ask("a", "schema-1", "isolated");
		await w.ask("b", "schema-2", "isolated");
		w.failMemoryOnce("database 3");
		await expect(w.pass()).rejects.toThrow("The memory line is unreachable.");
		await w.pantry.settled();
		await w.pass();
		expect(w.calls.filter((call) => call.startsWith("rm ") || call.startsWith("prepare "))).toEqual(["prepare pantry-1 block 0", "prepare pantry-3 block 1"]);
		expect(w.state().instances.map((instance) => [instance.id, instance.state])).toEqual([["1", "ready"], ["3", "ready"]]);
	});

	test("a database is recorded and saved before its folder is made, so no pass can leave a folder no record names", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1");
		await w.pass();
		expect(w.recordedAtPrepare).toEqual([[expect.objectContaining({ id: "1", state: "preparing", workdir: "/pantry/1" })]]);
		expect(w.state().instances).toMatchObject([{ id: "1", state: "ready" }]);
	});

	test("a folder whose copy fails is refused as Pantry's trouble and removed through its record", async () => {
		const w = world();
		w.schemas("schema-1");
		w.failPrepare("ENOSPC: no space left on device, copyfile");
		await w.ask("a", "schema-1");
		await w.pass();
		expect(w.outcomeOf("a")).toMatchObject({ state: "refused", refusal: expect.stringContaining("ENOSPC: no space left on device, copyfile") });
		expect(w.outcomeOf("a")).toMatchObject({ refusal: expect.stringContaining("This is Pantry's trouble") });
		expect(w.state().instances).toMatchObject([{ id: "1", state: "failed" }]);
		w.later(31 * MINUTE);
		await w.pass();
		expect(w.calls.slice(-2)).toEqual(["take down pantry-1", "rm /pantry/1"]);
		expect(w.state().instances).toEqual([]);
	});

	test("a record still preparing when Pantry stopped is removed on the next activation", async () => {
		const w = world();
		w.seed({ ...EMPTY_POOL, since: "2026-10-01T09:00:00.000Z", instances: [{ id: "9", digest: "d", golden: null, mode: "shared", needs: "full", block: 0, workdir: "/pantry/9", storage: null, state: "preparing", dirty: false, createdAt: "2026-10-01T09:30:00.000Z" }] });
		w.leaveFolders(["9"]);
		await w.reload().pass();
		expect(w.calls).toEqual(["stop /pantry/9 --no-backup", "rm /pantry/9"]);
		expect(w.state().instances).toEqual([]);
	});

	test("without a record of its own, Pantry sweeps no folder it finds: ones older than its record are told once and left", async () => {
		const w = world();
		w.later(60 * MINUTE);
		w.leaveFolders(["kept-1", "kept-2"], Date.parse("2026-10-01T09:00:00.000Z"));
		await w.pass();
		const draw = await w.pass();
		expect(w.calls.filter((call) => call.startsWith("rm ") || call.startsWith("stop "))).toEqual([]);
		expect(draw.events.map((event) => event.text).filter((text) => text.includes("older than"))).toEqual(["Pantry leaves 2 database folders older than its record; it removes only what its own record lost."]);
	});

	test("a record kept from before Pantry dated its record still sweeps the folders its passes left", async () => {
		const w = world();
		w.seed({ ...EMPTY_POOL, since: KEPT_FROM_THE_START });
		w.leaveFolders(["left-1"], Date.parse("2026-09-15T00:00:00.000Z"));
		await w.pass();
		expect(w.calls).toEqual(["stop /pantry/left-1 --no-backup", "rm /pantry/left-1"]);
	});

	test("folders that cannot be listed are told once, and the pass still serves and saves", async () => {
		const w = world();
		w.failListing("EACCES: permission denied, scandir '/pantry'");
		await w.ask("a", "schema-1");
		expect(await w.granted("a")).toMatchObject({ state: "settled", result: { instance: "1" } });
		expect(w.state().events.map((event) => event.text).filter((text) => text.startsWith("Could not list"))).toEqual([
			"Could not list the volumes to find ones no record names: EACCES: permission denied, scandir '/pantry'",
			"Could not list the database folders to find ones no record names: EACCES: permission denied, scandir '/pantry'",
		]);
		expect(w.calls.filter((call) => call.startsWith("take down"))).toEqual([]);
	});

	test("volumes no record names and no folder holds, made since Pantry's record began, are taken down; older ones and a folder's own are left", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1");
		await w.granted("a");
		w.leaveVolumes(["pantry-orphan", "pantry-g-orphan"]);
		w.leaveVolumes(["pantry-ancient"], Date.parse("2026-09-01T00:00:00.000Z"));
		w.leaveFolders(["left"], Date.parse("2026-09-01T00:00:00.000Z"));
		w.leaveVolumes(["pantry-left"]);
		const draw = await w.pass();
		expect(w.calls.filter((call) => call.startsWith("take down"))).toEqual(["take down pantry-orphan", "take down pantry-g-orphan"]);
		expect([...w.volumes.keys()]).toEqual(expect.arrayContaining(["supabase_db_pantry-1", "supabase_db_pantry-ancient", "supabase_db_pantry-left"]));
		expect(draw.events.map((event) => event.text).filter((text) => text.includes("volume"))).toEqual([
			"Removed 2 volumes no record named, and their data.",
			"Pantry leaves 1 volume older than its record; it removes only what its own record lost.",
		]);
	});

	test("folders no database record names, left by a pass that never saved, are stopped and removed a few at a time", async () => {
		const w = world();
		await w.ask("a", "schema-1");
		await w.granted("a");
		w.leaveFolders(Array.from({ length: 12 }, (_, index) => `left-${index}`));
		await w.pass();
		expect(w.calls.filter((call) => call.startsWith("rm "))).toEqual(Array.from({ length: 10 }, (_, index) => `rm /pantry/left-${index}`));
		expect(w.calls).toContain("stop /pantry/left-0 --no-backup");
		const draw = await w.pass();
		expect(w.calls.filter((call) => call.startsWith("rm "))).toHaveLength(12);
		expect(draw.events.map((event) => event.text).filter((text) => text.startsWith("Removed") && text.includes("folder"))).toEqual([
			"Removed 2 database folders no record named, and their data.",
			"Removed 10 database folders no record named, and their data.",
		]);
		expect(w.state().instances).toHaveLength(1);
	});

	test("what happened reads by who held each database and its port, never by an id", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		await w.release("a");
		const draw = await w.pass();
		expect(draw.events.map((event) => event.text).reverse()).toEqual([
			"Starting an isolated database for a name.",
			"The isolated database for a name on :55121 is up.",
			"Released the database a name held: its holder was done with it.",
			"Removed the isolated database on :55121 and its data.",
		]);
	});

	test("the draw names each lease's holder", async () => {
		const w = world();
		await w.ask("a", "schema-1");
		await w.granted("a");
		const draw = await w.pass();
		expect(draw.instances[0]!.leases).toMatchObject([{ holder: "a", name: "a name" }]);
	});

	test("an idle shared instance stops after its grace and loses its data after a day", async () => {
		const w = world();
		await w.ask("a", "schema-1");
		await w.granted("a");
		await w.release("a");
		await w.pass();
		w.later(29 * MINUTE);
		await w.pass();
		expect(w.state().instances[0]!.state).toBe("ready");
		w.later(2 * MINUTE);
		await w.pass();
		expect(w.state().instances[0]!.state).toBe("stopped");
		w.later(25 * 60 * MINUTE);
		await w.pass();
		expect(w.state().instances).toEqual([]);
		expect(w.calls.slice(-3)).toEqual(["stop /pantry/1", "stop /pantry/1 --no-backup", "rm /pantry/1"]);
	});

	test("a holder Workers stops renewing loses its lease after the backstop; one it renews keeps it", async () => {
		const w = world();
		await w.ask("a", "schema-1");
		await w.ask("b", "schema-1");
		await w.granted("a");
		w.later(20 * MINUTE);
		await w.kit.handle("workers").open({ id: "renew-1", to: "pantry", kind: "renew", input: { holders: ["a"] } });
		await w.pass();
		w.later(15 * MINUTE);
		await w.pass();
		expect(w.state().leases.map((lease) => lease.holder.sessionId)).toEqual(["a"]);
	});

	test("a release withdraws what its holder still waits for", async () => {
		const w = world();
		w.memoryRuns(false);
		await w.ask("b", "schema-2");
		await w.pass();
		await w.release("b");
		await w.pass();
		expect(w.outcomeOf("b")).toMatchObject({ state: "refused", refusal: "Its holder released its databases before one was ready." });
	});
});

describe("holders that exited", () => {
	test("an exited Worker's isolated database is stopped with its data kept, kept past a day when Keep is pressed, and starts again when the Worker comes back", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		await w.renew([], ["a"]);
		const paused = await w.pass();
		expect(w.calls.slice(-1)).toEqual(["stop /pantry/1"]);
		expect(w.state().instances).toMatchObject([{ id: "1", state: "stopped" }]);
		expect(w.state().leases).toMatchObject([{ holder: { sessionId: "a" } }]);
		expect(w.volumes.has("supabase_db_pantry-1")).toBe(true);
		expect(paused.instances[0]!.leases).toMatchObject([{ name: "a name", paused: true }]);
		await w.pantry.keep(w.state().leases[0]!.id);
		w.later(2 * 24 * 60 * MINUTE);
		await w.renew([], ["a"]);
		await w.pass();
		expect(w.state().instances).toMatchObject([{ id: "1", state: "stopped" }]);
		await w.renew(["a"]);
		const resumed = await w.pass();
		expect(w.calls.slice(-1)).toEqual(["up pantry-1"]);
		expect(w.state().instances).toMatchObject([{ id: "1", state: "ready", dirty: false }]);
		expect(resumed.instances[0]!.leases).toMatchObject([{ paused: false }]);
	});

	test("a paused Worker that asks for its database again gets the same one, started before the answer", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated");
		const first = (await w.granted("a", "isolated")) as { result: { lease: string } };
		await w.renew([], ["a"]);
		await w.pass();
		expect(w.state().instances).toMatchObject([{ state: "stopped" }]);
		await w.kit.handle("workers").forget({ id: leaseRequestId("isolated", "a") });
		await w.ask("a", "schema-1", "isolated");
		expect(await w.granted("a", "isolated")).toMatchObject({ state: "settled", result: { lease: first.result.lease, instance: "1" } });
		expect(w.calls.filter((call) => call.startsWith("up "))).toEqual(["up pantry-1", "up pantry-1"]);
		expect(w.state().leases).toMatchObject([{ id: first.result.lease, pausedAt: null }]);
	});

	test("a shared database stops only once every holder is paused or gone", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1");
		await w.ask("b", "schema-1");
		await w.ask("c", "schema-1");
		await w.granted("a");
		w.later(MINUTE);
		await w.renew(["b", "c"], ["a"]);
		await w.pass();
		expect(w.state().instances).toMatchObject([{ state: "ready" }]);
		await w.renew(["c"], ["a", "b"]);
		await w.pass();
		expect(w.state().instances).toMatchObject([{ state: "ready" }]);
		await w.renew([], ["a", "b"]);
		await w.pass();
		w.later(10 * MINUTE);
		await w.renew([], ["a", "b"]);
		const draw = await w.pass();
		expect(w.state().leases.map((lease) => lease.holder.sessionId)).toEqual(["a", "b"]);
		expect(w.state().instances).toMatchObject([{ state: "stopped" }]);
		expect(w.calls.slice(-1)).toEqual(["stop /pantry/1"]);
		expect(draw.events.map((event) => event.text)).toContain("Released the database c name held: Workers no longer names its holder.");
	});

	test("a lease whose holder Workers has not named for the grace is released, and its isolated database goes with no container or volume left", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1");
		await w.ask("b", "schema-1", "isolated");
		await w.granted("a");
		await w.granted("b", "isolated");
		const isolated = w.state().leases.find((lease) => lease.holder.sessionId === "b")!.instance;
		w.later(MINUTE);
		await w.renew(["a"]);
		await w.pass();
		w.later(10 * MINUTE);
		await w.renew(["a"]);
		await w.pass();
		expect(w.state().leases.map((lease) => lease.holder.sessionId)).toEqual(["a"]);
		expect(w.state().instances.map((instance) => instance.id)).not.toContain(isolated);
		expect(w.calls.slice(-2)).toEqual([`stop /pantry/${isolated} --no-backup`, `rm /pantry/${isolated}`]);
		expect(w.volumes.has(`supabase_db_pantry-${isolated}`)).toBe(false);
	});

	test("a lease granted after Workers asked to renew is not taken for its holder's absence", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.renew([]);
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		expect(w.state().leases.map((lease) => lease.holder.sessionId)).toEqual(["a"]);
	});

	test("a finished Worker's isolated database and its volume are dropped with its lease", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		await w.renew([], ["a"]);
		await w.pass();
		await w.release("a");
		await w.pass();
		expect(w.state().instances).toEqual([]);
		expect(w.volumes.has("supabase_db_pantry-1")).toBe(false);
	});

	test("the page shows each database's disk", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		const draw = await w.pass();
		expect(draw.instances).toMatchObject([{ id: "1", bytes: 105e6 }]);
	});
});

describe("a port block something else holds", () => {
	const KEY = shortKeyOf(goldenKeyOf("digest-of-schema-1", "2.105.0"));
	const BIND_FAILED = "failed to start docker container \"supabase_db_pantry-g-30b7cbd36447\": failed to bind host port 0.0.0.0:56322/tcp: address already in use";
	const portFailure = () => new ToldFailure("pantry", BIND_FAILED);

	test("a schema is never given a block whose ports Docker already has bound, though Pantry records nothing on it", async () => {
		const w = world();
		w.bindPorts([...Array.from({ length: 13 }, (_, block) => 55_022 + 100 * block), 56_322]);
		await w.ask("a", "schema-1");
		await w.pass();
		expect(w.recordedAtGolden[0]).toMatchObject([{ state: "building", block: 14 }]);
	});

	test("a schema whose start loses its ports moves to the next free block, starts again, and the ask is answered", async () => {
		const w = world();
		w.failGoldenOnce(portFailure());
		await w.ask("a", "schema-1");
		await w.pass();
		expect(w.outcomeOf("a")).toMatchObject({ state: "pending" });
		expect(await w.granted("a")).toMatchObject({ state: "settled" });
		expect(w.goldenCalls.filter((call) => /^(build|reblock)/.test(call))).toEqual([`build pantry-g-${KEY}`, `reblock pantry-g-${KEY} block 1`, `build pantry-g-${KEY}`]);
		expect(w.state().events.map((event) => event.text)).toContain("Port block 0 was in use by something outside Pantry; moved to block 1.");
	});

	test("a database whose start loses its ports moves to the next free block, starts again, and the ask is answered", async () => {
		const w = world();
		w.schemas("schema-1");
		w.failUpOnce(BIND_FAILED);
		await w.ask("a", "schema-1");
		expect(await w.granted("a")).toMatchObject({ state: "settled" });
		expect(w.calls.filter((call) => /^(up|reblock)/.test(call))).toEqual(["up pantry-1", "reblock pantry-1 block 1", "up pantry-1"]);
		expect(w.state().instances).toMatchObject([{ id: "1", block: 1, state: "ready" }]);
		expect(w.state().events.map((event) => event.text)).toContain("Port block 0 was in use by something outside Pantry; moved to block 1.");
	});

	test("three port failures in a row refuse the ask as before", async () => {
		const w = world();
		w.failGoldenOnce(portFailure(), portFailure(), portFailure());
		await w.ask("a", "schema-1");
		await w.pass();
		await w.pass();
		expect(w.outcomeOf("a")).toMatchObject({ state: "refused", refusal: expect.stringMatching(/^The schema failed to prepare: .*address already in use.*This is Pantry's trouble/) });
		expect(w.goldenCalls.filter((call) => call.startsWith("build"))).toHaveLength(3);
	});

	test("a failure that is not about ports is not retried", async () => {
		const w = world();
		w.schemas("schema-1");
		w.failUpOnce("ERROR: the migration broke");
		await w.ask("a", "schema-1");
		await w.pass();
		await w.pass();
		expect(w.outcomeOf("a")).toMatchObject({ state: "refused", refusal: "The database failed to start (ERROR: the migration broke). Pantry runs no databases; 99.9 GB disk, 19.0 GB memory free." });
		expect(w.calls.filter((call) => /^(up|reblock)/.test(call))).toEqual(["up pantry-1"]);
	});
});

describe("a lease's storage companion", () => {
	const companionOf = (session: string): StorageCompanion => ({ compose: `/clones/${session}/docker-compose.fake-gcs.yml`, service: "fake-gcs", port: 4443 });
	const authOf = async (w: ReturnType<typeof world>, session: string, needs: Need = "auth", companion: StorageCompanion | null = companionOf(session)) => {
		await w.ask(session, "schema-1", "isolated", needs, "main", false, companion ?? undefined);
		return leasedOf((await w.granted(session, "isolated") as { result: unknown }).result);
	};
	const storageOf = (connect: DatabaseConnect): string | undefined => (connect.needs === "db" ? undefined : connect.storageUrl);

	test("two auth leases each get their own storage under their own compose project and port, named in what Workers writes", async () => {
		const w = world();
		w.schemas("schema-1");
		const a = await authOf(w, "a");
		const b = await authOf(w, "b");
		expect(w.storageCalls).toEqual([
			"up pantry-1-gcs /clones/a/docker-compose.fake-gcs.yml fake-gcs 55099->4443 in /pantry/1",
			"up pantry-3-gcs /clones/b/docker-compose.fake-gcs.yml fake-gcs 55199->4443 in /pantry/3",
		]);
		expect([storageOf(a.connect), storageOf(b.connect)]).toEqual(["http://127.0.0.1:55099", "http://127.0.0.1:55199"]);
	});

	test("releasing one lease takes down only its storage", async () => {
		const w = world();
		w.schemas("schema-1");
		await authOf(w, "a");
		await authOf(w, "b");
		await w.release("a");
		await w.pass();
		expect(w.storageCalls.filter((call) => call.startsWith("down"))).toEqual(["down pantry-1-gcs"]);
		await w.pass();
		expect(w.storageCalls.filter((call) => call.startsWith("down"))).toEqual(["down pantry-1-gcs"]);
	});

	test("a lease Pantry lets go by itself takes its storage down too", async () => {
		const w = world();
		w.schemas("schema-1");
		await authOf(w, "a");
		w.later(DEFAULT_POOL_SETTINGS.leaseTtlMs + MINUTE);
		await w.pass();
		expect(w.state().leases).toEqual([]);
		expect(w.storageCalls.filter((call) => call.startsWith("down"))).toEqual(["down pantry-1-gcs"]);
	});

	test("a new activation keeps the storage of a lease it still holds", async () => {
		const w = world();
		w.schemas("schema-1");
		await authOf(w, "a");
		await w.reload().pass();
		expect(w.storageCalls.filter((call) => call.startsWith("down"))).toEqual([]);
	});

	test("a db-only lease starts no storage", async () => {
		const w = world();
		w.schemas("schema-1");
		const db = await authOf(w, "a", "db");
		expect(w.storageCalls).toEqual([]);
		expect(db.connect).toEqual({ needs: "db", dbUrl: expect.any(String) });
	});

	test("asking an isolated lease again without storage takes its companion down and keeps its database", async () => {
		const w = world();
		w.schemas("schema-1");
		const before = await authOf(w, "a");
		await w.kit.handle("workers").forget({ id: leaseRequestId("isolated", "a") });
		const after = await authOf(w, "a", "auth", null);
		await w.pass();
		expect(after.instance).toBe(before.instance);
		expect(storageOf(after.connect)).toBeUndefined();
		expect(w.storageCalls.filter((call) => call.startsWith("down"))).toEqual([`down pantry-${before.instance}-gcs`]);
	});

	test("asking an isolated lease again with storage brings its companion back", async () => {
		const w = world();
		w.schemas("schema-1");
		const before = await authOf(w, "a", "auth", null);
		await w.kit.handle("workers").forget({ id: leaseRequestId("isolated", "a") });
		const after = await authOf(w, "a");
		expect(after.instance).toBe(before.instance);
		expect(storageOf(after.connect)).toBe("http://127.0.0.1:55099");
	});

	test("a shared ask without storage never lands on a shared database that runs storage", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "shared", "auth", "main", false, companionOf("a"));
		const a = leasedOf(((await w.granted("a")) as { result: unknown }).result);
		await w.ask("b", "schema-1", "shared", "auth", "main", false);
		const b = leasedOf(((await w.granted("b")) as { result: unknown }).result);
		expect(b.instance).not.toBe(a.instance);
		expect(storageOf(b.connect)).toBeUndefined();
	});

	test("an orphan storage project found only by its leftover network is taken down", async () => {
		const w = world();
		w.schemas("schema-1");
		w.leaveStorage("pantry-gone-gcs");
		await authOf(w, "a");
		await w.pass();
		expect(w.storageCalls.filter((call) => call.startsWith("down"))).toEqual(["down pantry-gone-gcs"]);
	});

	test("storage that fails to start is taken down before the lease is given up", async () => {
		const w = world();
		w.schemas("schema-1");
		w.failStorageUpOnce("failed to create network pantry-1-gcs_default: all predefined address pools have been fully subnetted");
		await w.ask("a", "schema-1", "isolated", "auth", "main", false, companionOf("a"));
		await w.pass();
		await w.pass();
		expect(w.storageCalls).toEqual([
			"up pantry-1-gcs /clones/a/docker-compose.fake-gcs.yml fake-gcs 55099->4443 in /pantry/1",
			"down pantry-1-gcs",
		]);
	});

	test("a lease whose repository declares no storage is served as before", async () => {
		const w = world();
		w.schemas("schema-1");
		const auth = await authOf(w, "a", "auth", null);
		expect(w.storageCalls).toEqual([]);
		expect(storageOf(auth.connect)).toBeUndefined();
	});
});

describe("strays", () => {
	test("stacks Pantry did not start are reported, never stopped, until the person presses Stop", async () => {
		const w = world({}, [{ project: "monorepo", containers: 12, running: 12 }, { project: "pantry-1", containers: 6, running: 6 }, { project: "pantry-g-30b7cbd36447", containers: 1, running: 1 }]);
		w.schemas("schema-1");
		await w.ask("a", "schema-1");
		const draw = await w.pass();
		expect(draw.strays).toEqual([{ project: "monorepo", containers: 12, running: 12 }, { project: "pantry-g-30b7cbd36447", containers: 1, running: 1 }]);
		expect(w.calls.some((call) => call.startsWith("stop-project"))).toBe(false);
		expect(await w.pantry.stopStray("monorepo")).toEqual({ stopped: 2 });
		await expect(w.pantry.stopStray("pantry-1")).rejects.toThrow("is Pantry's own");
	});
});

describe("a database waits for its machine's memory", () => {
	test("a database due to start waits while its machine is short of memory, says so, and starts when memory frees", async () => {
		const pantry = world();
		pantry.schemas("monorepo");
		pantry.memoryRuns(false);
		await pantry.ask("sess-a", "monorepo");
		const waiting = await pantry.pass();
		expect(pantry.calls.filter((call) => call.startsWith("up "))).toEqual([]);
		expect(waiting.instances.map((instance) => ({ state: instance.state, waitingForMemory: instance.waitingForMemory }))).toEqual([{ state: "starting", waitingForMemory: true }]);
		expect(subtitleOf(waiting)).toBe("1 database running · 1 waiting for memory · 99.9 GB free");
		pantry.later(20 * MINUTE);
		await pantry.pass();
		expect(pantry.outcomeOf("sess-a")).toEqual({ state: "pending", progress: "waiting for memory" });
		pantry.memoryRuns(true);
		const started = await pantry.pass();
		expect(pantry.calls.filter((call) => call.startsWith("up "))).toEqual(["up pantry-1"]);
		expect(started.instances[0]?.waitingForMemory).toBeUndefined();
	});

	test("a database held back while the machine's CPU is saturated says it waits for CPU, and starts when it frees", async () => {
		const pantry = world();
		pantry.schemas("monorepo");
		pantry.memoryRuns(false, "cpu");
		await pantry.ask("sess-a", "monorepo");
		const waiting = await pantry.pass();
		expect(pantry.calls.filter((call) => call.startsWith("up "))).toEqual([]);
		expect(waiting.instances.map((instance) => ({ waitingForMemory: instance.waitingForMemory, waitingForCpu: instance.waitingForCpu }))).toEqual([{ waitingForMemory: true, waitingForCpu: true }]);
		expect(subtitleOf(waiting)).toBe("1 database running · 1 waiting for CPU · 99.9 GB free");
		expect(pantry.outcomeOf("sess-a")).toEqual({ state: "pending", progress: "waiting for CPU" });
		pantry.memoryRuns(true);
		const started = await pantry.pass();
		expect(pantry.calls.filter((call) => call.startsWith("up "))).toEqual(["up pantry-1"]);
		expect(started.instances[0]?.waitingForCpu).toBeUndefined();
	});

	test("a database no longer due leaves the memory line", async () => {
		const pantry = world();
		pantry.schemas("monorepo");
		pantry.memoryRuns(false);
		await pantry.ask("sess-a", "monorepo", "isolated");
		await pantry.pass();
		expect(pantry.memoryLine).toEqual(["database 1"]);
		await pantry.release("sess-a");
		await pantry.pass();
		expect(pantry.memoryLine).toEqual([]);
	});
});

const HOUR = 60 * MINUTE;

describe("a failed database", () => {
	const failedStart = async (w: ReturnType<typeof world>) => {
		w.schemas("schema-1");
		w.fail("supabase start exited with status 1.\nfailed to bind host port");
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		expect(w.state().instances).toMatchObject([{ id: "1", state: "failed" }]);
		expect(w.state().leases).toEqual([]);
	};

	test("one nobody holds stays for 30 minutes after it failed, then its containers, volume and workdir go, its block is freed, and one event says so", async () => {
		const w = world();
		await failedStart(w);
		w.fail(null);
		w.later(29 * MINUTE);
		await w.pass();
		expect(w.state().instances).toMatchObject([{ id: "1", state: "failed" }]);
		expect(w.calls.filter((call) => call.startsWith("take down") || call.startsWith("rm "))).toEqual([]);
		w.later(2 * MINUTE);
		const draw = await w.pass();
		expect(w.state().instances).toEqual([]);
		expect(w.calls.slice(-2)).toEqual(["take down pantry-1", "rm /pantry/1"]);
		expect(draw.events.filter((event) => event.text.startsWith("Removed")).map((event) => event.text)).toEqual(["Removed the failed database on :55022 (failed at 10:00: supabase start exited with status 1.)"]);
		await w.ask("b", "schema-1", "isolated");
		await w.pass();
		expect(w.calls.filter((call) => call.startsWith("prepare")).at(-1)).toEndWith(" block 0");
	});

	test("one a live lease still names waits for that lease", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		await w.renew([], ["a"]);
		await w.pass();
		w.fail("supabase start exited with status 1.");
		await w.renew(["a"]);
		await w.pass();
		expect(w.state().instances).toMatchObject([{ id: "1", state: "failed" }]);
		w.later(31 * MINUTE);
		await w.renew(["a"]);
		await w.pass();
		expect(w.state().instances).toMatchObject([{ id: "1", state: "failed" }]);
		expect(w.calls.filter((call) => call.startsWith("take down"))).toEqual([]);
	});

	test("its row shows its error; a ready or paused one's row never does, and a stop that succeeds clears it", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		w.failStop("supabase stop exited with status 1.");
		await w.renew([], ["a"]);
		const ready = await w.pass();
		expect(w.state().instances).toMatchObject([{ state: "ready", error: "supabase stop exited with status 1." }]);
		expect(ready.instances[0]!.error).toBeUndefined();
		w.failStop(null);
		await w.renew([], ["a"]);
		const paused = await w.pass();
		expect(w.state().instances[0]!.error).toBeUndefined();
		expect(paused.instances[0]!.error).toBeUndefined();
		const failing = world();
		failing.schemas("schema-1");
		failing.fail("supabase start exited with status 1.");
		await failing.ask("a", "schema-1", "isolated");
		await failing.granted("a", "isolated");
		expect((await failing.pass()).instances).toMatchObject([{ state: "failed", error: "supabase start exited with status 1." }]);
	});
});

describe("a paused lease", () => {
	const pausedLease = async (w: ReturnType<typeof world>) => {
		w.schemas("schema-1");
		await w.ask("a", "schema-1");
		await w.granted("a");
		await w.renew([], ["a"]);
		await w.pass();
		expect(w.state().instances).toMatchObject([{ state: "stopped" }]);
		return w.state().leases[0]!.id;
	};
	const pausedFor = async (w: ReturnType<typeof world>, hours: number) => {
		w.later(hours * HOUR);
		await w.renew([], ["a"]);
		return w.pass();
	};

	test("one paused 23 hours stays; at 25 hours it is released and its database dropped with its data, in one event", async () => {
		const w = world();
		await pausedLease(w);
		await pausedFor(w, 23);
		expect(w.state().leases).toHaveLength(1);
		expect(w.state().instances).toMatchObject([{ state: "stopped" }]);
		const draw = await pausedFor(w, 2);
		expect(w.state().leases).toEqual([]);
		expect(w.state().instances).toEqual([]);
		expect(w.volumes.has("supabase_db_pantry-1")).toBe(false);
		expect(w.calls.slice(-2)).toEqual(["stop /pantry/1 --no-backup", "rm /pantry/1"]);
		const told = draw.events.map((event) => event.text).filter((text) => !text.startsWith("Removed the schema"));
		expect(told[0]).toBe("Released the database a name held, and dropped it with its data: its holder was paused for over a day.");
		expect(told.filter((text) => text.startsWith("Removed"))).toEqual([]);
	});

	test("Keep stops the clock: it stays at 48 hours, and Keep clears once its holder works again", async () => {
		const w = world();
		const lease = await pausedLease(w);
		await w.pantry.keep(lease);
		expect((await w.pass()).instances[0]!.leases).toMatchObject([{ paused: true, kept: true }]);
		await pausedFor(w, 48);
		expect(w.state().leases).toMatchObject([{ id: lease, kept: true }]);
		expect(w.state().instances).toMatchObject([{ state: "stopped" }]);
		await w.renew(["a"]);
		await w.pass();
		expect(w.state().leases).toMatchObject([{ id: lease, kept: false, pausedAt: null }]);
		await w.renew([], ["a"]);
		await w.pass();
		await pausedFor(w, 25);
		expect(w.state().leases).toEqual([]);
	});
});

describe("a row", () => {
	test("names its database by host:port alone, never the URL with its password", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated", "db");
		await w.granted("a", "isolated");
		await w.ask("b", "schema-1", "isolated", "full");
		await w.granted("b", "isolated");
		const draw = await w.pass();
		expect(draw.instances.map((instance) => instance.address)).toEqual(["127.0.0.1:55122", "127.0.0.1:55322"]);
		expect(JSON.stringify(draw)).not.toContain("postgres:postgres@");
	});

	test("names its holder by the session's name Workers reads, a holder with only its raw id as off the board, and keeps a name Workers cannot read", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1");
		await w.ask("sess-096ba7d7-f2c0", "schema-1");
		await w.granted("a");
		w.seed({ ...w.state(), leases: w.state().leases.map((lease) => (lease.holder.sessionId === "a" ? lease : { ...lease, holder: { ...lease.holder, name: lease.holder.sessionId } })) });
		await w.renew(["a", "sess-096ba7d7-f2c0"], [], { a: "THE-6327 review" });
		const draw = await w.pass();
		expect(draw.instances[0]!.leases.map((lease) => lease.name)).toEqual(["THE-6327 review", "off the board · sess-096ba7d7-f2c0"]);
		await w.renew(["a", "sess-096ba7d7-f2c0"]);
		expect((await w.pass()).instances[0]!.leases.map((lease) => lease.name)).toEqual(["THE-6327 review", "off the board · sess-096ba7d7-f2c0"]);
	});
});

describe("a lease its holder did not give up", () => {
	const noticesOf = (w: ReturnType<typeof world>) => w.kit.props("workers").requests.filter((request) => request.kind === "database-lost").map((request) => request.input);

	test("a holder missing from one renewal and named again in the next keeps its lease", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		w.later(MINUTE);
		await w.renew([]);
		await w.pass();
		expect(w.state().leases.map((lease) => lease.holder.sessionId)).toEqual(["a"]);
		w.later(MINUTE);
		await w.renew(["a"]);
		await w.pass();
		w.later(9 * MINUTE);
		await w.renew([]);
		await w.pass();
		expect(w.state().leases.map((lease) => lease.holder.sessionId)).toEqual(["a"]);
		expect(noticesOf(w)).toEqual([]);
	});

	test("a holder missing for longer than the grace is released, and told", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		const lease = w.state().leases[0]!.id;
		w.later(MINUTE);
		await w.renew([]);
		await w.pass();
		w.later(9 * MINUTE);
		await w.renew([]);
		await w.pass();
		expect(w.state().leases.map((held) => held.id)).toEqual([lease]);
		w.later(MINUTE);
		await w.renew([]);
		const draw = await w.pass();
		expect(w.state().leases).toEqual([]);
		expect(draw.events.map((event) => event.text)).toContain("Released the database a name held: Workers no longer names its holder.");
		expect(noticesOf(w)).toEqual([{ lease, holder: { station: "workers", sessionId: "a", name: "a name" }, port: 55122, why: "Workers no longer names its holder" }]);
	});

	test("a lease nobody renewed is released with one notice to its holder", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		const lease = w.state().leases[0]!.id;
		w.later(31 * MINUTE);
		await w.pass();
		await w.pass();
		expect(w.state().leases).toEqual([]);
		expect(noticesOf(w)).toEqual([{ lease, holder: { station: "workers", sessionId: "a", name: "a name" }, port: 55122, why: "nobody renewed it" }]);
	});

	test("a lease whose database failed is released with one notice to its holder", async () => {
		const w = world();
		w.schemas("schema-1");
		w.fail("the containers would not start");
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		expect(w.state().leases).toEqual([]);
		expect(noticesOf(w)).toMatchObject([{ holder: { sessionId: "a" }, port: 55022, why: "its database failed" }]);
	});

	test("a lease whose clone could not be configured is released with one notice to its holder", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated");
		await w.pass();
		await w.pass();
		await w.pass();
		await w.configure("no .env here");
		await w.pass();
		await w.pass();
		expect(w.state().leases).toEqual([]);
		expect(noticesOf(w)).toMatchObject([{ holder: { sessionId: "a" }, port: 55122, why: "its clone could not be configured" }]);
	});

	test("a lease its holder or the person releases tells nobody", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated");
		await w.ask("b", "schema-1", "isolated");
		await w.granted("a", "isolated");
		await w.granted("b", "isolated");
		await w.pantry.release(w.state().leases.find((lease) => lease.holder.sessionId === "a")!.id);
		await w.release("b");
		await w.pass();
		await w.pass();
		expect(w.state().leases).toEqual([]);
		expect(noticesOf(w)).toEqual([]);
	});

	test("a notice Workers answered is let go", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1", "isolated");
		await w.granted("a", "isolated");
		w.later(31 * MINUTE);
		await w.pass();
		const [notice] = w.kit.props("workers").requests.filter((request) => request.kind === "database-lost");
		await w.kit.handle("workers").settle({ id: notice!.id, result: { told: true } });
		await w.pass();
		expect(w.kit.props("pantry").asked.filter((request) => request.kind === "database-lost")).toEqual([]);
	});
});

describe("a lease whose holder sits idle and whose database goes unused", () => {
	const RECLAIMED = "its holder sat idle and its database went unused for 2 hours";
	const noticesOf = (w: ReturnType<typeof world>) => w.kit.props("workers").requests.filter((request) => request.kind === "database-lost");
	const tenMinutes = async (w: ReturnType<typeof world>, times: number, holders: string[], idle: string[], use: () => void = () => {}) => {
		for (let step = 0; step < times; step += 1) {
			w.later(10 * MINUTE);
			if (step === times - 1) use();
			await w.renewIdle(holders, idle);
			await w.pass();
		}
	};
	const isolatedFor = async (w: ReturnType<typeof world>, session: string) => {
		w.schemas("schema-1");
		await w.ask(session, "schema-1", "isolated");
		return (await w.granted(session, "isolated")) as { result: { lease: string; instance: string } };
	};

	test("is taken back without a word once both last 2 hours, and its isolated database stops with its data kept", async () => {
		const w = world();
		await isolatedFor(w, "a");
		await w.renewIdle(["a"], ["a"]);
		await w.pass();
		await tenMinutes(w, 11, ["a"], ["a"]);
		expect(w.state().leases).toHaveLength(1);
		w.later(11 * MINUTE);
		await w.renewIdle(["a"], ["a"]);
		const draw = await w.pass();
		expect(w.state().leases).toEqual([]);
		expect(draw.events.map((event) => event.text)).toContain(`Released the database a name held: ${RECLAIMED}.`);
		expect(noticesOf(w)).toEqual([]);
		expect(w.state().instances).toMatchObject([{ id: "1", state: "stopped", dirty: false }]);
		expect(w.calls.filter((call) => call.startsWith("stop "))).toEqual(["stop /pantry/1"]);
		expect(draw.instances[0]).toMatchObject({ state: "stopped", reclaimed: { name: "a name", why: RECLAIMED } });
		w.later(60 * MINUTE);
		await w.pass();
		expect(w.state().instances).toMatchObject([{ id: "1", state: "stopped" }]);
		expect(w.volumes.has("supabase_db_pantry-1")).toBe(true);
	});

	test("is kept when its database was used 10 minutes ago, though its holder sits idle", async () => {
		const w = world();
		await isolatedFor(w, "a");
		await w.renewIdle(["a"], ["a"]);
		await w.pass();
		await tenMinutes(w, 11, ["a"], ["a"], () => w.useDatabase("pantry-1"));
		w.later(11 * MINUTE);
		await w.renewIdle(["a"], ["a"]);
		await w.pass();
		expect(w.state().leases).toMatchObject([{ holder: { sessionId: "a" } }]);
	});

	test("is kept when its database has an open connection beside Pantry's probe", async () => {
		const w = world();
		await isolatedFor(w, "a");
		w.connectTo("pantry-1", 1);
		await w.renewIdle(["a"], ["a"]);
		await w.pass();
		await tenMinutes(w, 13, ["a"], ["a"]);
		expect(w.state().leases).toMatchObject([{ holder: { sessionId: "a" } }]);
	});

	test("is kept while its holder is not idle, however long its database goes unused", async () => {
		const w = world();
		await isolatedFor(w, "a");
		await tenMinutes(w, 13, ["a"], []);
		expect(w.state().leases).toMatchObject([{ holder: { sessionId: "a" } }]);
		await tenMinutes(w, 11, ["a"], ["a"]);
		expect(w.state().leases).toHaveLength(1);
	});

	test("the same holder asking for the same lease within the day gets the same database back, started with its data; after the day, a new one", async () => {
		const w = world();
		await isolatedFor(w, "a");
		await w.renewIdle(["a"], ["a"]);
		await w.pass();
		await tenMinutes(w, 13, ["a"], ["a"]);
		expect(w.state().leases).toEqual([]);
		w.later(3 * 60 * MINUTE);
		await w.pass();
		await w.kit.handle("workers").forget({ id: leaseRequestId("isolated", "a") });
		await w.ask("a", "schema-1", "isolated");
		const back = await w.granted("a", "isolated");
		expect(back).toMatchObject({ state: "settled", result: { instance: "1", configured: { file: ".env" } } });
		expect(w.calls.filter((call) => call.startsWith("up ") || call.startsWith("clone "))).toEqual(["clone pantry-1", "up pantry-1", "up pantry-1"]);
		expect(w.state().instances).toMatchObject([{ id: "1", state: "ready", dirty: false }]);

		await tenMinutes(w, 13, ["a"], ["a"]);
		expect(w.state().leases).toEqual([]);
		w.later(25 * 60 * MINUTE);
		await w.pass();
		expect(w.state().instances).toEqual([]);
		await w.kit.handle("workers").forget({ id: leaseRequestId("isolated", "a") });
		await w.ask("a", "schema-1", "isolated");
		const fresh = (await w.granted("a", "isolated")) as { state: string; result: { instance: string } };
		expect(fresh.state).toBe("settled");
		expect(fresh.result.instance).not.toBe("1");
	});

	test("another holder asking for that lease name gets an ordinary new database", async () => {
		const w = world();
		await isolatedFor(w, "a");
		await w.renewIdle(["a"], ["a"]);
		await w.pass();
		await tenMinutes(w, 13, ["a"], ["a"]);
		await w.ask("b", "schema-1", "isolated");
		const other = (await w.granted("b", "isolated")) as { state: string; result: { instance: string } };
		expect(other.state).toBe("settled");
		expect(other.result.instance).not.toBe("1");
		expect(w.state().instances.find((instance) => instance.id === "1")).toMatchObject({ state: "stopped" });
	});

	test("on a shared database, one idle holder's lease is taken back while another keeps it up", async () => {
		const w = world();
		w.schemas("schema-1");
		await w.ask("a", "schema-1");
		await w.ask("b", "schema-1");
		await w.granted("a");
		await w.renewIdle(["a", "b"], ["a"]);
		await w.pass();
		await tenMinutes(w, 13, ["a", "b"], ["a"]);
		expect(w.state().leases.map((lease) => lease.holder.sessionId)).toEqual(["b"]);
		expect(w.state().instances).toMatchObject([{ id: "1", state: "ready" }]);
		expect(w.calls.filter((call) => call.startsWith("stop "))).toEqual([]);
		expect(noticesOf(w)).toEqual([]);
	});

	test("a held lease reads how long its database has gone unused", async () => {
		const w = world();
		await isolatedFor(w, "a");
		const at = w.state().leases[0]!.lastUsedAt;
		await tenMinutes(w, 3, ["a"], []);
		const draw = await w.pass();
		expect(draw.instances[0]!.leases[0]!.lastUsedAt).toBe(at);
		w.useDatabase("pantry-1");
		w.later(MINUTE);
		await w.renewIdle(["a"], []);
		const used = await w.pass();
		expect(used.instances[0]!.leases[0]!.lastUsedAt).not.toBe(at);
	});
});
