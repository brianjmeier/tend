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
import { loadFixRuntime, saveFixRuntime, type FixLastReport, type FixReport } from "./internal/fix-runtime";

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
		expect(() => loadFixRuntime(listPath({ version: 1, lanes: {}, reports: { "1": kept } }))).toThrow("The fix runtime is invalid at reports.1.report.pr");
	});
});

/* B1.b — PR 3394's fix worker (session d595c7ea, 2026-09-09 14:14Z) handed
   in a valid `fixed` report nine times and read "The fix runtime is invalid."
   nine times: a lane it did not own had left the runtime in a shape the
   file refused, and the save re-decoded the whole file after the report was
   already in memory. The payload below is that report, verbatim from the
   devbox invocation log (`tend:49`). */
const LIVE_3394_REPORT = {
	ciStatus: "running",
	followUps: [
		"Tiago (luchiniatwork) re-review is the remaining review gate — Tend re-request",
		"Arch-meeting projection-lane conversation (Brian + Alan + Tiago) decides separate-feed vs generalized topic; outcome should land on THE-4937 + blocking thread PRRT_kwDOMKnxMs6gcJhi",
		"Decision-brief worker 7265d831-186c-49df-88c1-e39137347306 posts its one-pager to THE-4937",
		"Before first real provisioning run: if step 8b flags default GCP service agents on theoai-devservers, remove the binding or acknowledge it in ALLOWED_INHERITED_PUBLISHERS with rationale",
	],
	headSha: "065990ade9a784b9d6ad769824968379f50a5078",
	observedAt: "2026-09-09T14:13:44Z",
	pr: 3394,
	pushedSha: "065990ade9a784b9d6ad769824968379f50a5078",
	summary: "Fixed the 1 unresolved Codex P2 (deployment-permissions.sh:129 — inherited publisher) in 065990ad; thread replied + resolved. Other 12 assigned threads were already addressed+replied in prior folds (verified via REST, no duplicates).",
	threadsAnswered: ["PRRT_kwDOMKnxMs6grcRu"],
	verdict: "fixed",
};
const reviewFold = (state: "running" | "queued") => ({
	id: "pass-2:review",
	kind: "review",
	label: "@chatgpt-codex-connector · 1 thread",
	reasons: ["1 unresolved review thread"],
	threadIndexes: [0],
	threadIds: ["PRRT_kwDOMKnxMs6grcRu"],
	state,
	attempt: 1,
});
const worker = (pr: number, foldId: string) => ({
	sessionId: `worker:${pr}`,
	slot: `slot-${pr}`,
	foldId,
	startedAt: "2026-09-09T14:00:00Z",
	lastActivityAt: "2026-09-09T14:10:00Z",
});
const lane3394 = {
	pr: 3394,
	title: "PR 3394",
	branch: "brian/the-4937",
	isCrossRepository: false,
	stack: { folds: [reviewFold("running")] },
	state: "running",
	checkout: "/tmp/checkout-3394",
	current: worker(3394, "pass-2:review"),
	pass: 2,
	requiresPostRewriteDiagnosis: false,
};
/* A lane whose worker record names a fold that is queued, not running: the
   one shape the decoder refuses that a half-applied pass can leave behind. */
const poisoned3075 = {
	pr: 3075,
	title: "PR 3075",
	branch: "brian/the-3075",
	isCrossRepository: false,
	stack: { folds: [{ ...reviewFold("queued"), id: "pass-1:review", threadIds: [] }] },
	state: "queued",
	checkout: "/tmp/checkout-3075",
	current: worker(3075, "pass-1:review"),
	pass: 1,
	requiresPostRewriteDiagnosis: false,
};

describe("a runtime poisoned by one lane cannot refuse another PR's report (B1.b)", () => {
	test("PR 3394's live report lands, and the unreadable lane is quarantined as failed with its field named", async () => {
		const path = listPath({ version: 1, lanes: { "3075": poisoned3075, "3394": lane3394 } });
		const view = await recordFixReport({ fixListPath: path, report: LIVE_3394_REPORT, caller: { kind: "agent", sessionId: "worker:3394" } });
		const reported = view.lanes.find((lane) => lane.pr === 3394);
		expect(reported?.state).toBe("reported");
		expect(reported?.report?.ciStatus).toBe("running");
		expect(view.reports?.["3394"]?.sessionId).toBe("worker:3394");
		const quarantined = view.lanes.find((lane) => lane.pr === 3075);
		expect(quarantined?.state).toBe("failed");
		expect(quarantined?.reason).toContain("lanes.3075.current.foldId");
		expect(quarantined?.reason).toContain("pass-1:review");
		expect(quarantined?.reason).toContain("queued");
		expect(quarantined?.folds).toEqual([]);
		/* Memory and disk agree: the file holds the report and the quarantine. */
		const onDisk = persisted(path) as { lanes: Record<string, { state: string; reason?: string; report?: { verdict: string } }> };
		expect(onDisk.lanes["3394"]?.report?.verdict).toBe("fixed");
		expect(onDisk.lanes["3075"]?.state).toBe("failed");
		expect(onDisk.lanes["3075"]?.reason).toContain("lanes.3075.current.foldId");
	});

	test("a lane memory holds in a refused shape is quarantined on save and written back, never a bare throw", () => {
		const path = listPath({ version: 1, lanes: { "3394": lane3394 } });
		const runtime = { ...loadFixRuntime(path), diagnoses: new Map(), missingState: new Map() };
		const lane = runtime.lanes.get(3394)!;
		/* A pass that requeued the fold but died before it released the worker. */
		lane.stack = { folds: [{ ...lane.stack.folds[0]!, state: "queued" }] };
		saveFixRuntime(path, runtime);
		expect(runtime.lanes.get(3394)?.state).toBe("failed");
		expect(runtime.lanes.get(3394)?.current).toBeUndefined();
		expect(runtime.lanes.get(3394)?.reason).toMatch(/lanes\.3394\.current\.foldId.*pass-2:review.*queued/);
		expect((persisted(path) as { lanes: Record<string, { state: string }> }).lanes["3394"]?.state).toBe("failed");
	});

	test("the envelope stays strict, and a refusal there names its path", () => {
		expect(() => loadFixRuntime(listPath({ version: 2, lanes: {} }))).toThrow("The fix runtime is invalid at runtime.version: must be 1 (got 2).");
		expect(() => loadFixRuntime(listPath({ version: 1, lanes: {}, reports: { "1": kept } }))).toThrow(
			"The fix runtime is invalid at reports.1.report.pr: is 3467; the key and the report must name one PR.",
		);
	});
});
