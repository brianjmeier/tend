
import { afterEach, describe, expect, test } from "bun:test";

import { firstBriefing, REBASED_HEAD, SQUASHED_HEAD, tendOf, type Tend } from "./testing/tend";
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

const theirs = (over: Partial<WorldPull> = {}): WorldPull => ({ number: 3462, title: "EXAMPLE-5079 remove the unverified-update banners", author: "reviewer-alpha", head: LAUNCH_HEAD, ci: "green", isApprovalShort: true, waitingHours: 3, ...over });
const mine = (over: Partial<WorldPull> = {}): WorldPull => ({ number: 3462, author: ME, ci: "green", head: LAUNCH_HEAD, ...over, remembered: { selfReviewedAtHead: true, ...over.remembered } });
const reviewedBefore = (state: "resting" | "archived", over: Partial<WorldPull> = {}): WorldPull =>
	theirs({ head: REVIEWED_HEAD, myReviewAt: PRIOR_HEAD, remembered: { session: { id: "sess-old", checkout: CHECKOUT, state, role: "review" } }, ...over });

const started = (tend: Tend) => tend.happened.filter((event) => event.kind === "started");
const spoken = (tend: Tend) => tend.happened.filter((event) => event.kind === "spoken");
const posted = (tend: Tend) => tend.happened.filter((event) => event.kind === "posted");
const hearsAfterBrief = (tend: Tend, words: string) => {
	const { started: brief, next } = firstBriefing(tend);
	expect(brief.goal).not.toContain(words);
	expect(next).toEqual({ kind: "spoken", session: brief.session, words, from: "user" });
};
const row = (tend: Tend, number: number) => {
	const seen = tend.seen().find((candidate) => candidate.number === number);
	if (seen === undefined) throw new Error(`#${number} is not on the page.`);
	return seen;
};

describe("The Review press says up front what posts without a Post", () => {
	test("for an author whose approvals are held: an approval waits, a request-changes review posts directly", async () => {
		const tend = await standing({ holdApprovalsFrom: ["reviewer-alpha"], prs: [theirs()] });
		const answer = await tend.press.review(3462, "look");
		expect(answer).toMatchObject({ pr: 3462, posting: "An approval on #3462 waits for your Post; a request-changes review posts to GitHub directly." });
	});

	test("for any other author: a request-changes review posts directly; the reviewer holds only what it judges", async () => {
		const tend = await standing({ prs: [theirs()] });
		const answer = await tend.press.review(3462, "look");
		expect(answer).toMatchObject({ pr: 3462, posting: expect.stringContaining("posts to GitHub directly") });
	});
});

describe("Review on a PR a session of ours already reviewed", () => {
	test("sends that session the brief, naming the head it covered — no new worker", async () => {
		const tend = await standing({ prs: [reviewedBefore("resting")] });
		await tend.press.review(3462);
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(spoken(tend)).toHaveLength(1);
		const brief = spoken(tend)[0]!;
		expect(brief.session).toBe("sess-old");
		expect(brief.words).toContain(`Review PR #3462`);
		expect(brief.words).toContain(`at head ${REVIEWED_HEAD.slice(0, 7)}`);
		expect(brief.words).toContain(`You reviewed ${PRIOR_HEAD.slice(0, 7)} before; review the diff since then.`);
		expect((await tend.remembered(3462)).session).toBe("sess-old");
		expect(row(tend, 3462)).toMatchObject({ plate: "working", headline: "reviewing" });
	});

	test("pressed at the very head it covered, the session is still sent the brief — Brian asked", async () => {
		const tend = await standing({ prs: [reviewedBefore("resting", { head: PRIOR_HEAD })] });
		await tend.press.review(3462);
		await tend.tick();
		expect(spoken(tend)).toMatchObject([{ session: "sess-old", words: expect.stringContaining(`You reviewed ${PRIOR_HEAD.slice(0, 7)} before`) }]);
	});

	test("a second press with words while it works sends the words to the working reviewer; nothing else starts", async () => {
		const tend = await standing({ prs: [reviewedBefore("resting")] });
		await tend.press.review(3462);
		await tend.tick();
		tend.worker("sess-old", "running");
		await tend.press.review(3462, "look hard at the retry loop");
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(spoken(tend)).toHaveLength(2);
		expect(spoken(tend)[1]).toMatchObject({ session: "sess-old", words: expect.stringContaining("look hard at the retry loop") });
	});

	test("a session the daemon lost after the roster listed it is replaced: a fresh reviewer starts and nothing is said to the lost one", async () => {
		const tend = await standing({ prs: [reviewedBefore("resting")] });
		tend.daemonLoses("sess-old");
		await tend.press.review(3462);
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 3462, session: "sess-1" }]);
		expect(spoken(tend)).toEqual([]);
		expect((await tend.remembered(3462)).session).toBe("sess-1");
		expect(row(tend, 3462)).toMatchObject({ plate: "working", headline: "reviewing" });
	});

	test("a session archived after the roster listed it is restored and sent the brief — no new worker", async () => {
		const tend = await standing({ prs: [reviewedBefore("resting")] });
		tend.daemonArchives("sess-old");
		await tend.press.review(3462);
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(tend.happened.filter((event) => event.kind === "restored")).toEqual([{ kind: "restored", session: "sess-old" }]);
		expect(spoken(tend)).toMatchObject([{ session: "sess-old", words: expect.stringContaining("Review PR #3462") }]);
		expect((await tend.remembered(3462)).session).toBe("sess-old");
	});

	test("a session that went to the archive long ago is restored and sent the brief: the PR's reviewer goes on", async () => {
		const tend = await standing({ prs: [reviewedBefore("archived")] });
		await tend.press.review(3462);
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(tend.happened.filter((event) => event.kind === "restored")).toEqual([{ kind: "restored", session: "sess-old" }]);
		expect(spoken(tend)).toMatchObject([{ session: "sess-old", words: expect.stringContaining("Review PR #3462") }]);
		expect((await tend.remembered(3462)).session).toBe("sess-old");
	});

	test("Brian's words on a fresh Review follow its brief as his own turn", async () => {
		const tend = await standing({ prs: [theirs({ head: REVIEWED_HEAD })] });
		await tend.press.review(3462, "the migration is the risky part");
		await tend.tick();
		hearsAfterBrief(tend, "the migration is the risky part");
	});

	test("Review with words starts a reviewer even when GitHub did not ask Brian", async () => {
		const tend = await standing({ prs: [theirs({ isApprovalShort: false, requestedReviewers: [] })] });
		await tend.press.review(3462, "review this anyway");
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 3462, session: "sess-1" }]);
		hearsAfterBrief(tend, "review this anyway");
		expect(row(tend, 3462)).toMatchObject({ plate: "working", headline: "reviewing" });
	});

	test("words on Review after a completed public review capture and post a fresh manual assignment", async () => {
		const tend = await standing({ prs: [theirs()] });
		await tend.press.review(3462);
		await tend.tick();
		const first = tend.explain(3462).lanes.review.assigned[0]!.assignmentIds[0]!;
		await tend.reports.review("sess-1", { pr: 3462 });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(posted(tend)).toHaveLength(1);

		const words = "Focus this review on the retry contract";
		const before = spoken(tend).length;
		await tend.press.review(3462, words);
		await tend.tick();
		const second = tend.explain(3462).lanes.review.assigned[0]?.assignmentIds[0];
		expect(second).toBeDefined();
		if (second === undefined) throw new Error("A repeated Review with words needs a fresh assignment.");
		expect(second).not.toBe(first);
		expect(spoken(tend).slice(before)).toMatchObject([
			{ session: "sess-1", from: "station", words: expect.not.stringContaining(words) },
			{ session: "sess-1", from: "user", words },
		]);

		await tend.reports.review("sess-1", { pr: 3462 });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(posted(tend)).toHaveLength(2);
		expect(tend.explain(3462).history.recent.some((receipt) => receipt.id.startsWith("manual-review:") && receipt.assignmentId === second)).toBe(true);
	});

	test("words on Review cannot bypass the draft guard after a completed public review", async () => {
		const tend = await standing({ prs: [theirs()] });
		await tend.press.review(3462);
		await tend.tick();
		const assignment = tend.explain(3462).lanes.review.assigned[0]!.assignmentIds[0]!;
		await tend.reports.review("sess-1", { pr: 3462 });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(posted(tend)).toHaveLength(1);

		tend.github(3462, { isDraft: true });
		await tend.tick();
		const before = spoken(tend).length;
		await tend.press.review(3462, "Wait until the draft is ready");
		await tend.tick();
		expect(spoken(tend).slice(before)).toContainEqual(expect.objectContaining({ from: "user", words: "Wait until the draft is ready" }));
		expect(tend.explain(3462).lanes.review.assigned).toEqual([]);

		await tend.reports.review("sess-1", { pr: 3462 });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(posted(tend)).toHaveLength(1);
	});
});

