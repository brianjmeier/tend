import { describe, expect, test } from "bun:test";

import { codeChip, savedCodeFactsOf, type SavedCodeFact } from "./code-facts";
import type { MonitorFact } from "./monitors/monitor-facts";

const fact = (name: string, status: MonitorFact["status"], ran: string | null = null): Pick<MonitorFact, "name" | "status" | "ran"> => ({ name, status, ran });

describe("codeChip with monitors only", () => {
	test("nothing for a Worker without monitors", () => {
		expect(codeChip([], [])).toBeNull();
	});

	test("counts the monitors and says nothing more while none needs a look; the title names each with its status", () => {
		expect(codeChip([], [fact("ci", "ok")])).toEqual({ text: "1 monitor", title: "ci · ok", tone: "neutral" });
		expect(codeChip([], [fact("ci", "ok"), fact("lint", "paused"), fact("deploy", "pending")])).toEqual({
			text: "3 monitors",
			title: "ci · ok\nlint · paused\ndeploy · pending",
			tone: "neutral",
		});
	});

	test("an alert or an error turns the chip amber and worded: how many of how many", () => {
		expect(codeChip([], [fact("ci", "alert"), fact("lint", "ok"), fact("deploy", "ok")])).toEqual({
			text: "1 of 3 alert",
			title: "ci · alert\nlint · ok\ndeploy · ok",
			tone: "amber",
		});
		expect(codeChip([], [fact("ci", "error"), fact("lint", "alert")])?.text).toBe("2 of 2 alert");
	});

	test("a monitor whose action ran says which action, in the chip and its title line", () => {
		expect(codeChip([], [fact("upstream-done", "disabled", "workers.delegate"), fact("ci", "ok")])).toEqual({
			text: "ran workers.delegate",
			title: "upstream-done · ran workers.delegate\nci · ok",
			tone: "neutral",
		});
	});
});

describe("savedCodeFactsOf", () => {
	test("reads each held session's saved code without its source; a session with none or one that cannot be read is left out", async () => {
		const record = { name: "gather", kind: "program" as const, source: "return 1", args: { pr: "number" }, sha256: "a".repeat(64), revision: 2, savedBy: { session: "s1", callsign: "fox" }, savedAt: "2026-10-25T09:00:00.000Z" };
		const held = async (sessionId: string) => {
			if (sessionId === "gone") throw new Error("not held");
			return { code: sessionId === "s1" ? [record] : [] };
		};
		expect(await savedCodeFactsOf(["s1", "s2", "gone"], held)).toEqual({
			s1: [{ name: "gather", kind: "program", revision: 2, savedAt: "2026-10-25T09:00:00.000Z", sha256: "a".repeat(64), lastRun: null, runs: 0 }],
		});
	});

	test("a program that ran carries its last run and how many times it ran, not the whole ledger", async () => {
		const runs = {
			count: 27,
			recent: [
				{ at: "2026-10-25T09:01:00.000Z", ms: 40, ok: true as const },
				{ at: "2026-10-25T09:02:00.000Z", ms: 1_200, ok: false as const, error: "The saved program \"gather\" threw: no such pr" },
			],
		};
		const entry = { name: "gather", kind: "program" as const, sha256: "a".repeat(64), revision: 2, savedBy: { session: "s1", callsign: "fox" }, savedAt: "2026-10-25T09:00:00.000Z", runs };
		expect(await savedCodeFactsOf(["s1"], async () => ({ code: [entry] }))).toEqual({
			s1: [{ name: "gather", kind: "program", revision: 2, savedAt: "2026-10-25T09:00:00.000Z", sha256: "a".repeat(64), lastRun: runs.recent[1]!, runs: 27 }],
		});
	});
});

const saved = (name: string, kind: SavedCodeFact["kind"], revision: number): Pick<SavedCodeFact, "name" | "kind" | "revision"> => ({ name, kind, revision });

describe("codeChip folds saved code and monitors", () => {
	test("nothing for a session that saved nothing and watches nothing", () => {
		expect(codeChip([], [])).toBeNull();
	});

	test("saved code alone counts what was saved; the title names each with its kind and revision", () => {
		expect(codeChip([saved("gather", "program", 1)], [])).toEqual({ text: "1 saved", title: "gather · program, revision 1", tone: "neutral" });
		expect(codeChip([saved("gather", "program", 3), saved("pr-card", "render", 1)], [])).toEqual({
			text: "2 saved",
			title: "gather · program, revision 3\npr-card · render, revision 1",
			tone: "neutral",
		});
	});

	test("both read as one chip: what was saved, then what the monitors say", () => {
		expect(codeChip([saved("gather", "program", 1), saved("ci-red", "check", 2)], [fact("ci", "ok"), fact("lint", "ok")])).toEqual({
			text: "2 saved · 2 monitors",
			title: "gather · program, revision 1\nci-red · check, revision 2\nci · ok\nlint · ok",
			tone: "neutral",
		});
	});

	test("an alerting monitor turns the folded chip amber", () => {
		expect(codeChip([saved("gather", "program", 1), saved("pr-card", "render", 1)], [fact("ci", "alert"), fact("lint", "ok"), fact("deploy", "ok")])).toEqual({
			text: "2 saved · 1 of 3 alert",
			title: "gather · program, revision 1\npr-card · render, revision 1\nci · alert\nlint · ok\ndeploy · ok",
			tone: "amber",
		});
	});
});
