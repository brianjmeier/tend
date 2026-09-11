/**
 * What Brian sees on the Pull requests page, given what GitHub says and what
 * Tend remembers: which plate a PR files under, the headline on its row, the
 * press standing on it, what to do next and where it lands. Phrased over the
 * world (`testing/world.ts`), never over the code that draws it.
 */

import { describe, expect, test } from "bun:test";

import { inboxOf, page, seen, seenPr } from "./testing/board";
import { ME, NOW, type Plate, type Pull, type World, type WorldPull } from "./testing/world";

const OLDER = "a".repeat(40);
const world = (...prs: WorldPull[]): World => ({ prs });
const mine = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, author: ME, ci: "green", ...over });

/* One PR per obligation, in the order the plates read. */
const asked3473: Pull = { number: 3473, requestedReviewers: [ME], isReviewable: true, waitingHours: 3473 };
const stale3394: Pull = { number: 3394, myApprovalIsStale: true, myReviewAt: OLDER, head: "b".repeat(40), waitingHours: 3394 };
const volunteers3303: Pull = { number: 3303, needsVolunteer: true, isReviewable: true, waitingHours: 3303 };
const waiting3220: Pull = { number: 3220, waitingOn: ["tiago"], waitingHours: 3220 };
const author3467: Pull = { number: 3467, waitingHours: 3467 };
const market = world(asked3473, stale3394, volunteers3303, waiting3220, author3467);

describe("others' PRs file by what Brian owes them", () => {
	test("asked and re-review are Needs you, volunteers its own plate, the rest Later in their fold", () => {
		expect(seen(market).map((row) => [row.number, row.plate, row.later])).toEqual([
			[3473, "needsYou", null],
			[3394, "needsYou", null],
			[3303, "volunteers", null],
			[3220, "later", "waiting"],
			[3467, "later", "with-author"],
		]);
		expect(seenPr(world({ number: 3600, isDraft: true, requestedReviewers: [ME] }), 3600)).toMatchObject({ plate: "later", later: "drafts" });
	});

	test("the press stands on the row where someone waits on Brian: Review and Re-review under Needs you, nowhere else", () => {
		expect(seen(market).map((row) => [row.number, row.press])).toEqual([
			[3473, "Review"],
			[3394, "Re-review"],
			[3303, null],
			[3220, null],
			[3467, null],
		]);
		/* Review stays one keystroke away wherever the row is. */
		for (const row of seen(market)) expect(row.presses).toContain(row.number === 3394 ? "Re-review" : "Review");
	});

	test("under Needs you the headline leads with the obligation; under Volunteers and Later it is the next fact, or nothing", () => {
		const headlines = Object.fromEntries(seen(market).map((row) => [row.number, row.headline]));
		expect(headlines).toEqual({
			3473: "asked you · CI + CodeRabbit at head",
			3394: "re-review due · you reviewed aaaaaaa · head moved",
			3303: "CI + CodeRabbit at head",
			3220: "",
			3467: "",
		});
		expect(seenPr(world({ number: 3419, requestedReviewers: [ME] }), 3419).headline).toBe("asked you");
		expect(seenPr(world({ number: 3600, isDraft: true }), 3600).headline).toBe("");
		for (const label of ["needs volunteers", "waiting on others", "with their author"]) {
			expect(seen(market).some((row) => row.headline.includes(label))).toBe(false);
		}
	});

	test("a prior review is said on the row: the head it covered and whether the head moved; asked again after it, the ask leads", () => {
		const reviewed = (over: Partial<Pull>) => seenPr(world({ number: 3500, myApprovalIsStale: true, ...over }), 3500);
		expect(reviewed({ myReviewAt: OLDER, head: "c".repeat(40) }).headline).toBe("re-review due · you reviewed aaaaaaa · head moved");
		const askedAgain = reviewed({ myReviewAt: OLDER, head: "c".repeat(40), requestedReviewers: [ME] });
		expect(askedAgain.plate).toBe("needsYou");
		expect(askedAgain.press).toBe("Review");
		expect(askedAgain.headline).toBe("asked you · you reviewed aaaaaaa · head moved");
	});

	test("the row names who else GitHub still asks, Brian not among them", () => {
		expect(seenPr(market, 3473).alsoAsked).toEqual([]);
		expect(seenPr(world({ number: 3473, requestedReviewers: ["mariana", ME, "tiago"] }), 3473).alsoAsked).toEqual(["mariana", "tiago"]);
	});

	test("Brian's own conversation on a PR takes the press off the row", () => {
		const held = seenPr(world({ ...asked3473, remembered: { hand: "hand:1" } }), 3473);
		expect(held.press).toBeNull();
	});

	test("a stack is shown under its most urgent member: a with-author root whose child asked Brian stands under Needs you, the child inside it", () => {
		const stacked = world(
			{ number: 10, author: "tiago", branch: "feat/a", base: "main" },
			{ number: 11, author: "tiago", branch: "feat/b", base: "feat/a", requestedReviewers: [ME] },
		);
		expect(page(stacked)).toMatchObject({ needsYou: [10, 11], later: [] });
		expect(seenPr(stacked, 10)).toMatchObject({ plate: "later", later: "with-author" });
		expect(seenPr(stacked, 11)).toMatchObject({ plate: "needsYou", landsAfter: 10 });
	});

	test("Needs you reads by wait, longest first", () => {
		const waits = world(
			{ number: 1, requestedReviewers: [ME], waitingHours: 9 },
			{ number: 2, requestedReviewers: [ME], waitingHours: 50 },
			{ number: 3, requestedReviewers: [ME], waitingHours: 30 },
		);
		expect(page(waits).needsYou).toEqual([2, 3, 1]);
	});
});