describe("the draft carries the head the reviewer reviewed", () => {
	test("a draft at B from assignment A posts at B: the reviewer reviewed the head that stands, so Post sends it without a second review", async () => {
		const tend = await standing({ prs: [theirs()] });
		await tend.press.review(3462);
		await tend.tick();
		tend.github(3462, { head: REVIEWED_HEAD });
		await tend.reports.review("sess-1", { pr: 3462, head: REVIEWED_HEAD, hold: true });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect((await tend.remembered(3462)).draft).toEqual({ head: REVIEWED_HEAD, event: "APPROVE" });
		const said = spoken(tend).length;
		await tend.press.post(3462);
		expect(posted(tend)).toMatchObject([{ kind: "posted", pr: 3462, head: REVIEWED_HEAD, event: "APPROVE" }]);
		expect(spoken(tend)).toHaveLength(said);
	});

	test("a push after the review: Post posts nothing stale — it wakes the reviewer to look at the diff since; the draft stays, asking nothing, until the new report replaces it", async () => {
		const tend = await standing({ prs: [theirs()] });
		await tend.press.review(3462);
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 3462, head: LAUNCH_HEAD, hold: true });
		await tend.tick();
		tend.github(3462, { head: REVIEWED_HEAD });
		await tend.tick();
		await tend.press.post(3462);
		expect(posted(tend)).toEqual([]);
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toHaveLength(1);
		const words = spoken(tend)[0]!.words;
		expect(spoken(tend)[0]!.session).toBe("sess-1");
		expect(words).toContain(`The head moved from ${LAUNCH_HEAD.slice(0, 7)} to ${REVIEWED_HEAD.slice(0, 7)}`);
		expect(words).toContain("review the diff since");
		expect(words).toContain("file `reviewed` again");
		expect((await tend.remembered(3462)).draft).toEqual({ head: LAUNCH_HEAD, event: "APPROVE" });
		expect(row(tend, 3462)).toMatchObject({ plate: "working", headline: "reviewing", press: "Stop", held: null });
		await tend.reports.review("sess-1", { pr: 3462, head: REVIEWED_HEAD, event: "APPROVE", hold: true });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect((await tend.remembered(3462)).draft).toEqual({ head: REVIEWED_HEAD, event: "APPROVE" });
		expect(row(tend, 3462)).toMatchObject({ plate: "needsYou", press: "Post", held: { side: "review" } });
		await tend.press.post(3462);
		expect(posted(tend)).toMatchObject([{ kind: "posted", pr: 3462, head: REVIEWED_HEAD, event: "APPROVE" }]);
	});

	test("Post on a moved head with the reviewer gone starts a fresh one with the same ask", async () => {
		const tend = await standing({ prs: [theirs({ head: REVIEWED_HEAD, remembered: { draft: { event: "APPROVE", head: LAUNCH_HEAD } } })] });
		await tend.tick();
		await tend.press.post(3462);
		expect(posted(tend)).toEqual([]);
		expect(started(tend)).toMatchObject([{ pr: 3462, goal: expect.stringContaining(`The head moved from ${LAUNCH_HEAD.slice(0, 7)} to ${REVIEWED_HEAD.slice(0, 7)}`) }]);
	});

	test("a draft no reviewer holds cannot Post", async () => {
		const tend = await standing({ prs: [theirs({ remembered: { draft: { event: "APPROVE", head: LAUNCH_HEAD } } })] });
		await tend.tick();
		await expect(tend.press.post(3462)).rejects.toThrow("no matching review assignment");
		expect(posted(tend)).toEqual([]);
		expect((await tend.remembered(3462)).draft).toEqual({ head: LAUNCH_HEAD, event: "APPROVE" });
		expect(tend.explain(3462).history.total).toBe(0);
	});

	test("Post with nothing drafted is refused by name", async () => {
		const tend = await standing({ prs: [theirs()] });
		await tend.tick();
		await expect(tend.press.post(3462)).rejects.toThrow("#3462 has no draft to post");
		expect(posted(tend)).toEqual([]);
	});
});

describe("a reviewer that has returned may still revise its draft", () => {
	const returnedWithDraft = (): WorldPull => theirs({ head: REVIEWED_HEAD, remembered: { session: { id: "sess-old", checkout: CHECKOUT, state: "resting", role: "review" }, draft: { event: "REQUEST_CHANGES", findings: 1, head: LAUNCH_HEAD } } });

	test("the PR's session's second report replaces its draft: the reviewed head, its own verdict", async () => {
		const tend = await standing({ prs: [returnedWithDraft()] });
		await tend.reports.review("sess-old", { pr: 3462, head: REVIEWED_HEAD, event: "APPROVE", hold: true });
		await tend.tick();
		expect((await tend.remembered(3462)).draft).toEqual({ head: REVIEWED_HEAD, event: "APPROVE" });
		await tend.press.post(3462);
		expect(posted(tend)).toMatchObject([{ event: "APPROVE" }]);
	});

	test("a report from a session that is not the PR's is never taken", async () => {
		const tend = await standing({ prs: [returnedWithDraft()] });
		await expect(tend.reports.review("sess-someone-else", { pr: 3462, head: REVIEWED_HEAD, event: "APPROVE", hold: true })).rejects.toThrow("No pull request remembers session sess-someone-else");
		await tend.tick();
		expect((await tend.remembered(3462)).draft).toEqual({ head: LAUNCH_HEAD, event: "REQUEST_CHANGES" });
	});

	test("the draft and its session survive a restart", async () => {
		const tend = await standing({ prs: [returnedWithDraft()] });
		expect(await tend.remembered(3462)).toMatchObject({ session: "sess-old", draft: { head: LAUNCH_HEAD, event: "REQUEST_CHANGES" } });
	});
});

describe("what Brian types reaches the worker", () => {
	test("a fix instruction that asks to request a reviewer starts the fixer with the words as written", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		const asked = "Fix CI, then request a human reviewer (REDDITARUN) and report";
		await tend.press.fix(3462, asked, "lead");
		expect((await tend.remembered(3462)).instructions).toEqual([asked]);
		await tend.tick();
		expect(JSON.stringify(tend.happened)).toContain(JSON.stringify(`steady-lead says: ${asked}`).slice(1, -1));
		expect(row(tend, 3462)).toMatchObject({ plate: "working" });
	});

	test("Fix with words on a PR that owes nothing is its own work: the row shows the fixer, and the words follow its brief as his own turn", async () => {
		const tend = await standing({ prs: [mine()] });
		await tend.press.fix(3462, "rebase first, then squash the fixups");
		expect((await tend.remembered(3462)).instructions).toEqual(["rebase first, then squash the fixups"]);
		await tend.tick();
		hearsAfterBrief(tend, "rebase first, then squash the fixups");
		expect(row(tend, 3462)).toMatchObject({ plate: "working" });
	});

	test("Fix with words to a fixer already briefed at this head reaches it as one short station message with the new assignment, then his own words, never the brief again", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await tend.press.fix(3462);
		await tend.tick();
		const worker = started(tend)[0]!.session;
		const first = tend.explain(3462).lanes.fix.assigned[0]!.assignmentIds[0]!;
		await tend.reports.fix(worker, { pr: 3462, verdict: "already-fixed" });
		tend.worker(worker, "resting");
		await tend.tick();
		tend.github(3462, { threads: [{ by: "reviewer-alpha", in: "COMMENTED" }] });
		await tend.refresh();
		const before = tend.happened.length;
		await tend.press.fix(3462, "also answer reviewer-alpha's thread");
		const after = tend.happened.slice(before).filter((event) => event.kind === "spoken");
		const second = tend.explain(3462).lanes.fix.assigned[0]!.assignmentIds[0]!;
		expect(second).not.toBe(first);
		expect(after.map((event) => event.kind === "spoken" && event.from)).toEqual(["station", "user"]);
		expect(after[1]).toMatchObject({ session: worker, words: "also answer reviewer-alpha's thread" });
		const told = after[0]!.kind === "spoken" ? after[0]!.words : "";
		expect(told).toContain("actions.fixers.report({ pr: 3462, kind, ...fields })");
		expect(told).not.toContain("also answer");
		expect(told.length).toBeLessThan(600);
	});

	test("Send with no worker keeps the words for the fixer to come and starts nothing", async () => {
		const tend = await standing({ prs: [mine()] });
		await tend.press.talk(3462, "rebase first, then squash the fixups");
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect((await tend.remembered(3462)).instructions).toEqual(["rebase first, then squash the fixups"]);
		tend.github(3462, { ci: "failing" });
		await tend.refresh();
		await tend.press.fix(3462);
		await tend.tick();
		hearsAfterBrief(tend, "rebase first, then squash the fixups");
	});

	test("Fix with words on his draft starts its fixer", async () => {
		const tend = await standing({ prs: [mine({ isDraft: true })] });
		await tend.press.fix(3462, "rebase first, then squash the fixups");
		await tend.tick();
		hearsAfterBrief(tend, "rebase first, then squash the fixups");
	});

	test("Send twice on a PR that owes nothing starts nothing", async () => {
		const tend = await standing({ prs: [mine()] });
		await tend.press.talk(3462, "first");
		await tend.press.talk(3462, "second");
		await tend.tick();
		expect(started(tend)).toEqual([]);
	});

	test("Fix without words after Send still refuses on a PR that owes nothing, and on his draft", async () => {
		const tend = await standing({ prs: [mine(), mine({ number: 3463, isDraft: true })] });
		await tend.press.talk(3462, "keep the words");
		await tend.press.talk(3463, "keep the words");
		expect(() => tend.press.fix(3462)).toThrow("nothing owed");
		expect(() => tend.press.fix(3463)).toThrow();
		await tend.tick();
		expect(started(tend)).toEqual([]);
	});

	test("Send on his draft that owes a fix starts no fixer", async () => {
		const tend = await standing({ prs: [mine({ isDraft: true, ci: "failing" })] });
		await tend.press.talk(3462, "look at the flake");
		await tend.tick();
		expect(started(tend)).toEqual([]);
	});

	test("an agent's worded Fix is not his press: it refuses where nothing is owed and starts no fixer on a draft", async () => {
		const tend = await standing({ prs: [mine(), mine({ number: 3463, isDraft: true, ci: "failing" })] });
		expect(() => tend.press.fix(3462, "rebase first", "agent")).toThrow("nothing owed");
		await tend.press.fix(3463, "look at the flake", "agent");
		await tend.tick();
		expect(started(tend)).toEqual([]);
	});

	test("Fix with words while a worker is on it sends them to that worker, and starts nothing else", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await tend.press.fix(3462);
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		const worker = started(tend)[0]!.session;
		await tend.press.fix(3462, "also answer reviewer-alpha's thread");
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toMatchObject([{ session: worker, words: expect.stringContaining("also answer reviewer-alpha's thread") }]);
	});

	test("talking to the PR reaches its worker, working or resting, as Brian's own words", async () => {
		const running = await standing({ prs: [mine({ remembered: { session: { id: "sess-fix", checkout: "/clones/fix-3462", state: "running", role: "fix" } } })] });
		await running.press.talk(3462, "use the retry helper");
		expect(spoken(running)).toEqual([{ kind: "spoken", session: "sess-fix", words: "use the retry helper", from: "user" }]);

		const resting = await standing({ prs: [mine({ remembered: { session: { id: "sess-fix", checkout: "/clones/fix-3462", state: "resting", role: "fix" } } })] });
		await resting.press.talk(3462, "use the retry helper");
		expect(spoken(resting)).toEqual([{ kind: "spoken", session: "sess-fix", words: "use the retry helper", from: "user" }]);
	});

	test("an agent talking to the PR reaches its worker in the agent's voice, never Brian's", async () => {
		const tend = await standing({ prs: [mine({ remembered: { session: { id: "sess-fix", checkout: "/clones/fix-3462", state: "resting", role: "fix" } } })] });
		await tend.press.talk(3462, "use the retry helper", "agent");
		await tend.press.review(3462, "and look at the flake", "agent");
		expect(spoken(tend).map((event) => event.from)).not.toContain("user");
		expect(spoken(tend)[0]).toEqual({ kind: "spoken", session: "sess-fix", words: "use the retry helper", from: "agent" });
	});

	test("talking to a PR with no worker keeps the words for the worker to come", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await tend.press.talk(3462, "what did you leave in the worktree?");
		expect(started(tend)).toEqual([]);
		expect((await tend.remembered(3462)).instructions).toEqual(["what did you leave in the worktree?"]);
		await tend.tick();
		hearsAfterBrief(tend, "what did you leave in the worktree?");
	});
});

