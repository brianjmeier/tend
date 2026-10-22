import { describe, expect, test } from "bun:test";

import { CHECK_PATIENCE_MS, type GatedCall } from "tend";

import { createReviewer, REVIEWER_REF, type HeldChecks, type ReviewerSessions } from "./reviewer";

const CALL: GatedCall = {
	sessionId: "worker-1",
	caller: { stationId: "workers", displayName: "amber-otter", refs: [] },
	door: "claude-code",
	kind: "shell",
	tool: "Bash",
	subject: "git push origin main",
	input: { command: "git push origin main" },
	cwd: "/work/tend",
	policy: null,
};

const manualClock = () => {
	let now = 0;
	const timers = new Map<number, { at: number; run: () => void }>();
	let next = 0;
	return {
		clock: {
			now: () => now,
			setTimeout: (run: () => void, ms: number) => { const id = next++; timers.set(id, { at: now + ms, run }); return id; },
			clearTimeout: (handle: unknown) => { timers.delete(handle as number); },
		},
		advance: (ms: number) => { now += ms; for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.run(); } },
	};
};

const holdsReviewerRef = (sessionId: string): boolean => sessionId.startsWith("reviewer-");

const world = (standing: { id: string; alive: boolean }[] = [], overrides: Partial<ReviewerSessions> = {}, store: { held?: HeldChecks; deadlineMs?: number } = {}) => {
	const spawned: { displayName: string; unlisted?: true; refs?: unknown; conversation: { prompt?: string } }[] = [];
	const prompts: { id: string; message: string }[] = [];
	const archived: string[] = [];
	let ids = 0;
	const sessions: ReviewerSessions = {
		spawn: async (input) => { spawned.push(input as never); return { id: `reviewer-${String(++ids)}` }; },
		prompt: async (input) => { prompts.push({ id: input.id, message: input.message }); return { turn: "started" }; },
		archive: async (id) => { archived.push(id); },
		...overrides,
	};
	const reports: string[] = [];
	const { clock, advance } = manualClock();
	let checks = 0;
	const reviewer = createReviewer({ stationId: "safety", preamble: () => "PREAMBLE", clock, newCheckId: () => `chk-${String(++checks)}`, held: store.held ?? new Map(), maxReviews: 2, deadlineMs: store.deadlineMs ?? 1_000, promptGraceMs: 300, onFresh: () => {}, report: (line) => { reports.push(line); } });
	const onBoard = standing.map((session) => ({ ...session, refs: [REVIEWER_REF] }));
	return { reviewer, sessions, spawned, prompts, archived, reports, advance, onBoard };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the reviewer conversation", () => {
	test("the first check starts it, unlisted, with the preamble and the check as its first words", async () => {
		const { reviewer, sessions, spawned } = world();
		const pending = reviewer.review(sessions, [], CALL, "[user] push it");
		await settle();
		expect(spawned).toHaveLength(1);
		expect(spawned[0]).toMatchObject({ displayName: "Safety reviewer", unlisted: true, refs: [REVIEWER_REF] });
		expect(spawned[0]!.conversation.prompt).toStartWith("PREAMBLE\n\nCheck chk-1\n");
		expect(reviewer.isReviewer("reviewer-1")).toBe(true);
		reviewer.verdict("reviewer-1", { check: "chk-1", allow: false, reason: "Brian asked for a branch." }, holdsReviewerRef);
		expect(await pending).toEqual({ allow: false, reason: "Brian asked for a branch." });
	});

	test("later checks are queued into the same conversation; a reviewer already on the board is found again after a reload", async () => {
		const { reviewer, sessions, spawned, prompts, onBoard } = world([{ id: "reviewer-7", alive: true }]);
		const first = reviewer.review(sessions, onBoard, CALL, "a");
		const second = reviewer.review(sessions, onBoard, { ...CALL, subject: "ls" }, "b");
		await settle();
		expect(spawned).toHaveLength(0);
		expect(prompts.map((prompt) => prompt.id)).toEqual(["reviewer-7", "reviewer-7"]);
		expect(prompts[0]!.message).toStartWith("PREAMBLE\n\nCheck chk-1");
		reviewer.verdict("reviewer-7", { check: "chk-2", allow: true, reason: "Read-only." }, holdsReviewerRef);
		reviewer.verdict("reviewer-7", { check: "chk-1", allow: false, reason: "No." }, holdsReviewerRef);
		expect(await second).toEqual({ allow: true, reason: "Read-only." });
		expect(await first).toEqual({ allow: false, reason: "No." });
	});

	test("after its review limit the old reviewer is archived and a fresh one takes the next check", async () => {
		const { reviewer, sessions, spawned, archived } = world();
		for (const subject of ["a", "b"]) {
			const pending = reviewer.review(sessions, [], { ...CALL, subject }, "x");
			await settle();
			reviewer.verdict("reviewer-1", { check: `chk-${subject === "a" ? 1 : 2}`, allow: true, reason: "ok" }, holdsReviewerRef);
			await pending;
		}
		const third = reviewer.review(sessions, [], { ...CALL, subject: "c" }, "x");
		await settle();
		expect(archived).toEqual(["reviewer-1"]);
		expect(spawned).toHaveLength(2);
		reviewer.verdict("reviewer-2", { check: "chk-3", allow: true, reason: "ok" }, holdsReviewerRef);
		await third;
	});

	test("at its limit the reviewer is replaced once for checks that arrive together, and never while it still owes a verdict", async () => {
		const { reviewer, sessions, spawned, archived } = world();
		for (const subject of ["a", "b"]) {
			const pending = reviewer.review(sessions, [], { ...CALL, subject }, "x");
			await settle();
			reviewer.verdict("reviewer-1", { check: `chk-${subject === "a" ? 1 : 2}`, allow: true, reason: "ok" }, holdsReviewerRef);
			await pending;
		}
		const owing = reviewer.review(sessions, [], { ...CALL, subject: "c" }, "x");
		const together = reviewer.review(sessions, [], { ...CALL, subject: "d" }, "x");
		await settle();
		expect(archived).toEqual(["reviewer-1"]);
		expect(spawned).toHaveLength(2);
		reviewer.verdict("reviewer-2", { check: "chk-3", allow: true, reason: "ok" }, holdsReviewerRef);
		reviewer.verdict("reviewer-2", { check: "chk-4", allow: true, reason: "ok" }, holdsReviewerRef);
		await Promise.all([owing, together]);
	});

	test("a verdict for no pending check, or from another session, is refused", async () => {
		const { reviewer, sessions } = world();
		const pending = reviewer.review(sessions, [], CALL, "x");
		await settle();
		expect(() => reviewer.verdict("worker-1", { check: "chk-1", allow: true, reason: "me" }, holdsReviewerRef)).toThrow("Only the Safety reviewer answers checks.");
		expect(() => reviewer.verdict("reviewer-1", { check: "chk-9", allow: true, reason: "?" }, holdsReviewerRef)).toThrow("No check chk-9 is waiting for a verdict.");
		reviewer.verdict("reviewer-1", { check: "chk-1", allow: true, reason: "ok" }, holdsReviewerRef);
		await pending;
	});

	test("a reviewer that does not answer in time fails the check, so the gate refuses it as unavailable", async () => {
		const { reviewer, sessions, advance } = world();
		const pending = reviewer.review(sessions, [], CALL, "x");
		await settle();
		advance(1_000);
		await expect(pending).rejects.toThrow("The Safety reviewer did not answer within 1 seconds.");
	});

	test("a verdict that comes after the gate's patience is delivered while the reviewer still holds the check", async () => {
		const { reviewer, sessions, advance } = world([], {}, { deadlineMs: 30 * 60_000 });
		const pending = reviewer.review(sessions, [], CALL, "x");
		await settle();
		advance(CHECK_PATIENCE_MS + 1);
		reviewer.verdict("reviewer-1", { check: "chk-1", allow: true, reason: "Read-only." }, holdsReviewerRef);
		expect(await pending).toEqual({ allow: true, reason: "Read-only." });
	});

	test("a verdict reaches a check the reviewer before a rebuild held, through the store both share", async () => {
		const held: HeldChecks = new Map();
		const before = world([], {}, { held });
		const pending = before.reviewer.review(before.sessions, [], CALL, "x");
		await settle();
		const after = world([], {}, { held });
		after.reviewer.verdict("reviewer-1", { check: "chk-1", allow: false, reason: "Not this task." }, holdsReviewerRef);
		expect(await pending).toEqual({ allow: false, reason: "Not this task." });
		expect(held.size).toBe(0);
		before.advance(1_000);
		expect(() => after.reviewer.verdict("reviewer-1", { check: "chk-1", allow: true, reason: "again" }, holdsReviewerRef)).toThrow("No check chk-1 is waiting for a verdict.");
	});

	test("a prompt that reached the reviewer and then failed still takes its verdict", async () => {
		const { reviewer, sessions, reports } = world([{ id: "reviewer-1", alive: true }], {
			prompt: async () => { throw new Error("the steer was not acknowledged"); },
		});
		const pending = reviewer.review(sessions, [{ id: "reviewer-1", alive: true, refs: [REVIEWER_REF] }], CALL, "x");
		await settle();
		reviewer.verdict("reviewer-1", { check: "chk-1", allow: true, reason: "ok" }, holdsReviewerRef);
		expect(await pending).toEqual({ allow: true, reason: "ok" });
		expect(reports).toEqual(["The Safety reviewer could not be asked about check chk-1: the steer was not acknowledged"]);
	});

	test("a failed prompt with no verdict fails the check after the grace", async () => {
		const { reviewer, sessions, advance } = world([], { spawn: async () => { throw new Error("spawn refused"); } });
		const pending = reviewer.review(sessions, [], CALL, "x");
		let failed: unknown = null;
		pending.catch((error: unknown) => { failed = error; });
		await settle();
		advance(299);
		await settle();
		expect(failed).toBeNull();
		advance(1);
		await expect(pending).rejects.toThrow("The Safety reviewer could not be asked: spawn refused");
	});

	test("a freshly spawned reviewer that answers before its spawn returns is heard", async () => {
		const { reviewer, sessions } = world([], {
			spawn: async () => {
				reviewer.verdict("reviewer-1", { check: "chk-1", allow: true, reason: "quick" }, holdsReviewerRef);
				return { id: "reviewer-1" };
			},
		});
		const pending = reviewer.review(sessions, [], CALL, "x");
		expect(await pending).toEqual({ allow: true, reason: "quick" });
	});
});