describe("a muted PR", () => {
	test("muted at its head it files under Later's muted fold, says so, and keeps its obligation behind the word; a moved head un-mutes it", () => {
		const muted = seenPr(world({ ...asked3473, remembered: { muted: "atHead" } }), 3473);
		expect(muted).toMatchObject({ plate: "later", later: "muted", isMuted: true, press: null });
		expect(muted.headline).toBe("muted · asked you · CI + CodeRabbit at head");
		expect(muted.presses).toContain("Review");
		const moved = seenPr(world({ ...asked3473, remembered: { muted: "atOlderHead" } }), 3473);
		expect(moved).toMatchObject({ plate: "needsYou", isMuted: false, headline: "asked you · CI + CodeRabbit at head" });
		expect(seenPr(market, 3473).isMuted).toBe(false);
	});
});

describe("a review Tend drafted", () => {
	test("waits under Needs you for Post, with its findings and verdict on the row", () => {
		const drafted = seenPr(world({ number: 3462, remembered: { draft: { event: "APPROVE", findings: 2 } } }), 3462);
		expect(drafted).toMatchObject({ plate: "needsYou", headline: "draft · 2 findings · approve", press: "Post", presses: ["Post", "Discard"] });
	});

	test("a review still running is Working", () => {
		expect(seenPr(world({ number: 3462, remembered: { review: { sessionId: "sess-1" } } }), 3462).plate).toBe("working");
	});
});

describe("the gates on Brian's own PR", () => {
	const gatesOf = (over: Partial<WorldPull>) => seenPr(world(mine(1, over)), 1).gates!;

	test("red CI, three approvals, a conflict and auto merge on are four different marks", () => {
		expect(gatesOf({ ci: "failing", failingChecks: ["ADR Approval Gate"], approvals: 3, hasConflicts: true, isAutoMergeOn: true })).toEqual({ ci: "bad", review: "ok", rebase: "bad", land: "ok" });
	});

	test.each([
		["failing", "bad"],
		["running", "warn"],
		["green", "ok"],
	] as const)("CI %s is %s", (ci, tone) => {
		expect(gatesOf({ ci }).ci).toBe(tone);
	});

	test("CI GitHub said nothing about is none", () => {
		expect(gatesOf({ ci: "unknown" })).toEqual({ ci: "none", review: "none", rebase: "none", land: "none" });
	});

	test("Review: a change request is bad even beside approvals; an open ask or a pending review bot is warn; approvals alone are ok", () => {
		expect(gatesOf({ changesRequestedBy: ["alanpog"], approvals: 2 }).review).toBe("bad");
		expect(gatesOf({ reviewBot: "changesRequested" }).review).toBe("bad");
		expect(gatesOf({ requestedReviewers: ["tiago"], approvals: 1 }).review).toBe("warn");
		expect(gatesOf({ reviewBot: "pending" }).review).toBe("warn");
		expect(gatesOf({ approvals: 1 }).review).toBe("ok");
		expect(gatesOf({}).review).toBe("none");
	});

	test("Rebase: a conflict is bad, behind the base is warn, mergeable is ok", () => {
		expect(gatesOf({ hasConflicts: true }).rebase).toBe("bad");
		expect(gatesOf({ isBehind: true }).rebase).toBe("warn");
		expect(gatesOf({}).rebase).toBe("ok");
	});

	test("Land: dropped from the queue is bad; queued, armed and ready are ok; nothing set is none", () => {
		expect(gatesOf({ isApprovalShort: true, wasDequeued: true, remembered: { fix: { state: "queued" } } }).land).toBe("bad");
		expect(gatesOf({ isQueued: true, queuePosition: 2 }).land).toBe("ok");
		expect(gatesOf({ isAutoMergeOn: true }).land).toBe("ok");
		expect(gatesOf({ approvals: 1 }).land).toBe("ok");
		expect(gatesOf({ isApprovalShort: true }).land).toBe("none");
	});
});

