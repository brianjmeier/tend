/**
 * What the context does on its own as time passes, and what a worker's
 * report leads to: which worker starts, whether a resting one is woken or
 * replaced, when a fix gives up, how far each mode lets a worker go, when
 * the review bot is nudged, what is cleaned up after a merge — and what Brian
 * sees at each step. Phrased over the world and the running context, never
 * over the code behind them.
 */

import { afterEach, describe, expect, test } from "bun:test";

import { tendOf, type Tend } from "./testing/tend";
import { headOf, ME, type Happened, type World, type WorldPull } from "./testing/world";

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
const PUSHED = "e".repeat(40);

const started = (tend: Tend) => tend.happened.filter((event) => event.kind === "started");
const spoken = (tend: Tend) => tend.happened.filter((event) => event.kind === "spoken");
const stopped = (tend: Tend) => tend.happened.filter((event) => event.kind === "stopped").map((event) => event.session);
const posted = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "posted" }> => event.kind === "posted");
const commented = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "commented" }> => event.kind === "commented");
const row = (tend: Tend, number: number) => {
	const seen = tend.seen().find((candidate) => candidate.number === number);
	if (seen === undefined) throw new Error(`#${number} is not on the page.`);
	return seen;
};

describe("while GitHub refuses", () => {
	test("a worker archived in the meantime is not woken: the lane delegates afresh, and the rest is on the page", async () => {
		const tend = await standing({ switches: { fixing: "auto" }, prs: [red(3075, { reviewBot: "reviewedHead" })] });
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 3075, session: "sess-1" }]);
		tend.githubRefusesFor(60);
		tend.worker("sess-1", "archived");
		await tend.tick();
		expect(started(tend)).toHaveLength(2);
		expect(started(tend)[1]).toMatchObject({ pr: 3075, session: "sess-2" });
		expect(spoken(tend)).toEqual([]);
		expect(row(tend, 3075)).toMatchObject({ plate: "working", headline: "fixing" });
	});
});

describe("while the daemon is still standing a worker up", () => {
	test("a Refresh pressed meanwhile joins the tick under way: one worker, not two", async () => {
		const tend = await standing({ switches: { fixing: "auto" }, prs: [red(3075)] });
		let refreshed: Promise<void> = Promise.resolve();
		tend.whileDaemonStarts(async () => {
			refreshed = tend.refresh();
			await new Promise((resolve) => setTimeout(resolve, 0));
		});
		await tend.tick();
		await refreshed;
		expect(started(tend)).toMatchObject([{ pr: 3075, session: "sess-1" }]);
		expect(row(tend, 3075)).toMatchObject({ plate: "working", headline: "fixing" });
	});
});

describe("a start the daemon refuses", () => {
	test("is a failure at that head: the second refusal gives up, and a new head is asked afresh", async () => {
		const tend = await standing({ switches: { fixing: "auto" }, prs: [red(3075)] });
		tend.daemonRefusesStarts("The branch is not on the remote.");
		await tend.tick();
		expect(row(tend, 3075)).toMatchObject({ plate: "yours", refusal: expect.stringContaining("The branch is not on the remote.") });
		await tend.tick();
		await tend.tick();
		expect(row(tend, 3075)).toMatchObject({ plate: "needsYou", headline: "failed twice at this head", tone: "bad" });
		tend.daemonRefusesStarts(null);
		await tend.tick();
		expect(started(tend)).toEqual([]);
		tend.github(3075, { head: PUSHED });
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 3075, session: "sess-1" }]);
		expect(row(tend, 3075)).toMatchObject({ plate: "working", refusal: null });
	});

	test("a pressed Fix it refuses stays refused on its row until pressed again", async () => {
		const tend = await standing({ prs: [red(3260)] });
		tend.daemonRefusesStarts("Capacity is spent.");
		await tend.press.fix(3260);
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ press: "Fix", refusal: expect.stringContaining("Capacity is spent.") });
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ press: "Fix", refusal: expect.stringContaining("Capacity is spent.") });
		tend.daemonRefusesStarts(null);
		await tend.press.fix(3260);
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 3260, session: "sess-1" }]);
		expect(row(tend, 3260)).toMatchObject({ plate: "working", refusal: null });
	});
});

