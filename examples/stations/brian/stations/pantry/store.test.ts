/**
 * Pantry's record survives its daemon: written whole and privately, read
 * back as written, and a damaged file refuses the pass rather than letting
 * Pantry forget databases that still run.
 */

import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EMPTY_POOL, type PoolState } from "./pool";
import { createPoolStore } from "./store";

let directories: string[] = [];
afterEach(async () => {
	await Promise.all(directories.map((directory) => rm(directory, { recursive: true, force: true })));
	directories = [];
});

const STATE: PoolState = {
	instances: [{ id: "a1", digest: "d".repeat(64), mode: "shared", block: 0, workdir: "/pantry/a1", state: "ready", dirty: false, createdAt: "2026-10-01T10:00:00.000Z", connect: { apiUrl: "http://127.0.0.1:55021", dbUrl: "postgresql://x", anonKey: "k", serviceRoleKey: "s" } }],
	leases: [{ id: "l-1", instance: "a1", mode: "shared", holder: { station: "workers", sessionId: "s-1" }, grantedAt: "2026-10-01T10:00:00.000Z", renewedAt: "2026-10-01T10:00:00.000Z", configured: { file: ".env", keys: ["SUPABASE_DB_URL"] } }],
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

test("a record that does not read as Pantry's refuses, naming the file", async () => {
	const root = await mkdtemp(join(tmpdir(), "tend-pantry-store-"));
	directories.push(root);
	const store = createPoolStore(root);
	await writeFile(join(root, "pool.json"), JSON.stringify({ instances: [{ id: "a1" }], leases: [], events: [] }), { mode: 0o600 });
	await expect(store.read()).rejects.toThrow("Pantry's pool.json does not read as Pantry's record");
});