describe("the Next line on Brian's own PR: the first failing gate, as the action", () => {
	const nextOf = (over: Partial<WorldPull>) => seenPr(world(mine(1, over)), 1).next;

	test.each<[string, Partial<WorldPull>, string]>([
		["a draft", { isDraft: true }, "mark it ready for review — draft"],
		["a conflict, before anything else", { hasConflicts: true, ci: "failing", changesRequestedBy: ["alanpog"] }, "rebase onto main — conflict"],
		["behind the base", { isBehind: true }, "rebase onto main — behind"],
		["CI failing, the first check named and the rest counted", { ci: "failing", failingChecks: ["ADR Approval Gate", "typecheck", "unit"] }, "fix CI — ADR Approval Gate +2"],
		["CI running", { ci: "running" }, "wait for CI — running"],
		["a change request", { changesRequestedBy: ["alanpog"] }, "answer @alanpog's change request"],
		["two change requests", { changesRequestedBy: ["alanpog", "tiago"] }, "answer @alanpog, @tiago's change requests"],
		["the review bot's change request", { reviewBot: "changesRequested" }, "answer CodeRabbit's change request"],
		["short of approvals with none", { isApprovalShort: true }, "needs an approval"],
		["short of approvals with one", { isApprovalShort: true, approvals: 1 }, "needs another approval — approved ×1"],
		["ready, auto merge off", { approvals: 1 }, "ready to merge"],
		["armed", { isAutoMergeOn: true }, "auto merge on — lands when the gates pass"],
		["queued", { isQueued: true, queuePosition: 3 }, "in the merge queue · 3"],
	])("%s", (_name, over, line) => {
		expect(nextOf(over)).toBe(line);
	});

	test("nothing judged says nothing", () => {
		expect(nextOf({ ci: "unknown" })).toBeNull();
	});

	test("Next is the first failing gate, then the rest in order; the headline is the Next", () => {
		const red = seenPr(world(mine(3075, { hasConflicts: true, ci: "failing", failingChecks: ["ADR Approval Gate"], changesRequestedBy: ["alanpog"] })), 3075);
		expect(red.next).toBe("rebase onto main — conflict");
		expect(red.then).toEqual(["fix CI — ADR Approval Gate", "answer @alanpog's change request"]);
		expect(red.headline).toBe(red.next!);
	});

	test("a market row has no Next", () => {
		expect(seenPr(market, 3473).next).toBeNull();
	});
});

