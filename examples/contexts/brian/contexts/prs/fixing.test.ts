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

import { FIX_CEILING_MINUTES } from "./config";
import { dismissFixReport, observeFixing, queueFixing, recordFixReport, stopFixing } from "./fixing";
import { loadFixRuntime, saveFixRuntime, type FixLastReport, type FixReport } from "./internal/fix-runtime";
import type { DigestPr } from "./internal/review-digest";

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
		/* The lane kept no folds, so it could not keep the worker: the reason
		   names the session left running so it can be stopped, not lost (Y1.4). */
		expect(quarantined?.reason).toContain("Its worker worker:3075 may still be running on its own; stop it from Workers.");
		expect(quarantined?.sessionId).toBeUndefined();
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

/**
 * A pressed Watch keeps its promise (B1.c, B1.d; Brian's rulings 2026-09-11).
 * With Fixing off, #3439 and #3467 launched once, returned without a report,
 * were requeued — and sat "queued" for good: the press's authority was the
 * fix-list marker, consumed by the first diagnosis, so the relaunch waited on
 * a switch Brian had not turned on. The retry also opened in a new clone,
 * because the returned worker had been archived. Now the lane carries the
 * press until it settles or Brian stops it; a returned worker is kept so the
 * relaunch resumes it in its checkout; a lane that fails stays listed under
 * Needs you wearing its reason; and a stack child says which parent it waits
 * on and how that parent stands.
 */

type Deps = Parameters<typeof observeFixing>[0]["deps"];
type Diagnosis = Awaited<ReturnType<Deps["readDiagnosis"]>>;

const HEAD = "c".repeat(40);
const row = (pr: number, extra: Partial<DigestPr> = {}): DigestPr => ({
	pr,
	title: `PR ${pr}`,
	url: `https://github.com/o/r/pull/${pr}`,
	author: "brian",
	isDraft: false,
	isAdr: false,
	headSha: HEAD,
	bucket: "author",
	waitingHours: 1,
	reviewable: false,
	needsVolunteer: false,
	waitingOnSpecific: false,
	named: [],
	requestedReviewers: [],
	staleApprovers: [],
	humansAtHead: [],
	engagedAtHead: [],
	mergeState: "BLOCKED",
	ciStatus: "failing",
	headRefName: `brian/the-${pr}`,
	baseRefName: "main",
	isCrossRepository: false,
	...extra,
});
const diagnosis = (pr: number): Diagnosis => ({
	pullRequest: {
		number: pr,
		title: `PR ${pr}`,
		url: `https://github.com/o/r/pull/${pr}`,
		state: "OPEN",
		headRefName: `brian/the-${pr}`,
		baseRefName: "main",
		isCrossRepository: false,
		isDraft: false,
		checks: { state: "failing", failing: ["unit"] },
	},
	headRefOid: HEAD,
	mergeable: "MERGEABLE",
	changesRequestedBy: [],
	workRules: [],
	unresolvedThreads: [],
	pendingReviewers: [],
});

/** The controller's seams, in miniature: one clock, one roster of sessions,
 *  and the previous-conversation resume `spawnWorker` performs live. */
