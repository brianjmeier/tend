
import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EMPTY_POOL, KEPT_FROM_THE_START, type PoolState } from "./pool";
import { createPoolStore } from "./store";

let directories: string[] = [];
afterEach(async () => {
	await Promise.all(directories.map((directory) => rm(directory, { recursive: true, force: true })));
	directories = [];
});

const STATE: PoolState = {
	since: "2026-10-01T09:00:00.000Z",
	goldens: [
		{ key: "k".repeat(64), digest: "d".repeat(64), cli: "2.105.0", workdir: "/pantry/golden/kkkkkkkkkkkk", createdAt: "2026-10-01T09:30:00.000Z", lastUsedAt: "2026-10-01T10:00:00.000Z", state: "ready", image: "public.ecr.aws/supabase/postgres:17.6.1.132", builtAt: "2026-10-01T09:31:00.000Z" },
		{ key: "f".repeat(64), digest: "e".repeat(64), cli: "2.105.0", workdir: "/pantry/golden/ffffffffffff", createdAt: "2026-10-01T09:30:00.000Z", lastUsedAt: "2026-10-01T10:00:00.000Z", state: "failed", trouble: "source", error: "ERROR: column \"x\" does not exist" },
	],
	instances: [{ id: "a1", digest: "d".repeat(64), golden: "k".repeat(64), mode: "shared", needs: "auth", block: 0, workdir: "/pantry/a1", storage: null, state: "ready", dirty: false, createdAt: "2026-10-01T10:00:00.000Z", connect: { needs: "auth", apiUrl: "http://127.0.0.1:55021", dbUrl: "postgresql://x", anonKey: "k", serviceRoleKey: "s" } }],
	leases: [{ id: "l-1", instance: "a1", mode: "shared", needs: "auth", slot: "main", holder: { station: "workers", sessionId: "s-1", name: "Extract sprint grouping" }, grantedAt: "2026-10-01T10:00:00.000Z", renewedAt: "2026-10-01T10:00:00.000Z", pausedAt: null, missingSince: null, kept: false, idleSince: "2026-10-01T10:05:00.000Z", lastUsedAt: "2026-10-01T10:02:00.000Z", configured: { file: ".env", keys: ["SUPABASE_DB_URL"] } }],
	events: [{ at: "2026-10-01T10:00:00.000Z", text: "a1 is up." }],
};

test("a fresh Pantry holds nothing; what it writes it reads back", async () => {
	const root = await mkdtemp(join(tmpdir(), "tend-pantry-store-"));
	directories.push(root);
	const store = createPoolStore(join(root, "pantry"));
	expect(await store.read()).toEqual(EMPTY_POOL);
	await store.write(STATE);
	expect(await store.read()).toEqual(STATE);
});

test("a lease written before holders carried names reads back named by its session", async () => {
	const root = await mkdtemp(join(tmpdir(), "tend-pantry-store-"));
	directories.push(root);
	const store = createPoolStore(root);
	const unnamed = { ...STATE, leases: STATE.leases.map(({ holder, ...lease }) => ({ ...lease, holder: { station: holder.station, sessionId: holder.sessionId } })) };
	await writeFile(join(root, "pool.json"), JSON.stringify(unnamed), { mode: 0o600 });
	expect((await store.read()).leases[0]!.holder).toEqual({ station: "workers", sessionId: "s-1", name: "s-1" });
});

test("a lease written before Pantry tracked idleness reads as not idle, last used when it was last renewed", async () => {
	const root = await mkdtemp(join(tmpdir(), "tend-pantry-store-"));
	directories.push(root);
	const store = createPoolStore(root);
	const before = { ...STATE, leases: STATE.leases.map(({ idleSince: _idle, lastUsedAt: _used, ...lease }) => lease) };
	await writeFile(join(root, "pool.json"), JSON.stringify(before), { mode: 0o600 });
	expect((await store.read()).leases[0]).toMatchObject({ idleSince: null, lastUsedAt: "2026-10-01T10:00:00.000Z" });
});

test("a lease written before holders held named leases reads back as their main one", async () => {
	const root = await mkdtemp(join(tmpdir(), "tend-pantry-store-"));
	directories.push(root);
	const store = createPoolStore(root);
	const before = { ...STATE, leases: STATE.leases.map(({ slot: _slot, ...lease }) => lease) };
	await writeFile(join(root, "pool.json"), JSON.stringify(before), { mode: 0o600 });
	expect((await store.read()).leases[0]!.slot).toBe("main");
});

