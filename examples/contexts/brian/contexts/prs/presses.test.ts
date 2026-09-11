/**
 * What a press does out in the world, and what the context does on its own
 * as time passes: which worker is started or woken, what it is told, what
 * is posted to GitHub, and what Brian sees afterwards. Phrased over the
 * world (`testing/world.ts`) and the running context (`testing/tend.ts`),
 * never over the code behind them.
 */

import { afterEach, describe, expect, test } from "bun:test";

import { tendOf, type Tend } from "./testing/tend";
import { ME, type World, type WorldPull } from "./testing/world";

const LAUNCH_HEAD = "3e080d219a76334fc613d9568604422b8d9dc939";
const REVIEWED_HEAD = "4694c46f1a2b3c4d5e6f708192a3b4c5d6e7f809";
const PRIOR_HEAD = "9bc92720aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const CHECKOUT = "/clones/review-3462";

const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (world: World): Promise<Tend> => {
	const tend = await tendOf(world);
	stands.push(tend);
	return tend;
};

const theirs = (over: Partial<WorldPull> = {}): WorldPull => ({ number: 3462, title: "THE-5079 remove the unverified-update banners", author: "alanpog", head: LAUNCH_HEAD, isReviewable: true, needsVolunteer: true, waitingHours: 3, ...over });
const mine = (over: Partial<WorldPull> = {}): WorldPull => ({ number: 3462, author: ME, ci: "green", head: LAUNCH_HEAD, ...over });
/** Brian reviewed an earlier head from a session that still stands, resting. */
const reviewedBefore = (state: "resting" | "archived", over: Partial<WorldPull> = {}): WorldPull =>
	theirs({ head: REVIEWED_HEAD, myReviewAt: PRIOR_HEAD, remembered: { session: { id: "sess-old", checkout: CHECKOUT, state, role: "review" } }, ...over });

const started = (tend: Tend) => tend.happened.filter((event) => event.kind === "started");
const spoken = (tend: Tend) => tend.happened.filter((event) => event.kind === "spoken");
const woken = (tend: Tend) => tend.happened.filter((event) => event.kind === "woken").map((event) => event.session);

describe("Review on a PR a session of ours already reviewed", () => {
	test("wakes that session with what moved since the head it covered — no new worker", async () => {
		const tend = await standing({ prs: [reviewedBefore("resting")] });
		expect(await tend.press.review(3462)).toMatchObject({ sessionId: "sess-old" });
		expect(started(tend)).toEqual([]);
		expect(woken(tend)).toEqual(["sess-old"]);
		expect(spoken(tend)).toHaveLength(1);
		const wake = spoken(tend)[0]!.words;
		expect(wake).toContain(`your previous review covered ${PRIOR_HEAD}`);
		expect(wake).toContain(`the head is now ${REVIEWED_HEAD}`);
		expect(wake).toContain("1 new commit");
		expect(wake).toContain("161f44c fix: pin the actions:read scope");
		expect(wake).toContain("packages/agent/src/detect.ts");
		expect(wake).toContain("Review pass: re-review");
		expect(wake).toContain("report `drafted` or `blocked` again");
		expect((await tend.remembered(3462)).session).toBe("sess-old");
	});

	test("at the very head it covered, says so — never a diff of a head against itself", async () => {
		const tend = await standing({ prs: [reviewedBefore("resting", { head: PRIOR_HEAD })] });
		await tend.press.review(3462);
		const wake = spoken(tend)[0]!.words;
		expect(wake).toContain(`same head as your last review (${PRIOR_HEAD})`);
		expect(wake).toContain("re-check only what the request asks");
		expect(wake).not.toContain("Diff ");
		expect(wake).not.toContain("the head is now");
	});

	test("a session that will not wake gives way to a fresh worker in the same checkout", async () => {
		const tend = await standing({ prs: [reviewedBefore("resting")] });
		tend.refuseWake();
		expect(await tend.press.review(3462)).toMatchObject({ sessionId: "sess-1" });
		expect(spoken(tend).map((event) => event.session)).toEqual(["sess-old"]);
		expect(started(tend)).toMatchObject([{ pr: 3462, session: "sess-1", checkout: CHECKOUT }]);
		expect((await tend.remembered(3462)).session).toBe("sess-1");
	});

	test("a second press while it works joins it; with words, the words reach the working reviewer as a follow-up, never a relaunch", async () => {
		const tend = await standing({ prs: [reviewedBefore("resting")] });
		await tend.press.review(3462);
		tend.worker("sess-old", "running");
		expect(await tend.press.review(3462, "look hard at the retry loop")).toMatchObject({ sessionId: "sess-old" });
		expect(started(tend)).toEqual([]);
		expect(spoken(tend)).toMatchObject([
			{ session: "sess-old", how: "mail" },
			{ session: "sess-old", how: "prompt", words: expect.stringContaining("look hard at the retry loop") },
		]);
	});

	test("an archived session is gone: a fresh reviewer starts and the old one hears nothing", async () => {
		const tend = await standing({ prs: [reviewedBefore("archived")] });
		expect(await tend.press.review(3462)).toMatchObject({ sessionId: "sess-1" });
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toEqual([]);
		expect(woken(tend)).toEqual([]);
	});

	test("Brian's own conversation on the PR is not the reviewer: a fresh reviewer starts", async () => {
		const tend = await standing({ prs: [theirs({ head: REVIEWED_HEAD, remembered: { session: { id: "sess-hand", checkout: "/clones/hand-3462", state: "resting", role: "hand" } } })] });
		expect(await tend.press.review(3462)).toMatchObject({ sessionId: "sess-1" });
		expect(spoken(tend)).toEqual([]);
	});

	test("Brian's words on a fresh Review are the reviewer's focus", async () => {
		const tend = await standing({ prs: [theirs({ head: REVIEWED_HEAD })] });
		await tend.press.review(3462, "the migration is the risky part");
		expect(started(tend)[0]!.goal).toContain("Brian's focus for this pass: the migration is the risky part");
	});
});