describe("a pressed Fix", () => {
	test("starts a worker on the next tick, on the PR's branch, Fixing off or not; the row is Working with Stop", async () => {
		const tend = await standing({ prs: [red(3260, { branch: "brian/the-3260" })] });
		await tend.press.fix(3260);
		expect(started(tend)).toEqual([]);
		await tend.tick();
		const [worker] = started(tend);
		expect(worker).toMatchObject({ pr: 3260, session: "sess-1" });
		expect(worker!.goal).toContain("Fix PR #3260 (brian/the-3260 → main)");
		expect(worker!.goal).toContain("CI is failing; make it green.");
		expect(row(tend, 3260)).toMatchObject({ plate: "working", headline: "fixing", press: "Stop" });
		expect((await tend.remembered(3260)).session).toBe("sess-1");
	});

	test("a worker that quits without reporting is woken once, on the same session; a second quit at the same head leaves the PR to him, and Fix re-arms one more try", async () => {
		const tend = await standing({ prs: [red(3260)] });
		await tend.press.fix(3260);
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Fix PR #3260") }]);
		expect(row(tend, 3260)).toMatchObject({ plate: "working", press: "Stop" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		/* Giving up is a failure, so the reason line is red (R15). */
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", press: "Fix", headline: "failed twice at this head", tone: "bad" });
		await tend.press.fix(3260);
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toHaveLength(2);
		expect(row(tend, 3260)).toMatchObject({ plate: "working" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(spoken(tend)).toHaveLength(2);
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", headline: "failed twice at this head" });
	});

	test("a worker that fails is woken once too, in its checkout; a new head starts the count over", async () => {
		const tend = await standing({ prs: [red(3260)] });
		await tend.press.fix(3260);
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "blocked", summary: "tests hang" });
		tend.worker("sess-1", "failed");
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend).map((event) => event.session)).toEqual(["sess-1"]);
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "blocked", summary: "tests hang" });
		tend.worker("sess-1", "failed");
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", press: "Fix", headline: "failed twice at this head" });
		tend.github(3260, { head: PUSHED });
		await tend.press.fix(3260);
		await tend.tick();
		expect(spoken(tend)).toHaveLength(2);
		tend.worker("sess-1", "failed");
		await tend.tick();
		expect(spoken(tend)).toHaveLength(3);
	});

	test("a worker that came through after its one wake has a fresh wake at the next failure at that head", async () => {
		const tend = await standing({ prs: [red(3260)] });
		await tend.press.fix(3260);
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "already-fixed" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.press.fix(3260);
		await tend.tick();
		expect(spoken(tend)).toHaveLength(2);
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(spoken(tend)).toHaveLength(3);
		expect(row(tend, 3260)).toMatchObject({ plate: "working" });
	});

	test("the relaunch needs no press when Fixing is on; the give-up still waits for him", async () => {
		const tend = await standing({ switches: { fixing: "ask" }, prs: [red(3260)] });
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", press: "Fix", headline: "failed twice at this head" });
	});

	test("a worker silent for twenty minutes, or two hours old, is stopped and a fresh one started once; stalled again, the PR is his", async () => {
		const stalled = await standing({ prs: [red(3260)] });
		await stalled.press.fix(3260);
		await stalled.tick();
		stalled.wait(21);
		await stalled.tick();
		expect(stopped(stalled)).toEqual(["sess-1"]);
		expect(spoken(stalled)).toEqual([]);
		expect(started(stalled).map((event) => event.session)).toEqual(["sess-1", "sess-2"]);
		expect(row(stalled, 3260)).toMatchObject({ plate: "working" });
		stalled.wait(21);
		await stalled.tick();
		expect(stopped(stalled)).toEqual(["sess-1", "sess-2"]);
		expect((await stalled.remembered(3260)).session).toBeNull();
		expect(row(stalled, 3260)).toMatchObject({ plate: "needsYou", press: "Fix", headline: "failed twice at this head" });

		const old = await standing({ prs: [red(3394)] });
		await old.press.fix(3394);
		await old.tick();
		for (let minute = 0; minute < 121; minute += 4) {
			old.worker("sess-1", "running");
			await old.tick();
		}
		expect(stopped(old)).toEqual(["sess-1"]);
		expect(spoken(old)).toEqual([]);
		expect(started(old)).toHaveLength(2);
	});

	test("Fix with words on a PR that owes nothing keeps the words; nothing starts until it owes something", async () => {
		const tend = await standing({ prs: [mine(3260)] });
		await tend.press.fix(3260, "rebase onto main and squash the fixups");
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect((await tend.remembered(3260)).instructions).toEqual(["rebase onto main and squash the fixups"]);
		tend.github(3260, { ci: "failing" });
		await tend.tick();
		expect(started(tend)[0]!.goal).toContain("Brian says: rebase onto main and squash the fixups");
	});

	test("Brian's words ride every brief until the worker reports; a push by the worker clears them", async () => {
		const tend = await standing({ prs: [red(3260)] });
		await tend.press.fix(3260, "keep the migration in one commit");
		await tend.tick();
		expect(started(tend)[0]!.goal).toContain("Brian says: keep the migration in one commit");
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.press.fix(3260);
		await tend.tick();
		expect(spoken(tend)[0]!.words).toContain("Brian says: keep the migration in one commit");
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "fixed", pushed: PUSHED, head: PUSHED });
		tend.github(3260, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		await tend.tick();
		expect((await tend.remembered(3260)).instructions).toEqual([]);
	});

	test("a push before the worker starts does not lose the words", async () => {
		const tend = await standing({ prs: [red(3260)] });
		await tend.press.fix(3260, "keep the migration in one commit");
		tend.github(3260, { head: PUSHED });
		await tend.tick();
		expect(started(tend)[0]!.goal).toContain("Brian says: keep the migration in one commit");
	});

	test("the brief says how far the worker may go: under Fixing auto it pushes; otherwise it holds a material change and asks before pushing", async () => {
		const auto = await standing({ switches: { fixing: "auto" }, prs: [red(3260)] });
		await auto.tick();
		expect(started(auto)[0]!.goal).toContain("Push when done.");
		expect(started(auto)[0]!.goal).not.toContain("asking whether to push");

		const ask = await standing({ switches: { fixing: "ask" }, prs: [red(3260)] });
		await ask.tick();
		expect(started(ask)[0]!.goal).toContain("Commit without pushing and file `question` saying what you changed and asking whether to push");

		const pressed = await standing({ prs: [red(3260)] });
		await pressed.press.fix(3260);
		await pressed.tick();
		expect(started(pressed)[0]!.goal).toContain("asking whether to push");
	});
});