describe("Fix with words on a PR whose last fixer is recorded", () => {
	const restingAtThisHead = async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await tend.press.fix(3462);
		await tend.tick();
		const fixer = started(tend)[0]!.session;
		await tend.reports.fix(fixer, { pr: 3462, verdict: "already-fixed" });
		tend.worker(fixer, "resting");
		await tend.tick();
		tend.github(3462, { threads: [{ by: "reviewer-alpha", in: "COMMENTED" }] });
		await tend.refresh();
		return { tend, fixer };
	};

	test("a fixer neither live nor archived is dropped: a new fixer starts and hears the words, and the lane names it", async () => {
		const { tend, fixer } = await restingAtThisHead();
		tend.daemonLoses(fixer);
		await tend.refresh();
		expect(await tend.press.fix(3462, "rebase onto main")).toEqual({ pr: 3462, status: "pending", says: `a new fix worker starts (the previous worker ${fixer} is gone)` });
		await tend.tick();
		const fresh = started(tend).at(-1)!;
		expect(fresh.session).not.toBe(fixer);
		expect(spoken(tend).at(-1)).toMatchObject({ session: fresh.session, words: "rebase onto main" });
		expect(spoken(tend).filter((event) => event.session === fixer && event.words === "rebase onto main")).toEqual([]);
		expect((await tend.remembered(3462)).session).toBe(fresh.session);
		expect(row(tend, 3462).refusal).toBeNull();
	});

	test("an archived fixer is brought back and hears the words; no new fixer starts", async () => {
		const { tend, fixer } = await restingAtThisHead();
		tend.daemonArchives(fixer);
		await tend.refresh();
		expect(await tend.press.fix(3462, "rebase onto main")).toEqual({ pr: 3462, status: "started", says: `brought back ${fixer}` });
		expect(started(tend)).toHaveLength(1);
		expect(tend.happened.filter((event) => event.kind === "restored")).toEqual([{ kind: "restored", session: fixer }]);
		expect(spoken(tend).at(-1)).toMatchObject({ session: fixer, words: "rebase onto main" });
	});

	test("a live fixer has the words relayed", async () => {
		const { tend, fixer } = await restingAtThisHead();
		expect(await tend.press.fix(3462, "rebase onto main")).toEqual({ pr: 3462, status: "started", says: `relayed to ${fixer}` });
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend).at(-1)).toMatchObject({ session: fixer, words: "rebase onto main" });
	});
});

describe("a Review that cannot start yet still keeps Brian's words", () => {
	test("on a draft PR nothing starts, and the words wait for the day it is ready", async () => {
		const tend = await standing({ prs: [theirs({ isDraft: true })] });
		await tend.press.review(3462, "is the schema change backward compatible?");
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect((await tend.remembered(3462)).instructions).toEqual(["is the schema change backward compatible?"]);
		tend.github(3462, { isDraft: false });
		await tend.tick();
		hearsAfterBrief(tend, "is the schema change backward compatible?");
	});
});

describe("Fix on a child whose parent still owes a fix", () => {
	const red = (number: number, over: Partial<WorldPull> = {}): WorldPull => mine({ number, ci: "failing", failingChecks: ["unit"], ...over });
	const stack = () => [red(1, { branch: "b/1", base: "main", head: PRIOR_HEAD }), red(2, { branch: "b/2", base: "b/1", reviewBot: "reviewedHead" })];

	test("queues: the row is pending behind its parent, and the fixer starts once the parent owes nothing", async () => {
		const tend = await standing({ prs: stack() });
		await tend.press.fix(2);
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(row(tend, 2)).toMatchObject({ plate: "queued", headline: "Pending fix · waiting for its parent", press: "Stop", refusal: null });
		await tend.tick();
		expect(row(tend, 2)).toMatchObject({ plate: "queued", headline: "Pending fix · waiting for its parent" });
		tend.github(1, { ci: "green" });
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 2, goal: expect.stringContaining("Fix PR #2") }]);
		expect(row(tend, 2)).toMatchObject({ plate: "working", headline: "fixing" });
	});

	test("Brian's words ride the queued press to the fixer", async () => {
		const tend = await standing({ prs: stack() });
		await tend.press.fix(2, "rebase onto b/1 once it is green");
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(row(tend, 2)).toMatchObject({ plate: "queued", headline: "Pending fix · waiting for its parent" });
		tend.github(1, { ci: "green" });
		await tend.tick();
		hearsAfterBrief(tend, "rebase onto b/1 once it is green");
	});

	test("Stop while queued lets the press go: nothing starts when the parent is done", async () => {
		const tend = await standing({ prs: stack() });
		await tend.press.fix(2);
		await tend.tick();
		await tend.press.stop(2);
		expect(row(tend, 2)).toMatchObject({ plate: "needsYou", press: "Fix" });
		tend.github(1, { ci: "green" });
		await tend.tick();
		expect(started(tend)).toEqual([]);
	});

	test("Stop while queued keeps a resting session of the PR's: the next Fix wakes it rather than starting afresh", async () => {
		const tend = await standing({ prs: [{ ...stack()[0]!, remembered: { selfReviewedAtHead: true } }, { ...stack()[1]!, remembered: { selfReviewedAtHead: true, session: { id: "sess-old", state: "resting", role: "fix" } } }] });
		await tend.press.fix(2);
		await tend.tick();
		await tend.press.stop(2);
		expect((await tend.remembered(2)).session).toBe("sess-old");
		tend.github(1, { ci: "green" });
		await tend.press.fix(2);
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(spoken(tend)).toMatchObject([{ session: "sess-old", words: expect.stringContaining("Fix PR #2") }]);
	});

	test("a refusal that time does not lift still fails the press by name", async () => {
		const tend = await standing({ prs: [mine({ number: 3, ci: "green" })] });
		expect(() => tend.press.fix(3)).toThrow("Cannot fix #3: nothing owed");
	});
});

