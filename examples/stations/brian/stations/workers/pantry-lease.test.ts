
import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { requestTestKit, testClock } from "tend/testing";

import { createDatabases, DATABASE_WAIT_MS } from "./database";
import { DATABASE_ADAPTERS } from "./lib/database-adapters";
import { createDatabaseWrites } from "./lib/database-writes";
import type { SupabaseDriver } from "../pantry/kinds/supabase";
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
	const driver: SupabaseDriver = {
		bringUp: async (_workdir, project) => {
			started.push(project);
			return { apiUrl: "http://127.0.0.1:55021", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55022/postgres", anonKey: "anon", serviceRoleKey: "service" };
		},
		stop: async () => {},
		strays: async () => [],
		stopProject: async () => 0,
	};
	let pool: PoolState = EMPTY_POOL;
	let minted = 0;
	const pantry = createPantry({
		store: { read: async () => structuredClone(pool), write: async (next) => { pool = structuredClone(next); } },
		driver,
		digest: async () => "digest",
		prepare: async () => {},
		removeWorkdir: async () => {},
		workdirOf: (id) => `/pantry/${id}`,
		workers: "workers",
		settings: DEFAULT_POOL_SETTINGS,
		newId: () => String(++minted),
		now: clock.now,
	});
	const pantryPass = async () => {
		await pantry.pass({ tend: { requests: kit.handle("pantry") }, ctx: { id: "pantry", ...kit.props("pantry") } });
		await pantry.settled();
	};

	let standing = [{ sessionId: "worker-a", station: "workers", cwd: clone, repository: "monorepo" }];
	const databases = createDatabases({
		adapters: DATABASE_ADAPTERS,
		waitMs: DATABASE_WAIT_MS,
		report: () => {},
		pantry: "pantry",
		workers: "workers",
		holderOf: async (sessionId) => standing.find((holder) => holder.sessionId === sessionId) ?? null,
		liveHolders: async () => standing.map((holder) => holder.sessionId),
		writes: createDatabaseWrites({ root: state }),
		sleep: async (ms) => { await clock.advance(ms); await pantryPass(); },
		now: clock.now,
		newId: () => String(++minted),
	});
	const archive = async (sessionId: string) => {
		await databases.release(kit.handle("workers"), sessionId);
		standing = standing.filter((holder) => holder.sessionId !== sessionId);
		await pantryPass();
	};
	return { kit, databases, archive, started, pool: () => pool, env: () => readFile(join(clone, ".env"), "utf8") };
};

test("a Worker's database: Pantry starts one with the Worker as holder, the clone's .env carries the lease, and the archive gives it back", async () => {
	const w = await world();

	const answer = await w.databases.ask(w.kit.handle("workers"), "worker-a", "worker-a name", "shared");

	expect(answer).toMatchObject({ state: "ready", lease: "l-2", instance: "1", mode: "shared", configured: { file: ".env" } });
	expect(w.started).toEqual(["pantry-1"]);
	expect(w.pool().instances).toMatchObject([{ id: "1", state: "ready" }]);
	expect(w.pool().leases).toMatchObject([{ id: "l-2", instance: "1", mode: "shared", holder: { station: "workers", sessionId: "worker-a" } }]);
	const leased = await w.env();
	expect(leased).toContain("OPENAI_API_KEY=sk-mine");
	expect(leased).toContain("# tend pantry lease l-2");
	expect(leased).toContain("SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:55022/postgres");
	expect(leased).toContain("SUPABASE_URL=http://127.0.0.1:55021");

	await w.archive("worker-a");

	expect(w.pool().leases).toEqual([]);
	expect(w.pool().instances).toMatchObject([{ id: "1", dirty: true }]);
	expect(await w.env()).toBe("OPENAI_API_KEY=sk-mine\n");
});