describe("a fix worker's report", () => {
	const reported = async (report: Parameters<Tend["reports"]["fix"]>[1], github: Partial<WorldPull> = {}) => {
		const tend = await standing({ switches: { fixing: "ask" }, prs: [red(3260)] });
		await tend.tick();
		await tend.reports.fix("sess-1", report);
		tend.worker("sess-1", "resting");
		tend.github(3260, github);
		await tend.tick();
		return tend;
	};

	test("a question files under Needs you with Answer; the answer is sent to the same worker and the row is Working again", async () => {
		const tend = await reported({ pr: 3260, verdict: "needs-brian", questions: ["keep both columns?"] });
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", headline: "asks you · keep both columns?", press: "Answer" });
		expect(started(tend)).toHaveLength(1);
		await tend.press.answer(3260, "keep both");
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Brian says: keep both") }]);
		expect(row(tend, 3260)).toMatchObject({ plate: "working", press: "Stop" });
	});

	test("a push: the worker rests, and nothing restarts at the head it pushed while CI decides", async () => {
		const tend = await reported({ pr: 3260, verdict: "fixed", pushed: PUSHED, head: PUSHED }, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toEqual([]);
		expect(row(tend, 3260)).toMatchObject({ plate: "yours" });
		tend.github(3260, { ci: "failing" });
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toEqual([]);
	});

	test("nothing to do: the worker rests, and nothing restarts at that head; a new head starts it again", async () => {
		const tend = await reported({ pr: 3260, verdict: "already-fixed" });
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toEqual([]);
		await tend.tick();
		expect(spoken(tend)).toEqual([]);
		tend.github(3260, { head: PUSHED, lastCommitBy: "reviewer-alpha" });
		await tend.tick();
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Fix PR #3260") }]);
	});
});

describe("Fixing ask or auto", () => {
	test("every PR of his that owes a fix gets a worker, no press needed; one that owes nothing does not", async () => {
		const tend = await standing({ switches: { fixing: "ask" }, prs: [red(1), mine(2), red(3, { hasConflicts: true })] });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([1, 3]);
		expect(row(tend, 2)).toMatchObject({ plate: "yours" });
	});

	test("within capacity: the next worker starts when one finishes", async () => {
		const tend = await standing({ switches: { fixing: "ask" }, capacity: 1, prs: [red(1), red(2)] });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([1]);
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		await tend.reports.fix("sess-1", { pr: 1, verdict: "fixed", pushed: PUSHED, head: PUSHED });
		tend.worker("sess-1", "resting");
		tend.github(1, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([1, 2]);
	});

	test("a stack is fixed root first: the child waits while its parent owes a fix", async () => {
		const tend = await standing({ switches: { fixing: "ask" }, prs: [red(1, { branch: "b/1", base: "main" }), red(2, { branch: "b/2", base: "b/1" })] });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([1]);
		expect(row(tend, 2)).toMatchObject({ plate: "yours", landsAfter: 1 });
		await tend.reports.fix("sess-1", { pr: 1, verdict: "fixed", pushed: PUSHED, head: PUSHED });
		tend.worker("sess-1", "resting");
		tend.github(1, { head: PUSHED, lastCommitBy: ME, ci: "green", isApproved: true });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([1, 2]);
	});

	test("Fixing off: a PR that owes a fix waits for his press", async () => {
		const tend = await standing({ prs: [red(1)] });
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(row(tend, 1)).toMatchObject({ plate: "needsYou", press: "Fix" });
	});
});

describe("Reviewing ask or auto", () => {
	const asked = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, ci: "green", requestedReviewers: [ME], ...over });
	const short = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, ci: "green", isApprovalShort: true, ...over });

	test("a reviewer starts for each PR that asks Brian or is short of an approval, CI green; the rows are Working", async () => {
		const tend = await standing({ switches: { reviewing: "ask" }, prs: [asked(7), short(8)] });
		await tend.tick();
		expect(started(tend)).toMatchObject([
			{ pr: 7, goal: expect.stringContaining("Review PR #7") },
			{ pr: 8, goal: expect.stringContaining("Review PR #8") },
		]);
		expect(tend.seen().map((seen) => [seen.number, seen.plate, seen.headline])).toEqual([[7, "working", "reviewing"], [8, "working", "reviewing"]]);
	});

	test("not for a red CI, a draft, a muted PR, one already reviewed at this head, or one that wants nothing", async () => {
		const tend = await standing({ switches: { reviewing: "ask" }, prs: [
			asked(1, { ci: "failing" }),
			asked(2, { isDraft: true }),
			asked(3, { remembered: { muted: "atHead" } }),
			short(4, { myReviewAt: "4deadbeef".padEnd(40, "0") }),
			{ number: 5, ci: "green", isApproved: true },
			asked(6),
		] });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([6]);
	});

	test("Reviewing off: nothing starts", async () => {
		const tend = await standing({ prs: [asked(7), short(8)] });
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toEqual([]);
	});

	test("under auto the reviewer's verdict is posted at once, at the head it reviewed, even one it flagged for Brian", async () => {
		const tend = await standing({ switches: { reviewing: "auto" }, prs: [asked(7), asked(8)] });
		await tend.tick();
		expect(started(tend)[0]!.goal).toContain("Your review is posted as filed.");
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE", head: "7deadbeef".padEnd(40, "0") });
		await tend.reports.review("sess-2", { pr: 8, event: "REQUEST_CHANGES", needsBrian: true });
		tend.worker("sess-1", "resting");
		tend.worker("sess-2", "resting");
		await tend.tick();
		expect(posted(tend)).toMatchObject([{ kind: "posted", pr: 7, head: "7deadbeef".padEnd(40, "0"), event: "APPROVE" }, { pr: 8, event: "REQUEST_CHANGES" }]);
		expect((await tend.remembered(7)).draft).toBeNull();
	});

	test("under ask every review waits for Post, including unflagged approvals", async () => {
		const tend = await standing({ switches: { reviewing: "ask" }, prs: [asked(7), asked(8), asked(9)] });
		await tend.tick();
		expect(started(tend)[0]!.goal).toContain("`needsBrian: true`");
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE", needsBrian: true });
		await tend.reports.review("sess-2", { pr: 8, event: "REQUEST_CHANGES", needsBrian: true });
		await tend.reports.review("sess-3", { pr: 9, event: "APPROVE" });
		tend.worker("sess-1", "resting");
		tend.worker("sess-2", "resting");
		tend.worker("sess-3", "resting");
		await tend.tick();
		expect(posted(tend)).toEqual([]);
		expect(row(tend, 9)).toMatchObject({ plate: "needsYou", press: "Post" });
		expect(row(tend, 7)).toMatchObject({ plate: "needsYou", headline: "draft · approve · 0 findings", press: "Post" });
		await tend.press.post(7);
		expect(posted(tend)).toMatchObject([{ pr: 7, event: "APPROVE" }]);
		await tend.press.discard(8);
		expect((await tend.remembered(8)).draft).toBeNull();
		expect(posted(tend)).toHaveLength(1);
	});

	test("a reviewer that files its verdict and rests while GitHub is still answering has not quit: one review posted, nothing woken", async () => {
		const tend = await standing({ switches: { reviewing: "auto" }, prs: [asked(7)] });
		await tend.tick();
		tend.whileGitHubAnswers(async () => {
			await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
			tend.worker("sess-1", "resting");
		});
		await tend.tick();
		await tend.tick();
		expect(posted(tend)).toMatchObject([{ pr: 7, event: "APPROVE" }]);
		expect(spoken(tend)).toEqual([]);
		expect(started(tend)).toHaveLength(1);
	});


	describe("an ADR is signed off by its owners, never by the reviewer", () => {
		test("an approving verdict lands as a comment that says why, and the PR then waits under Needs you for Brian's own verdict until GitHub shows it — a reply of his in a thread is not one", async () => {
			const tend = await standing({ switches: { reviewing: "auto" }, prs: [asked(7, { isAdr: true })] });
			await tend.tick();
			expect(started(tend)[0]!.goal).toContain("This is an ADR: never approve");
			await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
			tend.worker("sess-1", "resting");
			await tend.tick();
			expect(posted(tend)).toMatchObject([{ pr: 7, event: "COMMENT" }]);
			expect(posted(tend)[0]!.body).toContain("This is an ADR-gated PR, so this is not an approval.");
			tend.github(7, { myReviewAt: headOf(7) });
			await tend.tick();
			expect(row(tend, 7)).toMatchObject({ plate: "needsYou", headline: "ADR sign-off · read it and give the verdict yourself", headlineGate: "review", tone: "warn", press: null });
			tend.github(7, { myVerdictAt: headOf(7) });
			await tend.tick();
			expect(row(tend, 7).plate).not.toBe("needsYou");
			tend.github(7, { myReviewAt: headOf(7), myVerdictAt: headOf(7) });
			await tend.tick();
			expect(row(tend, 7).plate).not.toBe("needsYou");
		});

		test("a verdict of comment with findings is posted as is, and the verdict is still Brian's to give", async () => {
			const tend = await standing({ switches: { reviewing: "auto" }, prs: [asked(7, { isAdr: true })] });
			await tend.tick();
			await tend.reports.review("sess-1", { pr: 7, event: "COMMENT" });
			tend.worker("sess-1", "resting");
			await tend.tick();
			expect(posted(tend)).toMatchObject([{ pr: 7, event: "COMMENT" }]);
			expect(posted(tend)[0]!.body).not.toContain("ADR-gated");
			tend.github(7, { myReviewAt: headOf(7) });
			await tend.tick();
			expect(row(tend, 7)).toMatchObject({ plate: "needsYou", headline: "ADR sign-off · read it and give the verdict yourself" });
		});

		test("changes it asks for are requested as such, and no sign-off is asked of Brian", async () => {
			const tend = await standing({ switches: { reviewing: "auto" }, prs: [asked(7, { isAdr: true })] });
			await tend.tick();
			await tend.reports.review("sess-1", { pr: 7, event: "REQUEST_CHANGES" });
			tend.worker("sess-1", "resting");
			await tend.tick();
			expect(posted(tend)).toMatchObject([{ pr: 7, event: "REQUEST_CHANGES" }]);
			expect(posted(tend)[0]!.body).not.toContain("ADR-gated");
			tend.github(7, { myReviewAt: headOf(7), myVerdictAt: headOf(7) });
			await tend.tick();
			expect(row(tend, 7).plate).not.toBe("needsYou");
		});
	});

	describe("agents share the reviewing by claim comments", () => {
		test("a PR another agent claimed at this head is left to it, and the row says so; a claim older than a day is a dead agent's", async () => {
			const tend = await standing({ switches: { reviewing: "ask" }, prs: [asked(7, { reviewClaim: { by: "alan", hoursAgo: 1 } })] });
			await tend.tick();
			expect(started(tend)).toEqual([]);
			expect(row(tend, 7)).toMatchObject({ plate: "needsYou", headline: "asked you · @alan's agent is reviewing" });
			tend.github(7, { reviewClaim: { by: "alan", hoursAgo: 25 } });
			await tend.tick();
			expect(started(tend)).toMatchObject([{ pr: 7 }]);
		});

		test("a claim its agent closed — by a close comment, or by its review landing at that head — or one left at an older head, holds no one; a close by some other agent closes nothing", async () => {
			const tend = await standing({ switches: { reviewing: "ask" }, prs: [
				asked(7, { reviewClaim: { by: "alan", isClosed: true } }),
				asked(8, { reviewClaim: { by: "alan", atOlderHead: true } }),
				asked(9, { reviewClaim: { by: "alan", closedBy: "someone-else" } }),
				asked(10, { reviewClaim: { by: "alan", isReviewed: true } }),
			] });
			await tend.tick();
			expect(started(tend).map((event) => event.pr)).toEqual([7, 8, 10]);
		});

		test("a review at the claimed head closes the claim only when it came after the claim: one from before it leaves the claim held", async () => {
			const tend = await standing({ switches: { reviewing: "ask" }, prs: [
				asked(7, { reviewClaim: { by: "alan", wasReviewedBeforeClaim: true } }),
				asked(8, { reviewClaim: { by: "alan", isReviewed: true } }),
			] });
			await tend.tick();
			expect(started(tend).map((event) => event.pr)).toEqual([8]);
			expect(row(tend, 7).headline).toBe("asked you · @alan's agent is reviewing");
		});

		test("a start the daemon refuses withdraws the claim, and the retry claims afresh — never two claims standing", async () => {
			const tend = await standing({ switches: { reviewing: "auto" }, prs: [asked(7)] });
			tend.daemonRefusesStarts("Capacity is spent.");
			await tend.tick();
			expect(commented(tend).map((event) => event.body.split("\n")[0])).toEqual([`<!-- tend:claim head=${headOf(7)} -->`, `<!-- tend:close head=${headOf(7)} -->`]);
			expect(row(tend, 7).refusal).toContain("Capacity is spent.");
			tend.daemonRefusesStarts(null);
			await tend.tick();
			expect(started(tend)).toMatchObject([{ pr: 7 }]);
			expect(commented(tend)).toHaveLength(3);
			expect(commented(tend)[2]!.body).toContain(`<!-- tend:claim head=${headOf(7)} -->`);
		});

		test("a review of ours claims the PR at its head before the worker starts, and the posted review closes the claim in its own body — one comment per review, not two", async () => {
			const tend = await standing({ switches: { reviewing: "auto" }, prs: [asked(7)] });
			await tend.tick();
			expect(commented(tend).map((event) => event.pr)).toEqual([7]);
			expect(commented(tend)[0]!.body).toContain(`<!-- tend:claim head=${headOf(7)} -->`);
			expect(commented(tend)[0]!.body).toContain(`Automated review by tend (running as @brian) started at head ${headOf(7).slice(0, 7)}`);
			expect(started(tend)).toMatchObject([{ pr: 7 }]);
			await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
			tend.worker("sess-1", "resting");
			await tend.tick();
			expect(commented(tend).map((event) => event.pr)).toEqual([7]);
			expect(posted(tend)[0]!.body.split("\n")[0]).toBe(`<!-- tend:close head=${headOf(7)} -->`);
		});

		test("our own standing claim neither holds us back nor is repeated; a day old, it is dead like anyone's and is made afresh", async () => {
			const tend = await standing({ switches: { reviewing: "ask" }, prs: [asked(7, { reviewClaim: { by: ME, agent: "tend" } }), asked(8, { reviewClaim: { by: ME, agent: "tend", hoursAgo: 25 } })] });
			await tend.tick();
			expect(started(tend).map((event) => event.pr)).toEqual([7, 8]);
			expect(commented(tend).map((event) => event.pr)).toEqual([8]);
		});

		test("Brian's press outranks another agent's claim", async () => {
			const tend = await standing({ prs: [asked(7, { reviewClaim: { by: "alan" } })] });
			await tend.press.review(7);
			await tend.tick();
			expect(started(tend)).toMatchObject([{ pr: 7 }]);
		});
	});

	describe("the author's `@brian re-review` asks him, as GitHub's re-request button does", () => {
		const EARLIER = "d".repeat(40);
		const reviewed = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, ci: "green", changesRequestedBy: [ME], myReviewAt: EARLIER, ...over });

		test("after his change request, the ask stands under Needs you as asked you, and a reviewer starts on the diff since his review", async () => {
			const off = await standing({ prs: [reviewed(7, { rereviewAsk: {} }), reviewed(8)] });
			await off.tick();
			expect(row(off, 7)).toMatchObject({ plate: "needsYou", headline: "asked you" });
			expect(row(off, 8).headline).not.toContain("asked you");
			const tend = await standing({ switches: { reviewing: "auto" }, prs: [reviewed(7, { rereviewAsk: {} }), reviewed(8)] });
			await tend.tick();
			expect(started(tend).map((event) => event.pr)).toEqual([7]);
			expect(started(tend)[0]!.goal).toContain(`You reviewed ${EARLIER.slice(0, 7)} before; review the diff since then.`);
		});

		test("an ask made before his last review, one by anyone but the author, or one naming someone else asks nothing", async () => {
			const tend = await standing({ switches: { reviewing: "auto" }, prs: [
				reviewed(7, { rereviewAsk: { beforeMyReview: true } }),
				reviewed(8, { rereviewAsk: { by: "reviewer-beta" } }),
				reviewed(9, { rereviewAsk: { words: "@alan re-review" } }),
			] });
			await tend.tick();
			expect(started(tend)).toEqual([]);
		});
	});

	test("an ADR is reviewed while its approval gate keeps CI red — the gate waits on sign-off, not on a fix", async () => {
		const tend = await standing({ switches: { reviewing: "auto" }, prs: [asked(7, { isAdr: true, ci: "failing", failingChecks: ["ADR Approval Gate"] })] });
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 7 }]);
	});

	test("a reviewer's question waits under Needs you; the answer is sent to it", async () => {
		const tend = await standing({ switches: { reviewing: "ask" }, prs: [asked(7)] });
		await tend.tick();
		await tend.reports.question("sess-1", { pr: 7, question: "is the feature flag meant to ship on?" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(row(tend, 7)).toMatchObject({ plate: "needsYou", headline: "asks you · is the feature flag meant to ship on?", press: "Answer" });
		await tend.press.answer(7, "yes, on");
		await tend.tick();
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Brian says: yes, on") }]);
	});
});