describe("Review on a PR whose CI is not green yet", () => {
	test("queues: the row is pending behind CI, and the reviewer starts once it is green", async () => {
		const tend = await standing({ prs: [theirs({ ci: "running" })] });
		await tend.press.review(3462);
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(row(tend, 3462)).toMatchObject({ plate: "queued", headline: "Pending review · CI not green", press: "Stop" });
		tend.github(3462, { ci: "green" });
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 3462, goal: expect.stringContaining("Review PR #3462") }]);
	});

	test("a failing CI queues the same way: the review waits for the fix, not for Brian", async () => {
		const tend = await standing({ prs: [theirs({ ci: "failing", failingChecks: ["unit"] })] });
		await tend.press.review(3462);
		await tend.tick();
		expect(row(tend, 3462)).toMatchObject({ plate: "queued", headline: "Pending review · CI not green" });
	});
});

describe("a failed session on the PR is woken, never replaced", () => {
	test("Fix on a PR whose worker failed sends that session the brief in its checkout — no fresh worker", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing", remembered: { session: { id: "sess-fix", checkout: "/clones/fix-3462", state: "failed", role: "fix" } } })] });
		await tend.press.fix(3462);
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(spoken(tend)).toMatchObject([{ session: "sess-fix", words: expect.stringContaining("Fix PR #3462") }]);
		expect((await tend.remembered(3462)).session).toBe("sess-fix");
	});

	test("an archived session is restored and woken: the PR's author conversation goes on", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing", remembered: { session: { id: "sess-fix", checkout: "/clones/fix-3462", state: "archived", role: "fix" } } })] });
		await tend.press.fix(3462);
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(spoken(tend)).toMatchObject([{ session: "sess-fix", words: expect.stringContaining("Fix PR #3462") }]);
	});
});

describe("the presses that touch no worker", () => {
	test("Mute on theirs files the PR under Later's muted fold at every head until Unmute", async () => {
		const tend = await standing({ prs: [theirs({ requestedReviewers: [ME] })] });
		await tend.tick();
		await tend.press.mute(3462);
		expect(row(tend, 3462)).toMatchObject({ plate: "muted", later: null, isMuted: true, press: "Unmute" });
		expect((await tend.remembered(3462)).isMuted).toBe(true);
		tend.github(3462, { head: REVIEWED_HEAD });
		await tend.tick();
		expect(row(tend, 3462)).toMatchObject({ plate: "muted", isMuted: true, press: "Unmute" });
		expect(started(tend)).toEqual([]);
		await tend.press.unmute(3462);
		expect(row(tend, 3462)).toMatchObject({ plate: "needsYou", isMuted: false });
	});

	test("Mute on his own PR holds at every head: no worker touches it until Unmute", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [mine()] });
		await tend.tick();
		await tend.press.mute(3462);
		tend.github(3462, { head: REVIEWED_HEAD, ci: "failing" });
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(row(tend, 3462)).toMatchObject({ plate: "muted", isMuted: true, press: "Unmute" });
		await tend.press.unmute(3462);
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
	});

	test("#3733: the lead mutes his PR while its fixer runs: the fixer is told to stop, and a Codex finding after it gets no brief, no words and no start", async () => {
		const codex = { id: "f1", lastId: "f1-c", by: "chatgpt-codex-connector", isBot: true, severity: "P2", path: "src/guard.ts", line: 12, words: "Guard f1" } as const;
		const tend = await standing({ switches: { fixing: "on" }, prs: [mine({ ci: "failing" })] });
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		await tend.press.mute(3462);
		expect(tend.happened.filter((event) => event.kind === "aborted")).toEqual([{ kind: "aborted", session: "sess-1" }]);
		tend.worker("sess-1", "resting");
		tend.github(3462, { head: REVIEWED_HEAD, lastCommitBy: ME, ci: "green", threads: [codex] });
		await tend.refresh();
		await tend.tickSoon();
		const before = tend.happened.length;
		await expect(tend.press.talk(3462, "Answer Codex's finding.", "agent")).rejects.toThrow("muted");
		await tend.tick();
		await tend.tick();
		expect(tend.happened.slice(before).filter((event) => event.kind === "started" || event.kind === "spoken")).toEqual([]);
		expect(row(tend, 3462)).toMatchObject({ plate: "muted", isMuted: true, press: "Unmute" });
	});

	test("Auto merge arms GitHub's auto-merge on Brian's PR, and disarms it", async () => {
		const tend = await standing({ prs: [mine({ isApproved: true })] });
		await tend.tick();
		await tend.press.autoMerge(3462, true);
		tend.github(3462, { isAutoMergeOn: true });
		await tend.press.autoMerge(3462, false);
		expect(tend.happened.filter((event) => event.kind === "autoMerge")).toEqual([
			{ kind: "autoMerge", pr: 3462, on: true, method: null },
			{ kind: "autoMerge", pr: 3462, on: false, method: null },
		]);
	});

	test("Auto merge is drawn as GitHub took it, before GitHub is read again: on, the row leaves Merge for auto merge on; off, Merge is back", async () => {
		const tend = await standing({ prs: [mine({ isApproved: true })] });
		await tend.tick();
		expect(row(tend, 3462)).toMatchObject({ plate: "ready", press: "Merge" });
		await tend.press.autoMerge(3462, true);
		expect(row(tend, 3462)).toMatchObject({ press: null, headline: "auto merge on" });
		await tend.press.autoMerge(3462, false);
		expect(row(tend, 3462)).toMatchObject({ plate: "ready", press: "Merge" });
	});

	test("Stop aborts a working worker's turn; the PR is his again, the conversation kept, and the next press wakes it", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await tend.press.fix(3462);
		await tend.tick();
		await tend.press.stop(3462);
		expect(tend.happened.filter((event) => event.kind === "aborted")).toEqual([{ kind: "aborted", session: "sess-1" }]);
		expect(tend.happened.filter((event) => event.kind === "stopped")).toEqual([]);
		expect(row(tend, 3462)).toMatchObject({ plate: "working", headline: "stopping" });
		await tend.tickSoon();
		expect(row(tend, 3462)).toMatchObject({ plate: "needsYou", press: "Fix" });
		expect((await tend.remembered(3462)).session).toBe("sess-1");
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		await tend.press.fix(3462);
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Fix PR #3462") }]);
	});

	test("Stop returns before the daemon answers the abort: the row says stopping at once and through every tick until the turn ends", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await tend.press.fix(3462);
		await tend.tick();
		const release = tend.daemonHoldsAborts();
		await tend.press.stop(3462);
		expect(tend.happened.filter((event) => event.kind === "aborted")).toEqual([{ kind: "aborted", session: "sess-1" }]);
		expect(row(tend, 3462)).toMatchObject({ plate: "working", headline: "stopping", press: null });
		await tend.tick();
		expect(row(tend, 3462)).toMatchObject({ plate: "working", headline: "stopping" });
		release();
		await tend.tick();
		expect(row(tend, 3462)).toMatchObject({ plate: "needsYou", press: "Fix" });
		expect((await tend.remembered(3462)).failedAt).toBeNull();
	});

	test("a Fix pressed while the abort is still landing queues behind the stop: Pending fix, and the worker is woken once the turn ends", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await tend.press.fix(3462);
		await tend.tick();
		await tend.press.stop(3462);
		tend.worker("sess-1", "running");
		await tend.tick();
		await tend.press.fix(3462);
		expect(row(tend, 3462)).toMatchObject({ plate: "queued", headline: "Pending fix · stopping" });
		await tend.tick();
		expect(spoken(tend)).toEqual([]);
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Fix PR #3462") }]);
		expect(started(tend)).toHaveLength(1);
	});

	test("Stop is no failure when the abort lands late: the turn that ends a tick afterwards is the rest Stop asked for", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await tend.press.fix(3462);
		await tend.tick();
		await tend.press.stop(3462);
		tend.worker("sess-1", "running");
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect((await tend.remembered(3462)).failedAt).toBeNull();
		expect(row(tend, 3462).headline).not.toContain("failed");
	});
});

