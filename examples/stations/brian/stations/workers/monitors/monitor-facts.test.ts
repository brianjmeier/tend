
import { describe, expect, test } from "bun:test";

import { monitorsChip, type MonitorFact } from "./monitor-facts";

const fact = (name: string, status: MonitorFact["status"]): Pick<MonitorFact, "name" | "status"> => ({ name, status });

describe("monitorsChip", () => {
	test("nothing for a Worker without monitors", () => {
		expect(monitorsChip([])).toBeNull();
	});

	test("counts the monitors and says nothing more while none needs a look; the title names each with its status", () => {
		expect(monitorsChip([fact("ci", "ok")])).toEqual({ text: "1 monitor", title: "ci · ok", tone: "neutral" });
		expect(monitorsChip([fact("ci", "ok"), fact("lint", "paused"), fact("deploy", "pending")])).toEqual({
			text: "3 monitors",
			title: "ci · ok\nlint · paused\ndeploy · pending",
			tone: "neutral",
		});
	});

	test("an alert or an error turns the chip amber and worded: how many of how many", () => {
		expect(monitorsChip([fact("ci", "alert"), fact("lint", "ok"), fact("deploy", "ok")])).toEqual({
			text: "1 of 3 alert",
			title: "ci · alert\nlint · ok\ndeploy · ok",
			tone: "amber",
		});
		expect(monitorsChip([fact("ci", "error"), fact("lint", "alert")])?.text).toBe("2 of 2 alert");
	});
});