test("a record written before Pantry knew needs reads each database and lease as full, the services it ran", async () => {
	const root = await mkdtemp(join(tmpdir(), "tend-pantry-store-"));
	directories.push(root);
	const store = createPoolStore(root);
	const { goldens: _goldens, ...beforeGoldens } = STATE;
	const before = {
		...beforeGoldens,
		instances: STATE.instances.map(({ needs: _needs, golden: _golden, connect, ...instance }) => ({ ...instance, connect: { apiUrl: connect!.needs === "db" ? "" : connect!.apiUrl, dbUrl: connect!.dbUrl, anonKey: "k", serviceRoleKey: "s" } })),
		leases: STATE.leases.map(({ needs: _needs, ...lease }) => lease),
	};
	await writeFile(join(root, "pool.json"), JSON.stringify(before), { mode: 0o600 });
	const read = await store.read();
	expect(read.instances[0]).toMatchObject({ needs: "full", golden: null, connect: { needs: "full", apiUrl: "http://127.0.0.1:55021" } });
	expect(read.goldens).toEqual([]);
	expect(read.leases[0]).toMatchObject({ needs: "full" });
});

test("a record from before goldens is cut over once: a database in use keeps running, idle and stopped ones give up their data, failed ones are taken down", async () => {
	const root = await mkdtemp(join(tmpdir(), "tend-pantry-store-"));
	directories.push(root);
	const store = createPoolStore(root);
	const old = (id: string, mode: string, state: string) => ({ id, digest: "d".repeat(64), mode, block: Number(id.replace(/\D/g, "")), workdir: `/pantry/${id}`, state, dirty: state !== "ready", createdAt: "2026-10-01T08:00:00.000Z" });
	await writeFile(join(root, "pool.json"), JSON.stringify({
		since: "2026-10-01T07:00:00.000Z",
		instances: [old("i1", "isolated", "ready"), old("i2", "shared", "stopped"), old("i3", "shared", "ready"), old("i4", "shared", "failed")],
		leases: [{ id: "l-1", instance: "i1", mode: "isolated", holder: { station: "workers", sessionId: "s-1", name: "Fix the invite flow" }, grantedAt: "2026-10-01T08:00:00.000Z", renewedAt: "2026-10-01T08:00:00.000Z" }],
		events: [],
	}), { mode: 0o600 });
	const read = await store.read();
	expect(read.instances.map((instance) => [instance.id, instance.state, instance.needs, instance.golden])).toEqual([
		["i1", "ready", "full", null],
		["i2", "removing", "full", null],
		["i3", "removing", "full", null],
		["i4", "failed", "full", null],
	]);
	await store.write(read);
	expect(await store.read()).toEqual(read);
});

test("a record written before Pantry dated its record reads as one from before dates", async () => {
	const root = await mkdtemp(join(tmpdir(), "tend-pantry-store-"));
	directories.push(root);
	const store = createPoolStore(root);
	const { since: _, goldens: _goldens, ...undated } = STATE;
	await writeFile(join(root, "pool.json"), JSON.stringify(undated), { mode: 0o600 });
	expect((await store.read()).since).toBe(KEPT_FROM_THE_START);
});

test("a record of this build must say what each database needs and which schema it was cloned from", async () => {
	const root = await mkdtemp(join(tmpdir(), "tend-pantry-store-"));
	directories.push(root);
	const store = createPoolStore(root);
	const { needs: _needs, ...unneeded } = STATE.instances[0]!;
	await writeFile(join(root, "pool.json"), JSON.stringify({ ...STATE, instances: [unneeded] }), { mode: 0o600 });
	await expect(store.read()).rejects.toThrow("does not read as Pantry's record");
	await writeFile(join(root, "pool.json"), JSON.stringify({ ...STATE, goldens: [{ ...STATE.goldens[0], state: "ready", image: undefined }] }), { mode: 0o600 });
	await expect(store.read()).rejects.toThrow("does not read as Pantry's record");
});

test("a record that does not read as Pantry's refuses, naming the file, and never tells the person to remove it", async () => {
	const root = await mkdtemp(join(tmpdir(), "tend-pantry-store-"));
	directories.push(root);
	const store = createPoolStore(root);
	await writeFile(join(root, "pool.json"), JSON.stringify({ instances: [{ id: "a1" }], leases: [], events: [] }), { mode: 0o600 });
	const refusal = await store.read().then(() => "", (error: Error) => error.message);
	expect(refusal).toStartWith("Pantry's pool.json does not read as Pantry's record");
	expect(refusal).not.toMatch(/\bremove\b|\bdelete\b/);
});