describe("Rebase and Squash from the PR's menu", () => {
	const rewrites = (tend: Tend) => tend.happened.filter((event) => event.kind === "rebased" || event.kind === "squashed");
	const fixing = (state: "running" | "resting") => ({ remembered: { session: { id: "sess-fix", state, role: "fix" as const } } });

	test("Rebase has GitHub rebase his branch onto its base, and no worker starts", async () => {
		const tend = await standing({ prs: [mine()] });
		await tend.press.rebase(3462);
		await tend.tick();
		expect(rewrites(tend)).toEqual([{ kind: "rebased", pr: 3462 }]);
		expect(started(tend)).toEqual([]);
	});

	test("a fix owed after a Rebase starts at the rebased head, never the one GitHub replaced", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [mine({ ci: "failing" })] });
		await tend.press.rebase(3462);
		await tend.tickSoon();
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 3462, goal: expect.stringContaining(`at head ${REBASED_HEAD.slice(0, 7)}`) }]);
	});

	test("a Rebase GitHub refuses for conflicts starts a fixer told to rebase it, with Fixing off and on his draft", async () => {
		const tend = await standing({ prs: [mine({ hasConflicts: true, isDraft: true })] });
		await tend.press.rebase(3462);
		await tend.tick();
		expect(rewrites(tend)).toEqual([]);
		expect(started(tend)).toMatchObject([{ pr: 3462, goal: expect.stringContaining("Rebase #3462 onto origin/main: GitHub could not, because it conflicts. Resolve the conflicts, then push it with --force-with-lease.") }]);
		expect(row(tend, 3462)).toMatchObject({ plate: "working" });
	});

	test("Squash rebases his branch onto its base and squashes it to one commit itself, and no worker starts", async () => {
		const tend = await standing({ prs: [mine({ title: "EXAMPLE-1 keep work visible", branch: "me/keep-work", base: "main" })] });
		await tend.press.squash(3462);
		await tend.tick();
		expect(rewrites(tend)).toEqual([{ kind: "squashed", pr: 3462, branch: "me/keep-work", base: "main", title: "EXAMPLE-1 keep work visible" }]);
		expect(started(tend)).toEqual([]);
	});

	test("a Squash whose rebase conflicts starts a fixer told to rebase, then squash, then push with a lease", async () => {
		const tend = await standing({ prs: [mine({ hasConflicts: true })] });
		await tend.press.squash(3462);
		await tend.tick();
		expect(rewrites(tend)).toEqual([]);
		expect(started(tend)).toMatchObject([{ pr: 3462, goal: expect.stringContaining("Squash #3462: soft-reset the branch to its merge base with origin/main (never to origin/main itself) and commit it once with the PR's title (#3462), body and co-authors, then rebase that one commit onto origin/main, resolving the conflicts, and push it with --force-with-lease.") }]);
	});

	test("a Squash conflict handed to a fixer already briefed at this head sends one short message with its new assignment, never the brief again", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await tend.press.fix(3462);
		await tend.tick();
		const worker = started(tend)[0]!.session;
		const first = tend.explain(3462).lanes.fix.assigned[0]!.assignmentIds[0]!;
		await tend.reports.fix(worker, { pr: 3462, verdict: "already-fixed" });
		tend.worker(worker, "resting");
		await tend.tick();
		tend.github(3462, { hasConflicts: true });
		await tend.refresh();
		const before = tend.happened.length;
		await tend.press.squash(3462);
		await tend.tick();
		const after = tend.happened.slice(before);
		expect(after.filter((event) => event.kind === "started")).toEqual([]);
		const told = after.filter((event) => event.kind === "spoken" && event.session === worker && event.from === "station");
		const second = tend.explain(3462).lanes.fix.assigned[0]!.assignmentIds[0]!;
		expect(second).not.toBe(first);
		const words = told.map((event) => (event.kind === "spoken" ? event.words : ""));
		expect(words).toHaveLength(1);
		expect(words[0]).toStartWith("Squash #3462: soft-reset the branch to its merge base with origin/main");
				expect(words[0]!.length).toBeLessThan(600);
		expect(words[0]).toEndWith(`actions.fixers.report({ pr: 3462, kind, ...fields })`);
	});

	test("every brief ends with the literal report call, its PR filled in", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await tend.press.fix(3462);
		await tend.tick();
		const assignment = tend.explain(3462).lanes.fix.assigned[0]!.assignmentIds[0]!;
		expect(started(tend)[0]!.goal).toEndWith(`actions.fixers.report({ pr: 3462, kind, ...fields })`);
	});

	test("a rebase that conflicts where GitHub's merge would not starts a fixer for the lead's Rebase and Squash too", async () => {
		for (const pressed of ["rebase", "squash"] as const) {
			const tend = await standing({ prs: [mine({ conflictsOnRebase: true })] });
			await tend.press[pressed](3462, "agent");
			await tend.tick();
			expect(rewrites(tend)).toEqual([]);
			expect(started(tend)).toMatchObject([{ pr: 3462, goal: expect.stringContaining("conflicts") }]);
		}
	});

	test("the row moves to the rebased or squashed head as soon as the press answers", async () => {
		const tend = await standing({ prs: [mine(), mine({ number: 3463 })] });
		await tend.press.rebase(3462);
		await tend.press.squash(3463);
		const drawn = (number: number) => tend.store().rows().find((candidate) => candidate.number === number);
		expect(drawn(3462)).toMatchObject({ head: REBASED_HEAD });
		expect(drawn(3463)).toMatchObject({ head: SQUASHED_HEAD });
	});

	test("a fixer at work hears the branch was squashed, with the head to move onto", async () => {
		const tend = await standing({ prs: [mine(fixing("running"))] });
		await tend.press.squash(3462);
		expect(spoken(tend)).toMatchObject([{ session: "sess-fix", words: expect.stringContaining(`squashed #3462 to one commit on main, now head ${SQUASHED_HEAD.slice(0, 7)}`) }]);
	});

	test("a fixer at work hears the branch was rebased; a resting one is left alone", async () => {
		const tend = await standing({ prs: [mine(fixing("running")), mine({ number: 3463, remembered: { session: { id: "sess-rest", state: "resting", role: "fix" } } })] });
		await tend.press.rebase(3462);
		await tend.press.rebase(3463);
		expect(spoken(tend)).toMatchObject([{ session: "sess-fix", words: expect.stringContaining("rebased #3462 onto main") }]);
	});

	test("Rebase and Squash refuse another's PR and touch nothing", async () => {
		const tend = await standing({ prs: [theirs()] });
		await expect(tend.press.rebase(3462)).rejects.toThrow("Only your pull requests");
		await expect(tend.press.squash(3462)).rejects.toThrow("Only your pull requests");
		expect(rewrites(tend)).toEqual([]);
	});

	test("a refusal names why: merged, untracked, or someone else's", async () => {
		const tend = await standing({ prs: [mine({ remembered: { session: { id: "sess-rest", state: "resting", role: "fix" } } }), theirs({ number: 3463 })] });
		tend.github(3462, { isMerged: true });
		await tend.tick();
		const draft = (pr: number) => tend.store().actions.setDraft(pr, true);
		for (const press of [tend.press.rebase, tend.press.squash, tend.press.close, draft]) {
			await expect(press(3462)).rejects.toThrow("#3462 is already merged; there's nothing to");
			await expect(press(4033)).rejects.toThrow("#4033 isn't an open PR this station tracks; it may be merged or closed.");
			await expect(press(3463)).rejects.toThrow("Only your pull requests");
		}
		await expect(tend.press.rebase(3462)).rejects.toThrow("#3462 is already merged; there's nothing to rebase.");
		await expect(tend.press.close(3462)).rejects.toThrow("#3462 is already merged; there's nothing to close.");
		expect(rewrites(tend)).toEqual([]);
	});
});

