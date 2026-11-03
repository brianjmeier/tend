
import { describe, expect, test } from "bun:test";

import { pageOf } from "./page";
import { PLATE } from "./view-presentation";
import { cells, drawOf, page, rowsOf, seen, seenPr, stacks } from "./testing/board";
import { headOf, ME, NOW, type Plate, type Pull, type Thread, type World, type WorldPull } from "./testing/world";

const OLDER = "a".repeat(40);
const world = (...prs: WorldPull[]): World => ({ prs });
const mine = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, author: ME, ci: "green", ...over });

const asked3473: Pull = { number: 3473, requestedReviewers: [ME], waitingHours: 3473 };
const stale3394: Pull = { number: 3394, myReviewAt: OLDER, myVerdictAt: OLDER, head: "b".repeat(40), isApprovalShort: true, waitingHours: 3394 };
const volunteers3303: Pull = { number: 3303, isApprovalShort: true, waitingHours: 3303 };
const waiting3220: Pull = { number: 3220, requestedReviewers: ["reviewer-beta"], ci: "running", waitingHours: 3220 };
const author3467: Pull = { number: 3467, ci: "green", isApproved: true, waitingHours: 3467 };
const approvedWithoutMe3380: Pull = { number: 3380, myReviewAt: OLDER, head: "d".repeat(40), isApproved: true, waitingHours: 3380 };
const market = world(asked3473, stale3394, volunteers3303, waiting3220, author3467, approvedWithoutMe3380);

const undefinedPaths = (value: unknown, path: string): string[] => {
	if (value === null || typeof value !== "object") return [];
	return Object.entries(value as Record<string, unknown>).flatMap(([key, entry]) =>
		entry === undefined ? [`${path}.${key}`] : undefinedPaths(entry, `${path}.${key}`));
};

describe("a row is carried as JSON", () => {
	test("no field of a fresh draw is undefined — the daemon refuses the draw otherwise; a cleared slot reads null", () => {
		const draw = drawOf(market);
		expect(undefinedPaths(draw, "draw")).toEqual([]);
		expect(draw.rows.map((row) => [row.pending, row.actionError])).toEqual(draw.rows.map(() => [null, null]));
	});
});

describe("the page files by attention: Needs you, Running, Idle", () => {
	test("Needs you holds every press that is his, Merge too: a ready PR of his asks to land, first of all", () => {
		const ready = world(mine(3080, { isApproved: true }), asked3473);
		expect(page(ready)).toEqual({ needs: [3080, 3473], running: [], idle: [] });
		expect(seenPr(ready, 3080)).toMatchObject({ plate: "ready", press: "Merge" });
	});

	test("Running holds what moves without him: a worker on it, a PR in the merge queue, a PR with auto merge on", () => {
		const moving = world(
			mine(3081, { isApproved: true, isQueued: true }),
			mine(3082, { isApproved: true, isAutoMergeOn: true }),
			mine(3083, { ci: "failing", remembered: { fix: { state: "running" } } }),
		);
		expect(page(moving)).toEqual({ needs: [], running: [3083, 3081, 3082], idle: [] });
		expect(seenPr(moving, 3081)).toMatchObject({ plate: "yours", headline: "in the merge queue" });
		expect(seenPr(moving, 3082)).toMatchObject({ plate: "yours", headline: "auto merge on" });
	});

	test("auto merge on does not move a PR that still waits on an approval, red CI, a conflict or its draft state: it rests", () => {
		const waiting = world(
			mine(3084, { isAutoMergeOn: true }),
			mine(3085, { isApproved: true, ci: "failing", isAutoMergeOn: true }),
			mine(3086, { isApproved: true, hasConflicts: true, isAutoMergeOn: true }),
			mine(3087, { isApproved: true, isDraft: true, isAutoMergeOn: true }),
		);
		expect(page(waiting).running).toEqual([]);
		expect(seenPr(waiting, 3084)).toMatchObject({ plate: "yours", headline: "waiting for approval", press: null });
	});

	test("Idle holds the rest in the old plates' order: landed, yours waiting, his drafts, volunteers, Later, muted", () => {
		const resting = world(
			{ ...asked3473, remembered: { muted: true } },
			waiting3220,
			volunteers3303,
			mine(3090, { isDraft: true }),
			mine(3091, { requestedReviewers: ["reviewer-beta"] }),
			{ number: 3462, requestedReviewers: [ME], remembered: { landing: { by: "review", land: true, why: "one finding" } } },
		);
		expect(page(resting)).toEqual({ needs: [], running: [], idle: [3462, 3091, 3090, 3303, 3220, 3473] });
		expect(seen(resting).map((row) => row.plate)).toEqual(["landed", "yours", "yourDrafts", "volunteers", "later", "muted"]);
	});

	test("a stack files whole under its most urgent member, and a tier counts its stacks, not their members", () => {
		const stacked = world(
			mine(10, { branch: "brian/a", base: "main", requestedReviewers: ["reviewer-beta"] }),
			mine(11, { branch: "brian/b", base: "brian/a", ci: "failing", remembered: { fix: { state: "running" } } }),
			mine(12, { branch: "brian/c", base: "main", isApproved: true, isAutoMergeOn: true }),
		);
		expect(stacks(stacked)).toEqual({ needs: [], running: [{ root: 10, under: [11] }, { root: 12, under: [] }], idle: [] });
		expect(pageOf(rowsOf(stacked)).tiers.map((tier) => [tier.attention, tier.count])).toEqual([["running", 2]]);
	});
});

const BACKLOG = {
	source: "backlog", publishedAt: 0, items: [],
	index: {
		prefixes: ["THE"],
		projects: [{ id: "namer", name: "Worker namer" }, { id: "inbox", name: "Inbox" }],
		tickets: [{ key: "THE-4932", project: "namer" }, { key: "THE-4933", project: "namer" }, { key: "THE-80", project: "inbox" }],
	},
};
const asked = (number: number, over: Partial<WorldPull>): WorldPull => ({ number, requestedReviewers: [ME], waitingHours: 100 - number, ...over });

