/**
 * Pantry keeps the databases Workers eat from. A Worker's lease is a request
 * from Workers; Pantry reuses the shared instance of the same schema or
 * starts one in its own workdir, asks Workers to configure the clone, and
 * answers with the connect info. It runs at most `maxInstances`, queues past
 * that and refuses past `maxWait`, resets a shared instance's data between
 * lease generations, puts away what nobody holds, and only reports stacks it
 * did not start. Docker and the Supabase CLI are a fake driver here; the
 * requests are Tend's own (tend/testing's kit stands for the daemon).
 */

import { describe, expect, test } from "bun:test";

import { requestTestKit } from "tend/testing";

import { leaseRequestId, type LeaseMode } from "./lib/pantry-protocol";
import type { DatabaseConnect } from "./lib/pantry-protocol";
import type { Stray, SupabaseDriver } from "./kinds/supabase";
import { createPantry, DEFAULT_POOL_SETTINGS, EMPTY_POOL, type PoolSettings, type PoolState } from "./pool";

const MINUTE = 60_000;

const world = (settings: Partial<PoolSettings> = {}, strays: Stray[] = []) => {
	let at = Date.parse("2026-10-01T10:00:00.000Z");
	const clock = () => at;
	const kit = requestTestKit({ stations: ["workers", "pantry", "backlog"], now: () => new Date(at).toISOString() });
	const calls: string[] = [];
	let failing: string | null = null;
	const driver: SupabaseDriver = {
		bringUp: async (workdir, project, { reset }) => {
			calls.push(`up ${project}${reset ? " reset" : ""}`);
			if (failing !== null) throw new Error(failing);
			const port = 55_021 + Number(project.replace(/\D/g, "")) * 100;
			return { apiUrl: `http://127.0.0.1:${port}`, dbUrl: `postgresql://postgres:postgres@127.0.0.1:${port + 1}/postgres`, anonKey: `anon-${project}`, serviceRoleKey: "service" } satisfies DatabaseConnect;
		},
		stop: async (workdir, { keepData }) => { calls.push(`stop ${workdir}${keepData ? "" : " --no-backup"}`); },
		strays: async (held) => strays.filter((stray) => !held.has(stray.project)),
		stopProject: async (project) => { calls.push(`stop-project ${project}`); return 2; },
	};
	let state: PoolState = EMPTY_POOL;
	let minted = 0;
	const deps: Parameters<typeof createPantry>[0] = {
		store: { read: async () => structuredClone(state), write: async (next) => { state = structuredClone(next); } },
		driver,
		digest: async (source) => {
			if (source.includes("missing")) throw new Error(`There is no supabase/config.toml at ${source}.`);
			return `digest-of-${source.split("/").pop()}`;
		},
		prepare: async (_source, workdir, project, block) => { calls.push(`prepare ${project} block ${block}`); },
		removeWorkdir: async (workdir) => { calls.push(`rm ${workdir}`); },
		workdirOf: (id) => `/pantry/${id}`,
		workers: "workers",
		settings: { ...DEFAULT_POOL_SETTINGS, ...settings },
		newId: () => String(++minted),
		now: clock,
	};
	const pantry = createPantry(deps);
	const workers = kit.handle("workers");
	const pass = async () => {
		const draw = await pantry.pass({ tend: { requests: kit.handle("pantry") }, ctx: { id: "pantry", ...kit.props("pantry") } });
		await pantry.settled();
		return draw;
	};
	/** Workers asks for a database for `session` from the schema named `schema`. */
	const ask = (session: string, schema: string, mode: LeaseMode = "shared") =>
		workers.open({ id: leaseRequestId(mode, session), to: "pantry", kind: "lease", input: { kind: "supabase", source: `/clones/${session}/${schema}`, mode, holder: { station: "workers", sessionId: session } } });
	/** Workers' side of every configure Pantry asked: written, or refused with `refusal`. */
	const configure = async (refusal?: string) => {
		for (const request of kit.props("workers").requests.filter((candidate) => candidate.kind === "configure")) {
			await workers.settle(refusal === undefined ? { id: request.id, result: { file: ".env", keys: ["SUPABASE_DB_URL"] } } : { id: request.id, refusal });
		}
	};
	const outcomeOf = (session: string, mode: LeaseMode = "shared") => kit.props("workers").asked.find((request) => request.id === leaseRequestId(mode, session))?.outcome;
	/** Pass until the lease stands answered: up, configured, settled. */
	const granted = async (session: string, mode: LeaseMode = "shared") => {
		await pass();
		await pass();
		await configure();
		await pass();
		return outcomeOf(session, mode);
	};
	const release = (holder: string) => workers.open({ id: `release-${holder}-${at}`, to: "pantry", kind: "release", input: { holder } });
	/** The same record under a fresh activation's Pantry. */
	const reload = () => {
		const fresh = createPantry({ ...deps, newId: () => String(++minted) });
		return { pass: async () => { const draw = await fresh.pass({ tend: { requests: kit.handle("pantry") }, ctx: { id: "pantry", ...kit.props("pantry") } }); await fresh.settled(); return draw; } };
	};
	return { kit, calls, pass, ask, configure, outcomeOf, granted, release, pantry, reload, state: () => state, later: (ms: number) => { at += ms; }, fail: (message: string | null) => { failing = message; } };
};