describe("Send to Workers moves the PR's fixer to Workers", () => {
	const resting = (state: "resting" | "archived" = "resting", over: Partial<WorldPull> = {}) => mine({ ci: "failing", remembered: { session: { id: "sess-fix", checkout: "/clones/fix-3462", state, role: "fix" } }, ...over });
	const moved = (tend: Tend) => tend.happened.filter((event) => event.kind === "movedToWorkers");
	const drafted = (tend: Tend) => tend.happened.filter((event) => event.kind === "setDraft");
	const departure = (tend: Tend) => tend.store().rows().find((candidate) => candidate.number === 3462)?.departure
	const working = async (tend: Tend) => {
		await tend.press.fix(3462);
		await tend.tick();
		expect(row(tend, 3462).plate).toBe("working");
	};

	test("a resting fixer moves at once: the PR is drafted and forgets it, and no other fixer starts on it", async () => {
		const tend = await standing({ prs: [resting()] });
		await tend.tick();
		expect(await tend.press.toWorkers(3462)).toEqual({ pr: 3462, sessionId: "sess-fix", status: "moved" });
		expect(drafted(tend)).toEqual([{ kind: "setDraft", pr: 3462, draft: true }]);
		expect(moved(tend)).toEqual([{ kind: "movedToWorkers", session: "sess-fix" }]);
		expect((await tend.remembered(3462)).session).toBeNull();
		expect(departure(tend)).toMatchObject({ sessionId: "sess-fix", left: true });
		await tend.press.switch("fixing", "on");
		tend.github(3462, { head: REVIEWED_HEAD, ci: "failing" });
		await tend.refresh();
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(spoken(tend)).toEqual([]);
	});

	test("an archived fixer is restored before it moves", async () => {
		const tend = await standing({ prs: [resting("archived")] });
		await tend.tick();
		await tend.press.toWorkers(3462);
		expect(tend.happened.filter((event) => event.kind === "restored" || event.kind === "movedToWorkers")).toEqual([
			{ kind: "restored", session: "sess-fix" },
			{ kind: "movedToWorkers", session: "sess-fix" },
		]);
	});

	test("pressed mid-turn, the fixer's turn is stopped and it moves once it rests — its stop is no failure, and nothing wakes it", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await working(tend);
		expect(await tend.press.toWorkers(3462)).toEqual({ pr: 3462, sessionId: "sess-1", status: "after-its-turn" });
		expect(tend.happened.filter((event) => event.kind === "aborted")).toEqual([{ kind: "aborted", session: "sess-1" }]);
		expect(moved(tend)).toEqual([]);
		expect(departure(tend)).toMatchObject({ left: false, by: "person" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(moved(tend)).toEqual([{ kind: "movedToWorkers", session: "sess-1" }]);
		expect(spoken(tend)).toEqual([]);
		expect((await tend.remembered(3462)).failedAt).toBeNull();
		expect(departure(tend)).toMatchObject({ sessionId: "sess-1", left: true });
	});

	test("the fixer sends itself with a reason: it keeps working and moves once its turn ends", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await working(tend);
		const reason = "the retry loop needs a design call, not a fix";
		expect(await tend.press.toWorkers(3462, { kind: "fixer", sessionId: "sess-1", reason })).toMatchObject({ status: "after-its-turn" });
		expect(tend.happened.filter((event) => event.kind === "aborted")).toEqual([]);
		await tend.tick();
		expect(moved(tend)).toEqual([]);
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(moved(tend)).toEqual([{ kind: "movedToWorkers", session: "sess-1" }]);
		expect(departure(tend)).toMatchObject({ sessionId: "sess-1", left: true, by: "fixer", reason });
	});

	test("a fixer's own call needs a reason, must be the PR's fixer, and an ADR's fixer is sent only by a person", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" }), resting("resting", { number: 3463, isAdr: true, remembered: { session: { id: "sess-adr", checkout: "/clones/adr", state: "resting", role: "fix" } } })] });
		await working(tend);
		await expect(tend.press.toWorkers(3462, { kind: "fixer", sessionId: "sess-1", reason: " " })).rejects.toThrow("`reason` is required");
		await expect(tend.press.toWorkers(3462, { kind: "fixer", sessionId: "sess-other", reason: "why" })).rejects.toThrow("Only #3462's own fixer sends itself to Workers");
		await expect(tend.press.toWorkers(3463, { kind: "fixer", sessionId: "sess-adr", reason: "why" })).rejects.toThrow("#3463 is an ADR");
		expect(moved(tend)).toEqual([]);
		expect(drafted(tend)).toEqual([]);
	});

	test("a PR with no fixer is refused by name", async () => {
		const tend = await standing({ prs: [mine()] });
		await tend.tick();
		await expect(tend.press.toWorkers(3462)).rejects.toThrow("#3462 has no fixer to send to Workers.");
	});

	test("a move the Workers station refuses writes the real reason on the row and lands on the next tick, never a brick", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await working(tend);
		await tend.press.toWorkers(3462);
		tend.worker("sess-1", "resting");
		tend.daemonRefusesMoveOnce("the Workers station is not running");
		await tend.tick();
		expect(row(tend, 3462).refusal).toBe("Could not send the fixer to Workers: the Workers station is not running.");
		expect(started(tend).map((event) => event.session)).toEqual(["sess-1"]);
		expect(moved(tend)).toEqual([]);
		await tend.tick();
		expect(moved(tend)).toEqual([{ kind: "movedToWorkers", session: "sess-1" }]);
		expect((await tend.remembered(3462)).session).toBeNull();
	});

	test("a handoff whose resolve never committed is closed as moved on the next tick, and the daemon is asked once", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await working(tend);
		await tend.press.toWorkers(3462);
		tend.worker("sess-1", "resting");
		tend.fileRefusesIn(1, "the station was replaced mid-move");
		await tend.tick();
		expect(moved(tend)).toEqual([{ kind: "movedToWorkers", session: "sess-1" }]);
		await tend.tick();
		expect(moved(tend)).toEqual([{ kind: "movedToWorkers", session: "sess-1" }]);
		expect((await tend.remembered(3462)).session).toBeNull();
		expect(departure(tend)).toMatchObject({ left: true });
		expect(row(tend, 3462).refusal).toBeNull();
	});

	test("a handoff claim left uncertain with the fixer still here recovers on the next tick with no press", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await working(tend);
		await tend.press.toWorkers(3462);
		tend.worker("sess-1", "resting");
		tend.daemonRefusesMoveOnce("the Workers station is not running");
		tend.fileRefusesIn(1, "the station was replaced");
		await tend.tick();
		expect(row(tend, 3462).refusal).toBe("A post may have reached GitHub; Tend checks and finishes or retries it on its next pass.");
		await tend.tick();
		expect(moved(tend)).toEqual([{ kind: "movedToWorkers", session: "sess-1" }]);
		expect((await tend.remembered(3462)).session).toBeNull();
		expect(departure(tend)).toMatchObject({ left: true });
		expect(row(tend, 3462).refusal).toBeNull();
	});

	test("a handoff that keeps being refused starts no other worker and keeps saying why", async () => {		const tend = await standing({ prs: [resting()] });
		await tend.tick();
		tend.daemonRefusesMoveOnce("the Workers station is not running");
		await expect(tend.press.toWorkers(3462)).rejects.toThrow("the Workers station is not running");
		tend.daemonRefusesMoveOnce("the Workers station is not running");
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(row(tend, 3462).refusal).toBe("Could not send the fixer to Workers: the Workers station is not running.");
		await tend.tick();
		expect(moved(tend)).toEqual([{ kind: "movedToWorkers", session: "sess-fix" }]);
		expect(departure(tend)).toMatchObject({ sessionId: "sess-fix", left: true });
	});

	test("a fixer archived after the press is still sent: the retry restores it and moves it, never a silent loss", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await working(tend);
		await tend.press.toWorkers(3462);
		tend.worker("sess-1", "resting");
		tend.daemonRefusesMoveOnce("the Workers station is not running");
		await tend.tick();
		expect(row(tend, 3462).refusal).toBe("Could not send the fixer to Workers: the Workers station is not running.");
		tend.daemonArchives("sess-1");
		await tend.tick();
		expect(tend.isArchived("sess-1")).toBe(false);
		expect(moved(tend)).toEqual([{ kind: "movedToWorkers", session: "sess-1" }]);
		expect((await tend.remembered(3462)).session).toBeNull();
		expect(departure(tend)).toMatchObject({ left: true });
		expect(row(tend, 3462).refusal).toBeNull();
	});

	test("a move whose own record could not be written is never sent twice: the next pass closes it from the board", async () => {
		const tend = await standing({ prs: [resting("archived")] });
		await tend.tick();
		tend.fileRefusesIn(2, "the state file could not be written");
		await expect(tend.press.toWorkers(3462)).rejects.toThrow("the state file could not be written");
		expect(moved(tend)).toEqual([{ kind: "movedToWorkers", session: "sess-fix" }]);
		await tend.tick();
		expect(moved(tend)).toEqual([{ kind: "movedToWorkers", session: "sess-fix" }]);
		expect((await tend.remembered(3462)).session).toBeNull();
		expect(departure(tend)).toMatchObject({ left: true });
		expect(row(tend, 3462).refusal).toBeNull();
	});

	test("a fixer the daemon no longer has is left behind: the PR settles the handoff instead of retrying forever", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await working(tend);
		await tend.press.toWorkers(3462);
		tend.worker("sess-1", "resting");
		tend.daemonLoses("sess-1");
		await tend.tick();
		expect(moved(tend)).toEqual([]);
		expect((await tend.remembered(3462)).session).toBeNull();
		expect(departure(tend)).toBeNull();
		expect(row(tend, 3462).refusal).toBeNull();
		await tend.tick();
		expect(row(tend, 3462).refusal).toBeNull();
	});

	test("a completed handoff says where the Worker is, and a fixer that comes back does not arm another send", async () => {
		const tend = await standing({ prs: [resting()] });
		await tend.tick();
		await tend.press.toWorkers(3462);
		expect(departure(tend)).toMatchObject({ sessionId: "sess-fix", left: true });
		await tend.tick();
		expect(departure(tend)).toMatchObject({ sessionId: "sess-fix", left: true });
		expect(moved(tend)).toEqual([{ kind: "movedToWorkers", session: "sess-fix" }]);
		await tend.store().actions.adopt(3462, { id: "sess-fix", running: false, heldBy: null, checkout: "/clones/fix-3462", startedAt: 0, lastActiveAt: 0 }, null);
		await tend.tick();
		expect(departure(tend)).toBeNull();
		expect(moved(tend)).toEqual([{ kind: "movedToWorkers", session: "sess-fix" }]);
	});

	test("a handoff record that cannot be read is dropped with a reason instead of stopping the station", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await working(tend);
		tend.corruptHandoffClaim(3462, "{not json");
		await tend.store().load();
		await tend.tick();
		expect(row(tend, 3462).refusal).toBe("A handoff to Workers could not be read, so it was dropped and the PR is free again.");
		expect(tend.store().read().memories.get(3462)?.uncertainEffects["manual:3462:fix:1:9"]).toBeUndefined();
	});
});