const harness = (start = Date.parse("2026-09-11T10:00:00Z")) => {
	let now = start;
	const sessions = new Map<string, { pr: number; checkout: string; state: "running" | "returned" | "missing" }>();
	const conversations = new Map<number, { sessionId: string; slot: string; checkout: string }>();
	const calls = { spawned: [] as { pr: number; sessionId: string; resumed: boolean; checkout: string; headSha?: string }[], dismissed: [] as string[], interrupted: [] as string[], continued: [] as string[], nothingToLaunch: [] as { pr: number; reason: string }[] };
	let spawns = 0;
	let diagnose: (pr: number) => Diagnosis = diagnosis;
	const deps: Deps = {
		now: () => new Date(now).toISOString(),
		workspaceRepo: "monorepo",
		devLogin: "brian",
		readDiagnosis: async (pr) => diagnose(pr),
		nothingToLaunch: (pr, reason) => {
			calls.nothingToLaunch.push({ pr, reason });
		},
		readPullRequestState: async () => "OPEN",
		prepareWorkspace: async (input) => ({ checkout: `/clones/${input.pr}/checkout` }),
		discardWorkspace: async () => {},
		workerAvailable: (pr) => {
			const previous = conversations.get(pr);
			return previous === undefined || sessions.get(previous.sessionId)?.state !== "running";
		},
		canReuseCheckout: (pr, checkout) => conversations.get(pr)?.checkout === checkout,
		spawnWorker: async (input) => {
			const previous = conversations.get(input.pr);
			if (previous !== undefined && sessions.get(previous.sessionId)?.state === "returned") {
				input.beforeResume({ sessionId: previous.sessionId, slot: previous.slot });
				sessions.get(previous.sessionId)!.state = "running";
				calls.spawned.push({ pr: input.pr, sessionId: previous.sessionId, resumed: true, checkout: input.checkout });
				return { sessionId: previous.sessionId, slot: previous.slot };
			}
			spawns += 1;
			const worker = { sessionId: `sess-${input.pr}-${spawns}`, slot: `slot-${input.pr}-${spawns}` };
			sessions.set(worker.sessionId, { pr: input.pr, checkout: input.checkout, state: "running" });
			conversations.set(input.pr, { ...worker, checkout: input.checkout });
			calls.spawned.push({ pr: input.pr, sessionId: worker.sessionId, resumed: false, checkout: input.checkout, headSha: input.headSha });
			return worker;
		},
		workerState: async (sessionId) => sessions.get(sessionId)?.state ?? "missing",
		workerActivityAt: async (_slot, since) => Date.parse(since),
		dismissWorker: async (sessionId) => {
			calls.dismissed.push(sessionId);
			sessions.delete(sessionId);
		},
		verifyReport: async (input) => ({ headSha: input.reportedHeadSha }),
		performAction: async () => {},
		interruptWorker: async (sessionId) => {
			calls.interrupted.push(sessionId);
		},
		continueWorker: async (sessionId) => {
			calls.continued.push(sessionId);
		},
	};
	return {
		deps,
		calls,
		advance: (minutes: number) => {
			now += minutes * 60_000;
		},
		returned: (sessionId: string) => {
			sessions.get(sessionId)!.state = "returned";
		},
		/** GitHub's answer for every PR from here on. */
		diagnoseWith: (next: (pr: number) => Diagnosis) => {
			diagnose = next;
		},
	};
};

/** A green PR: nothing failing, nothing conflicting, nothing asked. */
const greenDiagnosis = (pr: number): Diagnosis => {
	const green = diagnosis(pr);
	return { ...green, pullRequest: { ...green.pullRequest, checks: { state: "passing", failing: [] } } };
};

const laneOf = (view: Awaited<ReturnType<typeof observeFixing>>, pr: number) => view.lanes.find((lane) => lane.pr === pr);