describe("the draft pins the head the reviewer reviewed", () => {
	/* Live 2026-09-10: launched at 3e080d2 (a stale head), the reviewer
	   checked out and approved the real head 4694c46, and Post refused
	   "head moved from 3e080d2 to 4694c46". */
	test("launched at one head, reviewed at the next, GitHub at the next: Post posts at the reviewed head", async () => {
		const tend = await standing({ prs: [theirs()] });
		await tend.press.review(3462);
		tend.github(3462, { head: REVIEWED_HEAD });
		await tend.reports.review("sess-1", { pr: 3462, head: REVIEWED_HEAD });
		expect((await tend.remembered(3462)).draft).toEqual({ head: REVIEWED_HEAD, event: "APPROVE" });
		expect(await tend.press.post(3462)).toEqual({ kind: "posted", event: "APPROVE" });
		expect(tend.happened.filter((event) => event.kind === "posted")).toEqual([{ kind: "posted", pr: 3462, head: REVIEWED_HEAD, event: "APPROVE" }]);
	});

	test("Post refuses only when GitHub's head is not the reviewed head — naming both and offering Re-review", async () => {
		const tend = await standing({ prs: [theirs()] });
		await tend.press.review(3462);
		await tend.reports.review("sess-1", { pr: 3462, head: LAUNCH_HEAD });
		tend.github(3462, { head: REVIEWED_HEAD });
		await expect(tend.press.post(3462)).rejects.toThrow("the draft reviewed 3e080d2 and GitHub's head is 4694c46. Press Re-review");
		expect(tend.happened.filter((event) => event.kind === "posted")).toEqual([]);
	});

	test("a report naming no head keeps the head the review started at; a malformed head is refused by name", async () => {
		const tend = await standing({ prs: [theirs()] });
		await tend.press.review(3462);
		await tend.reports.review("sess-1", { pr: 3462 });
		expect((await tend.remembered(3462)).draft?.head).toBe(LAUNCH_HEAD);
		await expect(tend.reports.review("sess-1", { pr: 3462, head: "4694c46" })).rejects.toThrow("headSha must be the full 40-hex SHA you reviewed");
	});
});

describe("a reviewer that has returned may still revise its draft", () => {
	const returnedWithDraft = (): WorldPull => theirs({ head: REVIEWED_HEAD, remembered: { session: { id: "sess-old", checkout: CHECKOUT, state: "resting", role: "review" }, draft: { event: "REQUEST_CHANGES", findings: 1, head: LAUNCH_HEAD } } });

	test("the drafting session's second report replaces its draft: the reviewed head, its own verdict", async () => {
		const tend = await standing({ prs: [returnedWithDraft()] });
		await tend.reports.review("sess-old", { pr: 3462, head: REVIEWED_HEAD, event: "APPROVE" });
		expect((await tend.remembered(3462)).draft).toEqual({ head: REVIEWED_HEAD, event: "APPROVE" });
		expect((await tend.press.post(3462)).event).toBe("APPROVE");
	});

	test("a stranger session is refused: it does not own the PR", async () => {
		const tend = await standing({ prs: [returnedWithDraft()] });
		await expect(tend.reports.review("sess-someone-else", { pr: 3462, head: REVIEWED_HEAD })).rejects.toThrow("That lane does not own pull request #3462.");
	});

	test("the draft and its session survive a restart", async () => {
		const tend = await standing({ prs: [returnedWithDraft()] });
		expect(await tend.remembered(3462)).toMatchObject({ session: "sess-old", draft: { head: LAUNCH_HEAD, event: "REQUEST_CHANGES" } });
	});
});

