/**
 * The checks summary counts what it names (redesign facts table: "12 of 13
 * green" beside the failing check on the desk's CI step): one name is one
 * check at its worst state, the same reading the failing list is — a rerun
 * that passed after a failure is one passing check, not two. A rolled-up
 * state names no checks and carries no counts.
 */

import { describe, expect, test } from "bun:test";

import { checksFrom, rollupSummary } from "./github";

const run = (name: string, conclusion: string | null, status = "COMPLETED") => ({ __typename: "CheckRun", name, status, conclusion });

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

	test("a rerun counts once, at its worst state; a pending check is neither passed nor failing", () => {
		expect(checksFrom([run("unit", "FAILURE"), run("unit", "SUCCESS"), run("lint", null, "IN_PROGRESS")])).toEqual({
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

	test("a running check as `gh --json` spells it, its conclusion empty, is pending", () => {
		expect(checksFrom([run("unit", "", "IN_PROGRESS")])).toEqual({ state: "running", failing: [], total: 1, passed: 0, pending: 1, skipped: 0 });
	});

	test("the rollup's verdict carries no counts", () => {
		expect(rollupSummary({ state: "FAILURE" })).toEqual({ state: "failing", failing: [] });
	});
});
