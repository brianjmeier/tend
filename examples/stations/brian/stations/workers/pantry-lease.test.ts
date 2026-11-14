
import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { requestTestKit, testClock } from "tend/testing";

import { createDatabases, DATABASE_WAIT_MS, PAUSE_GRACE_MS } from "./database";
import { DATABASE_ADAPTERS } from "./lib/database-adapters";
import { createDatabaseWrites } from "./lib/database-writes";
import { createLeaseMigrations } from "./lib/lease-migrations";
import type { WorkerTend } from "./lib/worker-delegation";
import type { SupabaseDriver } from "../pantry/kinds/supabase";
import type { StorageDriver } from "../pantry/kinds/storage";
import { createPantry, DEFAULT_POOL_SETTINGS, EMPTY_POOL, type PoolState } from "../pantry/pool";

const directories: string[] = [];
afterEach(async () => {
	await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const scratch = async (): Promise<string> => {
	const directory = await realpath(await mkdtemp(join(tmpdir(), "tend-pantry-lease-")));
	directories.push(directory);
	return directory;
};

const world = async () => {
	const clock = testClock({ startsAt: Date.parse("2026-10-02T10:00:00.000Z") });
	const kit = requestTestKit({ stations: ["workers", "pantry"], now: () => new Date(clock.now()).toISOString() });
	const clone = await scratch();
	const state = join(await scratch(), "state");
	await mkdir(state, { mode: 0o700 });
	await writeFile(join(clone, ".env"), "OPENAI_API_KEY=sk-mine\n");

	const started: string[] = [];
	const stopped: string[] = [];
	const driver: SupabaseDriver = {
		cliVersion: async () => "2.105.0",
		buildGolden: async (_workdir, project) => {
			started.push(project);
			return { image: "public.ecr.aws/supabase/postgres:17.6.1.132" };
		},
		cloneVolume: async () => {},
		diskFree: async () => 100e9,
		volumeBytes: async () => new Map(),
		bringUp: async (_workdir, project) => {
			started.push(project);
			return { needs: "full" as const, apiUrl: "http://127.0.0.1:55021", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55022/postgres", anonKey: "anon", serviceRoleKey: "service" };
		},
		stop: async (_workdir, project, { keepData }) => { stopped.push(`${project}${keepData ? "" : " --no-backup"}`); },
		pantryVolumes: async () => [],
		takeDown: async () => {},
		strays: async () => [],
		stopProject: async () => 0,
		boundPorts: async () => new Set(),
		activity: async () => ({ transactions: 0, connections: 0 }),
	};
	const storageRuns = new Set<string>();
	const storage: StorageDriver = {
		up: async (project) => { storageRuns.add(project); },
		down: async (project) => { storageRuns.delete(project); },
		running: async () => new Set(storageRuns),
	};
	let pool: PoolState = EMPTY_POOL;
	let minted = 0;
	const pantry = createPantry({
		store: { read: async () => structuredClone(pool), write: async (next) => { pool = structuredClone(next); } },
		driver,
		storage,
		preflight: async () => null,
		digest: async () => "digest",
		prepare: async () => {},
		reblock: async () => {},
		removeWorkdir: async () => {},
		workdirOf: (id) => `/pantry/${id}`,
		goldenWorkdirOf: (key) => `/pantry/golden/${key}`,
		foldersOnDisk: async () => [],
		goldenFoldersOnDisk: async () => [],
		workers: "workers",
		settings: DEFAULT_POOL_SETTINGS,
		newId: () => String(++minted),
		now: clock.now,
		memory: { ask: async () => ({ state: "admitted" }), withdraw: async () => {}, machines: async () => ({ hosts: [], unreachable: [] }) },
	});
	const pantryPass = async () => {
		await pantry.pass({ tend: { requests: kit.handle("pantry") }, ctx: { id: "pantry", ...kit.props("pantry"), signal: new AbortController().signal } });
		await pantry.settled();
	};

	let standing = [{ sessionId: "worker-a", station: "workers", cwd: clone, repository: "monorepo" }];
	const stand = (sessionId: string) => { standing = [...standing, { sessionId, station: "workers", cwd: clone, repository: "monorepo" }]; };
	const databases = createDatabases({
		adapters: DATABASE_ADAPTERS, agentShell: null,
		commandsOf: () => ({ run: async () => ({ exitCode: 0, stdout: "", stderr: "" }) }),
		waitMs: DATABASE_WAIT_MS,
		report: () => {},
		pantry: "pantry",
		workers: "workers",
		holderOf: async (sessionId) => standing.find((holder) => holder.sessionId === sessionId) ?? null,
		liveHolders: async () => standing.map((holder) => holder.sessionId),
		finishedHolders: async () => [],
		monitorHolders: async () => new Set(),
		ownCheckout: async () => { throw new Error("This fixture prepares no clone of its own."); },
		writes: createDatabaseWrites({ root: state }),
		leaseMigrations: createLeaseMigrations({ root: state }),
		sleep: async (ms) => { await clock.advance(ms); await pantryPass(); },
		now: clock.now,
		newId: () => String(++minted),
	});
	const archive = async (sessionId: string) => {
		await databases.release(kit.handle("workers"), sessionId);
		standing = standing.filter((holder) => holder.sessionId !== sessionId);
		await pantryPass();
	};
	const tend = { requests: kit.handle("workers"), sessions: { send: async () => {} } } as unknown as WorkerTend & { sessions: { send(): Promise<void> } };
	const loop = async (status: string) => {
		await databases.tick(tend, { ...kit.props("workers"), sessions: [{ id: "worker-a", alive: true, conversation: { status } }] });
		await pantryPass();
	};
	return { kit, tend, databases, archive, stand, started, stopped, loop, later: clock.advance, pool: () => pool, storage: () => [...storageRuns], env: () => readFile(join(clone, ".env"), "utf8") };
};

test("a Worker's database: Pantry starts one with the Worker as holder, the clone's .env carries the lease, and the archive gives it back", async () => {
	const w = await world();

	const answer = await w.databases.ask(w.tend, "worker-a", "worker-a name", "shared", "full");

	expect(answer).toMatchObject({ state: "ready", lease: "l-2", instance: "1", mode: "shared", configured: { file: ".env" } });
	expect(w.started).toEqual([expect.stringMatching(/^pantry-g-/), "pantry-1"]);
	expect(w.pool().instances).toMatchObject([{ id: "1", state: "ready" }]);
	expect(w.pool().leases).toMatchObject([{ id: "l-2", instance: "1", mode: "shared", holder: { station: "workers", sessionId: "worker-a" } }]);
	const leased = await w.env();
	expect(leased).toContain("OPENAI_API_KEY=sk-mine");
	expect(leased).toContain("# tend pantry lease l-2");
	expect(leased).toContain("SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:55022/postgres");
	expect(leased).toContain("SUPABASE_URL=http://127.0.0.1:55021");
	expect(leased).toContain("STORAGE_EMULATOR_HOST=http://127.0.0.1:55099");
	expect(w.storage()).toEqual(["pantry-1-gcs"]);

	await w.archive("worker-a");

	expect(w.storage()).toEqual([]);
	expect(w.pool().leases).toEqual([]);
	expect(w.pool().instances).toMatchObject([{ id: "1", dirty: true }]);
	expect(await w.env()).toBe("OPENAI_API_KEY=sk-mine\n");
});

test("two Workers standing in one checkout share one database and one file, and the file goes back only when the last one leaves", async () => {
	const w = await world();
	w.stand("worker-b");

	const first = await w.databases.ask(w.tend, "worker-a", "worker-a name", "shared", "full");
	expect(first).toMatchObject({ state: "ready", mode: "shared" });
	const leased = await w.env();
	expect(leased).toContain("# tend pantry lease l-2");

	const second = await w.databases.ask(w.tend, "worker-b", "worker-b name", "shared", "full");
	expect(second).toMatchObject({ state: "ready", mode: "shared" });
	expect(second.text).toContain("the database every Worker standing in this checkout uses");
	expect(await w.env()).toBe(leased);

	expect(w.started).toEqual([expect.stringMatching(/^pantry-g-/), "pantry-1"]);
	expect(w.pool().instances).toHaveLength(1);
	expect(w.pool().leases).toHaveLength(2);

	await w.archive("worker-a");
	expect(await w.env()).toBe(leased);
	expect(w.pool().leases).toMatchObject([{ instance: "1", holder: { sessionId: "worker-b" } }]);

	await w.archive("worker-b");
	expect(w.pool().leases).toEqual([]);
	expect(await w.env()).toBe("OPENAI_API_KEY=sk-mine\n");
});

test("a Worker that exits has its isolated database stopped after the grace, data kept, and started again when it comes back", async () => {
	const w = await world();
	expect(await w.databases.ask(w.tend, "worker-a", "worker-a name", "isolated", "full")).toMatchObject({ state: "ready", mode: "isolated", instance: "1" });

	await w.loop("exited");
	await w.later(PAUSE_GRACE_MS);
	await w.loop("exited");

	expect(w.stopped).toEqual(["pantry-1"]);
	expect(w.pool().instances).toMatchObject([{ id: "1", state: "stopped" }]);
	expect(w.pool().leases).toMatchObject([{ instance: "1", holder: { sessionId: "worker-a" } }]);
	expect(await w.env()).toContain("# tend pantry lease");

	await w.loop("running");
	await w.loop("running");

	expect(w.started).toEqual([expect.stringMatching(/^pantry-g-/), "pantry-1", "pantry-1"]);
	expect(w.pool().instances).toMatchObject([{ id: "1", state: "ready" }]);
});

test("a lease asked with storage none writes no STORAGE_EMULATOR_HOST, starts no fake GCS, and says GCS is not emulated", async () => {
	const w = await world();

	const answer = await w.databases.ask(w.tend, "worker-a", "worker-a name", "isolated", "full", { slot: "main", fresh: false, storage: "none" });

	expect(answer).toMatchObject({ state: "ready" });
	expect(answer.text).toContain("GCS is not emulated for this lease.");
	expect(await w.env()).not.toContain("STORAGE_EMULATOR_HOST");
	expect(w.storage()).toEqual([]);
});

test("the default lease names its fake GCS in the ready answer, and asking it again with storage none takes that fake GCS down", async () => {
	const w = await world();

	const first = await w.databases.ask(w.tend, "worker-a", "worker-a name", "isolated", "full");
	expect(first.text).toContain("GCS goes to this lease's fake GCS at http://127.0.0.1:55099 (STORAGE_EMULATOR_HOST in .env); ask with storage: \"none\" for runs that must reach real GCS.");
	expect(await w.env()).toContain("STORAGE_EMULATOR_HOST=http://127.0.0.1:55099");
	expect(w.storage()).toEqual(["pantry-1-gcs"]);

	const second = await w.databases.ask(w.tend, "worker-a", "worker-a name", "isolated", "full", { slot: "main", fresh: false, storage: "none" });

	expect(second).toMatchObject({ state: "ready", instance: "1" });
	expect(second.text).toContain("GCS is not emulated for this lease.");
	expect(await w.env()).not.toContain("STORAGE_EMULATOR_HOST");
	expect(w.storage()).toEqual([]);
});