describe("inside a tier, PRs file under their Linear project, Backlog's order", () => {
	const filed = (): World => ({ backlog: BACKLOG, prs: [
		asked(1, { branch: "fix-flake" }),
		asked(2, { branch: "alan/no-ticket", title: "THE-80 Shared inbox lib" }),
		asked(3, { branch: "brian/the-4933-stamp-the-key" }),
		asked(4, { branch: "brian/the-4932-namer-finds-the-ticket" }),
		asked(5, { branch: "brian/the-9999-unknown" }),
	] });

	test("a project with two PRs heads its cell; a lone PR stands unheaded; no ticket, or one Backlog does not know, files last", () => {
		expect(cells(filed()).needs).toEqual([
			{ project: "Worker namer", headed: true, prs: [3, 4] },
			{ project: "Inbox", headed: false, prs: [2] },
			{ project: null, headed: false, prs: [1, 5] },
		]);
	});

	test("a PR ready to merge leads the page, ahead of every project's cell, whatever its own project", () => {
		const ready: World = { ...filed(), prs: [...filed().prs, { number: 6, author: ME, ci: "green", isApproved: true, branch: "brian/the-80-ready" }] };
		expect(cells(ready).needs).toEqual([
			{ project: null, headed: false, prs: [6] },
			{ project: "Worker namer", headed: true, prs: [3, 4] },
			{ project: "Inbox", headed: false, prs: [2] },
			{ project: null, headed: false, prs: [1, 5] },
		]);
	});

	test("a stack never leads the page by its child: an approved child under a root that owes a fix stays in its project's cell", () => {
		const stacked: World = { ...filed(), prs: [...filed().prs, mine(7, { ci: "failing", branch: "brian/the-80-root" }), mine(8, { isApproved: true, branch: "brian/the-80-child", base: "brian/the-80-root" })] };
		expect(cells(stacked).needs).toEqual([
			{ project: "Worker namer", headed: true, prs: [3, 4] },
			{ project: "Inbox", headed: true, prs: [2, 7] },
			{ project: null, headed: false, prs: [1, 5] },
		]);
	});

	test("the branch names the ticket, then the title; the row carries both, resolved", () => {
		const rows = new Map(rowsOf(filed()).map((row) => [row.number, row]));
		expect(rows.get(4)).toMatchObject({ ticket: "THE-4932", project: { id: "namer", name: "Worker namer" } });
		expect(rows.get(2)).toMatchObject({ ticket: "THE-80", project: { id: "inbox", name: "Inbox" } });
		expect(rows.get(5)).toMatchObject({ ticket: "THE-9999", project: null });
		expect(rows.get(1)).toMatchObject({ ticket: null, project: null });
	});

	test("then the builder Backlog says opened it: a bare branch files by its builder's ticket", () => {
		const built = { kind: "ticket" as const, id: "THE-80", key: "THE-80", title: "Shared inbox lib", isDone: false, url: "", repository: "monorepo", prs: [1, 4] };
		const rows = new Map(rowsOf({ ...filed(), backlog: { ...BACKLOG, items: [built] } }).map((row) => [row.number, row]));
		expect(rows.get(1)).toMatchObject({ ticket: "THE-80", project: { id: "inbox", name: "Inbox" } });
		expect(rows.get(4)).toMatchObject({ ticket: "THE-4932", project: { id: "namer", name: "Worker namer" } });
	});

	test("the draw carries only the projects its rows name, in Backlog's order", () => {
		expect(drawOf(filed()).projects).toEqual([{ id: "namer", name: "Worker namer" }, { id: "inbox", name: "Inbox" }]);
		expect(drawOf({ backlog: BACKLOG, prs: [asked(2, { branch: "x", title: "THE-80 inbox" })] }).projects).toEqual([{ id: "inbox", name: "Inbox" }]);
	});

	test("with nothing published every PR stands in one unheaded cell, as before", () => {
		expect(cells({ prs: filed().prs }).needs).toEqual([{ project: null, headed: false, prs: [1, 2, 3, 4, 5] }]);
	});

	test("attention still comes first: a project's PR that needs Brian leaves its idle sibling behind", () => {
		const split: World = { backlog: BACKLOG, prs: [asked(1, { branch: "brian/the-4932-a" }), { number: 2, branch: "brian/the-4933-b", isDraft: true, author: ME }] };
		expect(cells(split)).toMatchObject({ needs: [{ project: "Worker namer", headed: false, prs: [1] }], idle: [{ project: "Worker namer", headed: false, prs: [2] }] });
	});
});