describe("the review bot is nudged after a push it has not looked at", () => {
	const pushed = (over: Partial<WorldPull> = {}): WorldPull => mine(3260, { lastCommitBy: ME, reviewBot: "reviewedOlderHead", headAgeMinutes: 31, ...over });

	test("half an hour after Brian's push, with the bot's review on an older head: one comment asking it to look again, and none more while GitHub has not yet shown it", async () => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed()] });
		await tend.tick();
		expect(commented(tend)).toEqual([{ kind: "commented", pr: 3260, body: "@coderabbitai I pushed, please rereview" }]);
		await tend.tick();
		await tend.tick();
		expect(commented(tend)).toHaveLength(1);
	});

	test("a new push he makes at the settled age is asked about again, once", async () => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed()] });
		await tend.tick();
		tend.github(3260, { head: PUSHED });
		await tend.tick();
		await tend.tick();
		expect(commented(tend).map((event) => event.pr)).toEqual([3260, 3260]);
	});

	test("half an hour after the push with no review from the bot at all: one comment asking it to review", async () => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed({ reviewBot: "pending" })] });
		await tend.tick();
		expect(commented(tend)).toEqual([{ kind: "commented", pr: 3260, body: "@coderabbitai please review" }]);
	});

	test.each<[string, Partial<WorldPull>]>([
		["the push was not his", { lastCommitBy: "reviewer-alpha" }],
		["the bot already reviewed this head", { reviewBot: "reviewedHead" }],
		["the push is minutes old", { headAgeMinutes: 10 }],
		["he already asked at this head", { hasNudgedThisHead: true }],
		["the PR is not his", { author: "reviewer-alpha" }],
		["the PR is a draft", { isDraft: true }],
		["the PR is muted", { remembered: { muted: "atHead" } }],
	])("no nudge when %s", async (_name, over) => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed(over)] });
		await tend.tick();
		expect(commented(tend)).toEqual([]);
	});
});

