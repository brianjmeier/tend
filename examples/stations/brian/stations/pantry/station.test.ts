import { stationIoFixture } from "../../testing/station-io";
/**
 * Pantry as a station: it runs where its settings say, keeps at most the
 * cap its settings name (15 unless told), leaves the heavy containers out,
 * and gives the person — never an agent — the presses on what it reports.
 */

import { expect, test } from "bun:test";

import { DEFAULT_EXCLUDED } from "./kinds/supabase";
import { pantrySettingsOf, poolSettingsOf } from "./settings";
import { createPantryStation } from "./station";
import { subtitleOf, type DrawnInstance } from "./view";

test("a Pantry with nothing configured runs here, caps at 15 and excludes studio, pg-meta, inbucket, logflare, vector and imgproxy", () => {
	const settings = pantrySettingsOf({});
	expect(settings.machine).toBe("local");
	expect(settings.exclude).toEqual([...DEFAULT_EXCLUDED]);
	expect(poolSettingsOf(settings).maxInstances).toBe(15);
	const station = createPantryStation(settings, { now: () => 0, newId: () => "a", environment: { XDG_STATE_HOME: "/nonexistent/tend-test-state" }, commands: stationIoFixture().io.commands });
	expect(station.id).toBe("pantry");
	expect(station.machine).toMatchObject({ transport: "local" });
	expect(station.machine.agent).toBeUndefined();
	expect(station.actions?.stopStray).toMatchObject({ access: "user" });
	expect(station.actions?.releaseLease).toMatchObject({ access: "user" });
});

test("a cap that is not a whole number from 1 to 99 is refused when the station loads", () => {
	expect(() => poolSettingsOf(pantrySettingsOf({ maxInstances: "0" }))).toThrow("a whole number from 1 to 99");
	expect(() => poolSettingsOf(pantrySettingsOf({ maxInstances: "lots" }))).toThrow("a whole number from 1 to 99");
	expect(poolSettingsOf(pantrySettingsOf({ maxInstances: "4" })).maxInstances).toBe(4);
});

test("the subtitle counts what runs against the cap, who waits, and the strays", () => {
	const ready: DrawnInstance = { id: "a", mode: "shared", state: "ready", block: 0, dirty: false, digest: "abc", leases: [] };
	expect(subtitleOf({ max: 15, instances: [ready, { ...ready, id: "b", state: "stopped" }], queue: [], strays: [], events: [], checkedAt: "" })).toBe("1 of 15 databases running");
	expect(subtitleOf({ max: 1, instances: [ready], queue: [{ request: "r", holder: "s", mode: "shared", since: "" }], strays: [{ project: "monorepo", containers: 12, running: 12 }], events: [], checkedAt: "" }))
		.toBe("1 of 1 databases running · 1 waiting · 1 stray stack");
});