describe("what Brian types reaches the worker", () => {
	test("Fix with words and no worker on the PR keeps the words for the worker to come", async () => {
		const tend = await standing({ prs: [mine()] });
		await tend.press.fix(3462, "rebase first, then squash the fixups");
		expect((await tend.remembered(3462)).instructions).toEqual(["rebase first, then squash the fixups"]);
	});

	test("Fix with words while a worker is on it sends them as a follow-up, and does not relaunch", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await tend.press.fix(3462);
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		const worker = started(tend)[0]!.session;
		await tend.press.fix(3462, "also answer alanpog's thread");
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toMatchObject([{ session: worker, how: "prompt", words: expect.stringContaining("also answer alanpog's thread") }]);
		expect((await tend.remembered(3462)).instructions).toEqual([]);
	});

	test("talking to a working worker is a follow-up; to a resting one it is mail and a wake", async () => {
		const running = await standing({ prs: [mine({ remembered: { session: { id: "sess-fix", checkout: "/clones/fix-3462", state: "running", role: "fix" } } })] });
		await running.press.talk(3462, "use the retry helper");
		expect(spoken(running)).toMatchObject([{ session: "sess-fix", how: "prompt", words: expect.stringContaining("use the retry helper") }]);
		expect(woken(running)).toEqual([]);

		const resting = await standing({ prs: [mine({ remembered: { session: { id: "sess-fix", checkout: "/clones/fix-3462", state: "resting", role: "fix" } } })] });
		await resting.press.talk(3462, "use the retry helper");
		expect(spoken(resting)).toMatchObject([{ session: "sess-fix", how: "mail", words: expect.stringContaining("use the retry helper") }]);
		expect(woken(resting)).toEqual(["sess-fix"]);
	});
});

describe("a Review that cannot start still carries Brian's words", () => {
	test("on a draft PR: bare, the press refuses by name; with words, a conversation on the PR carries them", async () => {
		const tend = await standing({ prs: [theirs({ isDraft: true })] });
		await expect(tend.press.review(3462)).rejects.toThrow("A draft pull request cannot be reviewed yet.");
		expect(started(tend)).toEqual([]);
		expect(await tend.press.review(3462, "is the schema change backward compatible?")).toMatchObject({ sessionId: "sess-1" });
		expect(started(tend)).toMatchObject([{ pr: 3462, checkout: "/clones/hand-3462", goal: expect.stringContaining("is the schema change backward compatible?") }]);
	});

	test("on a PR GitHub says needs no review: bare, the refusal names the reason; with words, a conversation carries them", async () => {
		const tend = await standing({ prs: [theirs({ isQueued: true })] });
		await expect(tend.press.review(3462)).rejects.toThrow("Review not started: in merge queue.");
		expect(await tend.press.review(3462, "check the queue entry is ours")).toMatchObject({ sessionId: "sess-1" });
		expect(started(tend)).toMatchObject([{ goal: expect.stringContaining("check the queue entry is ours") }]);
	});
});

describe("a failed worker in the PR's checkout is resumed, never cloned beside", () => {
	test("Brian's words reach the failed session in its checkout — mailed and woken, no fresh conversation", async () => {
		const tend = await standing({ prs: [mine({ remembered: { session: { id: "sess-fix", checkout: "/clones/fix-3462", state: "failed", role: "fix" } } })] });
		await tend.press.talk(3462, "what did you leave in the worktree?");
		expect(started(tend)).toEqual([]);
		expect(spoken(tend).map((event) => event.session)).toEqual(["sess-fix"]);
		expect(woken(tend)).toEqual(["sess-fix"]);
	});

	test("an archived session is gone: the words open a conversation of their own", async () => {
		const tend = await standing({ prs: [mine({ remembered: { session: { id: "sess-fix", checkout: "/clones/fix-3462", state: "archived", role: "fix" } } })] });
		await tend.press.talk(3462, "what did you leave in the worktree?");
		expect(started(tend)).toMatchObject([{ checkout: "/clones/hand-3462" }]);
	});
});

describe("the presses that touch no worker", () => {
	test("Mute files the PR under Later's muted fold; Unmute brings it back", async () => {
		const tend = await standing({ prs: [theirs({ requestedReviewers: [ME] })] });
		await tend.tick();
		await tend.press.mute(3462);
		expect(tend.seen()[0]).toMatchObject({ number: 3462, plate: "later", later: "muted", isMuted: true });
		expect((await tend.remembered(3462)).isMuted).toBe(true);
		await tend.press.unmute(3462);
		expect(tend.seen()[0]).toMatchObject({ number: 3462, plate: "needsYou", isMuted: false });
	});

	test("Auto merge arms GitHub's auto-merge on Brian's PR, and disarms it", async () => {
		const tend = await standing({ prs: [mine({ approvals: 1 })] });
		await tend.tick();
		await tend.press.autoMerge(3462, true);
		tend.github(3462, { isAutoMergeOn: true });
		await tend.press.autoMerge(3462, false);
		expect(tend.happened.filter((event) => event.kind === "autoMerge")).toEqual([
			{ kind: "autoMerge", pr: 3462, on: true },
			{ kind: "autoMerge", pr: 3462, on: false },
		]);
	});
});