test("a manual effect after an earlier Review press credits no fresh manual review", async () => {
  const tend = await standing({ switches: { reviewing: "on" }, prs: [theirs()] });
  await tend.press.review(3462);
  await tend.tick();
  await tend.reports.review("sess-1", { pr: 3462 });
  tend.worker("sess-1", "resting");
  await tend.tick();
  const before = tend.explain(3462).history.recent.length;
  tend.github(3462, { head: REVIEWED_HEAD });
  await tend.refresh();
  await tend.tick();
  await tend.reports.review("sess-1", { pr: 3462, hold: true });
  await tend.tick();
  await tend.press.post(3462);
  const receipts = tend.explain(3462).history.recent.slice(before);
  expect(receipts.filter(receipt => receipt.id.startsWith("manual-review:"))).toEqual([]);
  expect(posted(tend)).toHaveLength(2);
})

describe("a lane session wears its PR's project", () => {
	const NAMER = { kind: "project", id: "p-namer", target: { station: "backlog", desk: "project:p-namer" } };
	const backlog = { source: "Linear · THE", publishedAt: 0, items: [], index: { prefixes: ["THE"], projects: [{ id: "p-namer", name: "Namer" }], tickets: [{ key: "THE-1", project: "p-namer" }, { key: "THE-2", project: "p-namer" }] } };
	const prRef = (number: number) => ({ kind: "pr", id: `#${number}`, url: `https://github.com/acme/repo/pull/${number}` });
	const ON = (ticket: string) => ({ kind: "ticket", id: ticket, target: { station: "backlog", desk: ticket } });

	test("a reviewer for a PR whose branch names a ticket of a project wears the ticket's ref pointing at Backlog and the project beside the PR; a title is words, so a PR only its title ties to a ticket joins none", async () => {
		const tend = await standing({ backlog, prs: [theirs({ number: 7, branch: "alan/the-1-namer" }), theirs({ number: 8, branch: "alan/namer", title: "THE-2 the namer's tests" }), theirs({ number: 9, branch: "alan/fix-flake", title: "Fix a flake" })] });
		await tend.tick();
		for (const number of [7, 8, 9]) await tend.press.review(number);
		await tend.tick();
		const refsOf = (number: number) => tend.wornRefs(started(tend).find((event) => event.pr === number)!.session);
		expect(refsOf(7)).toEqual([prRef(7), ON("THE-1"), NAMER]);
		expect(refsOf(8)).toEqual([prRef(8)]);
		expect(refsOf(9)).toEqual([prRef(9)]);
		expect(tend.renamed()).toEqual([]);
	});

	test("a reviewer whose PR's ticket Backlog names after it started wears the ticket's ref and project on the next tick, renamed once", async () => {
		const world = { backlog, prs: [theirs({ number: 9, branch: "alan/fix-flake", title: "Fix a flake" })] };
		const tend = await standing(world);
		await tend.tick();
		await tend.press.review(9);
		await tend.tick();
		const session = started(tend).find((event) => event.pr === 9)!.session;
		expect(tend.wornRefs(session)).toEqual([prRef(9)]);
		Object.assign(world, { backlog: { ...backlog, items: [{ kind: "ticket", id: "THE-2", key: "THE-2", title: "Namer tests", isDone: false, url: "", repository: "monorepo", prs: [9] }] } });
		await tend.tick();
		await tend.tick();
		expect(tend.wornRefs(session)).toEqual([prRef(9), ON("THE-2"), NAMER]);
		expect(tend.renamed()).toEqual([session]);
	});
});

describe("Review on a PR nobody asked Brian to review", () => {
	test("a bare press is the ask: one reviewer starts", async () => {
		const tend = await standing({ prs: [theirs({ isApprovalShort: false, requestedReviewers: [] })] });
		await tend.press.review(3462);
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
	});

	test("a second press while the reviewer runs is refused, not answered with nothing", async () => {
		const tend = await standing({ prs: [theirs({ isApprovalShort: false, requestedReviewers: [] })] });
		await tend.press.review(3462);
		await tend.tick();
		await expect(tend.press.review(3462)).rejects.toThrow("already has a worker running");
	});
});

describe("the PR says on GitHub why it went to Workers and what came back", () => {
	const resting = (over: Partial<WorldPull> = {}) => mine({ ci: "failing", remembered: { session: { id: "sess-fix", checkout: "/clones/fix-3462", state: "resting", role: "fix" } }, ...over });
	const commented = (tend: Tend) => tend.happened.filter((event) => event.kind === "commented").map((event) => (event as { body: string }).body);
	const bodiesSet = (tend: Tend) => tend.happened.filter((event) => event.kind === "bodySet");
	const handback = { id: "babysit-1", summary: "Split the retry loop into its own module and covered the timeout path.", body: "## What\n\nThe retry loop now lives in retry.ts." };
	const toldTo = (tend: Tend, session: string) => spoken(tend).filter((event) => event.session === session);

	test("a fixer's to-workers posts one comment with its reason, and a retried call posts none", async () => {
		const tend = await standing({ prs: [mine({ ci: "failing" })] });
		await tend.press.fix(3462);
		await tend.tick();
		const reason = "the retry loop needs a design call, not a fix";
		await tend.press.toWorkers(3462, { kind: "fixer", sessionId: "sess-1", reason });
		await tend.press.toWorkers(3462, { kind: "fixer", sessionId: "sess-1", reason });
		expect(commented(tend).filter((body) => body.includes("Moved to draft for further work"))).toHaveLength(1);
		expect(commented(tend).find((body) => body.includes("Moved to draft"))).toContain(`Moved to draft for further work: ${reason}`);
	});

	test("a person's press without a reason posts the plain line, and one with a reason carries it", async () => {
		const tend = await standing({ prs: [resting(), resting({ number: 3463, remembered: { session: { id: "sess-fix-2", checkout: "/clones/fix-3463", state: "resting", role: "fix" } } })] });
		await tend.tick();
		await tend.press.toWorkers(3462);
		await tend.press.toWorkers(3463, { kind: "person", reason: "it needs the new schema first" });
		const notes = tend.happened.filter((event) => event.kind === "commented" && event.body.includes("Moved to draft")) as { pr: number; body: string }[];
		expect(notes.map((note) => [note.pr, note.body.split("\n").at(-1)])).toEqual([[3462, "Moved to draft for further work."], [3463, "Moved to draft for further work: it needs the new schema first"]]);
	});

	test("on adoption PRs posts the summary and sets the body once, then never again", async () => {
		const tend = await standing({ prs: [mine({ isDraft: true })] });
		await tend.tick();
		await tend.adopt(3462, "author-3462", handback);
		await tend.tick();
		await tend.tick();
		await tend.adopt(3462, "author-3462", handback);
		await tend.tick();
		expect(commented(tend).filter((body) => body.includes("Back for review"))).toEqual([expect.stringContaining(`Back for review: ${handback.summary}`)]);
		expect(bodiesSet(tend)).toEqual([{ kind: "bodySet", pr: 3462, body: handback.body }]);
	});

	test("a handback whose body was set is spent: adopting under the same handoff again never writes over a newer description", async () => {
		const tend = await standing({ prs: [mine({ isDraft: true })] });
		await tend.tick();
		await tend.adopt(3462, "author-3462", handback);
		await tend.tick();
		tend.writeBody(3462, "a newer description the author saved");
		for (let pass = 0; pass < 3; pass += 1) {
			await tend.adopt(3462, "author-3462", handback);
			await tend.tick();
		}
		expect(tend.body(3462)).toBe("a newer description the author saved");
		expect(bodiesSet(tend)).toEqual([{ kind: "bodySet", pr: 3462, body: handback.body }]);
	});

	test("a spent handback stays spent across a reboot", async () => {
		const tend = await standing({ prs: [mine({ isDraft: true })] });
		await tend.tick();
		await tend.adopt(3462, "author-3462", handback);
		await tend.tick();
		tend.writeBody(3462, "a newer description the author saved");
		await tend.reboot();
		await tend.adopt(3462, "author-3462", handback);
		await tend.tick();
		await tend.reboot();
		await tend.adopt(3462, "author-3462", handback);
		await tend.tick();
		expect(tend.body(3462)).toBe("a newer description the author saved");
		expect(bodiesSet(tend)).toEqual([{ kind: "bodySet", pr: 3462, body: handback.body }]);
	});

	test("a handback whose body was refused as stale is spent too", async () => {
		const tend = await standing({ prs: [resting()] });
		await tend.tick();
		await tend.press.toWorkers(3462);
		tend.writeBody(3462, "the description when the worker handed back");
		tend.githubRefusesBody("HTTP 502 from GitHub");
		await tend.adopt(3462, "sess-fix", handback);
		await tend.tick();
		tend.githubRefusesBody(null);
		tend.writeBody(3462, "a newer description a person wrote");
		await tend.tick();
		await tend.adopt(3462, "sess-fix", handback);
		await tend.tick();
		await tend.tick();
		expect(bodiesSet(tend)).toEqual([]);
		expect(tend.body(3462)).toBe("a newer description a person wrote");
	});

	test("a restart in the middle of the writes neither repeats nor drops them", async () => {
		const tend = await standing({ prs: [mine({ isDraft: true })] });
		await tend.tick();
		await tend.adopt(3462, "author-3462", handback);
		tend.fileRefusesOnceAt(".handbacks.json", "the station was replaced mid-write");
		await expect(tend.tick()).rejects.toThrow("the station was replaced mid-write");
		expect(commented(tend).filter((body) => body.includes("Back for review"))).toHaveLength(1);
		expect(bodiesSet(tend)).toEqual([]);
		await tend.reboot();
		await tend.tick();
		await tend.tick();
		expect(commented(tend).filter((body) => body.includes("Back for review"))).toHaveLength(1);
		expect(bodiesSet(tend)).toEqual([{ kind: "bodySet", pr: 3462, body: handback.body }]);
	});

	test("a body edit GitHub refuses is retried on the next pass, then shown on the desk and mailed to the session once", async () => {
		const tend = await standing({ prs: [resting()] });
		await tend.tick();
		await tend.press.toWorkers(3462);
		tend.githubRefusesBody("HTTP 502 from GitHub");
		await tend.adopt(3462, "sess-fix", handback);
		await tend.tick();
		expect(row(tend, 3462).refusal).toBeNull();
		expect(toldTo(tend, "sess-fix")).toEqual([]);
		await tend.tick();
		expect(row(tend, 3462).refusal).toContain("HTTP 502 from GitHub");
		await tend.tick();
		const told = toldTo(tend, "sess-fix");
		expect(told).toHaveLength(1);
		expect(told[0]!.words).toContain("HTTP 502 from GitHub");
		expect(told[0]!.words).toContain("actions.fixers.openBody({ pr: 3462 })");
		expect(commented(tend).filter((body) => body.includes("Back for review"))).toHaveLength(1);
	});

	test("a queued body is not written over a description someone changed after the handback, and the session is told", async () => {
		const tend = await standing({ prs: [resting()] });
		await tend.tick();
		await tend.press.toWorkers(3462);
		tend.writeBody(3462, "the description when the worker handed back");
		tend.githubRefusesBody("HTTP 502 from GitHub");
		await tend.adopt(3462, "sess-fix", handback);
		await tend.tick();
		tend.githubRefusesBody(null);
		tend.writeBody(3462, "a newer description a person wrote");
		await tend.tick();
		await tend.tick();
		expect(bodiesSet(tend)).toEqual([]);
		expect(tend.body(3462)).toBe("a newer description a person wrote");
		expect(row(tend, 3462).refusal).toContain("changed since");
		const told = toldTo(tend, "sess-fix");
		expect(told).toHaveLength(1);
		expect(told[0]!.words).toContain("changed since");
		expect(told[0]!.words).toContain("actions.fixers.openBody({ pr: 3462 })");
		expect(tend.handbacksFile()).not.toContain(handback.body);
	});

	test("a queued body still lands on a description nobody touched since the handback", async () => {
		const tend = await standing({ prs: [resting()] });
		await tend.tick();
		await tend.press.toWorkers(3462);
		tend.writeBody(3462, "the description when the worker handed back");
		tend.githubRefusesBody("HTTP 502 from GitHub");
		await tend.adopt(3462, "sess-fix", handback);
		await tend.tick();
		tend.githubRefusesBody(null);
		await tend.tick();
		expect(bodiesSet(tend)).toEqual([{ kind: "bodySet", pr: 3462, body: handback.body }]);
		expect(row(tend, 3462).refusal).toBeNull();
		expect(toldTo(tend, "sess-fix")).toEqual([]);
	});

	test("a body kept from before descriptions were snapshotted never writes over the current one", async () => {
		const tend = await standing({ prs: [resting()] });
		await tend.tick();
		await tend.press.toWorkers(3462);
		await tend.adopt(3462, "sess-fix", null);
		tend.writeBody(3462, "the description as it stands");
		tend.writeHandbacks(JSON.stringify({ version: 1, handbacks: { "babysit-old": { pr: 3462, sessionId: "sess-fix", summary: null, body: { text: "$(cat /tmp/pr-A-body.md)", failures: 0 } } } }));
		await tend.reboot();
		await tend.tick();
		await tend.tick();
		expect(bodiesSet(tend)).toEqual([]);
		expect(tend.body(3462)).toBe("the description as it stands");
		expect(row(tend, 3462).refusal).toContain("changed since");
		expect(tend.handbacksFile()).not.toContain("pr-A-body");
	});
});