// The loop ticks every 30 seconds; GitHub is read every minute at best, and rests for the hour once the budget is spent. What Tend did between two reads is not in the snapshot yet.
describe("between two reads of GitHub", () => {
	const asked = (number: number): WorldPull => ({ number, ci: "green", requestedReviewers: [ME] });
	const claimedByUs: Partial<WorldPull> = { reviewClaim: { by: ME, agent: "tend" } };

	test("a worker that pushed is not sent back to the head it left: its PR waits for a read that began after the push", async () => {
		const tend = await standing({ switches: { fixing: "ask" }, prs: [red(3260, { reviewBot: "reviewedHead" })] });
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "fixed", pushed: PUSHED, head: PUSHED });
		tend.worker("sess-1", "resting");
		await tend.tickSoon();
		await tend.tickSoon();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toEqual([]);
		tend.github(3260, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		await tend.tick();
		expect(spoken(tend)).toEqual([]);
	});

	test("a reviewer that quit is retried only once a read shows the claim it left, so a second claim is never posted", async () => {
		const tend = await standing({ switches: { reviewing: "auto" }, prs: [asked(7)] });
		await tend.tick();
		expect(commented(tend).map((event) => event.body.split("\n")[0])).toEqual([`<!-- tend:claim head=${headOf(7)} -->`]);
		tend.worker("sess-1", "resting");
		await tend.tickSoon();
		await tend.tickSoon();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toEqual([]);
		tend.github(7, claimedByUs);
		await tend.tick();
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Review PR #7") }]);
		expect(commented(tend)).toHaveLength(1);
	});

	test("the ask to the review bot is made once", async () => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [mine(3260, { lastCommitBy: ME, reviewBot: "pending", headAgeMinutes: 31 })] });
		await tend.tick();
		await tend.tickSoon();
		await tend.tickSoon();
		expect(commented(tend)).toHaveLength(1);
	});

	test("a press in the window stands pending behind the read, and starts once it lands", async () => {
		const tend = await standing({ switches: { fixing: "ask" }, prs: [red(3260, { reviewBot: "reviewedHead" })] });
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "fixed", pushed: PUSHED, head: PUSHED });
		tend.worker("sess-1", "resting");
		await tend.tickSoon();
		await tend.press.fix(3260);
		expect(row(tend, 3260)).toMatchObject({ plate: "working", headline: "Pending fix · GitHub has not caught up" });
		tend.github(3260, { head: PUSHED, lastCommitBy: ME });
		await tend.tick();
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Fix PR #3260") }]);
	});
});

