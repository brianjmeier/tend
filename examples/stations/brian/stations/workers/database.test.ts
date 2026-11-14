
import { afterEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { requestTestKit, type RequestTestKit } from "tend/testing";

import { createDatabases, DATABASE_WAIT_MS, holderReleaseRefusal, refuseDatabaseDrift, type DatabaseHolder } from "./database";
import { DATABASE_ADAPTERS } from "./lib/database-adapters";
import { monorepo } from "./lib/database-adapters/monorepo";
import { configureClone, createDatabaseWrites, putClonesBack, type DatabaseWritesStore } from "./lib/database-writes";
import { createManagedWorkspaces } from "./lib/managed-workspaces";
import { DEFAULT_TIMEOUT_MS, type ManagedCommandRunner } from "./lib/managed-command";
import { leaseRequestId, type DatabaseConnect, type LeaseMode } from "./lib/pantry-protocol";
import { changedMigrations, migrationsDigestOf, migrationsIn } from "./lib/migrations-fingerprint";
import { createLeaseMigrations, type LeaseMigrationsStore } from "./lib/lease-migrations";
import type { WorkerTend } from "./lib/worker-delegation";
import { testClock } from "../../../../../packages/protocol/src/test-clock";
import { writePrivateJson } from "./lib/private-state";
import { createWorkspaceStorage } from "./lib/workspace-storage";

const CONNECT = { needs: "full" as const, apiUrl: "http://127.0.0.1:55021", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55022/postgres", anonKey: "anon", serviceRoleKey: "service" };

let directories: string[] = [];
afterEach(async () => {
	await Promise.all(directories.map((directory) => rm(directory, { recursive: true, force: true })));
	directories = [];
});

const isGone = async (path: string): Promise<boolean> => stat(path).then(() => false, () => true);

const scratch = async (): Promise<string> => {
	const directory = await realpath(await mkdtemp(join(tmpdir(), "tend-database-")));
	directories.push(directory);
	return directory;
};

const setup = async (holders: DatabaseHolder[] = [], cwd?: string, wrap: (store: DatabaseWritesStore) => DatabaseWritesStore = (store) => store, keep: (store: LeaseMigrationsStore) => LeaseMigrationsStore = (store) => store) => {
	const clock = testClock({ startsAt: 0 });
	const kit = requestTestKit({ stations: ["workers", "pantry", "backlog"], now: () => new Date(clock.now()).toISOString() });
	const clone = cwd ?? await scratch();
	await mkdir(join(clone, "node_modules"), { recursive: true });
	const state = join(await scratch(), "state");
	await mkdir(state, { mode: 0o700 });
	const rostered: DatabaseHolder[] = [{ sessionId: "worker-a", station: "workers", cwd: clone, repository: "monorepo" }, ...holders];
	let standing = [...rostered];
	const reported: string[] = [];
	const store = createDatabaseWrites({ root: state });
	const leaseMigrations = createLeaseMigrations({ root: state });
	let pantryStep: (kit: RequestTestKit) => Promise<void> = async () => {};
	let whileReadingHolders = async () => {};
	let ownCheckoutAt = "";
	let ownCheckoutNote = "";
	let ownCheckoutAsk: string | undefined;
	let ownCheckoutStep = async (sessionId: string): Promise<{ note: string }> => {
		const checkout = await scratch();
		await mkdir(join(checkout, "node_modules"));
		ownCheckoutAt = checkout;
		ownCheckoutNote = `You now stand in your own clone at ${checkout} (monorepo on main): ${clone} is shared with another Worker, and one .env points at one database. Run your work there.`;
		standing = standing.map((holder) => (holder.sessionId === sessionId ? { ...holder, cwd: checkout } : holder));
		return { note: ownCheckoutNote };
	};
	const finished = new Set<string>();
	const monitoring = new Set<string>();
	let minted = 0;
	const ran: { argv: readonly string[]; cwd: string | undefined; env: string; vars: Readonly<Record<string, string>> | undefined; pending: boolean; timeoutMs: number | undefined }[] = [];
	let runResult = { exitCode: 0, stdout: "", stderr: "" };
	let runSteps: { ms: number; exitCode: number; stderr: string }[] = [];
	let runGate: Promise<void> = Promise.resolve();
	const databases = createDatabases({
		adapters: DATABASE_ADAPTERS,
		agentShell: null,
		commandsOf: () => ({
			run: async (argv, options) => {
				const configure = kit.standing.find((request) => request.kind === "configure");
				ran.push({ argv, cwd: options?.cwd, env: await readFile(join(clone, ".env"), "utf8").catch(() => ""), vars: options?.env, pending: configure?.outcome.state === "pending", timeoutMs: options?.timeoutMs });
				await runGate;
				const step = runSteps.shift() ?? { ms: 0, exitCode: runResult.exitCode, stderr: runResult.stderr };
				const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
				if (step.ms > timeoutMs) {
					await clock.advance(timeoutMs);
					throw new Error(`${argv[0]} timed out after ${timeoutMs}ms.`);
				}
				await clock.advance(step.ms);
				return { exitCode: step.exitCode, stdout: "", stderr: step.stderr };
			},
		}),
		pantry: "pantry",
		workers: "workers",
		holderOf: async (sessionId) => standing.find((holder) => holder.sessionId === sessionId) ?? null,
		liveHolders: async () => { const holders = standing.map((holder) => holder.sessionId); await whileReadingHolders(); return holders; },
		finishedHolders: async () => [...finished],
		monitorHolders: async () => new Set(monitoring),
		ownCheckout: async (_tend, { sessionId }) => { ownCheckoutAsk = sessionId; return ownCheckoutStep(sessionId); },
		sleep: async (ms) => { await clock.advance(ms); await pantryStep(kit); },
		now: clock.now,
		newId: () => String(++minted),
		waitMs: 60_000,
		writes: wrap(store),
		leaseMigrations: keep(leaseMigrations),
		report: (line) => { reported.push(line); },
	});
	const mail: { id: string; body: string; delivery: "steer"; when: "now"; requestId: string }[] = [];
	const sent = new Map<string, string>();
	const send = async (message: { id: string; body: string; delivery: "steer"; when: "now"; requestId: string }) => {
		const previous = sent.get(`${message.id}/${message.requestId}`);
		if (previous !== undefined && previous !== message.body) throw new Error("The sessions.send request changed on retry.");
		if (previous !== undefined) return;
		sent.set(`${message.id}/${message.requestId}`, message.body);
		mail.push(message);
	};
	const jobs: Promise<unknown>[] = [];
	const manage = <T>(start: () => { result: Promise<T>; teardown(): void | Promise<void> }): Promise<T> => {
		const work = start();
		jobs.push(work.result.catch(() => undefined));
		return work.result;
	};
	const seeds = async () => {
		while (jobs.length > 0) await jobs.shift();
	};
	const gone = new Set<string>();
	const running = new Set<string>();
	const sessionAwait = async ({ session }: { session: { id: string; until: string } }) => ((session.until === "gone" ? gone : running).has(session.id) ? { kind: "session" } : { kind: "timeout" });
	const tend = { requests: kit.handle("workers"), sessions: { send, await: sessionAwait }, manage } as unknown as WorkerTend;
	let board: { id: string; alive: boolean; displayName?: string; conversation?: { status: string; revision?: number; backgroundTasks?: number } }[] = [];
	const tick = () => databases.tick(tend, { ...kit.props("workers"), sessions: board });
	const onBoard = (sessions: typeof board) => { board = sessions; };
	const leased = async (lease = "l-1") => {
		pantryStep = pantryServes("worker-a", lease);
		await databases.ask(tend, "worker-a", "worker-a name", "shared", "full");
	};
	const env = () => readFile(join(clone, ".env"), "utf8");
	let configures = 0;
	const configured = async (lease: string, connect: DatabaseConnect = CONNECT, mode: LeaseMode = "shared") => {
		const id = `configure-${lease}-${++configures}`;
		await kit.handle("pantry").open({ id, to: "workers", kind: "configure", input: { lease, mode, holder: { station: "workers", sessionId: "worker-a" }, connect } });
		await databases.configure(tend, kit.props("workers").requests);
		await seeds();
		return kit.standing.find((request) => request.id === id)!.outcome;
	};
	const held = async (holder = "worker-a") => (await store.list()).find((record) => record.holder === holder);
	const leave = (sessionId: string) => { standing = standing.filter((holder) => holder.sessionId !== sessionId); };
	const returnHolder = (sessionId: string) => { standing = [...standing, ...rostered.filter((holder) => holder.sessionId === sessionId)]; };
	const recordFixture = async (token: { kind: "legacy" } | { kind: "stored"; value: unknown }) => {
		const record = await held();
		if (record === undefined) throw new Error("Configure the clone before constructing its stored record fixture.");
		const { configurationToken: _token, ...legacy } = record;
		const stored = token.kind === "legacy" ? legacy : { ...legacy, configurationToken: token.value };
		await writePrivateJson(state, "database-writes.json", { version: 1, clones: [stored] });
		return createDatabaseWrites({ root: state });
	};
	let releaseRuns = () => {};
	const holdRuns = () => { runGate = new Promise((resolve) => { releaseRuns = resolve; }); return () => releaseRuns(); };
	return { monitor: (sessionId: string, holds: boolean) => { if (holds) monitoring.add(sessionId); else monitoring.delete(sessionId); }, goneFromTend: (sessionId: string) => { gone.add(sessionId); }, runningElsewhere: (sessionId: string) => { running.add(sessionId); }, finish: (sessionId: string) => { finished.add(sessionId); }, ran, seeds, holdRuns, scriptRuns: (...steps: { ms?: number; exitCode?: number; stderr?: string }[]) => { runSteps = steps.map((step) => ({ ms: step.ms ?? 0, exitCode: step.exitCode ?? 0, stderr: step.stderr ?? "" })); }, pantryPass: () => pantryStep(kit), failRuns: (stderr: string) => { runResult = { exitCode: 1, stdout: "", stderr }; }, kit, clone, databases, tend, tick, onBoard, mail, reported, leased, env, store, leaseMigrations, state, configured, leave, returnHolder, recordFixture, held, clock, later: clock.advance, playPantry: (step: typeof pantryStep) => { pantryStep = step; }, whileReadingHolders: (step: typeof whileReadingHolders) => { whileReadingHolders = step; }, ownCheckoutAt: () => ownCheckoutAt, ownCheckoutNote: () => ownCheckoutNote, ownCheckoutAsk: () => ownCheckoutAsk, playOwnCheckout: (step: typeof ownCheckoutStep) => { ownCheckoutStep = step; } };
};

const pantryServes = (session: string, leaseId = "l-1") => {
	let asked = false;
	return async (kit: RequestTestKit) => {
		const pantry = kit.handle("pantry");
		if (!asked) {
			await pantry.open({ id: `configure-${leaseId}`, to: "workers", kind: "configure", input: { lease: leaseId, mode: "shared", holder: { station: "workers", sessionId: session }, connect: CONNECT } });
			asked = true;
			return;
		}
		const [configured] = (await pantry.list({ id: `configure-${leaseId}` })).requests;
		const lease = kit.props("pantry").requests.find((request) => request.kind === "lease");
		if (configured?.outcome.state !== "settled" || lease === undefined) return;
		await pantry.settle({ id: lease.id, result: { lease: leaseId, instance: "i1", mode: "shared", needs: "full", connect: CONNECT, configured: configured.outcome.result } });
	};
};

const pantryServesFresh = () => {
	const leases = new Map<string, string>();
	return async (kit: RequestTestKit) => {
		const pantry = kit.handle("pantry");
		const lease = kit.props("pantry").requests.find((request) => request.kind === "lease" && request.outcome.state === "pending");
		if (lease === undefined) return;
		const key = `${lease.id}@${lease.openedAt}`;
		const known = leases.get(key);
		if (known === undefined) {
			const leaseId = `l-${leases.size + 1}`;
			leases.set(key, leaseId);
			await pantry.open({ id: `configure-${leaseId}`, to: "workers", kind: "configure", input: { lease: leaseId, mode: "isolated", holder: { station: "workers", sessionId: "worker-a" }, connect: CONNECT } });
			return;
		}
		const [configured] = (await pantry.list({ id: `configure-${known}` })).requests;
		if (configured === undefined || configured.outcome.state === "pending") return;
		await pantry.forget({ id: configured.id });
		if (configured.outcome.state === "refused") await pantry.settle({ id: lease.id, refusal: `Workers could not point the clone at its database: ${configured.outcome.refusal}` });
		else await pantry.settle({ id: lease.id, result: { lease: known, instance: "i1", mode: "isolated", needs: "auth", connect: CONNECT, configured: configured.outcome.result } });
	};
};

type Setup = Awaited<ReturnType<typeof setup>>;
const askFresh = (s: Setup) => s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "auth", { slot: "main", fresh: true, storage: "lease" });
const answered = async (s: Setup) => {
	await s.seeds();
	await s.pantryPass();
	await s.tick();
};

describe("seeding a fresh database", () => {
	const leaseAsks = (s: Setup) => s.kit.standing.filter((request) => request.kind === "lease");

	test("the monorepo's seed needs node_modules in the checkout and names bun install as the fix", () => {
		expect(monorepo.seed?.requires).toEqual({ path: "node_modules", fix: "Run bun install --frozen-lockfile in your checkout, then ask again." });
	});

	test("a fresh ask from a checkout with no node_modules is refused at once with the bun install fix, and opens no Pantry lease", async () => {
		const s = await setup();
		await rm(join(s.clone, "node_modules"), { recursive: true });
		s.playPantry(pantryServesFresh());
		await expect(askFresh(s)).rejects.toThrow("Run bun install --frozen-lockfile in your checkout, then ask again.");
		expect(leaseAsks(s)).toEqual([]);
		expect(s.ran).toEqual([]);
	});

	test("a fresh named ask from a checkout with no node_modules is refused the same way", async () => {
		const s = await setup();
		await rm(join(s.clone, "node_modules"), { recursive: true });
		await expect(s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "db", { slot: "p2", fresh: true, storage: "lease" })).rejects.toThrow("Run bun install --frozen-lockfile in your checkout, then ask again.");
		expect(leaseAsks(s)).toEqual([]);
	});

	test("a fresh ask from a checkout with node_modules opens its Pantry lease", async () => {
		const s = await setup();
		const release = s.holdRuns();
		expect(await askFresh(s)).toMatchObject({ state: "waiting" });
		expect(leaseAsks(s).map((request) => request.input)).toMatchObject([{ fresh: true, needs: "auth" }]);
		release();
	});

	test("an ask that is not fresh opens its Pantry lease from a checkout with no node_modules, since no seed runs", async () => {
		const s = await setup();
		await rm(join(s.clone, "node_modules"), { recursive: true });
		s.playPantry(pantryServes("worker-a"));
		expect(await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "full")).toMatchObject({ state: "ready" });
		expect(s.ran).toEqual([]);
	});

	test("the monorepo's seed gets ten minutes, and a seed that takes a minute ends ready", async () => {
		expect(monorepo.seed?.timeoutMs).toBe(10 * 60_000);
		const s = await setup();
		await s.tend.requests.open({ id: leaseRequestId("isolated", "worker-a"), to: "pantry", kind: "lease", input: { kind: "supabase", source: join(s.clone, "supabase"), mode: "isolated", needs: "auth", slot: "main", fresh: true, holder: { station: "workers", sessionId: "worker-a" } } });
		s.scriptRuns({ ms: 60_000 });
		expect(await s.configured("l-1", CONNECT, "isolated")).toMatchObject({ state: "settled", result: { file: ".env" } });
		expect(s.ran.map((run) => run.timeoutMs)).toEqual([10 * 60_000]);
	});

	test("the asking call answers waiting at once while the seed runs, and the Worker later gets exactly one ready mail", async () => {
		const s = await setup();
		const release = s.holdRuns();
		s.playPantry(pantryServesFresh());
		const asked = s.clock.now();
		const answer = await askFresh(s);
		expect(answer).toEqual({ state: "waiting", text: expect.stringContaining("Workers is seeding your database") });
		expect(s.clock.now() - asked).toBeLessThan(10_000);
		expect(s.mail).toEqual([]);
		await s.tick();
		expect(s.ran).toHaveLength(1);
		release();
		await answered(s);
		await s.tick();
		expect(s.mail.map((message) => message.body)).toEqual([expect.stringMatching(/^Pantry: your database is ready\. Database ready \(isolated, full\): \.env now points at /)]);
	});

	test("a fresh main lease writes .env and mails ready only once its seed has finished, and the mail says it is seeded", async () => {
		const s = await setup();
		const release = s.holdRuns();
		s.playPantry(pantryServesFresh());
		await askFresh(s);
		await s.tick();
		expect(s.ran).toHaveLength(1);
		expect(s.ran[0]!.vars).toMatchObject({ SUPABASE_DB_URL: CONNECT.dbUrl, SUPABASE_URL: CONNECT.apiUrl });
		expect(await isGone(join(s.clone, ".env"))).toBe(true);
		expect(await s.held()).toBeUndefined();
		expect(s.mail).toEqual([]);
		release();
		await answered(s);
		await s.tick();
		expect(await s.env()).toContain(`SUPABASE_DB_URL=${CONNECT.dbUrl}`);
		expect(s.mail.map((message) => message.body)).toEqual([expect.stringContaining("Seeded with bun run db:seed; do not seed it again.")]);
	});

	test("a seed that fails once and then succeeds runs again on the same database and ends ready, with one mail", async () => {
		const s = await setup();
		s.playPantry(pantryServesFresh());
		s.scriptRuns({ ms: 5_000, exitCode: 1, stderr: "deadlock detected" }, { ms: 30_000 });
		expect(await askFresh(s)).toMatchObject({ state: "waiting" });
		await answered(s);
		expect(s.ran.map((run) => run.cwd)).toEqual([s.clone, s.clone]);
		expect(s.ran[1]!.vars).toMatchObject({ SUPABASE_DB_URL: CONNECT.dbUrl });
		expect(s.mail.map((message) => message.body)).toEqual([expect.stringMatching(/^Pantry: your database is ready\. .*Seeded with bun run db:seed; do not seed it again\.$/)]);
		expect(await s.env()).toContain(`SUPABASE_DB_URL=${CONNECT.dbUrl}`);
	});

	test("a seed that fails twice ends in one failure mail that names the retry, and .env keeps the database the Worker held", async () => {
		const s = await setup();
		expect(await s.configured("l-0")).toMatchObject({ state: "settled" });
		const before = await s.env();
		s.playPantry(pantryServesFresh());
		s.failRuns("relation \"users\" does not exist");
		await askFresh(s);
		await answered(s);
		expect(s.ran).toHaveLength(2);
		expect(s.mail.map((message) => message.body)).toEqual([expect.stringMatching(/^Pantry could not give you a database: .*The seed \(bun run db:seed\) failed again after one retry on the same database: .*relation "users" does not exist/)]);
		expect(await s.env()).toBe(before);
	});

	test("every answer Pantry gives a Worker reaches it, however many it gave before under the same lease (brisk-panther)", async () => {
		const s = await setup();
		s.playPantry(pantryServesFresh());
		s.failRuns("/bin/sh timed out after 15000ms.");
		await askFresh(s);
		await answered(s);
		expect(await askFresh(s)).toMatchObject({ state: "waiting" });
		await answered(s);
		expect(s.mail.map((message) => message.body)).toEqual([expect.stringContaining("could not give you a database"), expect.stringContaining("could not give you a database")]);
		for (let round = 0; round < 2; round += 1) {
			s.scriptRuns({});
			expect(await askFresh(s)).toMatchObject({ state: "waiting" });
			await answered(s);
		}
		expect(s.mail.map((message) => message.body)).toEqual([
			expect.stringContaining("could not give you a database"),
			expect.stringContaining("could not give you a database"),
			expect.stringContaining("your database is ready"),
			expect.stringContaining("your database is ready"),
		]);
		expect(s.reported.filter((line) => line.startsWith("could not"))).toEqual([]);
	});
});

