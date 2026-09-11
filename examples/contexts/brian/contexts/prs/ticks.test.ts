/**
 * What the context does on its own as time passes, and what a worker's
 * report leads to: which worker starts, in which checkout, whether a
 * returned one is woken or replaced, when a fix gives up, what the review
 * pilot starts, what is cleaned up after a merge — and what Brian sees at
 * each step. Phrased over the world and the running context, never over
 * the code behind them.
 */

import { afterEach, describe, expect, test } from "bun:test";

import { tendOf, type Tend } from "./testing/tend";
import { ME, type World, type WorldPull } from "./testing/world";

const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (world: World): Promise<Tend> => {
	const tend = await tendOf(world);
	stands.push(tend);
	return tend;
};

const mine = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, author: ME, ci: "green", ...over });
const red = (number: number, over: Partial<WorldPull> = {}): WorldPull => mine(number, { ci: "failing", failingChecks: ["unit"], ...over });

const started = (tend: Tend) => tend.happened.filter((event) => event.kind === "started");
const cloned = (tend: Tend) => tend.happened.filter((event) => event.kind === "cloned");
const spoken = (tend: Tend) => tend.happened.filter((event) => event.kind === "spoken");
const woken = (tend: Tend) => tend.happened.filter((event) => event.kind === "woken").map((event) => event.session);
const stopped = (tend: Tend) => tend.happened.filter((event) => event.kind === "stopped").map((event) => event.session);
const row = (tend: Tend, number: number) => {
	const seen = tend.seen().find((candidate) => candidate.number === number);
	if (seen === undefined) throw new Error(`#${number} is not on the page.`);
	return seen;
};

