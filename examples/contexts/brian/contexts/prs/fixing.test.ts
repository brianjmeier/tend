/**
 * The last fix report outlives its lane (PR-06). Fix desk #3467: the worker
 * reported "CI is fully green (44/44)", the lane settled, Brian pressed Stop
 * fixing — and the lane record went with the report, the desk's only account
 * of what the worker did. The runtime now keeps the report beside the lanes,
 * keyed by PR, until the PR merges or Brian dismisses it; a runtime file from
 * before this remembers none.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { dismissFixReport, recordFixReport, stopFixing } from "./fixing";
import { loadFixRuntime, type FixLastReport, type FixReport } from "./internal/fix-runtime";

const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});

const SHA = "b".repeat(40);
const fold = (state: "running" | "done") => ({
	id: "pass-1:ci",
	kind: "ci",
	label: "CI · 2 failing suites",
	reasons: ["lint", "unit"],
	threadIndexes: [],
	threadIds: [],
	state,
	attempt: 1,
	...(state === "done" ? { summary: "PR #3467 CI is fully green (44/44)." } : {}),
});
const report: FixReport = {
	pr: 3467,
	verdict: "already-fixed",
	summary: "PR #3467 CI is fully green (44/44).",
	questions: ["Keep the fallback?"],
	observedAt: "2026-09-11T10:00:00Z",
	headSha: SHA,
	ciStatus: "passing",
	threadsAnswered: [],
	followUps: [],
};

/** A fix list path in a fresh temp root; the runtime file sits beside it,
 *  written as the daemon would have left it. Each test its own path: the
 *  runtime is module state keyed by the list's path. */
const listPath = (runtime: object): string => {
	const root = mkdtempSync(join(tmpdir(), "tend-prs-fixing-"));
	garbage.push(root);
	const path = join(root, "fix-list.json");
	writeFileSync(`${path}.runtime.json`, JSON.stringify(runtime));
	return path;
};
const lane = (state: "running" | "complete") => ({
	pr: 3467,
	title: "PR 3467",
	branch: "brian/the-1",
	isCrossRepository: false,
	stack: { folds: [fold(state === "running" ? "running" : "done")] },
	state,
	checkout: "/tmp/checkout-3467",
	...(state === "running" ? { current: { sessionId: "worker:3467", slot: "slot-1", foldId: "pass-1:ci", startedAt: "2026-09-11T09:00:00Z", lastActivityAt: "2026-09-11T09:30:00Z" } } : { report }),
	pass: 1,
	requiresPostRewriteDiagnosis: false,
});
const kept: FixLastReport = { report, fold: "CI · 2 failing suites", sessionId: "worker:3467" };
const persisted = (path: string): Record<string, unknown> => JSON.parse(readFileSync(`${path}.runtime.json`, "utf8")) as Record<string, unknown>;

describe("the last fix report outlives its lane (PR-06)", () => {
	test("an accepted report is kept beside the lanes with its fold and its worker, and rides the view", async () => {
		const path = listPath({ version: 1, lanes: { "3467": lane("running") } });
		const view = await recordFixReport({ fixListPath: path, report, caller: { kind: "agent", sessionId: "worker:3467" } });
		expect(view.reports).toEqual({ "3467": kept });
		expect(view.lanes[0]?.report).toEqual(report);
		expect(persisted(path).reports).toEqual({ "3467": kept });
	});

	test("Stop fixing on a settled lane forgets the lane and keeps the report", async () => {
		const path = listPath({ version: 1, lanes: { "3467": lane("complete") }, reports: { "3467": kept } });
		const view = await stopFixing({ fixListPath: path, pr: 3467, deps: {} as never });
		expect(view.lanes).toEqual([]);
		expect(view.reports).toEqual({ "3467": kept });
		expect(persisted(path).reports).toEqual({ "3467": kept });
	});

	test("Dismiss is Brian's way to drop it; a PR nobody reported on is a no-op", async () => {
		const path = listPath({ version: 1, lanes: {}, reports: { "3467": kept } });
		expect((await dismissFixReport({ fixListPath: path, pr: 3467 })).reports).toEqual({});
		expect(persisted(path).reports).toBeUndefined();
		expect((await dismissFixReport({ fixListPath: path, pr: 1 })).reports).toEqual({});
	});

	test("a runtime file from before PR-06 remembers no report; a report keyed under another PR is refused", () => {
		expect(loadFixRuntime(listPath({ version: 1, lanes: {} })).reports).toEqual(new Map());
		const verified = { ...kept, verifiedSha: "A".repeat(40) };
		expect(loadFixRuntime(listPath({ version: 1, lanes: {}, reports: { "3467": verified } })).reports).toEqual(new Map([[3467, { ...kept, verifiedSha: "a".repeat(40) }]]));
		expect(() => loadFixRuntime(listPath({ version: 1, lanes: {}, reports: { "1": kept } }))).toThrow("The fix runtime is invalid.");
	});
});