describe("a fresh build whose migrations change under it (R-667)", () => {
	const MIGRATION = "20261113143959_org_admins.sql";
	const REBUILDING = "Your migrations changed since the database started building, so Workers is building it again from the current ones.";
	const leaseAsks = (s: Setup) => s.kit.standing.filter((request) => request.kind === "lease");
	const releases = (s: Setup) => s.kit.standing.filter((request) => request.kind === "release");
	const migrate = async (s: Setup, name: string, sql: string) => {
		await mkdir(join(s.clone, "supabase", "migrations"), { recursive: true });
		await writeFile(join(s.clone, "supabase", "migrations", name), sql);
	};
	const pantryReleases = async (kit: RequestTestKit) => {
		const pantry = kit.handle("pantry");
		const pending = kit.props("pantry").requests.filter((request) => request.outcome.state === "pending");
		for (const release of pending.filter((request) => request.kind === "release")) {
			for (const lease of pending.filter((request) => request.kind === "lease")) await pantry.settle({ id: lease.id, refusal: "Its holder released its databases before one was ready." });
			await pantry.settle({ id: release.id, result: { released: [] } });
		}
	};
	const releasingThen = (serve: (kit: RequestTestKit) => Promise<void>) => async (kit: RequestTestKit) => {
		await pantryReleases(kit);
		await serve(kit);
	};

	test("the fingerprint changes when one file's content changes under the same name, and not when nothing does", async () => {
		const s = await setup();
		await migrate(s, MIGRATION, "create table a();");
		await migrate(s, "20261101000000_base.sql", "create schema private;");
		const supabase = join(s.clone, "supabase");
		const first = await migrationsIn(supabase);
		expect(await migrationsIn(supabase)).toEqual(first);
		expect(changedMigrations(first, await migrationsIn(supabase))).toEqual([]);
		await migrate(s, MIGRATION, "create table a(); create function public.mutate_processing_unit_ownership();");
		const second = await migrationsIn(supabase);
		expect(Object.keys(second).sort()).toEqual(Object.keys(first).sort());
		expect(changedMigrations(first, second)).toEqual([MIGRATION]);
	});

	test("a fresh re-ask after a migration changed while the request was pending withdraws it and opens a new one from the current migrations", async () => {
		const s = await setup();
		await migrate(s, MIGRATION, "create table a();");
		expect(await askFresh(s)).toMatchObject({ state: "waiting" });
		const [first] = leaseAsks(s);
		await migrate(s, MIGRATION, "create table a(); create function public.mutate_processing_unit_ownership();");
		expect(await askFresh(s)).toEqual({ state: "waiting", text: expect.stringContaining(REBUILDING) });
		expect(releases(s).map((request) => request.input)).toEqual([{ holder: "worker-a", slot: "main" }]);
		s.playPantry(pantryReleases);
		await s.later(1_000);
		await s.pantryPass();
		await s.tick();
		const asks = leaseAsks(s);
		expect(asks).toHaveLength(1);
		expect(asks[0]!.outcome.state).toBe("pending");
		expect(asks[0]!.openedAt).not.toBe(first!.openedAt);
		expect(asks[0]!.input).toMatchObject({ fresh: true, migrationsDigest: migrationsDigestOf(await migrationsIn(join(s.clone, "supabase"))) });
		expect((asks[0]!.input as { migrationsDigest: unknown }).migrationsDigest).not.toEqual((first!.input as { migrationsDigest: unknown }).migrationsDigest);
		expect(s.mail).toEqual([]);
	});

	test("the same fresh re-ask with no migration changed joins the request already standing", async () => {
		const s = await setup();
		await migrate(s, MIGRATION, "create table a();");
		const first = await askFresh(s);
		const again = await askFresh(s);
		expect(again).toEqual(first);
		expect(leaseAsks(s)).toHaveLength(1);
		expect(releases(s)).toEqual([]);
	});

	test("a re-ask after a migration changed while the database seeds waits for the seed, then builds again and mails ready once, from the current migrations", async () => {
		const s = await setup();
		await migrate(s, MIGRATION, "create table a();");
		const release = s.holdRuns();
		s.playPantry(releasingThen(pantryServesFresh()));
		expect(await askFresh(s)).toEqual({ state: "waiting", text: expect.stringContaining("Workers is seeding your database") });
		await migrate(s, MIGRATION, "create table a(); create function public.mutate_processing_unit_ownership();");
		expect(await askFresh(s)).toEqual({ state: "waiting", text: expect.stringContaining(REBUILDING) });
		expect(releases(s)).toEqual([]);
		release();
		await answered(s);
		await s.later(1_000);
		await answered(s);
		await answered(s);
		await answered(s);
		expect(s.ran).toHaveLength(2);
		expect(s.mail.map((message) => message.body)).toEqual([expect.stringMatching(/^Pantry: your database is ready\. Database ready /)]);
	});

	test("a fresh lease that settles after its migrations changed underneath it names the changed file instead of a plain ready", async () => {
		const s = await setup();
		await migrate(s, MIGRATION, "create table a();");
		const release = s.holdRuns();
		s.playPantry(pantryServesFresh());
		await askFresh(s);
		await migrate(s, MIGRATION, "create table a(); create function public.mutate_processing_unit_ownership();");
		release();
		await answered(s);
		await s.tick();
		expect(s.mail.map((message) => message.body)).toEqual([expect.stringContaining(MIGRATION)]);
		expect(s.mail[0]!.body).not.toMatch(/^Pantry: your database is ready\. Database ready/);
	});
});