describe("a pressed Fix", () => {
	test("starts a worker on the next tick, in a clone of its own, Fixing off or not; the row is Working with Stop fixing", async () => {
		const tend = await standing({ prs: [red(3260)] });
		await tend.press.fix(3260);
		expect(started(tend)).toEqual([]);
		await tend.tick();
		expect(cloned(tend)).toEqual([{ kind: "cloned", pr: 3260 }]);
		expect(started(tend)).toMatchObject([{ pr: 3260, session: "sess-1", goal: expect.stringContaining("#3260") }]);
		expect(started(tend)[0]!.checkout).toMatch(/^\/clones\/fix\/.+\/checkout$/);
		expect(row(tend, 3260)).toMatchObject({ plate: "working", headline: "fixing · CI · 1 failing suite", presses: ["Stop fixing"] });
		expect((await tend.remembered(3260)).session).toBe("sess-1");
	});

	test("a worker that returns without reporting is woken again in its own checkout — no second clone, no second worker", async () => {
		const tend = await standing({ prs: [red(3260)] });
		await tend.press.fix(3260);
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(cloned(tend)).toHaveLength(1);
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", how: "mail", words: expect.stringContaining("Continue this PR in the existing checkout") }]);
		expect(woken(tend)).toEqual(["sess-1"]);
		expect(row(tend, 3260)).toMatchObject({ plate: "working", headline: "fixing · CI · 1 failing suite · attempt 2" });
		expect(await tend.remembered(3260)).toMatchObject({ session: "sess-1", checkout: started(tend)[0]!.checkout });
	});

	test("a second return without a report fails the fix: Needs you wearing the reason, Watch again and Unwatch, the session still remembered", async () => {
		const tend = await standing({ prs: [red(3260)] });
		await tend.press.fix(3260);
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(woken(tend)).toEqual(["sess-1"]);
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", headline: "fix failed · returned without reporting ×2", press: "Watch again", presses: ["Watch again", "Unwatch"] });
		expect((await tend.remembered(3260)).session).toBe("sess-1");
	});

	test("Stop ends the press: the row is his again, with Fix", async () => {
		const tend = await standing({ prs: [red(3260)] });
		await tend.press.fix(3260);
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.press.stop(3260);
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", headline: "fix CI — unit", press: "Fix" });
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
	});

	test("a worker that fails before it reports is resumed in its checkout — mailed and woken, one clone, one session", async () => {
		const tend = await standing({ prs: [red(3260)] });
		await tend.press.fix(3260);
		await tend.tick();
		tend.worker("sess-1", "failed");
		await tend.tick();
		expect(cloned(tend)).toHaveLength(1);
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend).map((event) => event.session)).toEqual(["sess-1"]);
		expect(woken(tend)).toEqual(["sess-1"]);
		expect(await tend.remembered(3260)).toMatchObject({ session: "sess-1", checkout: started(tend)[0]!.checkout });
	});

	test("an archived session is gone: the relaunch clones a fresh checkout for a fresh worker", async () => {
		const tend = await standing({ prs: [red(3462, { remembered: { session: { id: "sess-fix", state: "archived", role: "fix" } } })] });
		await tend.press.fix(3462);
		await tend.tick();
		expect(cloned(tend)).toEqual([{ kind: "cloned", pr: 3462 }]);
		expect(started(tend)).toMatchObject([{ pr: 3462, session: "sess-1" }]);
		expect(spoken(tend)).toEqual([]);
		expect((await tend.remembered(3462)).session).toBe("sess-1");
	});

	test("a worker past the ceiling is stopped and asked for its worktree report; the press relaunches it once, then the fix fails wearing the ceiling", async () => {
		const tend = await standing({ prs: [red(3394)] });
		await tend.press.fix(3394);
		await tend.tick();
		for (const attempt of [1, 2]) {
			tend.wait(121);
			await tend.tick();
			expect(stopped(tend)).toHaveLength(attempt);
			expect(spoken(tend).at(-1)).toMatchObject({ session: "sess-1", words: expect.stringContaining("Describe the state left in the checkout") });
			expect(row(tend, 3394)).toMatchObject({ plate: "needsYou", headline: "stopped · waiting for the stopped worker's worktree report", presses: [] });
			await tend.reports.fix("sess-1", { pr: 3394, verdict: "stopped", summary: `stopped mid-fold, attempt ${attempt}` });
			tend.worker("sess-1", "resting");
			await tend.tick();
		}
		expect(started(tend)).toHaveLength(1);
		expect(row(tend, 3394)).toMatchObject({ plate: "needsYou", headline: "fix failed · exceeded the 120m ceiling after one relaunch", presses: ["Watch again", "Unwatch"] });
	});

	test("Fix with words on a PR with nothing to fix: a conversation on the PR carries the words within the tick, and the next tick starts nothing more", async () => {
		const tend = await standing({ prs: [mine(3260)] });
		await tend.press.fix(3260, "rebase onto main and squash the fixups");
		expect((await tend.remembered(3260)).instructions).toEqual(["rebase onto main and squash the fixups"]);
		await tend.tick();
		expect(cloned(tend)).toEqual([]);
		expect(started(tend)).toMatchObject([{ pr: 3260, checkout: "/clones/hand-3260", goal: expect.stringContaining("rebase onto main and squash the fixups") }]);
		expect((await tend.remembered(3260)).instructions).toEqual([]);
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
	});

	test("Brian's words ride the worker's brief and its relaunch, and go when the fix fails", async () => {
		const tend = await standing({ prs: [red(3260)] });
		await tend.press.fix(3260, "keep the migration in one commit");
		await tend.tick();
		expect(started(tend)[0]!.goal).toContain("- keep the migration in one commit");
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("- keep the migration in one commit") }]);
		expect((await tend.remembered(3260)).instructions).toHaveLength(1);
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		expect((await tend.remembered(3260)).instructions).toEqual([]);
	});

	test("Brian's words are bound to the head he pressed at: a push before the worker starts drops them", async () => {
		const tend = await standing({ prs: [red(3260)] });
		await tend.press.fix(3260, "keep the migration in one commit");
		tend.github(3260, { head: "e".repeat(40) });
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(started(tend)[0]!.goal).not.toContain("keep the migration in one commit");
		expect((await tend.remembered(3260)).instructions).toEqual([]);
	});
});