describe("others' PRs file by what Brian owes them", () => {
	test("an ask is Needs you, so is a re-review his old approval no longer covers; a PR short of an approval with green CI that he never reviewed is one to volunteer for; the rest wait in Later, in their fold", () => {
		expect(seen(market).map((row) => [row.number, row.plate, row.later])).toEqual([
			[3473, "needsYou", null],
			[3394, "needsYou", null],
			[3303, "volunteers", null],
			[3220, "later", "waiting"],
			[3467, "later", "with-author"],
			[3380, "later", "with-author"],
		]);
		expect(seenPr(world({ number: 3600, isDraft: true, requestedReviewers: [ME] }), 3600)).toMatchObject({ plate: "later", later: "drafts" });
	});

	test("the press stands on the row where someone waits on Brian: Review under Needs you, nowhere else", () => {
		expect(seen(market).map((row) => [row.number, row.press])).toEqual([
			[3473, "Review"],
			[3394, "Review"],
			[3303, null],
			[3220, null],
			[3467, null],
			[3380, null],
		]);
	});

	test("the headline says why the row is where it is: the ask, the approval that no longer covers the head — a comment-only review says so — the approval that landed without him, or what keeps it from a review", () => {
		const headlines = Object.fromEntries(seen(market).map((row) => [row.number, row.headline]));
		expect(headlines).toEqual({
			3473: "asked you",
			3394: "re-review due · you approved at aaaaaaa · head moved",
			3303: "",
			3220: "CI not green",
			3467: "not asked",
			3380: "approved without you",
		});
		expect(seenPr(world({ number: 3600, isDraft: true }), 3600).headline).toBe("draft");
		expect(seenPr(world({ number: 3395, myReviewAt: OLDER, head: "b".repeat(40), isApprovalShort: true }), 3395).headline).toBe("re-review due · you commented at aaaaaaa · head moved");
	});

	test("an approval followed by a comment at a later head is still the approval that no longer covers the head: the row names the approval and the head it was given at, not the comment", () => {
		const approvedThenCommented = seenPr(world({ number: 3396, myReviewAt: "b".repeat(40), myVerdictAt: OLDER, head: "c".repeat(40), isApprovalShort: true }), 3396);
		expect(approvedThenCommented).toMatchObject({ plate: "needsYou", press: "Review", headline: "re-review due · you approved at aaaaaaa · head moved" });
	});

	test("asked again after a review of an older head, the ask leads and Review stands on the row", () => {
		const askedAgain = seenPr(world({ number: 3500, myReviewAt: OLDER, head: "c".repeat(40), requestedReviewers: [ME] }), 3500);
		expect(askedAgain).toMatchObject({ plate: "needsYou", press: "Review", headline: "asked you" });
	});

	test("a review waits for CI before Brian needs to act, including after the author pushes", () => {
		const pushed = [
			{ number: 3504, myReviewAt: OLDER, myVerdictAt: OLDER, head: "c".repeat(40), isApprovalShort: true },
			{ number: 3505, myReviewAt: OLDER, myVerdictAt: OLDER, head: "c".repeat(40), changesRequestedAtOlderHeadBy: [ME] },
			{ number: 3506, myReviewAt: OLDER, head: "c".repeat(40), requestedReviewers: [ME] },
			{ number: 3507, requestedReviewers: [ME] },
		];
		for (const ci of ["running", "failing", "unknown"] as const) {
			const waiting = world(...pushed.map((pr) => ({ ...pr, ci })));
			expect(page(waiting).needs).toEqual([]);
			for (const pr of pushed) expect(seenPr(waiting, pr.number)).toMatchObject({ plate: "later", press: null, headline: "CI not green" });
		}
		const ready = world(...pushed.map((pr) => ({ ...pr, ci: "green" as const })));
		expect(page(ready).needs).toEqual([3504, 3505, 3506, 3507]);
	});

	test("Reviewing on leaves an eligible ask or re-review to its worker; an ADR still needs a manual press", () => {
		const automatic = { switches: { reviewing: "on" as const }, prs: [
			{ number: 3504, myReviewAt: OLDER, myVerdictAt: OLDER, head: "c".repeat(40), isApprovalShort: true },
			{ number: 3505, myReviewAt: OLDER, myVerdictAt: OLDER, head: "c".repeat(40), changesRequestedAtOlderHeadBy: [ME] },
			{ number: 3506, requestedReviewers: [ME] },
			{ number: 3507, requestedReviewers: [ME], isAdr: true },
		] } satisfies World;
		expect(page(automatic).needs).toEqual([3507]);
		for (const number of [3504, 3505, 3506]) expect(seenPr(automatic, number)).toMatchObject({ plate: "later", press: null, headline: "automatic review queued" });
		expect(seenPr(automatic, 3507)).toMatchObject({ plate: "needsYou", press: "Review", headline: "asked you" });
	});

	test("a PR he requested changes on is a re-review due once the author pushes, the headline naming the head he asked at — GitHub shows no approval short while his change request stands; at that head still, it waits with the author, the row saying what he asked", () => {
		const pushedSince = seenPr(world({ number: 3510, changesRequestedAtOlderHeadBy: [ME], myReviewAt: OLDER, myVerdictAt: OLDER, head: "c".repeat(40) }), 3510);
		expect(pushedSince).toMatchObject({ plate: "needsYou", press: "Review", headline: "re-review due · you requested changes at aaaaaaa · head moved", tone: "warn", headlineGate: "review" });
		const stillThere = seenPr(world({ number: 3511, changesRequestedBy: [ME], myReviewAt: "c".repeat(40), myVerdictAt: "c".repeat(40), head: "c".repeat(40) }), 3511);
		expect(stillThere).toMatchObject({ plate: "later", later: "with-author", headline: "requested changes at this head", press: null });
	});

	test("a change request followed by a plain comment is still the change request — GitHub's latest review per user says COMMENTED, the verdict says what he asked: at this head it waits with the author, and once the author pushes it is a re-review due", () => {
		const answeredAfterAsking = seenPr(world({ number: 3512, myReviewAt: "c".repeat(40), myVerdictAt: "c".repeat(40), myVerdict: "CHANGES_REQUESTED", head: "c".repeat(40) }), 3512);
		expect(answeredAfterAsking).toMatchObject({ plate: "later", headline: "requested changes at this head" });
		const pushedPast = seenPr(world({ number: 3513, myReviewAt: OLDER, myVerdictAt: OLDER, myVerdict: "CHANGES_REQUESTED", head: "c".repeat(40) }), 3513);
		expect(pushedPast).toMatchObject({ plate: "needsYou", press: "Review", headline: "re-review due · you requested changes at aaaaaaa · head moved" });
	});

	test("a PR Brian reviewed at this very head asks nothing more of him, the row saying his verdict: a comment, an approval; a head the reviewer found nothing to post at keeps the rule's reason", () => {
		const reviewed = seenPr(world({ number: 3500, myReviewAt: "c".repeat(40), head: "c".repeat(40), isApprovalShort: true }), 3500);
		expect(reviewed).toMatchObject({ plate: "later", headline: "commented at this head" });
		const approved = seenPr(world({ number: 3501, myReviewAt: "c".repeat(40), myVerdictAt: "c".repeat(40), head: "c".repeat(40), isApprovalShort: true }), 3501);
		expect(approved).toMatchObject({ plate: "later", headline: "approved at this head" });
		const handled = seenPr(world({ number: 3502, head: "c".repeat(40), isApprovalShort: true, remembered: { isHandledAtHead: true } }), 3502);
		expect(handled).toMatchObject({ plate: "later", headline: "reviewed at this head" });
		const approvedOlderCommentedHere = seenPr(world({ number: 3503, myReviewAt: "c".repeat(40), myVerdictAt: OLDER, head: "c".repeat(40), isApprovalShort: true }), 3503);
		expect(approvedOlderCommentedHere).toMatchObject({ plate: "later", headline: "commented at this head" });
	});

	test("a stack is shown under its most urgent member: a with-author root whose child asked Brian stands under Needs you, the child inside it", () => {
		const stacked = world(
			{ number: 10, author: "reviewer-beta", branch: "feat/a", base: "main", ci: "failing" },
			{ number: 11, author: "reviewer-beta", branch: "feat/b", base: "feat/a", requestedReviewers: [ME] },
		);
		expect(page(stacked)).toMatchObject({ needs: [10, 11], idle: [] });
		expect(seenPr(stacked, 10)).toMatchObject({ plate: "later", later: "with-author" });
		expect(seenPr(stacked, 11)).toMatchObject({ plate: "needsYou", landsAfter: 10 });
	});

	test("a child stays stacked when its author differs from the author of its base PR", () => {
		const stacked = world(
			{ number: 10, author: "reviewer-beta", branch: "feature/base", base: "main" },
			{ number: 11, author: ME, branch: "feature/child", base: "feature/base" },
		);
		expect(seenPr(stacked, 11).landsAfter).toBe(10);
		expect(stacks(stacked).idle).toEqual([{ root: 10, under: [11] }]);
	});

	test("a PR based on main stays a root even while an unrelated PR has main as its head branch", () => {
		const prs = world(
			{ number: 10, author: "alice", branch: "main", base: "release" },
			{ number: 11, author: "bob", branch: "feature/ordinary", base: "main" },
		);
		expect(seenPr(prs, 11).stackedOn).toBeNull();
		expect(seenPr(prs, 11).landsAfter).toBeNull();
	});

	test("cross-author base cycles detach the highest PR number, regardless of feed order", () => {
		const pair = [
			{ number: 10, author: "alice", branch: "feature/a", base: "feature/b" },
			{ number: 11, author: "bob", branch: "feature/b", base: "feature/a" },
		];
		for (const prs of [pair, [...pair].reverse()]) {
			const cyclic = world(...prs);
			expect(seenPr(cyclic, 11).stackedOn).toBeNull();
			expect(seenPr(cyclic, 10).stackedOn).toBe(11);
		}
		const three = world(
			{ number: 10, author: "alice", branch: "feature/a", base: "feature/c" },
			{ number: 11, author: "bob", branch: "feature/b", base: "feature/a" },
			{ number: 12, author: "carol", branch: "feature/c", base: "feature/b" },
		);
		expect(seenPr(three, 12).stackedOn).toBeNull();
		expect(seenPr(three, 10).stackedOn).toBe(12);
		expect(seenPr(three, 11).stackedOn).toBe(10);
	});

	test("Needs you reads by wait, longest first", () => {
		const waits = world(
			{ number: 1, requestedReviewers: [ME], waitingHours: 9 },
			{ number: 2, requestedReviewers: [ME], waitingHours: 50 },
			{ number: 3, requestedReviewers: [ME], waitingHours: 30 },
		);
		expect(page(waits).needs).toEqual([2, 3, 1]);
	});
});