describe("a review pressed with writes: false", () => {
	const draft = (over: Partial<WorldPull> = {}): WorldPull => mine({ isDraft: true, ...over });
	const REVIEWER = "sess-reviewer";
	const broughtBack = (): WorldPull => draft({ remembered: { selfReviewedAtHead: true, session: { id: REVIEWER, state: "resting", role: "review" }, landing: { by: "self-review", land: true, why: "approved earlier" } } });
	const stationBriefs = (tend: Tend, session: string) => spoken(tend).filter((event) => event.session === session && event.from === "station").map((event) => event.words);
	const noWritesRefs = (refs: readonly { kind: string; id: string }[] | undefined) => (refs ?? []).filter((ref) => ref.kind === "no-writes");

	test("briefs a self-review with no commit or push step, and its session wears the round's no-writes ref", async () => {
		const tend = await standing({ prs: [draft()] });
		await tend.tick();
		await tend.press.review(3462, "preview round only", "user", false);
		await tend.tick();
		const [brief] = started(tend);
		expect(brief!.goal).toContain("This round makes no commits and no pushes");
		expect(brief!.goal).not.toContain("push the branch");
		expect(noWritesRefs(tend.spawnedRefs(brief!.session))).toEqual([{ kind: "no-writes", id: "3462" }]);
	});

	test("a self-review session brought back for the round wears the ref, and sheds it for the next round that may write", async () => {
		const tend = await standing({ prs: [broughtBack()] });
		await tend.tick();
		await tend.press.review(3462, "preview round only", "user", false);
		await tend.tick();
		expect(stationBriefs(tend, REVIEWER).at(-1)).toContain("This round makes no commits and no pushes");
		expect(noWritesRefs(tend.wornRefs(REVIEWER))).toEqual([{ kind: "no-writes", id: "3462" }]);
		await tend.reports.review(REVIEWER, { pr: 3462, event: "APPROVE", why: "clean" });
		tend.worker(REVIEWER, "resting");
		await tend.tick();

		await tend.press.review(3462);
		await tend.tick();
		expect(noWritesRefs(tend.wornRefs(REVIEWER))).toEqual([]);
		expect(stationBriefs(tend, REVIEWER).at(-1)).toContain("push the branch without force");
	});

	test("an approval in the round leaves the draft a draft and requests no reviewers", async () => {
		const tend = await standing({ prs: [draft()] });
		await tend.tick();
		await tend.press.review(3462, "preview round only", "user", false);
		await tend.tick();
		const reviewer = started(tend)[0]!.session;
		await tend.reports.review(reviewer, { pr: 3462, event: "APPROVE", why: "clean" });
		tend.worker(reviewer, "resting");
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([]);
		expect(tend.happened.filter((event) => event.kind === "reviewRequested")).toEqual([]);
	});

	test("its session still starts and finishes the preview round it was pressed for", async () => {
		const tend = await standing({ prs: [draft()] });
		await tend.tick();
		await tend.press.review(3462, "preview round only", "user", false);
		await tend.tick();
		const reviewer = { kind: "session", id: started(tend)[0]!.session, isLead: false } as const;
		await tend.press.startPreview(3462, reviewer);
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "commented" && event.body === "/preview")).toHaveLength(1);
		const finished = await tend.press.finishPreview(3462, reviewer, { outcome: "failed", report: "The upload check failed on real storage.", tested: [{ check: "upload", result: "FINDING", evidence: "run 01J" }] });
		expect(finished).toMatchObject({ pr: 3462 });
	});

	test("is refused on someone else's PR, whose review posts on GitHub", async () => {
		const tend = await standing({ prs: [theirs()] });
		await tend.tick();
		await expect(tend.press.review(3462, undefined, "user", false)).rejects.toThrow("writes: false is for a self-review of your own PR");
	});
});

describe("a default self-review", () => {
	test("still commits and pushes its kept simplify edits, and an approval undrafts the PR", async () => {
		const tend = await standing({ prs: [mine({ isDraft: true, remembered: { selfReviewedAtHead: false } })] });
		await tend.tick();
		const [brief] = started(tend);
		expect(brief!.goal).toContain("Test what you keep, commit it, and push the branch without force");
		expect((tend.spawnedRefs(brief!.session) ?? []).filter((ref) => ref.kind === "no-writes")).toEqual([]);
		await tend.reports.review(brief!.session, { pr: 3462, event: "APPROVE", why: "clean" });
		tend.worker(brief!.session, "resting");
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([{ kind: "setDraft", pr: 3462, draft: false }]);
	});
});