describe("a fresh ask from a checkout with many migrations (R-671)", () => {
	const MIGRATION = "20261113143959_org_admins.sql";
	const CHANGED = "Your migrations changed since the database started building, so Workers is building it again from the current ones.";
	const leaseAsks = (s: Setup) => s.kit.standing.filter((request) => request.kind === "lease");
	const migrate = async (s: Setup, name: string, sql: string) => {
		await mkdir(join(s.clone, "supabase", "migrations"), { recursive: true });
		await writeFile(join(s.clone, "supabase", "migrations", name), sql);
	};
	const forgetful = (store: LeaseMigrationsStore): LeaseMigrationsStore => ({ ...store, of: async () => undefined });

	test("the lease request for 700 migrations stays under the 16 KiB request-input cap", async () => {
		const s = await setup();
		for (let index = 0; index < 700; index += 1) await migrate(s, `2026${String(index).padStart(10, "0")}_migration_with_a_long_descriptive_name_${index}.sql`, `create table t${index}();`);
		const release = s.holdRuns();
		expect(await askFresh(s)).toMatchObject({ state: "waiting" });
		const [lease] = leaseAsks(s);
		expect(Buffer.byteLength(JSON.stringify(lease!.input))).toBeLessThan(16 * 1024);
		release();
	});

	test("Workers keeps the per-file map for a pending fresh lease, and drops it once the lease settles", async () => {
		const s = await setup();
		await migrate(s, MIGRATION, "create table a();");
		s.playPantry(pantryServesFresh());
		await askFresh(s);
		expect(await s.leaseMigrations.list()).toHaveLength(1);
		await answered(s);
		await s.tick();
		expect(s.mail.map((message) => message.body)).toEqual([expect.stringContaining("your database is ready")]);
		expect(await s.leaseMigrations.list()).toEqual([]);
	});

	test("the kept map is dropped once Pantry refuses the lease", async () => {
		const s = await setup();
		await migrate(s, MIGRATION, "create table a();");
		const release = s.holdRuns();
		await askFresh(s);
		const [lease] = leaseAsks(s);
		await s.kit.handle("pantry").settle({ id: lease!.id, refusal: "No room." });
		await s.tick();
		expect(await s.leaseMigrations.list()).toEqual([]);
		release();
	});

	test("with the kept map missing, a changed digest still rebuilds, and a lease settled from older migrations says they changed", async () => {
		const s = await setup([], undefined, undefined, forgetful);
		await migrate(s, MIGRATION, "create table a();");
		expect(await askFresh(s)).toMatchObject({ state: "waiting" });
		await migrate(s, MIGRATION, "create table a(); create function public.mutate_processing_unit_ownership();");
		expect(await askFresh(s)).toEqual({ state: "waiting", text: expect.stringContaining(CHANGED) });

		const settled = await setup([], undefined, undefined, forgetful);
		await migrate(settled, MIGRATION, "create table a();");
		const release = settled.holdRuns();
		settled.playPantry(pantryServesFresh());
		await askFresh(settled);
		await migrate(settled, MIGRATION, "create table a(); drop table a;");
		release();
		await answered(settled);
		await settled.tick();
		expect(settled.mail.map((message) => message.body)).toEqual([expect.stringContaining("This database was built from older migrations: your migrations changed in your checkout after it started building")]);
	});

	test("a pending lease opened before R-671, carrying the whole migrations map, still names the changed file", async () => {
		const s = await setup();
		await migrate(s, MIGRATION, "create table a();");
		const source = join(s.clone, "supabase");
		const release = s.holdRuns();
		await s.tend.requests.open({ id: leaseRequestId("isolated", "worker-a"), to: "pantry", kind: "lease", input: { kind: "supabase", source, mode: "isolated", needs: "auth", slot: "main", fresh: true, holder: { station: "workers", sessionId: "worker-a", name: "worker-a name" }, migrations: await migrationsIn(source) } });
		expect(await askFresh(s)).toMatchObject({ state: "waiting" });
		expect(s.kit.standing.filter((request) => request.kind === "release")).toEqual([]);
		await migrate(s, MIGRATION, "create table a(); drop table a;");
		const [lease] = leaseAsks(s);
		await s.kit.handle("pantry").settle({ id: lease!.id, result: { lease: "l-1", instance: "i1", mode: "isolated", needs: "auth", connect: CONNECT, configured: null } });
		await s.tick();
		expect(s.mail.map((message) => message.body)).toEqual([expect.stringContaining(`This database was built from older migrations: ${MIGRATION} changed`)]);
		release();
	});
});