describe("a PR a worker failed repeatedly on at its head", () => {
	test("offers the press only where the lane would let it through: not asked, the row says so and rests in Later with no press; asked, Review stands under Needs you", () => {
		const gaveUp = (over: Partial<WorldPull> = {}) => seenPr(world({ number: 3546, ci: "green", remembered: { hasGivenUpAtHead: true }, ...over }), 3546);
		expect(gaveUp()).toMatchObject({ plate: "later", press: null, headline: "not asked" });
		expect(gaveUp({ requestedReviewers: [ME] })).toMatchObject({ plate: "needsYou", press: "Review", headline: "station trouble · failed 4 times at this head · telling the Fixers lead", tone: "bad" });
	});

	test("on his own: owing nothing, the row says so and rests in Later with no press; red CI, Fix stands under Needs you", () => {
		const gaveUp = (over: Partial<WorldPull> = {}) => seenPr(world(mine(3547, { remembered: { hasGivenUpAtHead: true }, ...over })), 3547);
		expect(gaveUp()).toMatchObject({ plate: "later", press: null, headline: "failed 4 times at this head · nothing owed" });
		expect(gaveUp({ ci: "failing" })).toMatchObject({ plate: "needsYou", press: "Fix", headline: "station trouble · failed 4 times at this head · telling the Fixers lead" });
	});

	test("on his own and ready to land, the give-up is moot: Merge stands first, comments after its head or not", () => {
		const afterHead = Date.parse(NOW) - 5 * 60_000;
		const ready = (over: Partial<WorldPull>) => world(mine(3548, { isApproved: true, remembered: { hasGivenUpAtHead: true }, ...over }), asked3473);
		for (const over of [{}, { comments: [{ id: "gate-summary", at: afterHead, by: "github-actions" }] }]) {
			expect(seenPr(ready(over), 3548)).toMatchObject({ plate: "ready", press: "Merge", headline: "ready — turn auto merge on", tone: "ok" });
			expect(page(ready(over)).needs).toEqual([3548, 3473]);
		}
	});
});

describe("a report the station could not read", () => {
	const refusedOn = (over: Partial<WorldPull>) => seenPr(world({ number: 3475, ci: "failing", ...over, remembered: { refusal: "needs `land`", ...over.remembered } }), 3475);

	test("is Stuck with no press — the desk is where Brian acts — the row saying what the report lacked, in red, on his PR and on theirs alike", () => {
		expect(refusedOn({ author: ME })).toMatchObject({ plate: "stuck", press: null, headline: "report refused · needs `land` · asked again at its next wake", tone: "bad", headlineGate: null });
		expect(refusedOn({ requestedReviewers: [ME] })).toMatchObject({ plate: "stuck", press: null, headline: "report refused · needs `land` · asked again at its next wake", tone: "bad" });
	});

	test("outranks what the worker does next — its quit, the wakes, the give-up — so the cause stays on the row; a mute and Brian's own press outrank it", () => {
		expect(refusedOn({ author: ME, remembered: { fix: { state: "running" } } })).toMatchObject({ plate: "stuck", headline: "report refused · needs `land` · asked again at its next wake" });
		expect(refusedOn({ author: ME, remembered: { hasGivenUpAtHead: true } })).toMatchObject({ plate: "stuck", headline: "report refused · needs `land` · asked again at its next wake" });
		expect(refusedOn({ requestedReviewers: [ME], remembered: { fix: { state: "question", question: "which policy?" } } })).toMatchObject({ headline: "report refused · needs `land` · asked again at its next wake" });
		expect(refusedOn({ author: ME, remembered: { muted: true } })).toMatchObject({ plate: "muted", headline: "muted" });
	});

	test("is not counted under Needs you: the station asks the worker again, and only the lead brings it to him", () => {
		expect(page(world(mine(3475, { remembered: { refusal: "needs `why`" } }), asked3473)).needs).toEqual([3473]);
	});
});

describe("a muted PR", () => {
	test("theirs, muted: Later's muted fold at every head, Unmute on the row", () => {
		const muted = seenPr(world({ ...asked3473, remembered: { muted: true } }), 3473);
		expect(muted).toMatchObject({ plate: "muted", later: null, isMuted: true, headline: "muted", press: "Unmute" });
		const moved = seenPr(world({ ...asked3473, head: "4694c46f1a2b3c4d5e6f708192a3b4c5d6e7f809", remembered: { muted: true } }), 3473);
		expect(moved).toMatchObject({ plate: "muted", isMuted: true, press: "Unmute" });
		expect(seenPr(market, 3473).isMuted).toBe(false);
	});

	test("his own, muted: it stays his, at every head, with Unmute on the row — no worker touches it", () => {
		const muted = seenPr(world(mine(3260, { ci: "failing", remembered: { muted: true } })), 3260);
		expect(muted).toMatchObject({ plate: "muted", isMuted: true, headline: "muted", press: "Unmute" });
		const pushed = seenPr(world(mine(3260, { ci: "failing", head: "4694c46f1a2b3c4d5e6f708192a3b4c5d6e7f809", remembered: { muted: true } })), 3260);
		expect(pushed).toMatchObject({ plate: "muted", isMuted: true });
	});
});

