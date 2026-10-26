import { stationIoFixture } from "../../testing/station-io";

import { expect, test } from "bun:test";
import { SettingsRefusal } from "tend";

import { PANTRY_SETTINGS, pantrySettingsOf } from "./settings";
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

test("a cap or an exclude list is no longer a Pantry setting, and naming one is a settings refusal carrying Pantry's settings", () => {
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