describe("asking for a database", () => {
	test("the call opens one lease for the Worker's clone, configures the clone itself while it waits, and answers with the URLs", async () => {
		const s = await setup();
		s.playPantry(pantryServes("worker-a"));
		const answer = await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "full");
		expect(answer).toMatchObject({ state: "ready", lease: "l-1", mode: "shared", configured: { file: ".env" } });
		expect(answer.text).toBe("Database ready (shared, full): .env now points at postgresql://postgres:postgres@127.0.0.1:55022/postgres (API http://127.0.0.1:55021). GCS is not emulated for this lease. This is the shared database every Worker on this schema uses; it keeps what earlier work migrated or seeded. Ask with fresh: true for a clean one.");
		expect(await readFile(join(s.clone, ".env"), "utf8")).toContain("SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:55022/postgres");
		expect(s.kit.standing.filter((request) => request.kind === "lease")).toEqual([]);
	});

	test("the lease names the clone's supabase directory, the mode, the holder and the storage its repository runs beside the database, under one id per holder and mode", async () => {
		const s = await setup();
		const seen: unknown[] = [];
		s.playPantry(async (kit) => {
			const [lease] = kit.props("pantry").requests;
			seen.push(lease);
			await kit.handle("pantry").settle({ id: lease!.id, refusal: "Pantry runs its 15 databases." });
		});
		await expect(s.databases.ask(s.tend, "worker-a", "worker-a name", "isolated", "full")).rejects.toThrow("Pantry runs its 15 databases.");
		expect(seen[0]).toMatchObject({ id: leaseRequestId("isolated", "worker-a"), to: "pantry", kind: "lease", input: { kind: "supabase", source: join(s.clone, "supabase"), mode: "isolated", holder: { station: "workers", sessionId: "worker-a" }, storage: { compose: join(s.clone, "docker-compose.fake-gcs.yml"), service: "fake-gcs", port: 4443, advertise: { service: "fake-gcs-backend" } } } });
	});

	test("a caller with no checkout, or a repository with no adapter, is refused before anything is asked", async () => {
		const s = await setup([{ sessionId: "tend-worker", station: "workers", cwd: "/clones/tend", repository: "tend" }, { sessionId: "shared-worker", station: "workers", cwd: "/home/me/dev/monorepo" }]);
		await expect(s.databases.ask(s.tend, "stranger", "stranger name", "shared", "full")).rejects.toThrow("Only a Worker standing in a checkout here asks for a database.");
		await expect(s.databases.ask(s.tend, "tend-worker", "tend-worker name", "shared", "full")).rejects.toThrow("No database adapter for repository tend");
		await expect(s.databases.ask(s.tend, "shared-worker", "shared-worker name", "shared", "full")).rejects.toThrow("This checkout is not one of Tend's managed clones");
		expect(s.kit.standing).toEqual([]);
	});

	test("a clone another standing Worker holds a database in stands the asker in a clone of its own, and the lease names that clone", async () => {
		const clone = await scratch();
		const s = await setup([{ sessionId: "worker-b", station: "workers", cwd: clone, repository: "monorepo" }], clone);
		await configureClone(s.store, "worker-b", s.clone, monorepo, "l-9", CONNECT, "isolated", s.clock.now, () => "b-token");
		const serve = pantryServes("worker-a");
		const seen: unknown[] = [];
		s.playPantry(async (kit) => {
			const lease = kit.props("pantry").requests.find((request) => request.kind === "lease");
			if (lease !== undefined && seen.length === 0) seen.push(lease);
			await serve(kit);
		});
		const answer = await s.databases.ask(s.tend, "worker-a", "worker-a name", "isolated", "full");
		expect(s.ownCheckoutAsk()).toBe("worker-a");
		expect(seen[0]).toMatchObject({ input: { source: join(s.ownCheckoutAt(), "supabase"), mode: "isolated" } });
		expect(answer).toMatchObject({ state: "ready" });
		expect(answer.text.startsWith(s.ownCheckoutNote())).toBe(true);
	});

	test("a route that cannot prepare a clone is the refusal the Worker hears, untouched", async () => {
		const clone = await scratch();
		const s = await setup([{ sessionId: "worker-b", station: "workers", cwd: clone, repository: "monorepo" }], clone);
		await configureClone(s.store, "worker-b", s.clone, monorepo, "l-9", CONNECT, "isolated", s.clock.now, () => "b-token");
		s.playOwnCheckout(async () => { throw new Error("That checkout has uncommitted changes, and a clone of your own is cloned from origin, so it cannot carry them. Commit or push them, then call database again."); });
		await expect(s.databases.ask(s.tend, "worker-a", "worker-a name", "isolated", "full")).rejects.toThrow("That checkout has uncommitted changes, and a clone of your own is cloned from origin, so it cannot carry them. Commit or push them, then call database again.");
		expect(s.kit.props("pantry").requests).toEqual([]);
	});

	test("a second Worker in a checkout whose record is shared is admitted at the ask and reuses the file", async () => {
		const clone = await scratch();
		const s = await setup([{ sessionId: "worker-b", station: "workers", cwd: clone, repository: "monorepo" }], clone);
		await configureClone(s.store, "worker-b", s.clone, monorepo, "l-9", CONNECT, "shared", s.clock.now, () => "b-token");
		const before = await s.env();
		s.playPantry(pantryServes("worker-a"));
		const answer = await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "full");
		expect(answer).toMatchObject({ state: "ready", mode: "shared", configured: { file: ".env" } });
		expect(answer.text).toBe("Database ready (shared, full): .env already points at postgresql://postgres:postgres@127.0.0.1:55022/postgres (API http://127.0.0.1:55021) — the database every Worker standing in this checkout uses. GCS is not emulated for this lease. This is the shared database every Worker on this schema uses; it keeps what earlier work migrated or seeded. Ask with fresh: true for a clean one.");
		expect(await s.env()).toBe(before);
		expect(await s.store.of(s.clone)).toMatchObject({ holders: [{ sessionId: "worker-b", lease: "l-9" }, { sessionId: "worker-a", lease: "l-1" }] });
		expect(s.kit.standing.filter((request) => request.kind === "lease")).toEqual([]);
	});

	test("a shared database says it is every Worker's on this schema and keeps earlier work", async () => {
		const s = await setup();
		s.playPantry(pantryServes("worker-a"));
		const answer = await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "full");
		expect(answer.text).toContain("This is the shared database every Worker on this schema uses; it keeps what earlier work migrated or seeded. Ask with fresh: true for a clean one.");
	});

	test("named leases reach Pantry as distinct isolated requests, a fresh main ask raises its needs to the seed's, and neither stands the Worker elsewhere", async () => {
		const s = await setup();
		s.playPantry(async (kit) => {
			for (const lease of kit.props("pantry").requests.filter((request) => request.kind === "lease" && request.outcome.state === "pending")) await kit.handle("pantry").settle({ id: lease.id, refusal: "Pantry runs its 15 databases." });
		});
		const opened: { id: string; input: unknown }[] = [];
		const open = s.tend.requests.open;
		s.tend.requests.open = async (request) => { opened.push({ id: String(request.id), input: request.input }); return open(request); };
		await expect(s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "full", { slot: "a", fresh: false, storage: "lease" })).rejects.toThrow("Pantry runs its 15 databases.");
		await expect(s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "full", { slot: "b", fresh: false, storage: "lease" })).rejects.toThrow("Pantry runs its 15 databases.");
		await expect(s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "db", { slot: "main", fresh: true, storage: "lease" })).rejects.toThrow("Pantry runs its 15 databases.");
		expect(opened.map((request) => request.id)).toEqual([leaseRequestId("isolated", "worker-a", "a"), leaseRequestId("isolated", "worker-a", "b"), leaseRequestId("isolated", "worker-a")]);
		expect(new Set(opened.map((request) => request.id)).size).toBe(3);
		expect(opened.map((request) => request.input)).toMatchObject([{ mode: "isolated", slot: "a", fresh: false }, { mode: "isolated", slot: "b", fresh: false }, { mode: "isolated", slot: "main", fresh: true, needs: "auth" }]);
		expect(s.ownCheckoutAsk()).toBeUndefined();
	});

	test("a named lease answers with its own env file and leaves .env pointing at the main database", async () => {
		const s = await setup();
		await s.leased();
		const before = await s.env();
		s.playPantry(async (kit) => {
			const lease = kit.props("pantry").requests.find((request) => request.kind === "lease" && request.outcome.state === "pending");
			if (lease !== undefined) await kit.handle("pantry").settle({ id: lease.id, result: { lease: "l-2", instance: "i2", mode: "isolated", needs: "db", connect: { needs: "db", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55122/postgres" }, configured: null } });
		});
		const answer = await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "db", { slot: "a", fresh: false, storage: "lease" });
		expect(answer).toMatchObject({ state: "ready", lease: "l-2", slot: "a", configured: null });
		expect(answer.text).toBe("Database a ready (isolated, db) at postgresql://postgres:postgres@127.0.0.1:55122/postgres. GCS is not emulated for this lease. Its keys are in .pantry/a.env (git-ignored); your .env stays on your main database, so load that file for what you run against this one: set -a; . ./.pantry/a.env; set +a");
		expect(await readFile(join(s.clone, ".pantry", "a.env"), "utf8")).toContain("SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:55122/postgres\n");
		expect(await s.env()).toBe(before);
	});

	test("a second ask on one lease waits on the first, while another lease asks at once", async () => {
		const s = await setup();
		s.playPantry(async () => {});
		await s.tend.requests.open({ id: leaseRequestId("isolated", "worker-a", "a"), to: "pantry", kind: "lease", input: {} });
		expect(await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "db", { slot: "a", fresh: false, storage: "lease" })).toMatchObject({ state: "waiting" });
		const opened: string[] = [];
		const open = s.tend.requests.open;
		s.tend.requests.open = async (request) => { opened.push(String(request.id)); return open(request); };
		await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "db", { slot: "b", fresh: false, storage: "lease" });
		expect(opened).toEqual([leaseRequestId("isolated", "worker-a", "b")]);
	});

	test("what a Worker needs reaches Pantry as it asked, and a database with no API answers without one", async () => {
		const s = await setup();
		const seen: unknown[] = [];
		s.playPantry(async (kit) => {
			const lease = kit.props("pantry").requests.find((request) => request.kind === "lease");
			if (lease === undefined) return;
			seen.push(lease.input);
			await kit.handle("pantry").open({ id: "configure-l-1", to: "workers", kind: "configure", input: { lease: "l-1", mode: "isolated", holder: { station: "workers", sessionId: "worker-a" }, connect: { needs: "db", dbUrl: CONNECT.dbUrl } } });
			const [configured] = (await kit.handle("pantry").list({ id: "configure-l-1" })).requests;
			if (configured?.outcome.state !== "settled") return;
			await kit.handle("pantry").settle({ id: lease.id, result: { lease: "l-1", instance: "i1", mode: "isolated", needs: "db", connect: { needs: "db", dbUrl: CONNECT.dbUrl }, configured: configured.outcome.result } });
		});
		const answer = await s.databases.ask(s.tend, "worker-a", "worker-a name", "isolated", "db");
		expect(seen[0]).toMatchObject({ mode: "isolated", needs: "db" });
		expect(answer.text).toBe("Database ready (isolated, db): .env now points at postgresql://postgres:postgres@127.0.0.1:55022/postgres. GCS is not emulated for this lease.");
		expect(await s.env()).not.toContain("SUPABASE_URL=");
	});

	test("in a shared checkout a need its database already offers lands on it; a stronger need stands the Worker in a clone of its own", async () => {
		const clone = await scratch();
		const s = await setup([{ sessionId: "worker-b", station: "workers", cwd: clone, repository: "monorepo" }], clone);
		await configureClone(s.store, "worker-b", s.clone, monorepo, "l-9", CONNECT, "shared", s.clock.now, () => "b-token");
		const seen: unknown[] = [];
		const serve = pantryServes("worker-a");
		s.playPantry(async (kit) => {
			const lease = kit.props("pantry").requests.find((request) => request.kind === "lease");
			if (lease !== undefined && seen.length === 0) seen.push(lease.input);
			await serve(kit);
		});
		expect(await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "db")).toMatchObject({ state: "ready" });
		expect(seen[0]).toMatchObject({ source: join(s.clone, "supabase"), needs: "full" });
		expect(s.ownCheckoutAsk()).toBeUndefined();

		const weaker = await scratch();
		const t = await setup([{ sessionId: "worker-b", station: "workers", cwd: weaker, repository: "monorepo" }], weaker);
		await configureClone(t.store, "worker-b", t.clone, monorepo, "l-9", { needs: "db", dbUrl: CONNECT.dbUrl }, "shared", t.clock.now, () => "b-token");
		t.playPantry(pantryServes("worker-a"));
		await t.databases.ask(t.tend, "worker-a", "worker-a name", "shared", "auth");
		expect(t.ownCheckoutAsk()).toBe("worker-a");
	});

	test("a record a Worker left behind does not hold the clone that Worker has since moved out of", async () => {
		const clone = await scratch();
		const elsewhere = await scratch();
		const s = await setup([{ sessionId: "worker-b", station: "workers", cwd: elsewhere, repository: "monorepo" }], clone);
		await configureClone(s.store, "worker-b", s.clone, monorepo, "l-9", CONNECT, "shared", s.clock.now, () => "b-token");
		s.playPantry(pantryServes("worker-a"));
		expect(await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "full")).toMatchObject({ state: "ready" });
		expect(s.kit.props("pantry").requests.filter((request) => request.kind === "lease")).toEqual([]);
	});

	test("a second call whose derived mode flipped while the first still waits does not open a second request", async () => {
		const s = await setup();
		expect(await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "full")).toMatchObject({ state: "waiting" });
		expect(await s.databases.ask(s.tend, "worker-a", "worker-a name", "isolated", "full")).toEqual({ state: "waiting", text: expect.stringContaining("Still waiting for Pantry") });
		expect(s.kit.props("pantry").requests).toHaveLength(1);
	});

	test("a call that waits too long answers that it is still waiting and keeps its place; the answer that comes later is mailed", async () => {
		const s = await setup();
		const answer = await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "full");
		expect(answer).toEqual({ state: "waiting", text: expect.stringContaining("you will get a message when your database is ready") });
		expect(s.kit.props("pantry").requests).toHaveLength(1);
		expect(await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "full")).toEqual({ state: "waiting", text: expect.stringContaining("Still waiting for Pantry") });
		expect(s.kit.props("pantry").requests).toHaveLength(1);
		const [lease] = s.kit.props("pantry").requests;
		await s.kit.handle("pantry").settle({ id: lease!.id, result: { lease: "l-1", instance: "i1", mode: "shared", needs: "full", connect: CONNECT, configured: { file: ".env", keys: ["SUPABASE_DB_URL"] } } });
		await s.tick();
		expect(s.mail).toEqual([{ id: "worker-a", body: expect.stringMatching(/your database is ready\. Database ready \(shared, full\): \.env now points at /), delivery: "steer", when: "now", requestId: expect.stringMatching(/^pantry-/) }]);
		expect(s.kit.props("workers").asked.filter((request) => request.kind === "lease")).toEqual([]);
	});

	test("the call answers within a minute, under the agent's tool timeout", () => {
		expect(DATABASE_WAIT_MS).toBeLessThan(60_000);
	});

	test("a call that runs out of time says what Pantry is waiting on", async () => {
		const s = await setup();
		const disk = "waiting for disk: 12.8 GB free, Pantry keeps 15.0 GB free; it gives up after 10 minutes";
		s.playPantry(async (kit) => {
			const [lease] = kit.props("pantry").requests;
			if (lease !== undefined) await kit.handle("pantry").progress({ id: lease.id, note: disk });
		});
		const answer = await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "full");
		expect(answer).toEqual({ state: "waiting", text: expect.stringContaining(`Pantry is ${disk}.`) });
		expect(answer.text).toContain("waiting for disk: 12.8 GB free");
		expect(answer.text).not.toContain("still starting or waiting for room");
		expect(await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "full")).toEqual({ state: "waiting", text: expect.stringContaining(`Pantry is ${disk}.`) });
	});

	test("standing in a clone of its own counts against the same wait", async () => {
		const clone = await scratch();
		const s = await setup([{ sessionId: "worker-b", station: "workers", cwd: clone, repository: "monorepo" }], clone);
		await configureClone(s.store, "worker-b", s.clone, monorepo, "l-9", CONNECT, "isolated", s.clock.now, () => "b-token");
		s.playOwnCheckout(async () => {
			await s.later(60_000);
			return { note: "You now stand in your own clone." };
		});
		const answer = await s.databases.ask(s.tend, "worker-a", "worker-a name", "isolated", "full");
		expect(answer).toEqual({ state: "waiting", text: expect.stringMatching(/^You now stand in your own clone\. .*you will get a message when your database is ready/) });
		expect(s.clock.now()).toBe(60_000);
	});

	test("a lease Pantry settles after the agent's call gave up is mailed exactly once", async () => {
		const s = await setup();
		let settled = false;
		s.playPantry(async (kit) => {
			const [lease] = kit.props("pantry").requests;
			if (settled || lease === undefined) return;
			await kit.handle("pantry").settle({ id: lease.id, result: { lease: "l-1", instance: "i1", mode: "shared", needs: "full", connect: CONNECT, configured: { file: ".env", keys: ["SUPABASE_DB_URL"] } } });
			settled = true;
			await s.tick();
		});
		await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "full");
		await s.tick();
		expect(s.mail).toEqual([{ id: "worker-a", body: expect.stringMatching(/your database is ready\. Database ready \(shared, full\): \.env now points at /), delivery: "steer", when: "now", requestId: expect.stringMatching(/^pantry-/) }]);
	});

	test("a Worker waiting in line wears its place on its card", async () => {
		const s = await setup([{ sessionId: "worker-b", station: "fixers", cwd: "/clones/b", repository: "monorepo" }]);
		for (const session of ["worker-a", "worker-b"]) {
			await s.tend.requests.open({ id: leaseRequestId("shared", session), to: "pantry", kind: "lease", input: { kind: "supabase", source: `/clones/${session}/supabase`, mode: "shared", needs: "full", holder: { station: "workers", sessionId: session } } });
		}
		expect([...(await s.databases.chips(s.kit.props("workers")))]).toEqual([["worker-a", "waiting for a database"], ["worker-b", "waiting for a database (2nd)"]]);
	});

	test("a Worker's card says what Pantry waits on — its schema, disk or memory — and Pantry's newest word replaces the last", async () => {
		const s = await setup([{ sessionId: "worker-b", station: "fixers", cwd: "/clones/b", repository: "monorepo" }]);
		for (const session of ["worker-a", "worker-b"]) {
			await s.tend.requests.open({ id: leaseRequestId("shared", session), to: "pantry", kind: "lease", input: { kind: "supabase", source: `/clones/${session}/supabase`, mode: "shared", needs: "full", holder: { station: "workers", sessionId: session } } });
		}
		const pantry = s.kit.handle("pantry");
		const note = (session: string, words: string | null) => pantry.progress({ id: leaseRequestId("shared", session), note: words });
		expect([...(await s.databases.chips(s.kit.props("workers")))]).toEqual([["worker-a", "waiting for a database"], ["worker-b", "waiting for a database (2nd)"]]);
		await note("worker-a", "preparing its schema");
		await note("worker-b", "waiting for disk");
		expect([...(await s.databases.chips(s.kit.props("workers")))]).toEqual([["worker-a", "preparing its schema"], ["worker-b", "waiting for disk (2nd)"]]);
		await note("worker-a", "waiting for memory");
		await note("worker-b", null);
		expect([...(await s.databases.chips(s.kit.props("workers")))]).toEqual([["worker-a", "waiting for memory"], ["worker-b", "waiting for a database (2nd)"]]);
	});
});

