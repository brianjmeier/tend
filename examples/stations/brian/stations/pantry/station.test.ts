import { stationIoFixture } from "../../testing/station-io";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";


import { expect, test } from "bun:test";
import { SettingsRefusal } from "tend";

import { maxRunningOf, PANTRY_SETTINGS, pantrySettingsOf } from "./settings";
import { createPantryStation } from "./station";
import { subtitleOf, type DrawnInstance } from "./view";

const CARRIED = { machine: "dev-example", setupRoot: "../..", carryRequestsTo: "workers" };

test("a Pantry configured with only its machine and setup loads, and its presses are the person's", () => {
	const settings = pantrySettingsOf(CARRIED);
	expect(settings.machine).toBe("dev-example");
	const station = createPantryStation(settings, { now: () => 0, newId: () => "a", environment: { XDG_STATE_HOME: "/nonexistent/tend-test-state" }, commands: stationIoFixture().io.commands, wait: stationIoFixture().io.wait });
	expect(station.id).toBe("pantry");
	expect(station.machine).toMatchObject({ transport: "ssh", host: "dev-example" });
	expect(station.machine.agent).toBeUndefined();
	expect(station.actions?.stopStray).toMatchObject({ access: "user" });
	expect(station.actions?.releaseLease).toMatchObject({ access: "user" });
});

test("the running cap reads as a whole number of databases, 8 unless set, and anything else is refused", () => {
	expect(maxRunningOf(pantrySettingsOf(CARRIED))).toBe(8);
	expect(maxRunningOf(pantrySettingsOf({ ...CARRIED, maxRunning: "12" }))).toBe(12);
	for (const unreadable of ["0", "-1", "2.5", "eight"]) {
		expect(() => maxRunningOf(pantrySettingsOf({ ...CARRIED, maxRunning: unreadable }))).toThrow(`Pantry's maxRunning must be a whole number of databases, at least 1; it reads "${unreadable}".`);
	}
});

test("maxInstances or an exclude list is no longer a Pantry setting, and naming one is a settings refusal carrying Pantry's settings", () => {
	let refusal: unknown = null;
	try {
		pantrySettingsOf({ ...CARRIED, maxInstances: "4" });
	} catch (error) {
		refusal = error;
	}
	expect(refusal).toBeInstanceOf(SettingsRefusal);
	expect((refusal as SettingsRefusal).settings).toBe(PANTRY_SETTINGS);
	expect(() => pantrySettingsOf({ ...CARRIED, maxInstances: "4" })).toThrow('The setting "maxInstances" is not one "pantry" declares.');
	expect(() => pantrySettingsOf({ ...CARRIED, exclude: ["studio"] })).toThrow('The setting "exclude" is not one "pantry" declares.');
});

const FIGURES = { memoryAsked: 0, databases: { count: 0, bytes: 0 }, schemas: { count: 0, bytes: 0 }, diskFree: null };

test("the subtitle counts what runs, who waits, the strays and the free disk", () => {
	const ready: DrawnInstance = { id: "a", mode: "shared", needs: "full", state: "ready", block: 0, dirty: false, digest: "abc", bytes: 0, leases: [] };
	expect(subtitleOf({ figures: FIGURES, schemas: [], instances: [ready, { ...ready, id: "b", state: "stopped" }], queue: [], strays: [], events: [] })).toBe("1 database running");
	expect(subtitleOf({ figures: FIGURES, schemas: [], instances: [ready, { ...ready, id: "b" }], queue: [{ request: "r", holder: "s", name: "s", mode: "shared", needs: "full", since: "", waitingFor: "schema" }], strays: [{ project: "monorepo", containers: 12, running: 12 }], events: [] }))
		.toBe("2 databases running · 1 waiting · 1 other stack running");
	expect(subtitleOf({ figures: { ...FIGURES, diskFree: 48.2e9 }, schemas: [], instances: [ready], queue: [], strays: [], events: [] })).toBe("1 database running · 48.2 GB free");
	expect(subtitleOf({ figures: FIGURES, schemas: [], instances: [], queue: [], strays: [{ project: "stackcover", containers: 12, running: 0 }], events: [] })).toBe("0 databases running");
});

