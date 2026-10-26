
import { describe, expect, test } from "bun:test";

import { checksFrom, rollupSummary } from "./github";

const run = (name: string, conclusion: string | null, status = "COMPLETED", startedAt: string | null = null) => ({ __typename: "CheckRun", name, status, conclusion, startedAt });

describe("checksFrom", () => {
	test("names the failing checks and counts every name, passed and skipped among them", () => {
		expect(checksFrom([run("lint", "SUCCESS"), run("unit", "SUCCESS"), run("ADR Approval Gate", "FAILURE"), run("e2e", "SKIPPED")])).toEqual({
			state: "failing",
			failing: ["ADR Approval Gate"],
			total: 4,
			passed: 2,
			pending: 0,
			skipped: 1,
		});
	});

	test("a rerun counts once, at its latest run; a pending check is neither passed nor failing", () => {
		expect(checksFrom([run("unit", "SUCCESS", "COMPLETED", "2026-10-26T20:17:12Z"), run("unit", "FAILURE", "COMPLETED", "2026-10-26T20:21:05Z"), run("lint", null, "IN_PROGRESS")])).toEqual({
			state: "failing",
			failing: ["unit"],
			total: 2,
			passed: 0,
			pending: 1,
			skipped: 0,
		});
		expect(checksFrom([run("lint", "SUCCESS"), run("unit", null, "QUEUED")])).toEqual({ state: "running", failing: [], total: 2, passed: 1, pending: 1, skipped: 0 });
		expect(checksFrom([run("lint", "SUCCESS")])).toEqual({ state: "passing", failing: [], total: 1, passed: 1, pending: 0, skipped: 0 });
		expect(checksFrom([run("lint", "SUCCESS"), run("e2e", "SKIPPED")])).toEqual({ state: "passing", failing: [], total: 2, passed: 1, pending: 0, skipped: 1 });
	});

	test("a run that is still going outranks the finished runs of its name", () => {
		expect(checksFrom([run("unit", null, "QUEUED", "0001-01-01T00:00:00Z"), run("unit", "FAILURE", "COMPLETED", "2026-10-26T20:16:59Z")])).toEqual({ state: "running", failing: [], total: 1, passed: 0, pending: 1, skipped: 0 });
	});

	test("a run cancelled in favour of a later one that passed no longer fails the checks", () => {
		expect(checksFrom([
			run("ADR Approval Gate", "CANCELLED", "COMPLETED", "2026-10-26T20:16:59Z"),
			run("ADR Approval Gate", "SUCCESS", "COMPLETED", "2026-10-26T20:17:12Z"),
			run("lint", "SUCCESS", "COMPLETED", "2026-10-26T20:17:00Z"),
		])).toEqual({ state: "passing", failing: [], total: 2, passed: 2, pending: 0, skipped: 0 });
	});

	test("a running check as `gh --json` spells it, its conclusion empty, is pending", () => {
		expect(checksFrom([run("unit", "", "IN_PROGRESS")])).toEqual({ state: "running", failing: [], total: 1, passed: 0, pending: 1, skipped: 0 });
	});

	test("the rollup's verdict carries no counts", () => {
		expect(rollupSummary({ state: "FAILURE" })).toEqual({ state: "failing", failing: [] });
	});
});
