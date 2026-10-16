import { stationIoFixture } from "../../testing/station-io";

import { expect, test } from "bun:test";
import { SettingsRefusal } from "tend";

import { DEFAULT_EXCLUDED } from "./kinds/supabase";
import { pantrySettingsOf, poolSettingsOf } from "./settings";
import { createPantryStation } from "./station";
import { subtitleOf, type DrawnInstance } from "./view";

const CARRIED = { machine: "dev-example", setupRoot: "../..", carryRequestsTo: "workers" };

test("a Pantry configured with only its machine and setup caps at 15 and excludes studio, postgres-meta, mailpit, logflare, vector and imgproxy", () => {
	const settings = pantrySettingsOf(CARRIED);
	expect(settings.machine).toBe("dev-example");
	expect(settings.exclude).toEqual([...DEFAULT_EXCLUDED]);
	expect(poolSettingsOf(settings).maxInstances).toBe(15);
	const station = createPantryStation(settings, { now: () => 0, newId: () => "a", environment: { XDG_STATE_HOME: "/nonexistent/tend-test-state" }, commands: stationIoFixture().io.commands, wait: stationIoFixture().io.wait });
	expect(station.id).toBe("pantry");
	expect(station.machine).toMatchObject({ transport: "ssh", host: "dev-example" });
	expect(station.machine.agent).toBeUndefined();
	expect(station.actions?.stopStray).toMatchObject({ access: "user" });
	expect(station.actions?.releaseLease).toMatchObject({ access: "user" });
});

test("a cap that is not a whole number from 1 to 99 is a settings refusal when the station loads", () => {
	expect(() => poolSettingsOf(pantrySettingsOf({ ...CARRIED, maxInstances: "0" }))).toThrow(SettingsRefusal);
	expect(() => poolSettingsOf(pantrySettingsOf({ ...CARRIED, maxInstances: "0" }))).toThrow("a whole number from 1 to 99");
	expect(() => poolSettingsOf(pantrySettingsOf({ ...CARRIED, maxInstances: "lots" }))).toThrow("a whole number from 1 to 99");
	expect(poolSettingsOf(pantrySettingsOf({ ...CARRIED, maxInstances: "4" })).maxInstances).toBe(4);
});

test("the subtitle counts what runs against the cap, who waits, and the strays", () => {
	const ready: DrawnInstance = { id: "a", mode: "shared", state: "ready", block: 0, dirty: false, digest: "abc", leases: [] };
	expect(subtitleOf({ max: 15, instances: [ready, { ...ready, id: "b", state: "stopped" }], queue: [], strays: [], events: [] })).toBe("1 of 15 databases running");
	expect(subtitleOf({ max: 1, instances: [ready], queue: [{ request: "r", holder: "s", name: "s", mode: "shared", since: "" }], strays: [{ project: "monorepo", containers: 12, running: 12 }], events: [] }))
		.toBe("1 of 1 databases running · 1 waiting · 1 other stack running");
	expect(subtitleOf({ max: 1, instances: [], queue: [], strays: [{ project: "stackcover", containers: 12, running: 0 }], events: [] })).toBe("0 of 1 databases running");
});
