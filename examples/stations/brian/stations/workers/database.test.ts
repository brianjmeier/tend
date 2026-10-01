/**
 * A Worker's database, from Workers' side. The Worker calls `database`;
 * Workers asks Pantry with a `lease` request and waits. Pantry asks back
 * with `configure` once the database is up, and Workers — the clone's owner
 * — writes the clone's env through its repository's adapter, then Pantry
 * answers the lease. Workers renews the leases of every holder still
 * standing, gives back an archived Worker's, and mails a holder whose
 * answer came after its call stopped waiting. Pantry is played by hand
 * here; the requests are Tend's (tend/testing's kit).
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { requestTestKit, type RequestTestKit } from "tend/testing";

import { createDatabases, refuseDatabaseDrift, type DatabaseHolder } from "./database";
import type { ManagedCommandRunner } from "./lib/managed-command";
import { leaseRequestId } from "./lib/pantry-protocol";

const CONNECT = { apiUrl: "http://127.0.0.1:55021", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55022/postgres", anonKey: "anon", serviceRoleKey: "service" };

let directories: string[] = [];
afterEach(async () => {
	await Promise.all(directories.map((directory) => rm(directory, { recursive: true, force: true })));
	directories = [];
});

const setup = async (holders: DatabaseHolder[] = []) => {
	const kit = requestTestKit({ stations: ["workers", "pantry", "backlog"] });
	const clone = await mkdtemp(join(tmpdir(), "tend-database-"));
	directories.push(clone);
	const standing: DatabaseHolder[] = [{ sessionId: "worker-a", station: "workers", cwd: clone, repository: "monorepo" }, ...holders];
	let at = 0;
	/** What Pantry does while the Worker waits: one step per poll. */
	let pantryStep: (kit: RequestTestKit) => Promise<void> = async () => {};
	const databases = createDatabases({
		pantry: "pantry",
		workers: "workers",
		holderOf: async (sessionId) => standing.find((holder) => holder.sessionId === sessionId) ?? null,
		liveHolders: async () => standing.map((holder) => holder.sessionId),
		sleep: async (ms) => { at += ms; await pantryStep(kit); },
		now: () => at,
		waitMs: 60_000,
	});
	const mail: { id: string; body: string }[] = [];
	const tend = { requests: kit.handle("workers"), sessions: { send: async (message: { id: string; body: string }) => { mail.push(message); } } };
	const tick = () => databases.tick(tend, kit.props("workers"));
	return { kit, clone, databases, tend, tick, mail, later: (ms: number) => { at += ms; }, playPantry: (step: typeof pantryStep) => { pantryStep = step; } };
};

/** Pantry's two moves: ask Workers to configure, then answer the lease with what Workers wrote. */
const pantryServes = (session: string) => {
	let asked = false;
	return async (kit: RequestTestKit) => {
		const pantry = kit.handle("pantry");
		if (!asked) {
			await pantry.open({ id: "configure-l-1", to: "workers", kind: "configure", input: { lease: "l-1", holder: { station: "workers", sessionId: session }, connect: CONNECT } });
			asked = true;
			return;
		}
		const [configured] = (await pantry.list({ id: "configure-l-1" })).requests;
		const [lease] = kit.props("pantry").requests;
		if (configured?.outcome.state !== "settled" || lease === undefined) return;
		await pantry.settle({ id: lease.id, result: { lease: "l-1", instance: "i1", mode: "shared", connect: CONNECT, configured: configured.outcome.result } });
	};
};