describe("a lease", () => {
	test("Pantry starts an instance from its own workdir, asks Workers to configure the clone, and answers with the database", async () => {
		const w = world();
		await w.ask("worker-a", "schema-1");
		const queued = await w.pass();
		expect(w.calls).toEqual(["prepare pantry-1 block 0", "up pantry-1"]);
		expect(queued.instances).toMatchObject([{ id: "1", mode: "shared", state: "starting" }]);
		await w.pass();
		expect(w.kit.props("workers").requests).toMatchObject([{ kind: "configure", from: { kind: "station", stationId: "pantry" }, input: { holder: { sessionId: "worker-a" }, connect: { apiUrl: "http://127.0.0.1:55121" } } }]);
		expect(w.outcomeOf("worker-a")).toEqual({ state: "pending" });
		await w.configure();
		await w.pass();
		expect(w.outcomeOf("worker-a")).toMatchObject({ state: "settled", result: { instance: "1", mode: "shared", connect: { dbUrl: "postgresql://postgres:postgres@127.0.0.1:55122/postgres" }, configured: { file: ".env" } } });
		expect(w.kit.props("pantry").asked).toEqual([]);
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

	test("asking again on the same schema answers the lease that stands and configures the clone again; another schema moves the holder", async () => {
		const w = world();
		await w.ask("a", "schema-1");
		const first = await w.granted("a");
		await w.kit.handle("workers").forget({ id: leaseRequestId("shared", "a") });
		await w.ask("a", "schema-1");
		expect(await w.granted("a")).toMatchObject({ result: { lease: (first as { result: { lease: string } }).result.lease } });
		await w.kit.handle("workers").forget({ id: leaseRequestId("shared", "a") });
		await w.ask("a", "schema-2");
		const moved = (await w.granted("a")) as { result: { instance: string } };
		expect(moved.result.instance).not.toBe((first as { result: { instance: string } }).result.instance);
		expect(w.state().leases.map((lease) => lease.instance)).toEqual([moved.result.instance]);
	});

	test("a clone Workers cannot configure, a schema that is missing, or a start that fails answers with the reason", async () => {
		const w = world();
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
		expect(w.outcomeOf("c")).toMatchObject({ state: "refused", refusal: "The database failed to start: docker: Cannot connect to the Docker daemon" });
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

describe("the cap", () => {
	test("past maxInstances a lease waits in line, drawn as the queue, and is refused past maxWait", async () => {
		const w = world({ maxInstances: 1, maxWaitMs: 10 * MINUTE });
		await w.ask("a", "schema-1");
		await w.ask("b", "schema-2");
		const draw = await w.pass();
		expect(draw.queue).toMatchObject([{ holder: "b", mode: "shared" }]);
		await w.later(11 * MINUTE);
		await w.pass();
		expect(w.outcomeOf("b")).toMatchObject({ state: "refused", refusal: expect.stringContaining("Pantry runs its 1 databases and none came free within 10 minutes") });
	});

	test("an idle shared instance is stopped, data kept, to make room for one that is asked for", async () => {
		const w = world({ maxInstances: 1 });
		await w.ask("a", "schema-1");
		await w.granted("a");
		await w.release("a");
		await w.ask("b", "schema-2");
		await w.granted("b");
		expect(w.calls).toContain("stop /pantry/1");
		expect(w.outcomeOf("b")).toMatchObject({ state: "settled" });
		expect(w.state().instances.map((instance) => instance.state)).toEqual(["stopped", "ready"]);
	});
});

describe("between lease generations", () => {
	test("a shared instance whose holders all left resets its data before the next one is let in", async () => {
		const w = world();
		await w.ask("a", "schema-1");
		await w.granted("a");
		await w.release("a");
		await w.pass();
		expect(w.state().instances[0]).toMatchObject({ dirty: true, state: "ready" });
		await w.ask("b", "schema-1");
		await w.granted("b");
		expect(w.calls.filter((call) => call.startsWith("up"))).toEqual(["up pantry-1", "up pantry-1 reset"]);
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
		const w = world({ maxInstances: 1 });
		await w.ask("a", "schema-1");
		await w.ask("b", "schema-2");
		await w.pass();
		await w.release("b");
		await w.pass();
		expect(w.outcomeOf("b")).toMatchObject({ state: "refused", refusal: "Its holder released its databases before one was ready." });
	});
});

describe("strays", () => {
	test("stacks Pantry did not start are reported, never stopped, until the person presses Stop", async () => {
		const w = world({}, [{ project: "monorepo", containers: 12, running: 12 }, { project: "pantry-1", containers: 6, running: 6 }]);
		await w.ask("a", "schema-1");
		const draw = await w.pass();
		expect(draw.strays).toEqual([{ project: "monorepo", containers: 12, running: 12 }]);
		expect(w.calls.some((call) => call.startsWith("stop-project"))).toBe(false);
		expect(await w.pantry.stopStray("monorepo")).toEqual({ stopped: 2 });
		await expect(w.pantry.stopStray("pantry-1")).rejects.toThrow("is Pantry's own");
	});
});