const NAMED_CONNECT = { needs: "full" as const, apiUrl: "http://127.0.0.1:55121", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55122/postgres", anonKey: "anon-p2", serviceRoleKey: "service-p2" };

const pantrySettlesNamed = (slot: string) => async (kit: RequestTestKit) => {
	const lease = kit.props("pantry").requests.find((request) => request.kind === "lease" && request.outcome.state === "pending" && request.id === leaseRequestId("isolated", "worker-a", slot));
	if (lease !== undefined) await kit.handle("pantry").settle({ id: lease.id, result: { lease: `l-${slot}`, instance: "i2", mode: "isolated", needs: "full", connect: NAMED_CONNECT, configured: null } });
};

describe("a named database", () => {
	test("a fresh named lease asks for the seed's needs, is seeded against its own database, and is mailed ready with its env file", async () => {
		const s = await setup();
		s.playPantry(pantrySettlesNamed("p2"));
		const answer = await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "db", { slot: "p2", fresh: true, storage: "lease" });
		expect(answer).toEqual({ state: "waiting", text: expect.stringContaining("Workers is seeding your database") });
		expect(await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "db", { slot: "p2", fresh: true, storage: "lease" })).toEqual({ state: "waiting", text: expect.stringContaining("Workers is seeding your database") });
		await s.seeds();
		expect(s.kit.standing.filter((request) => request.kind === "lease").map((request) => request.input)).toEqual([]);
		expect(s.ran).toHaveLength(1);
		expect(s.ran[0]!.argv.slice(-3)).toEqual(["bun", "run", "db:seed"]);
		expect(s.ran[0]!.cwd).toBe(s.clone);
		expect(s.ran[0]!.vars).toMatchObject({ SUPABASE_DB_URL: NAMED_CONNECT.dbUrl, SUPABASE_URL: NAMED_CONNECT.apiUrl, SUPABASE_ANON_KEY: "anon-p2", SUPABASE_SERVICE_ROLE_KEY: "service-p2" });
		const file = await readFile(join(s.clone, ".pantry", "p2.env"), "utf8");
		for (const line of [`SUPABASE_URL=${NAMED_CONNECT.apiUrl}`, "SUPABASE_ANON_KEY=anon-p2", "SUPABASE_SERVICE_ROLE_KEY=service-p2", `SUPABASE_DB_URL=${NAMED_CONNECT.dbUrl}`]) expect(file).toContain(`${line}\n`);
		expect(await readFile(join(s.clone, ".pantry", ".gitignore"), "utf8")).toBe("*\n");
		expect(await isGone(join(s.clone, ".env"))).toBe(true);
		expect(s.mail.map((message) => message.body)).toEqual([expect.stringMatching(/^Pantry: your database is ready\. Database p2 ready \(isolated, full\) at .*Its keys are in \.pantry\/p2\.env/)]);
	});

	test("a fresh named lease writes its env file and mails ready only once its seed has finished", async () => {
		const s = await setup();
		const release = s.holdRuns();
		s.playPantry(pantrySettlesNamed("p2"));
		await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "db", { slot: "p2", fresh: true, storage: "lease" });
		expect(await isGone(join(s.clone, ".pantry", "p2.env"))).toBe(true);
		expect(s.mail).toEqual([]);
		release();
		await s.seeds();
		expect(await readFile(join(s.clone, ".pantry", "p2.env"), "utf8")).toContain(`SUPABASE_DB_URL=${NAMED_CONNECT.dbUrl}\n`);
		expect(s.mail.map((message) => message.body)).toEqual([expect.stringMatching(/Seeded with bun run db:seed; do not seed it again\.$/)]);
	});

	test("the fresh named lease reaches Pantry needing the seed's auth", async () => {
		const s = await setup();
		const seen: unknown[] = [];
		s.playPantry(async (kit) => {
			const lease = kit.props("pantry").requests.find((request) => request.kind === "lease" && request.outcome.state === "pending");
			if (lease !== undefined) seen.push(lease.input);
			await pantrySettlesNamed("p2")(kit);
		});
		await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "db", { slot: "p2", fresh: true, storage: "lease" });
		expect(seen[0]).toMatchObject({ slot: "p2", fresh: true, needs: "auth" });
	});

	test("a named lease that is not fresh is not reseeded, even while main's standing ask is fresh", async () => {
		const s = await setup();
		await s.tend.requests.open({ id: leaseRequestId("isolated", "worker-a"), to: "pantry", kind: "lease", input: { kind: "supabase", source: join(s.clone, "supabase"), mode: "isolated", needs: "auth", slot: "main", fresh: true, holder: { station: "workers", sessionId: "worker-a" } } });
		s.playPantry(pantrySettlesNamed("p2"));
		const answer = await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "auth", { slot: "p2", fresh: false, storage: "lease" });
		await s.seeds();
		expect(answer).toMatchObject({ state: "ready", slot: "p2", text: expect.stringContaining(".pantry/p2.env") });
		expect(s.ran).toEqual([]);
	});

	test("a named seed that fails twice gives the lease back, removes its env file, and mails the failure", async () => {
		const s = await setup();
		s.playPantry(pantrySettlesNamed("p2"));
		s.failRuns("relation \"users\" does not exist");
		await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "auth", { slot: "p2", fresh: true, storage: "lease" });
		await s.seeds();
		expect(s.ran).toHaveLength(2);
		expect(await isGone(join(s.clone, ".pantry", "p2.env"))).toBe(true);
		expect(s.kit.props("pantry").requests.filter((request) => request.kind === "release").map((request) => request.input)).toEqual([{ holder: "worker-a", slot: "p2" }]);
		expect(s.mail.map((message) => message.body)).toEqual([expect.stringMatching(/^Pantry could not give you a database: The seed \(bun run db:seed\) failed again after one retry/)]);
	});

	test("a named lease Pantry settles after the call gave up is mailed with its env file", async () => {
		const s = await setup();
		expect(await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "auth", { slot: "p2", fresh: false, storage: "lease" })).toMatchObject({ state: "waiting" });
		await pantrySettlesNamed("p2")(s.kit);
		await s.tick();
		expect(s.mail.map((message) => message.body)).toEqual([expect.stringMatching(/^Pantry: your database is ready\. Database p2 ready .*\.pantry\/p2\.env/)]);
		expect(await readFile(join(s.clone, ".pantry", "p2.env"), "utf8")).toContain("SUPABASE_ANON_KEY=anon-p2\n");
	});

	test("giving a named lease back removes its env file", async () => {
		const s = await setup();
		s.playPantry(pantrySettlesNamed("p2"));
		await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "auth", { slot: "p2", fresh: false, storage: "lease" });
		await s.databases.release(s.tend.requests, "worker-a", "p2");
		expect(await isGone(join(s.clone, ".pantry", "p2.env"))).toBe(true);
	});
});

