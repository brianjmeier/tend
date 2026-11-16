import { expect, test } from "bun:test";

import { stationIoFixture } from "../../../testing/station-io";
import { createWorkersProfile } from "../lib/workflow-profile";
import { workersSettingsOf } from "../settings";
import { workerSkillsOf } from "../worker-program";

const modeOf = (ogimap?: string) => createWorkersProfile(workersSettingsOf({ repositories: ["me/app"], ...(ogimap === undefined ? {} : { ogimap }) }), stationIoFixture().io).providers.ogimap;

test("the Ogimap setting is ask unless set, takes off, ask or auto, and refuses any other word", () => {
	expect(modeOf()).toBe("ask");
	expect(modeOf("")).toBe("ask");
	expect(modeOf("Auto")).toBe("auto");
	expect(modeOf("off")).toBe("off");
	expect(() => modeOf("always")).toThrow('The setting "ogimap" of "workers" is "always"; use one of off, ask, auto.');
});

test("a Worker carries the Ogimap skill for ask and auto, each saying when to reach for the map, and none when it is off", () => {
	const skillOf = (mode: "off" | "ask" | "auto") => workerSkillsOf({ pantry: false, gcloudAuth: false, ogimap: mode }, "backlog", "pi")["worker-ogimap"];
	expect(skillOf("off")).toBeUndefined();
	expect(skillOf("ask")).toContain("offer the map in one line");
	expect(skillOf("ask")).not.toContain("without asking first");
	expect(skillOf("auto")).toContain("use Ogimap without asking first");
	for (const mode of ["ask", "auto"] as const) {
		expect(skillOf(mode)).toContain("call ogimapStart");
		expect(skillOf(mode)).toContain("Change nothing yet.");
		expect(skillOf(mode)).toContain("A map to understand code, not to change it");
	}
});