describe("a pressed Watch keeps its promise while Fixing is off (B1.c, B1.d)", () => {
	test("the relaunch after a no-report return launches, resumes the same session in the same checkout, and Stop ends the press", async () => {
		const path = listPath({ version: 1, lanes: {} });
		const h = harness();
		const digest = [row(3467)];
		await queueFixing({ fixListPath: path, deps: h.deps, digest, pr: digest[0]! });
		/* Fixing off: the press alone launches the first fold. */
		let view = await observeFixing({ fixListPath: path, digest, deps: h.deps, launches: "none" });
		expect(laneOf(view, 3467)?.state).toBe("running");
		expect(h.calls.spawned).toHaveLength(1);
		expect((persisted(path).lanes as Record<string, { requestedBy?: string }>)["3467"]?.requestedBy).toBe("brian");

		/* The worker returns with no report: released, not dismissed. */
		h.returned("sess-3467-1");
		h.advance(1);
		view = await observeFixing({ fixListPath: path, digest, deps: h.deps, launches: "none" });
		expect(h.calls.dismissed).toEqual([]);
		/* …and the SECOND fold launches on the press alone, in the kept session. */
		expect(laneOf(view, 3467)?.state).toBe("running");
		expect(laneOf(view, 3467)?.attempt).toBe(2);
		expect(h.calls.spawned).toEqual([
			{ pr: 3467, sessionId: "sess-3467-1", resumed: false, checkout: "/clones/3467/checkout", headSha: HEAD },
			{ pr: 3467, sessionId: "sess-3467-1", resumed: true, checkout: "/clones/3467/checkout" },
		]);

		/* Stop clears the press: the lane is stopping and carries no authority. */
		view = await stopFixing({ fixListPath: path, pr: 3467, deps: h.deps });
		expect(laneOf(view, 3467)?.state).toBe("stopping");
		expect(h.calls.interrupted).toEqual(["sess-3467-1"]);
		expect((persisted(path).lanes as Record<string, { requestedBy?: string }>)["3467"]?.requestedBy).toBeUndefined();
	});

	test("a second no-report return fails the lane, which stays listed under Needs you wearing its reason", async () => {
		const path = listPath({ version: 1, lanes: {} });
		const h = harness();
		const digest = [row(3439)];
		await queueFixing({ fixListPath: path, deps: h.deps, digest, pr: digest[0]! });
		await observeFixing({ fixListPath: path, digest, deps: h.deps, launches: "none" });
		h.returned("sess-3439-1");
		let view = await observeFixing({ fixListPath: path, digest, deps: h.deps, launches: "none" });
		expect(laneOf(view, 3439)?.state).toBe("running");
		h.returned("sess-3439-1");
		view = await observeFixing({ fixListPath: path, digest, deps: h.deps, launches: "none" });
		const lane = laneOf(view, 3439);
		expect(lane?.state).toBe("failed");
		expect(lane?.reason).toBe("returned without reporting ×2");
		expect(lane?.region).toBe("your-call");
		expect(lane?.listed).toBe(true);
		expect(view.listed).toEqual([3439]);
		expect(h.calls.dismissed).toEqual([]);
		/* Another tick changes nothing: no launch, no unwatch. */
		view = await observeFixing({ fixListPath: path, digest, deps: h.deps, launches: "none" });
		expect(laneOf(view, 3439)?.state).toBe("failed");
		expect(view.listed).toEqual([3439]);
		expect(h.calls.spawned).toHaveLength(2);
	});

	test("a fold that times out twice with Fixing off relaunches once on the press, then fails — still listed, still Needs you", async () => {
		const path = listPath({ version: 1, lanes: {} });
		const h = harness();
		const digest = [row(3394)];
		await queueFixing({ fixListPath: path, deps: h.deps, digest, pr: digest[0]! });
		await observeFixing({ fixListPath: path, digest, deps: h.deps, launches: "none" });
		const stopped = (attempt: number): FixReport => ({
			pr: 3394,
			verdict: "stopped",
			summary: `stopped mid-fold, attempt ${attempt}`,
			observedAt: h.deps.now(),
			headSha: HEAD,
			ciStatus: "failing",
			threadsAnswered: [],
			followUps: [],
		});
		for (const attempt of [1, 2]) {
			/* Past the ceiling: the worker is interrupted and asked to report. */
			h.advance(FIX_CEILING_MINUTES + 1);
			let view = await observeFixing({ fixListPath: path, digest, deps: h.deps, launches: "none" });
			expect(laneOf(view, 3394)?.state).toBe("stopping");
			expect(h.calls.interrupted).toHaveLength(attempt);
			await recordFixReport({ fixListPath: path, report: stopped(attempt), caller: { kind: "agent", sessionId: "sess-3394-1" } });
			h.returned("sess-3394-1");
			view = await observeFixing({ fixListPath: path, digest, deps: h.deps, launches: "none" });
			if (attempt === 1) {
				/* Requeued and relaunched on the press — in the kept session. */
				expect(laneOf(view, 3394)?.state).toBe("running");
				expect(laneOf(view, 3394)?.attempt).toBe(2);
				expect(h.calls.spawned.at(-1)).toEqual({ pr: 3394, sessionId: "sess-3394-1", resumed: true, checkout: "/clones/3394/checkout" });
			} else {
				const lane = laneOf(view, 3394);
				expect(lane?.state).toBe("failed");
				expect(lane?.reason).toBe(`exceeded the ${FIX_CEILING_MINUTES}m ceiling after one relaunch`);
				expect(lane?.region).toBe("your-call");
				expect(lane?.listed).toBe(true);
				expect(view.listed).toEqual([3394]);
			}
		}
		/* A timeout's stop never dismissed the worker; Brian's Stop would. */
		expect(h.calls.dismissed).toEqual([]);
	});

	test("a pressed diagnosis that cuts no folds says so through nothingToLaunch; an automatic one stays quiet (Y1.1)", async () => {
		const path = listPath({ version: 1, lanes: {} });
		const h = harness();
		h.diagnoseWith(greenDiagnosis);
		const digest = [row(3260, { ciStatus: "green" })];
		/* The press: the forced diagnosis finds nothing, and the pass says so
		   for that PR — the caller's cue to hand the press's words elsewhere. */
		await queueFixing({ fixListPath: path, deps: h.deps, digest, pr: digest[0]! });
		let view = await observeFixing({ fixListPath: path, digest, deps: h.deps, launches: "none" });
		expect(laneOf(view, 3260)).toBeUndefined();
		expect(view.listed).toEqual([3260]);
		expect(h.calls.nothingToLaunch).toEqual([{ pr: 3260, reason: "nothing to fix at this head" }]);
		expect(h.calls.spawned).toEqual([]);
		/* The next automatic look at the same green PR reports nothing: the
		   press was consumed, and nothing rode this diagnosis. */
		h.advance(30);
		view = await observeFixing({ fixListPath: path, digest, deps: h.deps, launches: "any" });
		expect(laneOf(view, 3260)).toBeUndefined();
		expect(h.calls.nothingToLaunch).toHaveLength(1);
	});

	test("a spawned fold carries the head its folds were cut at (Y1.3)", async () => {
		const path = listPath({ version: 1, lanes: {} });
		const h = harness();
		const digest = [row(3467)];
		await queueFixing({ fixListPath: path, deps: h.deps, digest, pr: digest[0]! });
		await observeFixing({ fixListPath: path, digest, deps: h.deps, launches: "none" });
		expect(h.calls.spawned).toEqual([{ pr: 3467, sessionId: "sess-3467-1", resumed: false, checkout: "/clones/3467/checkout", headSha: HEAD }]);
	});

	test("a stack child waiting on a failed parent says so", async () => {
		const parent = {
			pr: 3394,
			title: "PR 3394",
			branch: "brian/the-3394",
			isCrossRepository: false,
			stack: { folds: [{ ...fold("done"), id: "review", kind: "review", state: "failed", attempt: 2, summary: "returned without reporting ×2" }] },
			state: "failed",
			reason: "returned without reporting ×2",
			checkout: "/clones/3394/checkout",
			pass: 1,
			requiresPostRewriteDiagnosis: false,
		};
		const child = {
			pr: 3402,
			title: "PR 3402",
			branch: "brian/the-3402",
			isCrossRepository: false,
			stack: { folds: [{ ...fold("running"), id: "conflict", kind: "conflict", label: "Rebase · brian/the-3394", state: "queued", attempt: 0 }] },
			state: "queued",
			pass: 1,
			requiresPostRewriteDiagnosis: false,
			requestedBy: "brian",
		};
		const path = listPath({ version: 1, lanes: { "3394": parent, "3402": child } });
		/* Both are watched: a lane with no durable watch is stale ownership. */
		const entry = (pr: number) => ({ pr, title: `PR ${pr}`, url: `https://github.com/o/r/pull/${pr}`, addedAt: "2026-09-09T13:00:00Z", lastDiagnosedAt: "2026-09-11T09:59:00Z" });
		writeFileSync(path, JSON.stringify({ version: 1, entries: { "3394": entry(3394), "3402": entry(3402) } }));
		const h = harness();
		const digest = [row(3394), row(3402, { baseRefName: "brian/the-3394" })];
		const view = await observeFixing({ fixListPath: path, digest, deps: h.deps, launches: "none" });
		expect(laneOf(view, 3402)?.state).toBe("queued");
		expect(laneOf(view, 3402)?.reason).toBe("waiting for PR #3394 earlier in this stack (failed)");
		expect(laneOf(view, 3394)?.region).toBe("your-call");
		expect(h.calls.spawned).toEqual([]);
	});
});
