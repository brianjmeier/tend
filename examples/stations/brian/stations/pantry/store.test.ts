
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
	instances: [{ id: "a1", digest: "d".repeat(64), mode: "shared", needs: "auth", block: 0, workdir: "/pantry/a1", state: "ready", dirty: false, createdAt: "2026-10-01T10:00:00.000Z", connect: { needs: "auth", apiUrl: "http://127.0.0.1:55021", dbUrl: "postgresql://x", anonKey: "k", serviceRoleKey: "s" } }],
	leases: [{ id: "l-1", instance: "a1", mode: "shared", needs: "auth", holder: { station: "workers", sessionId: "s-1", name: "Extract sprint grouping" }, grantedAt: "2026-10-01T10:00:00.000Z", renewedAt: "2026-10-01T10:00:00.000Z", configured: { file: ".env", keys: ["SUPABASE_DB_URL"] } }],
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

test("a record written before Pantry knew needs reads each database and lease as full, the services it ran", async () => {
	const root = await mkdtemp(join(tmpdir(), "tend-pantry-store-"));
	directories.push(root);
	const store = createPoolStore(root);
	const before = {
		...STATE,
		instances: STATE.instances.map(({ needs: _needs, connect, ...instance }) => ({ ...instance, connect: { apiUrl: connect!.needs === "db" ? "" : connect!.apiUrl, dbUrl: connect!.dbUrl, anonKey: "k", serviceRoleKey: "s" } })),
		leases: STATE.leases.map(({ needs: _needs, ...lease }) => lease),
	};
	await writeFile(join(root, "pool.json"), JSON.stringify(before), { mode: 0o600 });
	const read = await store.read();
	expect(read.instances[0]).toMatchObject({ needs: "full", connect: { needs: "full", apiUrl: "http://127.0.0.1:55021" } });
	expect(read.leases[0]).toMatchObject({ needs: "full" });
});

test("a record written before Pantry dated its record reads as one from before dates", async () => {
	const root = await mkdtemp(join(tmpdir(), "tend-pantry-store-"));
	directories.push(root);
	const store = createPoolStore(root);
	const { since: _, ...undated } = STATE;
	await writeFile(join(root, "pool.json"), JSON.stringify(undated), { mode: 0o600 });
	expect((await store.read()).since).toBe(KEPT_FROM_THE_START);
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