describe("a review Tend drafted", () => {
	test("waits under Needs you for Post, the verdict and the reviewer's reason for holding it on the row", () => {
		const drafted = seenPr(world({ number: 3462, remembered: { draft: { event: "APPROVE", findings: 2, why: "first time reviewing this author" } } }), 3462);
		expect(drafted).toMatchObject({ plate: "needsYou", headline: "Review ready · Approved · held: first time reviewing this author", tone: "warn", press: "Post", landing: { land: false, why: "first time reviewing this author" } });
		const blocking = seenPr(world({ number: 3463, remembered: { draft: { event: "REQUEST_CHANGES", why: "it blocks a reviewer" } } }), 3463);
		expect(blocking).toMatchObject({ plate: "needsYou", headline: "Review ready · Changes requested · held: it blocks a reviewer", press: "Post" });
	});

	test("a review still running is Working, with Stop on the row", () => {
		expect(seenPr(world({ number: 3462, remembered: { review: { sessionId: "sess-1" } } }), 3462)).toMatchObject({ plate: "working", headline: "reviewing", press: "Stop" });
	});
});

describe("the worker's word on landing", () => {
	test("a fix held for Brian needs him with Push, the reason on the row; pushed, it stands under Done for now with its reason and no press", () => {
		const held = seenPr(world(mine(3260, { ci: "failing", remembered: { landing: { by: "fix", land: false, why: "touches the deadline migration" } } })), 3260);
		expect(held).toMatchObject({ plate: "needsYou", headline: "Fix ready · held: touches the deadline migration", tone: "warn", press: "Push", landing: { land: false, why: "touches the deadline migration" } });
		const pushed = seenPr(world(mine(3260, { ci: "running", remembered: { landing: { by: "fix", land: true, why: "one-line version bump, tests green" } } })), 3260);
		expect(pushed).toMatchObject({ plate: "landed", headline: "Pushed, waiting on review · one-line version bump, tests green", tone: "ok", press: null });
	});

	test("a review posted at this head stands under Done for now with its verdict and its reason — a landing from before verdicts were kept says the reason alone; an older head's landing says nothing", () => {
		const reviewed = seenPr(world({ number: 3462, requestedReviewers: [ME], remembered: { landing: { by: "review", land: true, why: "one finding, already addressed", verdict: "APPROVE" } } }), 3462);
		expect(reviewed).toMatchObject({ plate: "landed", headline: "Reviewed · Approved · one finding, already addressed", tone: "ok", press: null });
		const asked = seenPr(world({ number: 3463, requestedReviewers: [ME], remembered: { landing: { by: "review", land: true, why: "the migration drops a column", verdict: "REQUEST_CHANGES" } } }), 3463);
		expect(asked).toMatchObject({ plate: "landed", headline: "Reviewed · Changes requested · the migration drops a column" });
		const older = seenPr(world({ number: 3464, requestedReviewers: [ME], remembered: { landing: { by: "review", land: true, why: "one finding, already addressed" } } }), 3464);
		expect(older).toMatchObject({ plate: "landed", headline: "Reviewed · one finding, already addressed" });
		expect(page(world(asked3473, { number: 3462, requestedReviewers: [ME], remembered: { landing: { by: "review", land: true, why: "one finding" } } })).idle).toEqual([3462]);
	});

	for (const by of ["fix", "self-review", "review"] as const) {
		test(`an approved, clean PR of his whose ${by} landed at this head is Ready to merge with Merge, never Done for now`, () => {
			const ready = seenPr(world(mine(4101, { isApproved: true, remembered: { landing: { by, land: true, why: "clean" } } })), 4101);
			expect(ready).toMatchObject({ plate: "ready", press: "Merge" });
		});
	}

	test("a pushed fix that cannot land yet is Done for now, and says it waits on review", () => {
		const pushed = seenPr(world(mine(3260, { ci: "running", remembered: { landing: { by: "fix", land: true, why: "one-line bump" } } })), 3260);
		expect(PLATE.landed.label).toBe("Done for now");
		expect(pushed).toMatchObject({ plate: "landed", headline: "Pushed, waiting on review · one-line bump" });
		const selfReviewed = seenPr(world(mine(3261, { remembered: { landing: { by: "self-review", land: true, why: "clean and small", verdict: "APPROVE" } } })), 3261);
		expect(selfReviewed).toMatchObject({ plate: "landed", headline: "Self-reviewed, waiting on review · Approved · clean and small" });
	});

	test("no plate an open PR stands on is labelled Landed, and no headline says it", () => {
		expect(Object.values(PLATE).map((plate) => plate.label).filter((label) => /landed/i.test(label))).toEqual([]);
		const open = world(mine(3260, { ci: "running", remembered: { landing: { by: "fix", land: true, why: "x" } } }), mine(3261, { remembered: { landing: { by: "self-review", land: true, why: "y" } } }), { number: 3462, requestedReviewers: [ME], remembered: { landing: { by: "review", land: true, why: "z" } } });
		expect(seen(open).filter((row) => /landed/i.test(`${PLATE[row.plate].label} ${row.headline}`))).toEqual([]);
	});

	test("a held fix and a held review wait on Brian under Needs you", () => {
		const held = world(mine(3260, { ci: "failing", remembered: { landing: { by: "fix", land: false, why: "touches auth" } } }), { number: 3462, remembered: { draft: { event: "APPROVE", why: "first time" } } });
		expect(seenPr(held, 3260)).toMatchObject({ plate: "needsYou", headline: "Fix ready · held: touches auth" });
		expect(seenPr(held, 3462)).toMatchObject({ plate: "needsYou", headline: "Review ready · Approved · held: first time" });
	});
});

describe("the gates on Brian's own PR", () => {
	const gatesOf = (over: Partial<WorldPull>) => seenPr(world(mine(1, over)), 1).gates!;

	test("red CI, approved, a conflict and auto merge on are four different marks", () => {
		expect(gatesOf({ ci: "failing", isApproved: true, hasConflicts: true, isAutoMergeOn: true })).toEqual({ ci: "bad", review: "ok", rebase: "bad", land: "ok" });
	});

	test.each([
		["failing", "bad"],
		["running", "warn"],
		["green", "ok"],
	] as const)("CI %s is %s", (ci, tone) => {
		expect(gatesOf({ ci }).ci).toBe(tone);
	});

	test("Review: a change request or a thread awaiting him is bad; approved is ok; still waiting is warn", () => {
		expect(gatesOf({ changesRequestedBy: ["reviewer-alpha"], isApproved: true }).review).toBe("bad");
		expect(gatesOf({ threads: [{ by: "reviewer-alpha" }] }).review).toBe("bad");
		expect(gatesOf({ isApproved: true }).review).toBe("ok");
		expect(gatesOf({ requestedReviewers: ["reviewer-beta"] }).review).toBe("warn");
		expect(gatesOf({}).review).toBe("warn");
	});

	test("Rebase: a conflict is bad, mergeable is ok", () => {
		expect(gatesOf({ hasConflicts: true }).rebase).toBe("bad");
		expect(gatesOf({}).rebase).toBe("ok");
	});

	test("Land: dropped from the queue is bad; queued or armed is ok; ready to arm is warn; not yet is none", () => {
		expect(gatesOf({ dequeuedReason: "CI failed in the queue" }).land).toBe("bad");
		expect(gatesOf({ isQueued: true, queuePosition: 2 }).land).toBe("ok");
		expect(gatesOf({ isAutoMergeOn: true }).land).toBe("ok");
		expect(gatesOf({ isApproved: true }).land).toBe("warn");
		expect(gatesOf({}).land).toBe("none");
	});
});

