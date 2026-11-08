import { expect, test } from "bun:test";

import { configureAskOf, covers, leaseAskOf, leasedOf, storedConnectOf } from "./pantry-protocol";

const HOLDER = { station: "workers", sessionId: "s-1", name: "Fix the invite flow" };
const API = { apiUrl: "http://127.0.0.1:55021", anonKey: "anon", serviceRoleKey: "service" };
const DB_URL = "postgresql://postgres:postgres@127.0.0.1:55022/postgres";

test("a lease that does not say what it needs is refused, naming the three needs", () => {
	expect(() => leaseAskOf({ kind: "supabase", source: "/clones/a/supabase", mode: "shared", holder: HOLDER })).toThrow("needs: db|auth|full");
	expect(() => leaseAskOf({ kind: "supabase", source: "/clones/a/supabase", mode: "shared", needs: "storage", holder: HOLDER })).toThrow("needs: db|auth|full");
	expect(leaseAskOf({ kind: "supabase", source: "/clones/a/supabase", mode: "shared", needs: "auth", holder: HOLDER })).toMatchObject({ needs: "auth" });
});

test("a db database carries only its URL; an auth or full one carries the API and its keys too", () => {
	const db = { needs: "db" as const, dbUrl: DB_URL };
	const auth = { needs: "auth" as const, dbUrl: DB_URL, ...API };
	expect(configureAskOf({ lease: "l-1", mode: "shared", holder: HOLDER, connect: db }).connect).toEqual({ needs: "db", dbUrl: DB_URL });
	expect(configureAskOf({ lease: "l-1", mode: "shared", holder: HOLDER, connect: auth }).connect).toEqual(auth);
	expect(() => configureAskOf({ lease: "l-1", mode: "shared", holder: HOLDER, connect: { needs: "full", dbUrl: DB_URL } })).toThrow();
	expect(leasedOf({ lease: "l-1", instance: "1", mode: "isolated", needs: "db", connect: db, configured: { file: ".env", keys: ["SUPABASE_DB_URL"] } })).toMatchObject({ needs: "db", connect: db });
	expect(() => leasedOf({ lease: "l-1", instance: "1", mode: "isolated", connect: db, configured: { file: ".env", keys: [] } })).toThrow();
});

test("a stronger need covers a weaker one, never the other way", () => {
	expect(covers("full", "auth")).toBe(true);
	expect(covers("auth", "db")).toBe(true);
	expect(covers("db", "db")).toBe(true);
	expect(covers("db", "auth")).toBe(false);
	expect(covers("auth", "full")).toBe(false);
});

test("a connect stored before needs existed reads as full, since that is what it ran", () => {
	expect(storedConnectOf({ dbUrl: DB_URL, ...API })).toEqual({ needs: "full", dbUrl: DB_URL, ...API });
	expect(storedConnectOf({ needs: "db", dbUrl: DB_URL })).toEqual({ needs: "db", dbUrl: DB_URL });
	expect(storedConnectOf({ dbUrl: DB_URL })).toBeNull();
});

test("a storage companion may say how its emulator advertises itself, as a service other than its own and a command of text", () => {
	const ask = { kind: "supabase", source: "/clones/a/supabase", mode: "isolated", needs: "auth", holder: HOLDER };
	const companion = { compose: "/clones/a/docker-compose.fake-gcs.yml", service: "fake-gcs", port: 4443 };
	const advertise = { service: "fake-gcs-backend", command: ["-external-url", "{url}", "-public-host", "{host}"] };
	expect(leaseAskOf({ ...ask, storage: { ...companion, advertise } }).storage).toEqual({ ...companion, advertise });
	expect(leaseAskOf({ ...ask, storage: companion }).storage).toEqual(companion);
	expect(() => leaseAskOf({ ...ask, storage: { ...companion, advertise: { service: "fake-gcs", command: ["-x"] } } })).toThrow("advertise");
	expect(() => leaseAskOf({ ...ask, storage: { ...companion, advertise: { service: "fake-gcs-backend", command: [4444] } } })).toThrow("advertise");
	expect(() => leaseAskOf({ ...ask, storage: { ...companion, advertise: { service: "fake-gcs-backend", command: [] } } })).toThrow("advertise");
});