const stopFixture = () => {
	const home = mkdtempSync(join(tmpdir(), "pantry-stop-"));
	const ran: (readonly string[])[] = [];
	const killed: (readonly string[])[] = [];
	let waiting = false;
	const commands = () => ({
		run: (argv: readonly string[], options?: { signal?: AbortSignal }) => {
			ran.push(argv);
			if (!waiting || argv[0] !== "docker") return Promise.resolve({ exitCode: 0, stdout: "", stderr: "" });
			return new Promise<never>((_, reject) => options?.signal?.addEventListener("abort", () => { killed.push(argv); reject(new Error(`${argv[0]} was cancelled.`)); }, { once: true }));
		},
	});
	const station = createPantryStation(pantrySettingsOf(CARRIED), { now: () => Date.parse("2026-10-26T12:00:00.000Z"), newId: () => "a", environment: { XDG_STATE_HOME: home }, commands: commands as never, wait: stationIoFixture().io.wait });
	const draws: unknown[] = [];
	const tend = {
		draw: async (draw: unknown) => { draws.push(draw); },
		memory: { ask: async () => ({ granted: true }), withdraw: async () => {} },
		requests: { list: async () => ({ requests: [] }), progress: async () => {}, forget: async () => {} },
	} as never;
	const pass = (signal: AbortSignal) => Promise.resolve(station.loop!.run(tend, { machine: "local", id: "pantry", title: "Pantry", sessions: [], requests: [], asked: [], fallback: null, signal }));
	const poolFile = join(home, "tend", "pantry", "pool.json");
	return { pass, ran, killed, draws, poolFile, waitOnDocker: () => { waiting = true; } };
};

const within100ms = <A>(work: Promise<A>): Promise<A | "hung"> => Promise.race([work, new Promise<"hung">((resolve) => setTimeout(() => resolve("hung"), 100))]);

test("a pass stopped while a docker command waits ends within 100 ms, kills the command and leaves pool.json as the last finished step wrote it", async () => {
	const f = stopFixture();
	await f.pass(new AbortController().signal);
	expect(f.draws).toHaveLength(1);
	f.waitOnDocker();
	const stop = new AbortController();
	const before = f.ran.length;
	const passing = f.pass(stop.signal).then(() => "ended", (error: unknown) => `ended: ${(error as Error).message}`);
	while (f.ran.length === before) await new Promise((resolve) => setImmediate(resolve));
	const written = readFileSync(f.poolFile, "utf8");
	stop.abort(new Error("the loop stopped"));
	expect(await within100ms(passing)).toStartWith("ended");
	await new Promise((resolve) => setImmediate(resolve));
	expect(f.killed.map((argv) => argv[0])).toEqual(["docker"]);
	expect(readFileSync(f.poolFile, "utf8")).toBe(written);
	expect(f.draws).toHaveLength(1);
});

test("a pass begun after its stop runs no command, writes no pool.json and draws nothing", async () => {
	const f = stopFixture();
	const stop = new AbortController();
	stop.abort();
	await f.pass(stop.signal).catch(() => {});
	expect(f.ran).toEqual([]);
	expect(existsSync(f.poolFile)).toBe(false);
	expect(f.draws).toEqual([]);
});

test("each pass runs its commands through its own handle, never the first pass's", async () => {
	const home = mkdtempSync(join(tmpdir(), "pantry-handles-"));
	const ranBy: string[] = [];
	const commands = (handle: { name: string }) => ({
		run: async () => { ranBy.push(handle.name); return { exitCode: 0, stdout: "", stderr: "" }; },
	});
	const station = createPantryStation(pantrySettingsOf(CARRIED), { now: () => Date.parse("2026-10-26T12:00:00.000Z"), newId: () => "a", environment: { XDG_STATE_HOME: home }, commands: commands as never, wait: stationIoFixture().io.wait });
	const handle = (name: string) => ({
		name,
		draw: async () => {},
		memory: { ask: async () => ({ granted: true }), withdraw: async () => {} },
		requests: { list: async () => ({ requests: [] }), progress: async () => {}, forget: async () => {} },
	}) as never;
	const pass = (tend: never) => Promise.resolve(station.loop!.run(tend, { machine: "local", id: "pantry", title: "Pantry", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal }));

	await pass(handle("stopped pass"));
	const first = ranBy.length;
	await pass(handle("next pass"));

	expect(first).toBeGreaterThan(0);
	expect(new Set(ranBy.slice(first))).toEqual(new Set(["next pass"]));
});