describe("the Next line on Brian's own PR: the first failing gate, named, and its reason in GitHub's words", () => {
	const nextOf = (over: Partial<WorldPull>) => seenPr(world(mine(1, over)), 1).next;

	test.each<[string, Partial<WorldPull>, string]>([
		["dropped from the queue, before anything else", { dequeuedReason: "CI failed in the queue", hasConflicts: true }, "Merge · dropped from the merge queue — CI failed in the queue"],
		["a conflict, before CI and reviews", { hasConflicts: true, ci: "failing", changesRequestedBy: ["reviewer-alpha"] }, "Rebase · conflict with main"],
		["CI failing", { ci: "failing", failingChecks: ["ADR Approval Gate", "typecheck", "unit"] }, "CI · failing"],
		["a change request names who asked", { changesRequestedBy: ["reviewer-alpha"] }, "Review · changes requested by @reviewer-alpha"],
		["a change request from the review bot names it", { reviewBot: "changesRequested" }, "Review · changes requested by @coderabbitai"],
		["a commented review names who left it, before threads", { recordedReviews: [{ id: "c1", head: headOf(1), by: "reviewer-beta", state: "COMMENTED", body: "Is this tested?" }, { id: "c2", head: headOf(1), by: "reviewer-beta", state: "COMMENTED", body: "And the error path?" }], threads: [{ by: "reviewer-alpha" }] }, "Review · review comments by @reviewer-beta"],
		["a bot's commented review without a P1 or P2 badge is not one", { recordedReviews: [{ id: "c1", head: headOf(1), by: "coderabbitai", state: "COMMENTED", body: "P3 Badge nit", isBot: true }] }, "Review · waiting for approval"],
		["threads awaiting him", { threads: [{ by: "reviewer-alpha" }, { by: "reviewer-beta" }] }, "Review · answer 2 threads"],
		["not yet approved", {}, "Review · waiting for approval"],
		["queued", { isApproved: true, isQueued: true }, "Merge · in the merge queue"],
		["armed", { isApproved: true, isAutoMergeOn: true }, "Merge · auto merge on"],
		["ready, auto merge off", { isApproved: true }, "Merge · ready — turn auto merge on"],
	])("%s", (_name, over, line) => {
		expect(nextOf(over)).toBe(line);
	});

	test("the headline is the Next's reason, under the Next's gate", () => {
		const red = seenPr(world(mine(3075, { hasConflicts: true, ci: "failing", changesRequestedBy: ["reviewer-alpha"] })), 3075);
		expect(red.headline).toBe("conflict with main");
		expect(red.headlineGate).toBe("rebase");
	});

	test("a market row asked of Brian speaks for the Review gate; a lane's word names no gate", () => {
		expect(seenPr(market, 3473).headlineGate).toBe("review");
		expect(seenPr(world(mine(1, { ci: "failing", remembered: { fix: { state: "running" } } })), 1).headlineGate).toBeNull();
	});

	test("a market row has no Next", () => {
		expect(seenPr(market, 3473).next).toBeNull();
	});
});

describe("the headline's first fact wears its source's tone (R15)", () => {
	test("a gate's Next wears the gate's tone: a conflict, red CI, a change request, threads and a queue drop are bad; waiting for approval warns; a landing sentence is ok", () => {
		const toneOf = (over: Partial<WorldPull>) => seenPr(world(mine(1, over)), 1).tone;
		expect(toneOf({ hasConflicts: true })).toBe("bad");
		expect(toneOf({ ci: "failing" })).toBe("bad");
		expect(toneOf({ changesRequestedBy: ["reviewer-alpha"] })).toBe("bad");
		expect(toneOf({ threads: [{ by: "reviewer-alpha" }] })).toBe("bad");
		expect(toneOf({ dequeuedReason: "CI failed in the queue" })).toBe("bad");
		expect(toneOf({})).toBe("warn");
		expect(toneOf({ isApproved: true })).toBe("ok");
		expect(toneOf({ isApproved: true, isAutoMergeOn: true })).toBe("ok");
		expect(toneOf({ isApproved: true, isQueued: true })).toBe("ok");
	});

	test("an obligation on Brian warns — asked you, a re-review due, a worker's question, a draft to post; a live lane is ok; muted, a draft and Later's reasons are none", () => {
		const tones = Object.fromEntries(seen(market).map((row) => [row.number, row.tone]));
		expect(tones).toEqual({ 3473: "warn", 3394: "warn", 3303: "none", 3220: "none", 3467: "none", 3380: "none" });
		expect(seenPr(world(mine(3075, { remembered: { fix: { state: "question", question: "which policy wins?" } } })), 3075).tone).toBe("warn");
		expect(seenPr(world({ number: 3462, remembered: { draft: { event: "APPROVE", findings: 2 } } }), 3462).tone).toBe("warn");
		expect(seenPr(world(mine(3075, { ci: "failing", remembered: { fix: { state: "running" } } })), 3075).tone).toBe("ok");
		expect(seenPr(world({ number: 3462, remembered: { review: { sessionId: "sess-1" } } }), 3462).tone).toBe("ok");
		expect(seenPr(world(mine(3260, { ci: "failing", remembered: { muted: true } })), 3260).tone).toBe("none");
		expect(seenPr(world({ number: 3473, requestedReviewers: [ME], remembered: { muted: true } }), 3473).tone).toBe("none");
		expect(seenPr(world(mine(3600, { isDraft: true })), 3600).tone).toBe("none");
	});
});