describe("a fix worker's report", () => {
	const reported = async (verdict: "needs-brian" | "already-fixed", over: { questions?: string[]; summary?: string } = {}) => {
		const tend = await standing({ prs: [red(3260)] });
		await tend.press.fix(3260);
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 3260, verdict, ...over });
		tend.worker("sess-1", "resting");
		await tend.tick();
		return tend;
	};

	test("a question files under Needs you with Answer and Skip; the answer wakes the worker and the row is Working again", async () => {
		const tend = await reported("needs-brian", { summary: "two policies fit", questions: ["keep both columns?"] });
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", headline: "asks you · two policies fit", press: "Answer", presses: ["Answer", "Skip"] });
		await tend.press.answer(3260, "keep both");
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", how: "mail", words: expect.stringContaining("keep both") }]);
		expect(woken(tend)).toEqual(["sess-1"]);
		expect(row(tend, 3260)).toMatchObject({ plate: "working", presses: ["Stop fixing"] });
	});

	test("nothing left to fix, and GitHub green: the row is Yours, still watched", async () => {
		const tend = await reported("already-fixed");
		tend.github(3260, { ci: "green" });
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ plate: "yours", presses: ["Watch", "Stop fixing"] });
		expect(row(tend, 3260).headline).toContain("watched");
		expect(started(tend)).toHaveLength(1);
	});
});

describe("the review pilot", () => {
	const asked = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, requestedReviewers: [ME], isReviewable: true, ...over });
	const volunteer = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, needsVolunteer: true, isReviewable: true, ...over });

	test("Reviewing on: a reviewer starts for each PR that asks for one, each in its own checkout; the rows are Working", async () => {
		const tend = await standing({ switches: { reviewing: true }, prs: [asked(7), volunteer(8)] });
		await tend.tick();
		expect(started(tend)).toMatchObject([
			{ pr: 7, checkout: "/clones/review-7", goal: expect.stringContaining("#7") },
			{ pr: 8, checkout: "/clones/review-8", goal: expect.stringContaining("#8") },
		]);
		expect(tend.seen().map((seen) => [seen.number, seen.plate])).toEqual([[7, "working"], [8, "working"]]);
		expect(row(tend, 7).headline).toContain("reviewing");
	});

	test("Reviewing off: nothing starts", async () => {
		const tend = await standing({ prs: [asked(7), volunteer(8)] });
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toEqual([]);
	});

	test("a PR whose CI and review bot are not done yet is not started", async () => {
		const tend = await standing({ switches: { reviewing: true }, prs: [asked(7), asked(9, { isReviewable: false })] });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([7]);
	});

	test("the reviewer's draft waits under Needs you with Post and Discard; Post posts it at the reviewed head and the row says so", async () => {
		const tend = await standing({ switches: { reviewing: true }, prs: [asked(7)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
		expect(row(tend, 7)).toMatchObject({ plate: "needsYou", headline: "draft · 0 findings · approve", press: "Post", presses: ["Post", "Discard"] });
		expect(await tend.press.post(7)).toEqual({ kind: "posted", event: "APPROVE" });
		expect(tend.happened.filter((event) => event.kind === "posted")).toEqual([{ kind: "posted", pr: 7, head: "7deadbeef".padEnd(40, "0"), event: "APPROVE" }]);
		expect(row(tend, 7).headline).toBe("reviewed · posted");
	});

	test("Discard drops the draft; nothing is posted", async () => {
		const tend = await standing({ switches: { reviewing: true }, prs: [asked(7)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 7, event: "REQUEST_CHANGES" });
		await tend.press.discard(7);
		expect((await tend.remembered(7)).draft).toBeNull();
		expect(tend.happened.filter((event) => event.kind === "posted")).toEqual([]);
	});
});

describe("after a merge", () => {
	test("the merged PR's resting worker is archived on the next tick and forgotten", async () => {
		const tend = await standing({ prs: [mine(3129, { isMerged: true, remembered: { session: { id: "sess-a", state: "resting", role: "fix" } } })] });
		await tend.tick();
		expect(stopped(tend)).toEqual(["sess-a"]);
		expect((await tend.remembered(3129)).session).toBeNull();
		expect(tend.seen()).toEqual([]);
	});
});