// A watch is Brian's word on one PR: Tend keeps it moving on its own whatever the lane's switch, at the leash he chose, until Unwatch or the merge.
describe("a PR Brian watches", () => {
	const asked = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, ci: "green", requestedReviewers: [ME], ...over });

	test("Watch & push with Fixing off: a fixer starts on its own and pushes; the head it pushed is its one shot, and the next red head wakes it again — the watch stands", async () => {
		const tend = await standing({ prs: [red(1, { reviewBot: "reviewedHead" }), red(2, { reviewBot: "reviewedHead" })] });
		await tend.press.watch(1, "auto");
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([1]);
		expect(started(tend)[0]!.goal).toContain("Push when done.");
		expect(row(tend, 1)).toMatchObject({ plate: "working", headline: "fixing · watching · pushes alone", watch: "auto" });
		await tend.reports.fix("sess-1", { pr: 1, verdict: "fixed", pushed: PUSHED, head: PUSHED });
		tend.worker("sess-1", "resting");
		tend.github(1, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		await tend.tick();
		expect(spoken(tend)).toEqual([]);
		tend.github(1, { head: "f".repeat(40), lastCommitBy: ME, ci: "failing", failingChecks: ["unit"] });
		await tend.tick();
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Fix PR #1") }]);
		expect((await tend.remembered(1)).watch).toBe("auto");
	});

	test("Watch with Fixing off: the fixer starts on its own but shows Brian first", async () => {
		const tend = await standing({ prs: [red(1, { reviewBot: "reviewedHead" })] });
		await tend.press.watch(1, "ask");
		await tend.tick();
		expect(started(tend)[0]!.goal).toContain("Commit without pushing");
		expect(row(tend, 1)).toMatchObject({ headline: "fixing · watching" });
	});

	test("Unwatch: the lane's switch decides again, and with Fixing off nothing starts at the next red head", async () => {
		const tend = await standing({ prs: [red(1, { reviewBot: "reviewedHead", remembered: { watch: "auto" } })] });
		await tend.press.unwatch(1);
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(row(tend, 1)).toMatchObject({ plate: "needsYou", press: "Fix", watch: null });
	});

	test("Watch & post on theirs with Reviewing off: the reviewer starts and posts alone, and a new head that asks again is reviewed again", async () => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [asked(7)] });
		await tend.press.watch(7, "auto");
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([7]);
		expect(row(tend, 7)).toMatchObject({ headline: "reviewing · watching · posts alone" });
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(posted(tend)).toMatchObject([{ pr: 7, event: "APPROVE" }]);
		tend.github(7, { head: PUSHED, myReviewAt: headOf(7), requestedReviewers: [ME] });
		await tend.tick();
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Review PR #7") }]);
	});

	test("Watch on theirs at the held leash: the review waits as a draft", async () => {
		const tend = await standing({ prs: [asked(7, { remembered: { watch: "ask" } })] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(posted(tend)).toEqual([]);
		expect(row(tend, 7)).toMatchObject({ plate: "needsYou", press: "Post" });
	});

	test("Watch lifts a mute: the PR is worked on again", async () => {
		const tend = await standing({ prs: [red(1, { reviewBot: "reviewedHead", remembered: { muted: "atHead" } })] });
		await tend.tick();
		expect(row(tend, 1)).toMatchObject({ plate: "muted" });
		await tend.press.watch(1, "auto");
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([1]);
		expect(row(tend, 1)).toMatchObject({ isMuted: false });
	});

	test("Mute ends a watch: the muted PR is left alone, and no watch stands behind the mute", async () => {
		const tend = await standing({ prs: [red(1, { reviewBot: "reviewedHead", remembered: { watch: "auto" } })] });
		await tend.press.mute(1);
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(row(tend, 1)).toMatchObject({ plate: "muted", watch: null });
		await tend.press.unmute(1);
		await tend.tick();
		expect(started(tend)).toEqual([]);
	});

	test("the watch outranks the switch both ways: a watched PR at ask asks under Fixing auto", async () => {
		const tend = await standing({ switches: { fixing: "auto" }, prs: [red(1, { reviewBot: "reviewedHead", remembered: { watch: "ask" } }), red(2, { reviewBot: "reviewedHead" })] });
		await tend.tick();
		expect(started(tend).find((event) => event.pr === 1)!.goal).toContain("Commit without pushing");
		expect(started(tend).find((event) => event.pr === 2)!.goal).toContain("Push when done.");
	});
});

describe("after a merge", () => {
	test("the merged PR's worker is retired on the next tick and forgotten", async () => {
		const tend = await standing({ prs: [mine(3129, { isMerged: true, remembered: { session: { id: "sess-a", state: "resting", role: "fix" } } })] });
		await tend.tick();
		expect(stopped(tend)).toEqual(["sess-a"]);
		expect((await tend.remembered(3129)).session).toBeNull();
		expect(tend.seen()).toEqual([]);
	});
});