describe("what a review thread asks of the author", () => {
	const owes = (...threads: Thread[]) => seenPr(world(mine(1, { threads })), 1).plate === "needsYou";

	test("a human's thread is owed while the reviewer had the last word; once the author answered, or it is resolved, it is not", () => {
		expect(owes({ by: "reviewer-alpha" })).toBe(true);
		expect(owes({ by: "reviewer-alpha", lastBy: ME })).toBe(false);
		expect(owes({ by: "reviewer-alpha", isResolved: true })).toBe(false);
	});

	test("a thread opened inside an approval is a note, never owed work", () => {
		expect(owes({ by: "reviewer-alpha", in: "APPROVED" })).toBe(false);
	});

	test("a bot's thread is owed when its review requested changes, or the finding is P1 or P2; a P3 or a bare bot comment is not", () => {
		expect(owes({ by: "coderabbitai", isBot: true, in: "CHANGES_REQUESTED" })).toBe(true);
		expect(owes({ by: "chatgpt-codex-connector", isBot: true, in: "COMMENTED", severity: "P1" })).toBe(true);
		expect(owes({ by: "chatgpt-codex-connector", isBot: true, in: "COMMENTED", severity: "P2" })).toBe(true);
		expect(owes({ by: "chatgpt-codex-connector", isBot: true, in: "COMMENTED", severity: "P3" })).toBe(false);
		expect(owes({ by: "coderabbitai", isBot: true, in: "COMMENTED" })).toBe(false);
	});
});

describe("Brian's own PR files under Needs you when its Next is his press", () => {
	const red3075 = (remembered: WorldPull["remembered"] = {}) => mine(3075, { hasConflicts: true, ci: "failing", remembered });

	test.each<[string, Partial<WorldPull>, Plate]>([
		["red CI is Needs you", { ci: "failing" }, "needsYou"],
		["a change request is Needs you", { changesRequestedBy: ["reviewer-alpha"] }, "needsYou"],
		["a conflict is Needs you", { hasConflicts: true }, "needsYou"],
		["dropped from the queue is Yours while the station asks why", { dequeuedReason: "CI failed in the queue" }, "yours"],
		["a thread awaiting him is Needs you", { threads: [{ by: "reviewer-alpha" }] }, "needsYou"],
		["an approval with a side note is ready to merge", { isApproved: true, threads: [{ by: "reviewer-alpha", in: "APPROVED" }] }, "ready"],
		["waiting on a review is Yours", { requestedReviewers: ["reviewer-beta"] }, "yours"],
		["green and approved is Ready to merge", { isApproved: true }, "ready"],
	])("%s", (_name, over, plate) => {
		expect(seenPr(world(mine(1, over)), 1).plate).toBe(plate);
	});

	test("red with no worker on it: Needs you with Fix on the row; a worker on it: Working with Stop; Fixing on: Yours, the worker to come", () => {
		expect(seenPr(world(red3075()), 3075)).toMatchObject({ plate: "needsYou", press: "Fix" });
		expect(seenPr(world(red3075({ fix: { state: "running" } })), 3075)).toMatchObject({ plate: "working", headline: "fixing", press: "Stop" });
		expect(seenPr({ switches: { fixing: "on" }, prs: [red3075()] }, 3075)).toMatchObject({ plate: "yours", press: null });
	});

	test("a change request made at an older head is the reviewer's to lift, not his to fix: the row rests on Yours with no press, waiting for them to re-review; with the re-review already asked of them, it says so; at this head it stays Needs you with Fix", () => {
		const waited = seenPr(world(mine(3520, { changesRequestedAtOlderHeadBy: ["alan"] })), 3520);
		expect(waited).toMatchObject({ plate: "yours", press: null, presses: [], headline: "waiting for @alan to re-review", tone: "warn", headlineGate: "review", next: "Review · waiting for @alan to re-review" });
		expect(waited.gates?.review).toBe("warn");
		const reasked = seenPr(world(mine(3521, { changesRequestedAtOlderHeadBy: ["alan"], requestedReviewers: ["alan"] })), 3521);
		expect(reasked).toMatchObject({ plate: "yours", press: null, headline: "re-review asked of @alan", tone: "warn", next: "Review · re-review asked of @alan" });
		const atHead = seenPr(world(mine(3522, { changesRequestedBy: ["alan"] })), 3522);
		expect(atHead).toMatchObject({ plate: "needsYou", press: "Fix", headline: "changes requested by @alan", tone: "bad" });
		const both = seenPr(world(mine(3523, { changesRequestedBy: ["alan"], changesRequestedAtOlderHeadBy: ["reviewer-beta"] })), 3523);
		expect(both).toMatchObject({ plate: "needsYou", press: "Fix", headline: "changes requested by @alan", then: ["Review · waiting for @reviewer-beta to re-review", "Review · waiting for approval"] });
	});

	test("ready wins over the review bot's open P1 and P2 threads: Ready to merge with Merge, and nothing on the row asks him to answer them", () => {
		const threads = [{ by: "coderabbitai", isBot: true, severity: "P1" as const }, { by: "coderabbitai", isBot: true, severity: "P2" as const }];
		const ready = seenPr(world(mine(3941, { isApproved: true, threads })), 3941);
		expect(ready).toMatchObject({ plate: "ready", press: "Merge", headline: "ready — turn auto merge on", next: "Merge · ready — turn auto merge on", then: [] });
	});

	test("a stacked PR is never Ready to merge and never leads the page: it cannot merge before its base", () => {
		const stacked = world(mine(3942, { branch: "brian/base", isApproved: true }), mine(3943, { base: "brian/base", isApproved: true }), asked3473);
		expect(seenPr(stacked, 3943)).toMatchObject({ plate: "yours", press: null });
		expect(page(stacked).needs[0]).toBe(3942);
	});

	test("a green, approved PR is Ready to merge with Merge as its press; queued or armed, nothing to press", () => {
		expect(seenPr(world(mine(3080, { isApproved: true })), 3080)).toMatchObject({ plate: "ready", headline: "ready — turn auto merge on", press: "Merge" });
		expect(seenPr(world(mine(3080, { isApproved: true, isAutoMergeOn: true })), 3080)).toMatchObject({ headline: "auto merge on", press: null });
		expect(seenPr(world(mine(3080, { isApproved: true, isQueued: true })), 3080)).toMatchObject({ headline: "in the merge queue", press: null });
	});

	test("dropped from the merge queue: not ready to arm again, and no press while the station asks why", () => {
		const dropped = seenPr(world(mine(3394, { isApproved: true, dequeuedReason: "CI failed in the queue" })), 3394);
		expect(dropped).toMatchObject({ plate: "yours", press: null, headline: "dropped from the merge queue — CI failed in the queue" });
		expect(dropped.gates?.land).toBe("bad");
	});

	test("his draft is Later, in the drafts fold, with no press on the row", () => {
		expect(seenPr(world(mine(3600, { isDraft: true })), 3600)).toMatchObject({ plate: "yourDrafts", later: null, press: null });
	});

	test("a worker's question files under Needs you with Answer on the row", () => {
		const asked = seenPr(world(mine(3075, { remembered: { fix: { state: "question", question: "which policy wins?" } } })), 3075);
		expect(asked).toMatchObject({ plate: "needsYou", headline: "asks you · which policy wins?", press: "Answer" });
	});

	test("a stack child whose base is another open PR says where it lands", () => {
		const stacked = world(
			mine(3075, { branch: "brian/registry", base: "main", hasConflicts: true }),
			mine(3131, { branch: "brian/migrations", base: "brian/registry", isApproved: true }),
		);
		expect(seenPr(stacked, 3131)).toMatchObject({ landsAfter: 3075 });
		expect(seenPr(stacked, 3075).headline).toBe("conflict with main");
		expect(page(stacked).needs).toEqual([3075, 3131]);
	});

	test("a conflicted stack child says the PR it rebases onto, not the branch (R16); a root still names its base branch", () => {
		const stacked = world(
			mine(3394, { branch: "brian/the-4932", base: "main" }),
			mine(3402, { branch: "brian/the-4955", base: "brian/the-4932", hasConflicts: true }),
			mine(3407, { branch: "brian/the-4943", base: "brian/the-4955", hasConflicts: true }),
			mine(3439, { branch: "brian/the-5018", base: "main", hasConflicts: true }),
		);
		expect(seenPr(stacked, 3402)).toMatchObject({ headline: "conflict with #3394", next: "Rebase · conflict with #3394", landsAfter: 3394 });
		expect(seenPr(stacked, 3407)).toMatchObject({ headline: "conflict with #3402", landsAfter: 3402 });
		expect(seenPr(stacked, 3439)).toMatchObject({ headline: "conflict with main", landsAfter: null });
		expect(seenPr(stacked, 3402).gates?.rebase).toBe("bad");
	});

	test("a stack of his drafts nests on Your drafts: the base a root, every draft stacked on it under it, whatever its depth", () => {
		const drafts = world(
			mine(3394, { branch: "brian/the-4932", base: "main", isDraft: true }),
			mine(3402, { branch: "brian/the-4955", base: "brian/the-4932", isDraft: true }),
			mine(3407, { branch: "brian/the-4943", base: "brian/the-4955", isDraft: true }),
			mine(3431, { branch: "brian/the-5006", base: "brian/the-4932", isDraft: true, hasConflicts: true }),
		);
		expect(page(drafts).idle).toEqual([3394, 3402, 3407, 3431]);
		expect(stacks(drafts).idle).toEqual([{ root: 3394, under: [3402, 3407, 3431] }]);
		expect(seenPr(drafts, 3431)).toMatchObject({ plate: "yourDrafts", next: "Rebase · conflict with #3394", landsAfter: 3394 });
	});

	test("a draft of his on a live base stands alone on Your drafts; the base keeps its plate and the row still says where it lands", () => {
		const stacked = world(
			mine(3394, { branch: "brian/the-4932", base: "main", isApproved: true }),
			mine(3431, { branch: "brian/the-5006", base: "brian/the-4932", isDraft: true, hasConflicts: true }),
		);
		expect(stacks(stacked).idle).toEqual([{ root: 3431, under: [] }]);
		expect(seenPr(stacked, 3394).plate).not.toBe("yourDrafts");
		expect(stacks(stacked).needs).toEqual([{ root: 3394, under: [] }]);
		expect(seenPr(stacked, 3431)).toMatchObject({ next: "Rebase · conflict with #3394", landsAfter: null, stackedOn: 3394 });
	});

	test("a muted PR under a live parent stands alone on Muted; under a muted parent it nests there", () => {
		const underLive = world(
			mine(3394, { branch: "brian/the-4932", base: "main", isApproved: true }),
			mine(3402, { branch: "brian/the-4955", base: "brian/the-4932", remembered: { muted: true } }),
		);
		expect(stacks(underLive).idle).toEqual([{ root: 3402, under: [] }]);
		expect(seenPr(underLive, 3394).plate).not.toBe("muted");
		const underMuted = world(
			mine(3394, { branch: "brian/the-4932", base: "main", remembered: { muted: true } }),
			mine(3402, { branch: "brian/the-4955", base: "brian/the-4932", remembered: { muted: true } }),
		);
		expect(stacks(underMuted).idle).toEqual([{ root: 3394, under: [3402] }]);
		expect(page(underMuted).idle).toEqual([3394, 3402]);
	});

	test("Needs you holds others' asks before his own, each by wait", () => {
		const order = world(
			mine(3119, { ci: "failing", waitingHours: 8 * 24 }),
			{ number: 3473, requestedReviewers: [ME], waitingHours: 30 },
			mine(3075, { ci: "failing", waitingHours: 30 }),
			{ number: 3419, requestedReviewers: [ME], waitingHours: 9 },
		);
		expect(page(order).needs).toEqual([3473, 3419, 3119, 3075]);
	});
});