describe("configuring a clone", () => {
	test("only Pantry configures, only a standing Worker's clone, and only through its repository's adapter", async () => {
		const s = await setup([{ sessionId: "tend-worker", station: "workers", cwd: "/clones/tend", repository: "tend" }]);
		const open = (from: string, id: string, sessionId: string) =>
			s.kit.handle(from).open({ id, to: "workers", kind: "configure", input: { lease: "l-9", mode: "shared", holder: { station: "workers", sessionId }, connect: CONNECT } });
		await open("backlog", "c-1", "worker-a");
		await open("pantry", "c-2", "gone");
		await open("pantry", "c-3", "tend-worker");
		await open("pantry", "c-4", "worker-a");
		await s.tick();
		const outcomes = Object.fromEntries(s.kit.standing.filter((request) => request.kind === "configure").map((request) => [request.id, request.outcome]));
		expect(outcomes["c-1"]).toMatchObject({ refusal: "Only the Pantry station configures a Worker's database." });
		expect(outcomes["c-2"]).toMatchObject({ refusal: "Session gone is not a Worker standing in a checkout here." });
		expect(outcomes["c-3"]).toMatchObject({ refusal: expect.stringContaining("No database adapter for repository tend") });
		expect(outcomes["c-4"]).toMatchObject({ state: "settled", result: { file: ".env" } });
		expect(await readFile(join(s.clone, ".env"), "utf8")).toContain("# tend pantry lease l-9");
	});

	test("a fresh main configure runs the adapter's seed in the clone against the new database, and only then writes .env and answers Pantry", async () => {
		const s = await setup();
		await s.tend.requests.open({ id: leaseRequestId("isolated", "worker-a"), to: "pantry", kind: "lease", input: { kind: "supabase", source: join(s.clone, "supabase"), mode: "isolated", needs: "auth", slot: "main", fresh: true, holder: { station: "workers", sessionId: "worker-a" } } });
		const outcome = await s.configured("l-1", CONNECT, "isolated");
		expect(outcome).toMatchObject({ state: "settled", result: { file: ".env" } });
		expect(s.ran).toHaveLength(1);
		expect(s.ran[0]).toMatchObject({ cwd: s.clone, pending: true });
		expect(s.ran[0]!.argv[0]).toBe("/bin/sh");
		expect(s.ran[0]!.argv.slice(-3)).toEqual(["bun", "run", "db:seed"]);
		expect(s.ran[0]!.env).toBe("");
		expect(s.ran[0]!.vars).toMatchObject({ SUPABASE_DB_URL: CONNECT.dbUrl });
		expect(await s.env()).toContain(`SUPABASE_DB_URL=${CONNECT.dbUrl}`);
	});

	test("a fresh configure seeds only inside the managed work its pass hands Tend, so a pass a retired activation refuses starts no seed and the next pass asks again", async () => {
		const s = await setup();
		await s.tend.requests.open({ id: leaseRequestId("isolated", "worker-a"), to: "pantry", kind: "lease", input: { kind: "supabase", source: join(s.clone, "supabase"), mode: "isolated", needs: "auth", slot: "main", fresh: true, holder: { station: "workers", sessionId: "worker-a" } } });
		await s.kit.handle("pantry").open({ id: "configure-retired", to: "workers", kind: "configure", input: { lease: "l-1", mode: "isolated", holder: { station: "workers", sessionId: "worker-a" }, connect: CONNECT } });
		const retired = { ...s.tend, manage: () => Promise.reject(new Error("The station \"workers\" was reloaded; this handle belongs to a retired activation.")) } as typeof s.tend;
		await s.databases.configure(retired, s.kit.props("workers").requests);
		await s.databases.configure(retired, s.kit.props("workers").requests);
		expect(s.reported).toEqual([
			expect.stringContaining("was reloaded; this handle belongs to a retired activation"),
			expect.stringContaining("was reloaded; this handle belongs to a retired activation"),
		]);
	});

	test("a configure that is not fresh seeds nothing, and a seed that fails is the refusal Pantry hears", async () => {
		const s = await setup();
		expect(await s.configured("l-1")).toMatchObject({ state: "settled" });
		expect(s.ran).toEqual([]);
		await s.tend.requests.open({ id: leaseRequestId("isolated", "worker-a"), to: "pantry", kind: "lease", input: { kind: "supabase", source: join(s.clone, "supabase"), mode: "isolated", needs: "auth", slot: "main", fresh: true, holder: { station: "workers", sessionId: "worker-a" } } });
		s.failRuns("relation \"users\" does not exist");
		expect(await s.configured("l-2", CONNECT, "isolated")).toMatchObject({ state: "refused", refusal: expect.stringContaining("The seed (bun run db:seed) failed") });
	});

	test("a fresh configure whose seed fails leaves .env and the clone's record on the database the Worker held", async () => {
		const s = await setup();
		expect(await s.configured("l-1")).toMatchObject({ state: "settled" });
		const envBefore = await s.env();
		const recordBefore = await s.held();
		await s.tend.requests.open({ id: leaseRequestId("isolated", "worker-a"), to: "pantry", kind: "lease", input: { kind: "supabase", source: join(s.clone, "supabase"), mode: "isolated", needs: "auth", slot: "main", fresh: true, holder: { station: "workers", sessionId: "worker-a" } } });
		s.failRuns("Executable not found in $PATH: \"bun\"");
		const fresh = { ...CONNECT, apiUrl: "http://127.0.0.1:55621", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55622/postgres" };
		expect(await s.configured("l-2", fresh, "isolated")).toMatchObject({ state: "refused", refusal: expect.stringContaining("The seed (bun run db:seed) failed") });
		expect(await s.env()).toBe(envBefore);
		expect(await s.env()).toContain("127.0.0.1:55022");
		expect(await s.held()).toEqual(recordBefore);
	});

	test("a fresh configure into a clone with no .env whose seed fails leaves no .env and no record", async () => {
		const s = await setup();
		await s.tend.requests.open({ id: leaseRequestId("isolated", "worker-a"), to: "pantry", kind: "lease", input: { kind: "supabase", source: join(s.clone, "supabase"), mode: "isolated", needs: "auth", slot: "main", fresh: true, holder: { station: "workers", sessionId: "worker-a" } } });
		s.failRuns("boom");
		expect(await s.configured("l-1", CONNECT, "isolated")).toMatchObject({ state: "refused" });
		expect(await isGone(join(s.clone, ".env"))).toBe(true);
		expect(await s.held()).toBeUndefined();
	});

	test("a configure for a clone another standing Worker holds is refused, so Pantry gives the lease back", async () => {
		const clone = await scratch();
		const s = await setup([{ sessionId: "worker-b", station: "workers", cwd: clone, repository: "monorepo" }], clone);
		await configureClone(s.store, "worker-b", s.clone, monorepo, "l-9", CONNECT, "isolated", s.clock.now, () => "b-token");
		await s.kit.handle("pantry").open({ id: "c-held", to: "workers", kind: "configure", input: { lease: "l-1", mode: "shared", holder: { station: "workers", sessionId: "worker-a" }, connect: CONNECT } });
		await s.databases.configure(s.tend, s.kit.props("workers").requests);
		expect(s.kit.standing.find((request) => request.id === "c-held")!.outcome).toMatchObject({ refusal: expect.stringContaining("One .env serves one database, and another Worker standing in this checkout holds it. Call database again") });
		expect(await s.env()).toContain("# tend pantry lease l-9");
		expect(await s.env()).not.toContain("# tend pantry lease l-1");
		s.leave("worker-b");
		expect(await s.configured("l-1")).toMatchObject({ state: "settled", result: { file: ".env" } });
		expect(await s.env()).toContain("# tend pantry lease l-1");
	});

	test("a configure whose shared database is a different instance than the file points at is refused", async () => {
		const clone = await scratch();
		const s = await setup([{ sessionId: "worker-b", station: "workers", cwd: clone, repository: "monorepo" }], clone);
		await configureClone(s.store, "worker-b", s.clone, monorepo, "l-9", CONNECT, "shared", s.clock.now, () => "b-token");
		await s.kit.handle("pantry").open({ id: "c-other", to: "workers", kind: "configure", input: { lease: "l-1", mode: "shared", holder: { station: "workers", sessionId: "worker-a" }, connect: { ...CONNECT, apiUrl: "http://127.0.0.1:55999", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55998/postgres" } } });
		await s.databases.configure(s.tend, s.kit.props("workers").requests);
		expect(s.kit.standing.find((request) => request.id === "c-other")!.outcome).toMatchObject({ refusal: expect.stringContaining("One .env serves one database, and another Worker standing in this checkout holds it. Call database again") });
		expect(await s.env()).toContain("# tend pantry lease l-9");
		expect(await s.env()).not.toContain("# tend pantry lease l-1");
	});
});

describe("giving databases back", () => {
	test("a release names the holder; Pantry hears it as one request", async () => {
		const s = await setup();
		await s.databases.release(s.tend.requests, "worker-a");
		expect(s.kit.props("pantry").requests).toMatchObject([{ kind: "release", input: { holder: "worker-a" } }]);
	});

	test("releasing one named lease asks Pantry for that lease alone and leaves the main database's .env", async () => {
		const s = await setup();
		await s.leased();
		const before = await s.env();
		await s.databases.release(s.tend.requests, "worker-a", "a");
		expect(s.kit.props("pantry").requests.filter((request) => request.kind === "release")).toMatchObject([{ input: { holder: "worker-a", slot: "a" } }]);
		expect(await s.env()).toBe(before);
		expect(await s.store.of(s.clone)).toMatchObject({ holders: [{ sessionId: "worker-a" }] });
	});

	test("one of two Workers releasing leaves the file and the other holder; the last one puts the file back", async () => {
		const clone = await scratch();
		const s = await setup([{ sessionId: "worker-b", station: "workers", cwd: clone, repository: "monorepo" }], clone);
		await writeFile(join(clone, ".env"), "OPENAI_API_KEY=sk-mine\n");
		await configureClone(s.store, "worker-b", s.clone, monorepo, "l-9", CONNECT, "shared", s.clock.now, () => "b-token");
		const marked = await s.env();
		expect(marked).toContain("# tend pantry lease l-9");
		expect(await s.configured("l-1")).toMatchObject({ state: "settled", result: { file: ".env" } });
		expect(await s.store.of(s.clone)).toMatchObject({ isLeased: true, holders: [{ sessionId: "worker-b", lease: "l-9" }, { sessionId: "worker-a", lease: "l-1" }] });
		await s.databases.release(s.tend.requests, "worker-a");
		expect(await s.env()).toBe(marked);
		expect(await s.store.of(s.clone)).toMatchObject({ isLeased: true, holders: [{ sessionId: "worker-b", lease: "l-9" }] });
		await s.databases.release(s.tend.requests, "worker-b");
		expect(await s.env()).toBe("OPENAI_API_KEY=sk-mine\n");
		expect(await s.store.of(s.clone)).toBeUndefined();
	});

	test("a supervisor releases its finished child's databases; an unrelated session is refused and told who may", async () => {
		const s = await setup([{ sessionId: "child", station: "workers", cwd: "/clones/c", repository: "monorepo" }]);
		const workers = [{ sessionId: "child", supervisor: "parent" }, { sessionId: "parent", supervisor: null }];
		expect(holderReleaseRefusal({ kind: "agent", sessionId: "parent" }, "child", workers)).toBeNull();
		expect(holderReleaseRefusal({ kind: "user" }, "child", workers)).toBeNull();
		expect(holderReleaseRefusal({ kind: "agent", sessionId: "child" }, "child", workers)).toBeNull();
		expect(holderReleaseRefusal({ kind: "agent", sessionId: "stranger" }, "child", workers)).toBe("Only child itself, its supervisor parent, or the person may release child's databases.");
		expect(holderReleaseRefusal({ kind: "agent", sessionId: "stranger" }, "orphan", workers)).toBe("Only orphan itself or the person may release orphan's databases.");
		await s.databases.release(s.tend.requests, "child");
		expect(s.kit.props("pantry").requests).toMatchObject([{ kind: "release", input: { holder: "child" } }]);
	});

	test("the loop renews every standing holder's leases once per ten minutes and forgets the answers", async () => {
		const s = await setup([{ sessionId: "reviewer", station: "fixers", cwd: "/clones/r", repository: "monorepo" }]);
		await s.tick();
		await s.tick();
		expect(s.kit.props("pantry").requests.map((request) => request.input)).toEqual([{ holders: ["worker-a", "reviewer"], paused: [], pausedSince: {}, names: {}, idle: [] }]);
		const [renew] = s.kit.props("pantry").requests;
		await s.kit.handle("pantry").settle({ id: renew!.id, result: { renewed: [] } });
		await s.later(10 * 60_000);
		await s.tick();
		expect(s.kit.props("pantry").requests).toHaveLength(1);
		expect(s.kit.props("workers").asked.filter((request) => request.outcome.state !== "pending")).toEqual([]);
		expect(s.mail).toEqual([]);
	});
});

describe("whether a holder sits idle", () => {
	const lastRenew = (s: Awaited<ReturnType<typeof setup>>) => s.kit.props("pantry").requests.filter((request) => request.kind === "renew").at(-1)?.input;
	const resting = { status: "idle", revision: 3 };

	test("a holder at rest with no background tasks and no monitors is named idle; one working is not", async () => {
		const s = await setup([{ sessionId: "worker-b", station: "workers", cwd: "/clones/b", repository: "monorepo" }]);
		s.onBoard([{ id: "worker-a", alive: true, conversation: { ...resting, backgroundTasks: 0 } }, { id: "worker-b", alive: true, conversation: { status: "running", revision: 3, backgroundTasks: 0 } }]);
		await s.tick();
		expect(lastRenew(s)).toMatchObject({ holders: ["worker-a", "worker-b"], idle: ["worker-a"] });
	});

	test("a holder at rest with a background task running, or holding a monitor, is not idle", async () => {
		const s = await setup([{ sessionId: "worker-b", station: "workers", cwd: "/clones/b", repository: "monorepo" }]);
		s.onBoard([{ id: "worker-a", alive: true, conversation: { ...resting, backgroundTasks: 1 } }, { id: "worker-b", alive: true, conversation: { ...resting, backgroundTasks: 0 } }]);
		s.monitor("worker-b", true);
		await s.tick();
		expect(lastRenew(s)).toMatchObject({ holders: ["worker-a", "worker-b"], idle: [] });
		s.monitor("worker-b", false);
		await s.tick();
		expect(lastRenew(s)).toMatchObject({ idle: ["worker-b"] });
	});

	test("with no background task count from Tend, being at rest alone decides", async () => {
		const s = await setup([{ sessionId: "worker-b", station: "workers", cwd: "/clones/b", repository: "monorepo" }]);
		s.onBoard([{ id: "worker-a", alive: true, conversation: resting }, { id: "worker-b", alive: true, conversation: { status: "running", revision: 3 } }]);
		await s.tick();
		expect(lastRenew(s)).toMatchObject({ idle: ["worker-a"] });
	});
});

describe("a holder that exited", () => {
	const renews = (s: Awaited<ReturnType<typeof setup>>) => s.kit.props("pantry").requests.filter((request) => request.kind === "renew").map((request) => request.input);

	test("a Worker exited past the grace is named paused on the next renew, and named live the moment it comes back", async () => {
		const s = await setup([{ sessionId: "reviewer", station: "fixers", cwd: "/clones/r", repository: "monorepo" }]);
		s.onBoard([{ id: "worker-a", alive: true, displayName: "THE-6327 fix", conversation: { status: "exited" } }]);
		s.runningElsewhere("reviewer");
		await s.tick();
		await s.later(29 * 60_000);
		await s.tick();
		expect(renews(s).at(-1)).toEqual({ holders: ["worker-a", "reviewer"], paused: [], pausedSince: {}, names: { "worker-a": "THE-6327 fix" }, idle: ["worker-a"] });
		await s.later(60_000);
		await s.tick();
		expect(renews(s).at(-1)).toEqual({ holders: ["reviewer"], paused: ["worker-a"], pausedSince: { "worker-a": "1970-01-01T00:00:00.000Z" }, names: { "worker-a": "THE-6327 fix" }, idle: [] });
		const asked = renews(s).length;
		await s.tick();
		expect(renews(s)).toHaveLength(asked);
		s.onBoard([{ id: "worker-a", alive: true, displayName: "THE-6327 fix", conversation: { status: "running" } }]);
		await s.tick();
		expect(renews(s).at(-1)).toEqual({ holders: ["worker-a", "reviewer"], paused: [], pausedSince: {}, names: { "worker-a": "THE-6327 fix" }, idle: [] });
	});

	test("a dead terminal counts as exited, and a Worker idle at its prompt does not", async () => {
		const s = await setup([{ sessionId: "worker-b", station: "workers", cwd: "/clones/b", repository: "monorepo" }]);
		s.onBoard([{ id: "worker-a", alive: false }, { id: "worker-b", alive: true, conversation: { status: "idle" } }]);
		await s.tick();
		await s.later(30 * 60_000);
		await s.tick();
		expect(renews(s).at(-1)).toEqual({ holders: ["worker-b"], paused: ["worker-a"], pausedSince: { "worker-a": "1970-01-01T00:00:00.000Z" }, names: {}, idle: [] });
	});

	test("a holder Tend says is gone, though its roster entry stands, is no longer renewed, so Pantry releases its lease", async () => {
		const s = await setup([{ sessionId: "reviewer", station: "fixers", cwd: "/clones/r", repository: "monorepo" }]);
		s.onBoard([]);
		s.runningElsewhere("reviewer");
		s.goneFromTend("worker-a");
		await s.tick();
		expect(renews(s).at(-1)).toEqual({ holders: ["reviewer"], paused: [], pausedSince: {}, names: {}, idle: [] });
		await s.later(60 * 60_000);
		await s.tick();
		expect(renews(s).at(-1)).toEqual({ holders: ["reviewer"], paused: [], pausedSince: {}, names: {}, idle: [] });
	});

	test("a holder off this board that Tend never says is gone is paused after the grace, never renewed as working, and paused since it left", async () => {
		const s = await setup([{ sessionId: "reviewer", station: "fixers", cwd: "/clones/r", repository: "monorepo" }]);
		s.onBoard([{ id: "reviewer", alive: true, displayName: "PR 3997 review", conversation: { status: "idle" } }]);
		await s.tick();
		await s.later(30 * 60_000);
		await s.tick();
		expect(renews(s).at(-1)).toEqual({ holders: ["reviewer"], paused: ["worker-a"], pausedSince: { "worker-a": "1970-01-01T00:00:00.000Z" }, names: { reviewer: "PR 3997 review" }, idle: [] });
		await s.later(24 * 60 * 60_000);
		await s.tick();
		expect(renews(s).at(-1)).toMatchObject({ holders: ["reviewer"], paused: ["worker-a"] });
	});

	test("a holder off this board whose session Tend says is running stays working", async () => {
		const s = await setup();
		s.onBoard([]);
		s.runningElsewhere("worker-a");
		await s.tick();
		await s.later(60 * 60_000);
		await s.tick();
		expect(renews(s).at(-1)).toEqual({ holders: ["worker-a"], paused: [], pausedSince: {}, names: {}, idle: [] });
	});

	test("a Worker whose case is finished is paused after the grace though its session sits idle, and works again once it runs", async () => {
		const s = await setup();
		s.onBoard([{ id: "worker-a", alive: true, displayName: "sunny-jaguar", conversation: { status: "idle" } }]);
		s.finish("worker-a");
		await s.tick();
		await s.later(30 * 60_000);
		await s.tick();
		expect(renews(s).at(-1)).toEqual({ holders: [], paused: ["worker-a"], pausedSince: { "worker-a": "1970-01-01T00:00:00.000Z" }, names: { "worker-a": "sunny-jaguar" }, idle: [] });
		s.onBoard([{ id: "worker-a", alive: true, displayName: "sunny-jaguar", conversation: { status: "running" } }]);
		await s.tick();
		expect(renews(s).at(-1)).toEqual({ holders: ["worker-a"], paused: [], pausedSince: {}, names: { "worker-a": "sunny-jaguar" }, idle: [] });
	});
});

describe("putting the clone back", () => {
	const shell = async (argv: readonly string[], cwd: string): Promise<void> => {
		const child = Bun.spawn([...argv], { cwd, env: { ...process.env, ...authored }, stdout: "pipe", stderr: "pipe" });
		const [stderr, exitCode] = await Promise.all([new Response(child.stderr).text(), child.exited]);
		if (exitCode !== 0) throw new Error(`${argv.join(" ")} failed: ${stderr}`);
	};
	const authored = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
	
	test("an archived Worker that leased a database has its clean clone reclaimed", async () => {
		const directory = await scratch();
		const seed = join(directory, "seed");
		await mkdir(seed);
		await writeFile(join(seed, ".gitignore"), ".env\nnode_modules/\n");
		await shell(["git", "init", "-q", "-b", "main"], seed);
		await shell(["git", "add", "."], seed);
		await shell(["git", "commit", "-q", "-m", "init"], seed);
		await shell(["git", "clone", "-q", "--bare", seed, join(directory, "origin.git")], directory);
		await mkdir(join(directory, "root"), { mode: 0o700 });
		let temporaryId = 0;
		const workspaces = createManagedWorkspaces({
			namespace: "workers",
			root: join(directory, "root"),
			home: directory,
			storage: createWorkspaceStorage(() => `temporary-${++temporaryId}`, () => 0),
			host: { manage: () => Promise.reject(new Error("This cleanup fixture admits no background work.")) },
			report: outcome => { if ("error" in outcome) throw outcome.error; },
			repositories: { monorepo: { origin: `file://${join(directory, "origin.git")}`, defaultBranch: "main" } },
			runner: {
				run: async (argv, options = {}) => {
					const child = Bun.spawn([...argv], { cwd: options.cwd ?? directory, env: { ...process.env, ...authored }, stdout: "pipe", stderr: "pipe" });
					const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
					return { exitCode, stdout, stderr };
				},
			},
		});
		const slot = "33333333-3333-4333-8333-333333333333";
		const { checkout } = await workspaces.prepare({ slot, repository: "monorepo", warmSpare: false });
		const s = await setup([], checkout);
		await s.leased();
		expect(await s.env()).toContain("# tend pantry lease l-1");
		await s.databases.release(s.tend.requests, "worker-a");
		await workspaces.remove(slot);
		expect(await isGone(checkout)).toBe(true);
	});

	test("a release puts back the values the clone had before and keeps the person's own lines", async () => {
		const s = await setup();
		await writeFile(join(s.clone, ".env"), "OPENAI_API_KEY=sk-mine\nexport SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres\n");
		await s.leased();
		await s.databases.release(s.tend.requests, "worker-a");
		expect(await s.env()).toBe("OPENAI_API_KEY=sk-mine\n\nexport SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres\n");
	});

	test("a .env Pantry created is deleted on release; once someone adds to it, only their lines stay", async () => {
		const s = await setup();
		await s.leased();
		await s.databases.release(s.tend.requests, "worker-a");
		expect(await isGone(join(s.clone, ".env"))).toBe(true);
		await s.leased("l-2");
		await writeFile(join(s.clone, ".env"), `${await s.env()}SENTRY_DSN=mine\n`);
		await s.databases.release(s.tend.requests, "worker-a");
		expect(await s.env()).toBe("SENTRY_DSN=mine\n");
	});

	test("a key edited after Pantry wrote it is left alone; the rest go back", async () => {
		const s = await setup();
		await writeFile(join(s.clone, ".env"), "SUPABASE_URL=http://127.0.0.1:54321\n");
		await s.leased();
		await writeFile(join(s.clone, ".env"), (await s.env()).replace(/^SUPABASE_URL=.*$/m, "SUPABASE_URL=http://127.0.0.1:9999"));
		await s.databases.release(s.tend.requests, "worker-a");
		expect(await s.env()).toBe("SUPABASE_URL=http://127.0.0.1:9999\n");
	});

	test("a second lease never replaces the baseline the first one took", async () => {
		const s = await setup();
		await writeFile(join(s.clone, ".env"), "SUPABASE_URL=http://127.0.0.1:54321\n");
		await s.leased();
		await s.leased("l-2");
		expect(await s.env()).toContain("# tend pantry lease l-2");
		await s.databases.release(s.tend.requests, "worker-a");
		expect(await s.env()).toBe("SUPABASE_URL=http://127.0.0.1:54321\n");
	});

	test("a clone whose lease Pantry did not renew is put back; one it renewed, or configured after the renew was asked, is not", async () => {
		const s = await setup();
		await s.leased();
		await s.later(1);
		await s.tick();
		const renew = () => s.kit.props("pantry").requests.find((request) => request.kind === "renew")!;
		await s.kit.handle("pantry").settle({ id: renew().id, result: { renewed: ["l-1"] } });
		await s.tick();
		expect(await s.env()).toContain("# tend pantry lease l-1");
		await s.later(10 * 60_000);
		await s.tick();
		await s.leased("l-2");
		await s.kit.handle("pantry").settle({ id: renew().id, result: { renewed: [] } });
		await s.tick();
		expect(await s.env()).toContain("# tend pantry lease l-2");
		await s.later(10 * 60_000);
		await s.tick();
		await s.kit.handle("pantry").settle({ id: renew().id, result: { renewed: [] } });
		await s.tick();
		expect(await isGone(join(s.clone, ".env"))).toBe(true);
	});
});

describe("the clone's baseline", () => {
	test("distinct failed re-leases retain recognition of the database actually on disk and restore the original env", async () => {
		const s = await setup();
		await writeFile(join(s.clone, ".env"), "SUPABASE_URL=http://original\nOTHER=1\n");
		await s.configured("a");
		const actual = await s.env();
		await chmod(join(s.clone, ".env"), 0o400);
		for (const lease of ["b", "c"]) {
			expect(await s.configured(lease, { ...CONNECT, apiUrl: `http://${lease}`, dbUrl: `postgresql://${lease}`, anonKey: lease, serviceRoleKey: lease })).toMatchObject({ state: "refused", refusal: expect.stringContaining("EACCES") });
		}
		expect(await s.env()).toBe(actual);
		await chmod(join(s.clone, ".env"), 0o600);
		await s.databases.release(s.tend.requests, "worker-a");
		expect(await s.env()).toBe("OTHER=1\n\nSUPABASE_URL=http://original\n");
		expect(await s.held()).toBeUndefined();
	});

	test("a failed re-lease never adopts a user's edited key as Pantry's", async () => {
		const s = await setup();
		await writeFile(join(s.clone, ".env"), "SUPABASE_URL=http://original\n");
		await s.configured("a");
		await writeFile(join(s.clone, ".env"), (await s.env()).replace(/^SUPABASE_URL=.*$/m, "SUPABASE_URL=http://mine"));
		await chmod(join(s.clone, ".env"), 0o400);
		expect(await s.configured("b", { ...CONNECT, apiUrl: "http://b" })).toMatchObject({ state: "refused" });
		await chmod(join(s.clone, ".env"), 0o600);
		await s.databases.release(s.tend.requests, "worker-a");
		expect(await s.env()).toBe("SUPABASE_URL=http://mine\n");
	});

	const stopsOnPut = (isStopping: () => boolean) => (store: DatabaseWritesStore): DatabaseWritesStore => ({
		...store,
		put: async (record) => {
			await store.put(record);
			if (isStopping()) throw new Error("The daemon stopped.");
		},
	});

	test("a configure that stopped after taking the baseline but before the first write leaves the file as it was", async () => {
		let isStopping = true;
		const s = await setup([], undefined, stopsOnPut(() => isStopping));
		await writeFile(join(s.clone, ".env"), "OTHER=1\n\n");
		expect(await s.configured("l-1")).toMatchObject({ state: "refused", refusal: "The daemon stopped." });
		isStopping = false;
		expect(await s.held()).toMatchObject({ lease: "l-1", isLeased: true, hadFile: true });
		await s.databases.release(s.tend.requests, "worker-a");
		expect(await s.env()).toBe("OTHER=1\n\n");
		expect(await s.held()).toBeUndefined();
	});

	test("a re-lease cut short after its record, or by a write that fails, still puts the clone back to what it was before Pantry", async () => {
		let isStopping = false;
		const s = await setup([], undefined, stopsOnPut(() => isStopping));
		await writeFile(join(s.clone, ".env"), "SUPABASE_URL=http://127.0.0.1:54321\n");
		await s.leased();
		isStopping = true;
		expect(await s.configured("l-2")).toMatchObject({ state: "refused", refusal: "The daemon stopped." });
		isStopping = false;
		expect(await s.env()).toContain("# tend pantry lease l-1");
		await chmod(join(s.clone, ".env"), 0o400);
		expect(await s.configured("l-3")).toMatchObject({ state: "refused" });
		await chmod(join(s.clone, ".env"), 0o600);
		await s.databases.release(s.tend.requests, "worker-a");
		expect(await s.env()).toBe("SUPABASE_URL=http://127.0.0.1:54321\n");
	});
});

describe("configuration identity", () => {
	test.each([
		["missing", { kind: "legacy" }],
		["null", { kind: "stored", value: null }],
	] as const)("a %s legacy token decodes as null and only a new configure stamps the original baseline", async (_name, token) => {
		const s = await setup();
		await writeFile(join(s.clone, ".env"), "SUPABASE_URL=http://original\n");
		await s.configured("a");
		const reader = await s.recordFixture(token);
		expect(await reader.of(s.clone)).toMatchObject({ lease: "a", configurationToken: null, keys: { SUPABASE_URL: { original: ["SUPABASE_URL=http://original"] } } });
		await s.configured("a");
		const configured = (await reader.of(s.clone))!;
		expect(typeof configured.configurationToken).toBe("string");
		expect(configured.configurationToken).not.toBe("");
		expect(configured.configuredAt).toBe(s.clock.now());
		await s.databases.restore("worker-a");
		expect(await s.env()).toBe("SUPABASE_URL=http://original\n");
		expect(await reader.list()).toEqual([]);
	});

	test.each([
		["number", 0],
		["boolean", false],
		["object", {}],
		["array", []],
		["empty string", ""],
	] as const)("a malformed %s configuration token refuses the record", async (_kind, value) => {
		const s = await setup();
		await s.configured("a");
		const reader = await s.recordFixture({ kind: "stored", value });
		await expect(reader.list()).rejects.toThrow("Workers' record of Pantry's writes is not readable.");
	});

	test("dropping a record never repeats its configuration token at the same clock and lease", async () => {
		const s = await setup();
		await writeFile(join(s.clone, ".env"), "SUPABASE_URL=http://original\n");
		await s.configured("a");
		const first = (await s.held())!;
		await s.databases.restore("worker-a");
		await s.configured("a");
		const second = (await s.held())!;
		expect(second.configuredAt).toBe(first.configuredAt);
		expect(second.configurationToken).not.toBe(first.configurationToken);
		await s.databases.restore("worker-a");
		expect(await s.env()).toBe("SUPABASE_URL=http://original\n");
	});
});

describe("every loop pass", () => {
	test("a same-lease reconfiguration at the same instant survives a sweep's stale holder absence", async () => {
		const s = await setup();
		await writeFile(join(s.clone, ".env"), "SUPABASE_URL=http://original\n");
		expect(await s.configured("a")).toMatchObject({ state: "settled" });
		const configuredAt = s.clock.now();
		s.leave("worker-a");
		const reading = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		s.whileReadingHolders(async () => { reading.resolve(); await resume.promise; });
		const sweep = s.tick();
		await reading.promise;
		s.returnHolder("worker-a");
		try {
			expect(await s.configured("a")).toMatchObject({ state: "settled" });
			expect(await s.held()).toMatchObject({ holder: "worker-a", lease: "a", isLeased: true, configuredAt });
			expect(s.clock.now()).toBe(configuredAt);
		} finally {
			s.whileReadingHolders(async () => {});
			resume.resolve();
			await sweep;
		}
		expect(await s.env()).toContain("# tend pantry lease a");
		expect(await s.held()).toMatchObject({ lease: "a", isLeased: true });
		expect(s.kit.props("pantry").requests.filter((request) => request.kind === "release")).toEqual([]);
		await s.databases.restore("worker-a");
		expect(await s.env()).toBe("SUPABASE_URL=http://original\n");
		expect(await s.held()).toBeUndefined();
	});

	test("a successful reconfigure during an ended clone's retry keeps the new lease and its later undo", async () => {
		const s = await setup();
		await writeFile(join(s.clone, ".env"), "SUPABASE_URL=http://original\n");
		await s.configured("a");
		await chmod(join(s.clone, ".env"), 0o400);
		await s.databases.release(s.tend.requests, "worker-a");
		const reading = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		s.whileReadingHolders(async () => { reading.resolve(); await resume.promise; });
		const retry = s.tick();
		await reading.promise;
		await chmod(join(s.clone, ".env"), 0o600);
		await s.clock.advance(1);
		expect(await s.configured("b", { ...CONNECT, apiUrl: "http://b" })).toMatchObject({ state: "settled" });
		s.whileReadingHolders(async () => {});
		resume.resolve();
		await retry;
		expect(await s.env()).toContain("# tend pantry lease b");
		expect(await s.env()).toContain("SUPABASE_URL=http://b");
		expect(await s.held()).toMatchObject({ lease: "b", isLeased: true });
		await s.databases.release(s.tend.requests, "worker-a");
		expect(await s.env()).toBe("SUPABASE_URL=http://original\n");
		expect(await s.held()).toBeUndefined();
	});

	test("overlapping restore and reconfigure leave the later lease intact with its own undo", async () => {
		const s = await setup();
		await writeFile(join(s.clone, ".env"), "SUPABASE_URL=http://original\n");
		await s.configured("a");
		await Promise.all([s.databases.restore("worker-a"), s.configured("b", { ...CONNECT, apiUrl: "http://b" })]);
		expect(await s.env()).toContain("# tend pantry lease b");
		expect(await s.held()).toMatchObject({ lease: "b", isLeased: true });
		await s.databases.restore("worker-a");
		expect(await s.env()).toBe("SUPABASE_URL=http://original\n");
		expect(await s.held()).toBeUndefined();
	});

	test("a separate PRs reader restores on the same transition queue without ending the next configuration", async () => {
		const s = await setup();
		await writeFile(join(s.clone, ".env"), "SUPABASE_URL=http://original\n");
		await s.configured("a");
		const reader: DatabaseWritesStore = createDatabaseWrites({ root: s.state });
		await Promise.all([putClonesBack(reader, "worker-a"), s.configured("b", { ...CONNECT, apiUrl: "http://b" })]);
		expect(await s.env()).toContain("# tend pantry lease b");
		expect(await reader.list()).toMatchObject([{ lease: "b", isLeased: true, failures: 0 }]);
		await s.databases.restore("worker-a");
		expect(await s.env()).toBe("SUPABASE_URL=http://original\n");
		expect(await reader.list()).toEqual([]);
	});

	test("an unreadable end-state save retains the renewal answer and retries next pass, before ten minutes", async () => {
		const s = await setup();
		await writeFile(join(s.clone, ".env"), "OTHER=1\n");
		await s.configured("a");
		await s.clock.advance(1);
		await s.tick();
		const renewal = s.kit.props("pantry").requests.find((request) => request.kind === "renew")!;
		await s.kit.handle("pantry").settle({ id: renewal.id, result: { renewed: [] } });
		await chmod(s.state, 0o500);
		try {
			await s.tick();
			expect(await s.held()).toMatchObject({ lease: "a", isLeased: true, failures: 0 });
			expect(await s.env()).toContain("# tend pantry lease a");
			expect(s.reported).toEqual([expect.stringContaining("EACCES")]);
			expect(s.kit.props("workers").asked).toContainEqual(expect.objectContaining({ id: renewal.id, outcome: expect.objectContaining({ state: "settled" }) }));
		} finally {
			await chmod(s.state, 0o700);
		}
		await s.clock.advance(30_000);
		await s.tick();
		expect(await s.env()).toBe("OTHER=1\n");
		expect(await s.held()).toBeUndefined();
		expect(s.kit.props("workers").asked).toEqual([]);
		expect(s.mail).toEqual([]);
	});

	test("a failed failure-record save keeps the previous counter and chip until the next durable retry", async () => {
		const s = await setup();
		await writeFile(join(s.clone, ".env"), "OTHER=1\n");
		await s.configured("a");
		await chmod(join(s.clone, ".env"), 0o400);
		await s.databases.release(s.tend.requests, "worker-a");
		await s.tick();
		expect(await s.held()).toMatchObject({ isLeased: false, failures: 2 });
		await chmod(s.state, 0o500);
		try {
			await s.tick();
			expect(await s.held()).toMatchObject({ isLeased: false, failures: 2 });
			expect((await s.databases.chips(s.kit.props("workers"))).get("worker-a")).toBeUndefined();
			expect(s.reported.at(-1)).toContain("EACCES");
		} finally {
			await chmod(s.state, 0o700);
		}
		await s.tick();
		expect(await s.held()).toMatchObject({ isLeased: false, failures: 3 });
		expect((await s.databases.chips(s.kit.props("workers"))).get("worker-a")).toContain("needs you:");
		await chmod(join(s.clone, ".env"), 0o600);
		await s.tick();
		expect(await s.held()).toBeUndefined();
		expect((await s.databases.chips(s.kit.props("workers"))).get("worker-a")).toBeUndefined();
	});

	test("a clone that will not go back is tried again each pass, says so on its holder's card after three, and recovers", async () => {
		const s = await setup();
		await writeFile(join(s.clone, ".env"), "OTHER=1\n");
		await s.leased();
		await chmod(join(s.clone, ".env"), 0o400);
		await s.databases.release(s.tend.requests, "worker-a");
		await s.tick();
		expect((await s.databases.chips(s.kit.props("workers"))).get("worker-a")).toBeUndefined();
		await s.tick();
		expect(await s.held()).toMatchObject({ isLeased: false, failures: 3 });
		expect((await s.databases.chips(s.kit.props("workers"))).get("worker-a")).toContain("needs you: its clone's .env would not go back");
		expect(s.reported).toHaveLength(3);
		await chmod(join(s.clone, ".env"), 0o600);
		await s.tick();
		expect(await s.env()).toBe("OTHER=1\n");
		expect(await s.held()).toBeUndefined();
		expect((await s.databases.chips(s.kit.props("workers"))).get("worker-a")).toBeUndefined();
	});

	test("a clone that no longer exists drops its record", async () => {
		const s = await setup();
		await s.leased();
		await rm(s.clone, { recursive: true, force: true });
		await s.tick();
		expect(await s.held()).toBeUndefined();
	});

	test("a holder that left gives its leases back and its clone goes back, then the record is forgotten", async () => {
		const reviewer = await scratch();
		const s = await setup([{ sessionId: "reviewer", station: "fixers", cwd: reviewer, repository: "monorepo" }]);
		await s.kit.handle("pantry").open({ id: "configure-l-9", to: "workers", kind: "configure", input: { lease: "l-9", mode: "shared", holder: { station: "fixers", sessionId: "reviewer" }, connect: CONNECT } });
		await s.tick();
		expect(await s.held("reviewer")).toMatchObject({ clone: reviewer, lease: "l-9", isLeased: true });
		await s.tick();
		expect(s.kit.props("pantry").requests.filter((request) => request.kind === "release")).toEqual([]);
		s.leave("reviewer");
		await s.tick();
		expect(s.kit.props("pantry").requests.filter((request) => request.kind === "release").map((request) => request.input)).toEqual([{ holder: "reviewer" }]);
		expect(await isGone(join(reviewer, ".env"))).toBe(true);
		expect(await s.held("reviewer")).toBeUndefined();
	});
});

describe("telling a holder its answer came late", () => {
	test("a message that cannot be sent is reported, not dropped", async () => {
		const s = await setup();
		await s.databases.ask(s.tend, "worker-a", "worker-a name", "shared", "full");
		const [lease] = s.kit.props("pantry").requests;
		await s.kit.handle("pantry").settle({ id: lease!.id, refusal: "Pantry runs its 15 databases." });
		s.tend.sessions.send = async () => { throw new Error("session worker-a is gone"); };
		await s.tick();
		expect(s.reported).toEqual([expect.stringContaining("could not tell worker-a")]);
		expect(s.reported[0]).toContain("session worker-a is gone");
	});
});

describe("done's gate", () => {
	const runner = (diff: string): ManagedCommandRunner => ({
		run: async (argv) => ({ exitCode: 0, stdout: argv.includes("diff") && argv.includes("supabase/config.toml") ? diff : "base\n", stderr: "" }),
	});

	test("a Worker whose diff carries a local project_id is told to revert it; a clean one, or one with no checkout, passes", async () => {
		const holder = { sessionId: "worker-a", station: "workers", cwd: "/clones/a", repository: "monorepo" };
		await expect(refuseDatabaseDrift(runner('-project_id = "monorepo"\n+project_id = "the5324fix"\n'), holder, DATABASE_ADAPTERS)).rejects.toThrow("Not done yet: supabase/config.toml carries a local project_id or port change");
		await expect(refuseDatabaseDrift(runner(""), holder, DATABASE_ADAPTERS)).resolves.toBeUndefined();
		await expect(refuseDatabaseDrift(runner('+project_id = "x"\n'), null, DATABASE_ADAPTERS)).resolves.toBeUndefined();
	});
});

describe("a database Pantry took back", () => {
	const lost = (s: Setup, session: string, lease = "l-9") =>
		s.kit.handle("pantry").open({ id: `lost-${lease}`, to: "workers", kind: "database-lost", input: { lease, holder: { station: "workers", sessionId: session, name: `${session} name` }, port: 55422, why: "nobody renewed it" } });

	test("its holder is mailed which lease and port went, why, that its data is gone, and how to get a new one; the notice is answered", async () => {
		const s = await setup();
		await lost(s, "worker-a");
		await s.tick();
		expect(s.mail).toEqual([{ id: "worker-a", body: "Pantry released your database l-9 on :55422: nobody renewed it. Its data is gone; call actions.workers.database for a new one.", delivery: "steer", when: "now", requestId: "lost-l-9" }]);
		expect(s.kit.standing.find((request) => request.id === "lost-l-9")?.outcome).toMatchObject({ state: "settled", result: { told: true } });
		await s.tick();
		expect(s.mail).toHaveLength(1);
	});

	test("a holder whose session is gone is not mailed, and the notice is still answered", async () => {
		const s = await setup();
		s.goneFromTend("worker-a");
		await lost(s, "worker-a");
		await s.tick();
		expect(s.mail).toEqual([]);
		expect(s.kit.standing.find((request) => request.id === "lost-l-9")?.outcome).toMatchObject({ state: "settled", result: { told: false } });
	});
});