describe("Brian's own PR files under Needs you when its Next is his press", () => {
	const red3075 = (remembered: WorldPull["remembered"] = {}) => mine(3075, { hasConflicts: true, ci: "failing", failingChecks: ["ADR Approval Gate"], remembered });

	test.each<[string, Partial<WorldPull>, Plate]>([
		["red CI is Needs you", { ci: "failing" }, "needsYou"],
		["a change request is Needs you", { changesRequestedBy: ["alanpog"] }, "needsYou"],
		["a conflict is Needs you", { hasConflicts: true }, "needsYou"],
		["the review bot's change request is Needs you", { reviewBot: "changesRequested" }, "needsYou"],
		["the review bot still pending is a wait, not his press: Yours", { reviewBot: "pending" }, "yours"],
		["green and waiting on nothing is Yours", { approvals: 1 }, "yours"],
		["behind the base is Yours", { isBehind: true }, "yours"],
	])("%s", (_name, over, plate) => {
		expect(seenPr(world(mine(1, over)), 1).plate).toBe(plate);
	});

	test("red with no worker on it: Needs you with Fix on the row; a worker on it: Working; a fix waiting behind the switch: still his", () => {
		expect(seenPr(world(red3075()), 3075)).toMatchObject({ plate: "needsYou", press: "Fix" });
		expect(seenPr(world(red3075({ fix: { state: "running" } })), 3075)).toMatchObject({ plate: "working", press: null });
		expect(seenPr(world(red3075({ fix: { state: "queued" } })), 3075)).toMatchObject({ plate: "needsYou", press: "Fix" });
	});

	test("a green, ready PR is Yours with Auto merge as its press and Watch under the pointer", () => {
		const ready = seenPr(world(mine(3080, { approvals: 1 })), 3080);
		expect(ready).toMatchObject({ plate: "yours", landing: "ready", press: "Auto merge", presses: ["Auto merge", "Watch"] });
	});

	test("an idle watch offers Unwatch under the pointer, not on the row", () => {
		const watched = seenPr(world(mine(3307, { isApprovalShort: true, remembered: { isWatched: true } })), 3307);
		expect(watched.press).toBeNull();
		expect(watched.presses).toContain("Unwatch");
	});

	test("his draft is Later, in the drafts fold, with no press on the row", () => {
		expect(seenPr(world(mine(3600, { isDraft: true })), 3600)).toMatchObject({ plate: "later", later: "drafts", press: null });
	});

	test("a worker's question, a stop without a report and a stop: each Needs you, each with the press that answers it", () => {
		const stopped = (state: "question" | "unanswered" | "stopped") => seenPr(world(mine(3075, { remembered: { fix: { state, question: "which policy wins?" } } })), 3075);
		expect(stopped("question")).toMatchObject({ plate: "needsYou", headline: "asks you · which policy wins?", press: "Answer", presses: ["Answer", "Skip"] });
		expect(stopped("unanswered")).toMatchObject({ plate: "needsYou", headline: "report unanswered", press: "Watch again" });
		expect(stopped("stopped")).toMatchObject({ plate: "needsYou", press: null, presses: [] });
	});

	test("a failed fix files under Needs you wearing its reason, with Watch again and Unwatch", () => {
		const failed = seenPr(world(mine(3394, { remembered: { fix: { state: "failed", reason: "returned without reporting ×2" } } })), 3394);
		expect(failed).toMatchObject({ plate: "needsYou", headline: "fix failed · returned without reporting ×2", press: "Watch again", presses: ["Watch again", "Unwatch"] });
	});

	test("a stack child whose base is another open PR says where it lands", () => {
		const stacked = world(
			mine(3075, { branch: "brian/registry", base: "main", hasConflicts: true }),
			mine(3131, { branch: "brian/migrations", base: "brian/registry", approvals: 1 }),
		);
		expect(seenPr(stacked, 3131)).toMatchObject({ landsAfter: 3075, headline: "ready to merge · lands after #3075" });
		expect(seenPr(stacked, 3075).headline).toBe("rebase onto main — conflict");
		expect(page(stacked).needsYou).toEqual([3075, 3131]);
	});

	test("Needs you holds others' asks before his own, each by wait", () => {
		const order = world(
			mine(3119, { ci: "failing", waitingHours: 8 * 24 }),
			{ number: 3473, requestedReviewers: [ME], waitingHours: 30 },
			mine(3075, { ci: "failing", waitingHours: 30 }),
			{ number: 3419, requestedReviewers: [ME], waitingHours: 9 },
		);
		expect(page(order).needsYou).toEqual([3473, 3419, 3119, 3075]);
	});
});

describe("dropped from the queue is observed, never assumed", () => {
	const landingOf = (over: Partial<WorldPull>) => seenPr(world(mine(3394, { isApprovalShort: true, remembered: { fix: { state: "queued" } }, ...over })), 3394);

	test("a watched PR the queue never held reads plain, and its Next says what blocks it", () => {
		expect(landingOf({})).toMatchObject({ landing: "plain", next: "needs an approval" });
	});

	test("a PR the queue was seen holding, now neither queued nor armed, is dropped from the queue; queued or armed again, it is not", () => {
		expect(landingOf({ wasDequeued: true }).landing).toBe("ejected");
		expect(landingOf({ wasDequeued: true, isAutoMergeOn: true }).landing).toBe("armed");
		expect(landingOf({ wasDequeued: true, isQueued: true }).landing).toBe("queued");
		expect(seenPr(world(mine(3394, { wasDequeued: true, approvals: 2 })), 3394).landing).toBe("ready");
	});
});

describe("the rows the Inbox is told about", () => {
	test("every row that needs Brian's answer is in the Inbox, unresolved, opening on its PR", () => {
		const calls = world(
			mine(3467, { remembered: { fix: { state: "unanswered" } } }),
			mine(3470, { remembered: { fix: { state: "question", question: "keep both columns?" } } }),
		);
		expect(inboxOf(calls)).toEqual([
			{ id: "pr:3467", what: "report unanswered", at: NOW, unresolved: true, target: { kind: "desk", key: "3467" } },
			{ id: "pr:3470", what: "asks you · keep both columns?", at: NOW, unresolved: true, target: { kind: "desk", key: "3470" } },
		]);
	});

	test("no call, no row", () => {
		expect(inboxOf(market)).toEqual([]);
	});
});