describe("the rows that wait on Brian", () => {
	test("a worker's question stands under Needs you in its own words", () => {
		const calls = world(
			mine(3470, { remembered: { fix: { state: "question", question: "keep both columns?" } } }),
		);
		expect(seenPr(calls, 3470)).toMatchObject({ plate: "needsYou", headline: "asks you · keep both columns?" });
	});

	test("an ADR is never a volunteer: unasked it waits under Later as ADR gated; asked, it stands under Needs you with Review to press", () => {
		const unasked = world({ number: 3445, ci: "green", isAdr: true, isApprovalShort: true });
		expect(seenPr(unasked, 3445)).toMatchObject({ plate: "later", headline: "ADR gated" });
		const askedOf = world({ number: 3445, ci: "green", isAdr: true, requestedReviewers: [ME] });
		expect(seenPr(askedOf, 3445)).toMatchObject({ plate: "needsYou", press: "Review" });
	});

	test("another agent's claim keeps the lane off a PR, not Brian's ask off his plate: the ask stays under Needs you naming the agent; a volunteer row waits under Later", () => {
		const claimed = world(
			{ number: 7, ci: "green", requestedReviewers: [ME], reviewClaim: { by: "alan" } },
			{ number: 8, ci: "green", isApprovalShort: true, reviewClaim: { by: "alan" } },
		);
		expect(seenPr(claimed, 7)).toMatchObject({ plate: "needsYou", headline: "asked you · @alan's agent is reviewing", press: "Review" });
		expect(seenPr(claimed, 8)).toMatchObject({ plate: "later", headline: "@alan's agent is reviewing", press: null });
	});
});