describe("asking for a database", () => {
	test("the call opens one lease for the Worker's clone, configures the clone itself while it waits, and answers with the URLs", async () => {
		const s = await setup();
		s.playPantry(pantryServes("worker-a"));
		const answer = await s.databases.ask(s.tend.requests, "worker-a", "shared");
		expect(answer).toMatchObject({ state: "ready", lease: "l-1", mode: "shared", configured: { file: ".env" } });
		expect(answer.text).toBe("Database ready (shared): .env now points at postgresql://postgres:postgres@127.0.0.1:55022/postgres (API http://127.0.0.1:55021).");
		expect(await readFile(join(s.clone, ".env"), "utf8")).toContain("SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:55022/postgres");
		expect(s.kit.standing.filter((request) => request.kind === "lease")).toEqual([]);
	});

	test("the lease names the clone's supabase directory, the mode and the holder, under one id per holder and mode", async () => {
		const s = await setup();
		const seen: unknown[] = [];
		s.playPantry(async (kit) => {
			const [lease] = kit.props("pantry").requests;
			seen.push(lease);
			await kit.handle("pantry").settle({ id: lease!.id, refusal: "Pantry runs its 15 databases." });
		});
		await expect(s.databases.ask(s.tend.requests, "worker-a", "isolated")).rejects.toThrow("Pantry runs its 15 databases.");
		expect(seen[0]).toMatchObject({ id: leaseRequestId("isolated", "worker-a"), to: "pantry", kind: "lease", input: { kind: "supabase", source: join(s.clone, "supabase"), mode: "isolated", holder: { station: "workers", sessionId: "worker-a" } } });
	});

	test("a caller with no checkout, or a repository with no adapter, is refused before anything is asked", async () => {
		const s = await setup([{ sessionId: "tend-worker", station: "workers", cwd: "/clones/tend", repository: "tend" }, { sessionId: "shared-worker", station: "workers", cwd: "/home/me/dev/monorepo" }]);
		await expect(s.databases.ask(s.tend.requests, "stranger", "shared")).rejects.toThrow("Only a Worker standing in its own checkout asks for a database.");
		await expect(s.databases.ask(s.tend.requests, "tend-worker", "shared")).rejects.toThrow("No database adapter for repository tend");
		await expect(s.databases.ask(s.tend.requests, "shared-worker", "shared")).rejects.toThrow("shared checkout");
		expect(s.kit.standing).toEqual([]);
	});

	test("a call that waits too long answers that it is still waiting and keeps its place; the answer that comes later is mailed", async () => {
		const s = await setup();
		const answer = await s.databases.ask(s.tend.requests, "worker-a", "shared");
		expect(answer).toEqual({ state: "waiting", text: expect.stringContaining("Call database again to keep your place") });
		expect(s.kit.props("pantry").requests).toHaveLength(1);
		const [lease] = s.kit.props("pantry").requests;
		await s.kit.handle("pantry").settle({ id: lease!.id, result: { lease: "l-1", instance: "i1", mode: "shared", connect: CONNECT, configured: { file: ".env", keys: ["SUPABASE_DB_URL"] } } });
		await s.tick();
		expect(s.mail).toEqual([{ id: "worker-a", body: expect.stringContaining("your database is ready") }]);
		expect(s.kit.props("workers").asked.filter((request) => request.kind === "lease")).toEqual([]);
	});

	test("a Worker waiting in line wears its place on its card", async () => {
		const s = await setup([{ sessionId: "worker-b", station: "prs", cwd: "/clones/b", repository: "monorepo" }]);
		for (const session of ["worker-a", "worker-b"]) {
			await s.tend.requests.open({ id: leaseRequestId("shared", session), to: "pantry", kind: "lease", input: { kind: "supabase", source: `/clones/${session}/supabase`, mode: "shared", holder: { station: "workers", sessionId: session } } });
		}
		expect([...s.databases.chips(s.kit.props("workers").asked)]).toEqual([["worker-a", "waiting for a database"], ["worker-b", "waiting for a database (2nd)"]]);
	});
});

describe("configuring a clone", () => {
	test("only Pantry configures, only a standing Worker's clone, and only through its repository's adapter", async () => {
		const s = await setup([{ sessionId: "tend-worker", station: "workers", cwd: "/clones/tend", repository: "tend" }]);
		const open = (from: string, id: string, sessionId: string) =>
			s.kit.handle(from).open({ id, to: "workers", kind: "configure", input: { lease: "l-9", holder: { station: "workers", sessionId }, connect: CONNECT } });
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
});

describe("giving databases back", () => {
	test("a release names the holder; Pantry hears it as one request", async () => {
		const s = await setup();
		await s.databases.release(s.tend.requests, "worker-a");
		expect(s.kit.props("pantry").requests).toMatchObject([{ kind: "release", input: { holder: "worker-a" } }]);
	});

	test("the loop renews every standing holder's leases once per ten minutes and forgets the answers", async () => {
		const s = await setup([{ sessionId: "reviewer", station: "prs", cwd: "/clones/r", repository: "monorepo" }]);
		await s.tick();
		await s.tick();
		expect(s.kit.props("pantry").requests.map((request) => request.input)).toEqual([{ holders: ["worker-a", "reviewer"] }]);
		const [renew] = s.kit.props("pantry").requests;
		await s.kit.handle("pantry").settle({ id: renew!.id, result: { renewed: [] } });
		s.later(10 * 60_000);
		await s.tick();
		expect(s.kit.props("pantry").requests).toHaveLength(1);
		expect(s.kit.props("workers").asked.filter((request) => request.outcome.state !== "pending")).toEqual([]);
		expect(s.mail).toEqual([]);
	});
});

describe("done's gate", () => {
	const runner = (diff: string): ManagedCommandRunner => ({
		run: async (argv) => ({ exitCode: 0, stdout: argv.includes("diff") && argv.includes("supabase/config.toml") ? diff : "base\n", stderr: "" }),
	});

	test("a Worker whose diff carries a local project_id is told to revert it; a clean one, or one with no checkout, passes", async () => {
		const holder = { sessionId: "worker-a", station: "workers", cwd: "/clones/a", repository: "monorepo" };
		await expect(refuseDatabaseDrift(runner('-project_id = "monorepo"\n+project_id = "the5324fix"\n'), holder)).rejects.toThrow("Not done yet: supabase/config.toml carries a local project_id or port change");
		await expect(refuseDatabaseDrift(runner(""), holder)).resolves.toBeUndefined();
		await expect(refuseDatabaseDrift(runner('+project_id = "x"\n'), null)).resolves.toBeUndefined();
	});
});
