/**
 * The board as data. The Needs-you plate and the app's Inbox count the same
 * rows (PR-02): every Your-call row this context publishes says `unresolved`
 * out loud, because the daemon reads attention off that fact and never off
 * `kind` (CFG-04) — a silent `pr` row is news, and the Inbox would print
 * "0 need you" under a plate that says otherwise. The market files by
 * obligation (PR-01) — group, verb and the prior review's word per row — and
 * each switch carries its own fact for its pill (redesign ruling 14). The
 * page is five plates (ruling 1): Needs you holds the market's asks and
 * Brian's own PRs whose Next is his press, others' asks first (ruling 3);
 * Later folds the rest. Brian's row's word is its Next (ruling 7), the press
 * that is his next move stands on the row (ruling 9). The glance prints
 * three facts by rank where nothing else speaks, and a muted market row says
 * so and un-mutes itself when its head moves (PR-07).
 */

import { describe, expect, test } from "bun:test";

import type { FixLane, FixLastReport } from "./internal/fix-runtime";
import type { PrDetail } from "./internal/pr-detail";
import type { DigestPr } from "./internal/review-digest";
import type { LedgerEntry } from "./internal/review-ledger";
import { ageWord, computeBoard, elapsedOf, glanceWord, inboxRowsOf, landingStateOf, lineFactsOf, marketVerbFor, nextStepOf, nextStepsOf, readAgeOf, reviewedWord, staleFactAgeHours, stepsOf, switchFactsOf, type BoardRowFacts, type Glance, type GlanceFact, type Head, type LandingFacts, type MarketRow, type PrsRegion, type YourCallRow, type YoursRow } from "./view-model";

const head: Head = { author: "octocat", initials: "OC", waitingHours: null };
const glance = (word: string): Glance => ({ dot: "warn", word, tone: "warning", verb: null, verbVisible: false });

/** A stopped fix and an open question: the two Your-call shapes that carry no
 *  draft, so the row's `at` comes from the lane or the draw. */
const stopped: YourCallRow = {
	stack: null,
	plate: "needsYou",
	region: "your-call",
	rowKind: "stop",
	pr: 3467,
	url: "https://github.com/acme/repo/pull/3467",
	title: "Report unanswered",
	head,
	glance: glance("report unanswered"),
	steps: [],
	branch: "fix/3467",
	reason: "the worker stopped without a report",
	sessionId: null,
	next: null,
	nextThen: [],
	fixReport: null,
	ctas: [],
};
const asked: YourCallRow = {
	stack: null,
	plate: "needsYou",
	region: "your-call",
	rowKind: "question",
	pr: 3470,
	url: "https://github.com/acme/repo/pull/3470",
	title: "Which schema?",
	head,
	glance: glance("asks"),
	steps: [],
	branch: "feat/3470",
	question: "keep both columns?",
	sessionId: "worker:1",
	hand: { sessionId: "worker:1" },
	next: null,
	nextThen: [],
	fixReport: null,
	ctas: [],
};

describe("the rows the Inbox is told about", () => {
	test("every Your-call row needs Brian, and opens on its PR's desk", () => {
		const rows = inboxRowsOf([stopped, asked], new Map([[3467, "2026-09-11T08:00:00Z"]]), "2026-09-11T09:00:00Z");
		expect(rows).toHaveLength(2);
		expect(rows.map((row) => [row.id, row.kind, row.what, row.at, row.unresolved, row.target])).toEqual([
			["pr:3467", "pr", "report unanswered", "2026-09-11T08:00:00Z", true, { kind: "desk", key: "3467" }],
			["pr:3470", "pr", "asks", "2026-09-11T09:00:00Z", true, { kind: "desk", key: "3470" }],
		]);
	});

	test("no call, no row", () => {
		expect(inboxRowsOf([], new Map(), "2026-09-11T09:00:00Z")).toEqual([]);
	});
});

/* ————— the market by obligation, the strip by switch (PR-01, PR-04) ————— */

const NOW = Date.parse("2026-09-11T12:00:00Z");
const DEV = "brian";

const digest = (pr: number, over: Partial<DigestPr> = {}): DigestPr => ({
	pr,
	title: `PR ${pr}`,
	url: `https://github.com/acme/repo/pull/${pr}`,
	author: "alanpog",
	isDraft: false,
	isAdr: false,
	headSha: `${pr}deadbeef`.padEnd(40, "0"),
	bucket: "first",
	waitingHours: pr,
	reviewable: false,
	needsVolunteer: false,
	waitingOnSpecific: false,
	named: [],
	requestedReviewers: [],
	staleApprovers: [],
	humansAtHead: [],
	engagedAtHead: [],
	mergeState: null,
	...over,
});

const ledger = (lastReviewedSha: string | null): LedgerEntry => ({
	lastReviewedSha,
	headSha: lastReviewedSha,
	attempt: 1,
	status: "done",
	type: "review",
	slot: null,
	startedAt: "2026-09-10T12:00:00Z",
});

const row = (pr: DigestPr, entry: LedgerEntry | null = null): BoardRowFacts => ({
	pr,
	detail: null,
	landing: null,
	ledger: entry,
	observedAt: "2026-09-11T11:59:00Z",
	digestAt: "2026-09-11T11:59:00Z",
	ticket: null,
});

const region = (rows: BoardRowFacts[], over: Partial<PrsRegion> = {}): PrsRegion => ({
	drawnAt: "2026-09-11T12:00:00Z",
	switches: { reviewing: false, fixing: false },
	reviewPublication: "agent-choice",
	dev: { ghLogin: DEV },
	repository: "acme/repo",
	feed: { generatedAt: "2026-09-11T11:59:00Z", fromCache: false, stale: false, ageMinutes: 1 },
	feedError: null,
	budgetNote: null,
	boardError: null,
	fixingError: null,
	cronParked: null,
	wouldReview: [],
	pilotRefusal: null,
	reviewNotices: {},
	projects: {},
	rows,
	lanes: [],
	fixing: null,
	drafts: {},
	reports: {},
	answers: {},
	hands: {},
	muted: {},
	...over,
});

/* One PR per group, in the order the plates read (drafts aside), each
   carrying the fact that files it: asked; a stale review of Brian's; wants
   volunteers; waits on named people; nothing at all. */
const asked3473 = digest(3473, { requestedReviewers: ["Brian"], reviewable: true });
const stale3394 = digest(3394, { staleApprovers: ["brian"], headSha: "b".repeat(40) });
const volunteers3303 = digest(3303, { needsVolunteer: true, reviewable: true });
const waiting3220 = digest(3220, { waitingOnSpecific: true, named: ["tiago"] });
const author3467 = digest(3467);
const marketBoard = () =>
	computeBoard(
		region([row(asked3473), row(stale3394, ledger("a".repeat(40))), row(volunteers3303), row(waiting3220), row(author3467)]),
		NOW,
	);
const marketRow = (board: ReturnType<typeof computeBoard>, pr: number): MarketRow => board.market.find((candidate) => candidate.pr === pr)!;

describe("the market by obligation (PR-01)", () => {
	test("every market row files under the one group the precedence gives it", () => {
		const board = marketBoard();
		expect(board.market.map((entry) => [entry.pr, entry.group])).toEqual(
			expect.arrayContaining([
				[3473, "asked"],
				[3394, "re-review"],
				[3303, "volunteers"],
				[3220, "waiting"],
				[3467, "with-author"],
			]),
		);
	});

	test("the verb is the obligation's, never the ledger's: Review where asked or wanted, Re-review where stale, Open elsewhere", () => {
		const board = marketBoard();
		expect(marketRow(board, 3473).glance.verb).toMatchObject({ kind: "review", label: "Review" });
		expect(marketRow(board, 3303).glance.verb).toMatchObject({ kind: "review", label: "Review" });
		expect(marketRow(board, 3394).glance.verb).toMatchObject({ kind: "re-review", label: "Re-review" });
		expect(marketRow(board, 3220).glance.verb).toEqual({ kind: "open", label: "Open" });
		expect(marketRow(board, 3467).glance.verb).toEqual({ kind: "open", label: "Open" });
		/* Review stays one keystroke away on the desk (ruling 2): the row's
		   presses still carry it where the verb is Open. */
		expect(marketRow(board, 3220).ctas.map((cta) => cta.kind)).toEqual(["review"]);
		expect(marketVerbFor("with-author", 1)).toEqual({ kind: "open", label: "Open" });
	});

	test("a prior review is said on the row, not folded into the verb: the SHA it covered, and whether the head moved", () => {
		const moved = "a".repeat(40);
		expect(reviewedWord(ledger(moved), "b".repeat(40))).toBe("you reviewed aaaaaaa · head moved");
		expect(reviewedWord(ledger(moved), moved)).toBe("you reviewed aaaaaaa");
		expect(reviewedWord(ledger(null), moved)).toBeNull();
		expect(reviewedWord(null, moved)).toBeNull();
		/* Asked again after a posted review: the group (and verb) is asked, the
		   word leads with the ask and carries the history. */
		const board = computeBoard(region([row(digest(3500, { requestedReviewers: ["brian"], headSha: "c".repeat(40) }), ledger("a".repeat(40)))]), NOW);
		const askedAgain = marketRow(board, 3500);
		expect(askedAgain.group).toBe("asked");
		expect(askedAgain.glance.verb).toMatchObject({ kind: "review" });
		expect(askedAgain.glance.word).toBe("asked you · you reviewed aaaaaaa · head moved");
		expect(marketRow(marketBoard(), 3394).glance.word).toBe("re-review due · you reviewed aaaaaaa · head moved");
	});

	test("under Needs you the word leads with the obligation (ruling 8; ledger 314); under Volunteers and Later it is the next fact, or nothing", () => {
		const board = marketBoard();
		const wordOf = (pr: number) => marketRow(board, pr).glance.word;
		/* Asked you: the ask, then the reviewable chip — Needs you holds asks
		   and re-reviews alike, so the row says which. */
		expect(wordOf(3473)).toBe("asked you · CI + CodeRabbit at head");
		/* Re-review due: the obligation, then the review it is due after. */
		expect(wordOf(3394)).toBe("re-review due · you reviewed aaaaaaa · head moved");
		/* A bare ask prints the ask, never an empty line. */
		const bare = computeBoard(region([row(digest(3419, { requestedReviewers: ["brian"] }))]), NOW);
		expect(marketRow(bare, 3419).glance.word).toBe("asked you");
		/* Needs volunteers: the reviewable chip, not "needs volunteers" — the
		   plate says it (review 1.2). */
		expect(wordOf(3303)).toBe("CI + CodeRabbit at head");
		/* Waiting on others and With their author: nothing else to say, so
		   nothing — an empty line beats the fold's name read twice. */
		expect(wordOf(3220)).toBe("");
		expect(wordOf(3467)).toBe("");
		/* A draft under Drafts says no "draft" either. */
		const drafted = computeBoard(region([row(digest(3600, { isDraft: true }))]), NOW);
		expect(drafted.draftPrs.find((entry) => entry.pr === 3600)?.glance.word).toBe("");
		for (const label of ["needs volunteers", "waiting on others", "with their author"]) {
			expect(board.market.some((entry) => entry.glance.word.includes(label))).toBe(false);
		}
		for (const entry of board.market) expect(/^(asked you|re-review due)( · |$)/.test(entry.glance.word)).toBe(entry.plate === "needsYou");
	});

	test("the row names who else GitHub still asks, Brian not among them, for the desk's `@mariana also asked` (ruling 22; ledger 311)", () => {
		expect(marketRow(marketBoard(), 3473).alsoAsked).toEqual([]);
		const shared = computeBoard(region([row(digest(3473, { requestedReviewers: ["mariana", "Brian", "tiago"] }))]), NOW);
		expect(marketRow(shared, 3473).alsoAsked).toEqual(["mariana", "tiago"]);
	});

	test("'CI + CodeRabbit at head' is the PR's fact, whether or not a detail read is cached beside it", () => {
		const board = marketBoard();
		expect(marketRow(board, 3473).glance.word).toBe("asked you · CI + CodeRabbit at head");
		const detail = { ...row(volunteers3303), detail: { checks: { state: "passing", failing: [] }, changesRequestedAtHead: [], approvalsAtHead: 0, hasConflict: false, headSha: volunteers3303.headSha, headRefName: "feat/x", baseRefName: "main", isCrossRepository: false } as unknown as BoardRowFacts["detail"] };
		const withDetail = marketRow(computeBoard(region([detail]), NOW), 3303);
		expect(withDetail.glance.word).toContain("CI + CodeRabbit at head");
	});

	test("the pilot's plan rides the Reviewing switch's fact (ruling 14) — the PRs it would start, in its order — never a chip per row nor a line under a plate", () => {
		const board = computeBoard(region([row(asked3473), row(volunteers3303)], { wouldReview: [{ pr: 3473, type: "review" }, { pr: 3394, type: "re-review" }] }), NOW);
		expect(board.switchFacts.reviewing).toEqual({ on: false, wouldStart: [3473, 3394] });
		expect(board.market.every((entry) => !entry.glance.word.includes("would"))).toBe(true);
		expect("pilot" in board).toBe(false);
		expect("strip" in board).toBe(false);
	});

	test("the market files by plate (ruling 1): asked and re-review are Needs you, volunteers its own plate, the rest Later in their fold; a muted row and a draft are Later too", () => {
		const board = marketBoard();
		expect(board.market.map((entry) => [entry.pr, entry.plate, entry.laterGroup])).toEqual(
			expect.arrayContaining([
				[3473, "needsYou", null],
				[3394, "needsYou", null],
				[3303, "volunteers", null],
				[3220, "later", "waiting"],
				[3467, "later", "with-author"],
			]),
		);
		const muted = marketRow(computeBoard(region([row(asked3473)], { muted: { "3473": asked3473.headSha } }), NOW), 3473);
		expect([muted.plate, muted.laterGroup, muted.group]).toEqual(["later", "muted", "asked"]);
		const drafted = computeBoard(region([row(digest(3600, { isDraft: true, requestedReviewers: ["brian"] }))]), NOW);
		expect(drafted.draftPrs.map((entry) => [entry.pr, entry.plate, "laterGroup" in entry ? entry.laterGroup : undefined])).toEqual([[3600, "later", "drafts"]]);
	});

	test("the press stands on the row where someone waits on Brian (ruling 9): Review and Re-review under Needs you, not under Volunteers, not with his hand on it", () => {
		const board = marketBoard();
		expect(marketRow(board, 3473).glance.verbVisible).toBe(true);
		expect(marketRow(board, 3394).glance.verbVisible).toBe(true);
		expect(marketRow(board, 3303).glance.verbVisible).toBe(false);
		expect(marketRow(board, 3220).glance.verbVisible).toBe(false);
		const held = marketRow(computeBoard(region([row(asked3473)], { hands: { "3473": { sessionId: "hand:1" } } }), NOW), 3473);
		expect(held.glance.verb).toEqual({ kind: "open", label: "Open" });
		expect(held.glance.verbVisible).toBe(false);
	});

	test("a stack is filed by its most urgent member: a with-author root whose child asked Brian sits under Asked you", () => {
		const root = digest(10, { author: "tiago", headRefName: "feat/a", baseRefName: "main", isCrossRepository: false });
		const child = digest(11, { author: "tiago", headRefName: "feat/b", baseRefName: "feat/a", isCrossRepository: false, requestedReviewers: ["brian"] });
		const board = computeBoard(region([row(root), row(child)]), NOW);
		expect(marketRow(board, 10).group).toBe("with-author");
		expect(marketRow(board, 11).group).toBe("asked");
	});
});

describe("the switches' facts and the read age (rulings 14, 15)", () => {
	const lane = (pr: number, state: FixLane["state"], laneRegion: FixLane["region"]): FixLane => ({
		pr,
		title: `PR ${pr}`,
		branch: `fix/${pr}`,
		listed: true,
		live: laneRegion === "fixing",
		region: laneRegion,
		state,
		folds: [],
	});
	const fixing = { lanes: [lane(3467, "running", "fixing"), lane(1, "queued", "yours"), lane(2, "queued", "yours"), lane(3, "queued", "yours")], listed: [3467, 1, 2, 3], capacity: { active: 1, limit: 30 } };

	test("each switch carries its own fact as numbers, not sentences: Reviewing what it would start, Fixing what is queued and which PRs run", () => {
		expect(switchFactsOf({ switches: { reviewing: false, fixing: false }, fixing, wouldReview: [{ pr: 3473, type: "review" }] })).toEqual({
			reviewing: { on: false, wouldStart: [3473] },
			fixing: { on: false, queued: 3, running: [3467] },
		});
		expect(switchFactsOf({ switches: { reviewing: true, fixing: true }, fixing: { ...fixing, lanes: [...fixing.lanes, lane(3468, "running", "fixing")] }, wouldReview: [] })).toEqual({
			reviewing: { on: true, wouldStart: [] },
			fixing: { on: true, queued: 3, running: [3467, 3468] },
		});
		expect(switchFactsOf({ switches: { reviewing: false, fixing: false }, fixing: null, wouldReview: [] }).fixing).toEqual({ on: false, queued: 0, running: [] });
	});

	test("the GitHub read's age is the subtitle's clause: just now, minutes, and 'may be stale' past the feed's window; null before the first read", () => {
		expect(readAgeOf({ generatedAt: "", fromCache: false, stale: false, ageMinutes: 0 })).toBe("just now");
		expect(readAgeOf({ generatedAt: "", fromCache: false, stale: false, ageMinutes: 1 })).toBe("1m ago");
		expect(readAgeOf({ generatedAt: "", fromCache: true, stale: true, ageMinutes: 42 })).toBe("42m ago · may be stale");
		expect(readAgeOf(null)).toBeNull();
	});

	test("the board carries the switch facts and the read age, sends the budget note and the pilot's refusal to the banner, and leaves the footer to the cron", () => {
		const board = computeBoard(region([row(author3467)], { fixing, cronParked: true, budgetNote: "GitHub is resting until 12:30", pilotRefusal: "the review ledger is unreadable" }), NOW);
		expect(board.switchFacts).toEqual({ reviewing: { on: false, wouldStart: [] }, fixing: { on: false, queued: 3, running: [3467] } });
		expect(board.readAge).toBe("1m ago");
		expect(board.readStale).toBe(false);
		expect(board.errors).toEqual(["GitHub is resting until 12:30", "the review ledger is unreadable"]);
		expect(board.status).toEqual(["legacy cron parked"]);
		expect(board.status.join(" ")).not.toContain("Fixing");
	});

	test("a board drawn from the last-good cache says its read is stale, and each row's head carries how old its facts are (B2.a)", () => {
		const resting = computeBoard(region([{ ...row(author3467), factsAge: 14 }], { feed: { generatedAt: "2026-09-11T11:45:00Z", fromCache: true, stale: true, ageMinutes: 15 } }), NOW);
		expect(resting.readStale).toBe(true);
		expect(resting.readAge).toBe("15m ago · may be stale");
		expect(resting.market.find((entry) => entry.pr === 3467)?.head.factsAge).toBe(14);
		/* A current row carries no facts age at all. */
		expect("factsAge" in computeBoard(region([row(author3467)]), NOW).market[0]!.head).toBe(false);
	});
});

/* ————— the glance: three facts by rank, the ledger keeps the rest (PR-07) ————— */

describe("glanceWord", () => {
	const say = (rank: GlanceFact["rank"], text: string | null): GlanceFact => ({ rank, text });
	test.each<[string, GlanceFact[], string]>([
		["nothing prints as nothing", [], ""],
		["empty and null facts do not count", [say("green", ""), say("watched", null), say("lead", "with you")], "with you"],
		[
			"the salad row: three stand, by rank, whatever order the site said them in",
			[say("green", "✓ green"), say("waiting", "CR pending"), say("watched", "watched"), say("stopped", "failed"), say("note", "returned without reporting after one relaunch"), say("blocked", "dropped from the queue · BLOCKED")],
			"dropped from the queue · BLOCKED · failed · CR pending",
		],
		[
			"a change request outranks a conflict outranks a red check",
			[say("ci-failing", "✕ lint"), say("conflict", "conflict"), say("changes", "changes requested · @tiago"), say("green", "auto merge on")],
			"changes requested · @tiago · conflict · ✕ lint",
		],
		["the row's own state leads whatever else stands", [say("changes", "changes requested · @a"), say("lead", "with you"), say("conflict", "conflict")], "with you · changes requested · @a · conflict"],
		["equals keep the site's order", [say("note", "attempt 2"), say("note", "posted"), say("lead", "reviewed")], "reviewed · attempt 2 · posted"],
		["green last, and cut when three outrank it", [say("green", "✓ green"), say("watched", "watched"), say("queued", "queue 2"), say("waiting", "asked · @x")], "asked · @x · watched · queue 2"],
	])("%s", (_name, facts, word) => {
		expect(glanceWord(facts)).toBe(word);
	});

	test("Brian's own row's word is its Next alone (ruling 7); the ranked glance speaks only where GitHub asks nothing; the desk's steps keep every fact", () => {
		const own = digest(3467, { author: DEV, authorReasons: ["CR pending"] });
		const ejected: BoardRowFacts = {
			...row(own),
			landing: { state: "OPEN", isDraft: false, mergeable: "MERGEABLE", mergeStateStatus: "BLOCKED", autoMerge: false, queue: null, headSha: own.headSha, checks: { state: "passing", failing: [] }, readAt: "2026-09-11T11:59:30Z", sawQueuedAt: "2026-09-11T11:30:00Z" },
		};
		const fixing = { lanes: [{ pr: 3467, title: "PR 3467", branch: "fix/3467", listed: true, live: false, region: "yours" as const, state: "failed" as const, reason: "returned without reporting after one relaunch", folds: [] }], listed: [3467] };
		const board = computeBoard(region([ejected], { fixing }), NOW);
		const yours = board.yours.find((entry) => entry.pr === 3467) as YoursRow;
		expect(yours.glance.word).toBe("needs an approval");
		expect(yours.glance.word).toBe(yours.next!);
		expect(yours.steps.find((step) => step.id === "land")?.facts.map((fact) => fact.text)).toEqual(["dropped from the queue · BLOCKED"]);
		expect(yours.steps.find((step) => step.id === "ci")?.facts.map((fact) => fact.text)).toEqual(["✓ green at head"]);
		/* No landing read, green CI, nothing asked: no Next, so the glance
		   ranks what it knows — the watch's finding, then green. */
		const resting = computeBoard(region([{ ...row(digest(3468, { author: DEV })), detail: { checks: { state: "passing", failing: [] }, hasConflict: false, approvalsAtHead: 0, changesRequestedAtHead: [], mergeQueueEntry: null, headRefName: "b", baseRefName: "main", isCrossRepository: false, headSha: "e".repeat(40) } }], { fixing: { lanes: [], listed: [3468] } }), NOW);
		const idle = resting.yours.find((entry) => entry.pr === 3468) as YoursRow;
		expect(idle.next).toBeNull();
		expect(idle.glance.word).toBe("watched · nothing to fix · ✓ green");
	});

	test("a failed lane files under Needs you wearing its reason, with Watch again and Unwatch (Brian's ruling, 2026-09-11)", () => {
		const own = digest(3394, { author: DEV });
		const fixing = { lanes: [{ pr: 3394, title: "PR 3394", branch: "fix/3394", listed: true, live: false, region: "your-call" as const, state: "failed" as const, reason: "returned without reporting ×2", folds: [] }], listed: [3394] };
		const board = computeBoard(region([row(own)], { fixing }), NOW);
		expect(board.yours.some((entry) => entry.pr === 3394)).toBe(false);
		const call = board.yourCall.find((entry) => entry.pr === 3394);
		expect(call?.rowKind).toBe("disagreement");
		expect(call?.glance.word).toBe("fix failed · returned without reporting ×2");
		expect(call?.ctas.map((cta) => cta.kind)).toEqual(["fix-again", "unwatch"]);
	});

	test("the line drops the CI glyph and a bare colour word wherever they stand once the mark says it", () => {
		expect(lineFactsOf("changes requested · @tiago · conflict · ✕ lint", true)).toEqual(["changes requested", "@tiago", "conflict"]);
		expect(lineFactsOf("watched · ✕ lint · queue 2", true)).toEqual(["watched", "lint", "queue 2"]);
		expect(lineFactsOf("watched · ✓ green", true)).toEqual(["watched"]);
		expect(lineFactsOf("◐ running · watched", false)).toEqual(["◐ running", "watched"]);
	});
});

/* ————— mute: a folded plate, one head, no GitHub (PR-07) ————— */

describe("a muted market PR", () => {
	test("muted at its head, the row says so and keeps its group; a moved head un-mutes it; no record, no mute", () => {
		const muted = marketRow(computeBoard(region([row(asked3473)], { muted: { "3473": asked3473.headSha } }), NOW), 3473);
		expect(muted.muted).toBe(true);
		expect(muted.group).toBe("asked");
		/* Under Muted the obligation's plate is out of view, so the row keeps
		   the chip behind `muted`; back under Needs you the ask leads the word
		   (ruling 8; ledger 314). */
		expect(muted.glance.word).toBe("muted · asked you · CI + CodeRabbit at head");
		expect(muted.glance.verb).toMatchObject({ kind: "review" });
		const moved = marketRow(computeBoard(region([row(asked3473)], { muted: { "3473": "f".repeat(40) } }), NOW), 3473);
		expect(moved.muted).toBe(false);
		expect(moved.glance.word).toBe("asked you · CI + CodeRabbit at head");
		expect(marketRow(marketBoard(), 3473).muted).toBe(false);
	});
});

/* A lane's clock says days from 24 hours, as the Workers rows and the kit's
   ageOf do (PR-07; PR design ruling 11): '31h' beside '2d' was a sum, not
   a glance. */
describe("elapsedOf", () => {
	const now = Date.parse("2026-09-11T12:00:00Z");
	const since = (minutes: number): string => new Date(now - minutes * 60_000).toISOString();
	test.each([
		[14, "14m"],
		[120, "2h"],
		[125, "2h5m"],
		[23 * 60 + 30, "23h30m"],
		[24 * 60, "1d"],
		[31 * 60, "1d"],
		[37 * 60 + 12, "2d"],
		[8 * 24 * 60, "8d"],
	])("%s minutes prints %s", (minutes, printed) => {
		expect(elapsedOf(since(minutes), now)).toBe(printed);
	});
});

/* ————— the desk says what to do next (PR-05) and keeps the report (PR-06) ————— */

const SHA = "f".repeat(40);
const detail = (over: Partial<PrDetail> = {}): PrDetail => ({
	checks: { state: "passing", failing: [] },
	hasConflict: false,
	approvalsAtHead: 0,
	changesRequestedAtHead: [],
	mergeQueueEntry: null,
	headRefName: "brian/the-1",
	baseRefName: "main",
	isCrossRepository: false,
	headSha: SHA,
	...over,
});
const landingFacts = (over: Partial<LandingFacts> = {}): LandingFacts => ({
	state: "OPEN",
	isDraft: false,
	mergeable: "MERGEABLE",
	mergeStateStatus: "CLEAN",
	autoMerge: false,
	queue: null,
	headSha: SHA,
	checks: null,
	readAt: "2026-09-11T11:58:00Z",
	...over,
});
/** One of Brian's PRs: the digest row, its detail and its landing read. */
const mine = (pr: number, over: { pr?: Partial<DigestPr>; detail?: Partial<PrDetail>; landing?: Partial<LandingFacts> | null } = {}): BoardRowFacts => ({
	...row(digest(pr, { author: DEV, headSha: SHA, headRefName: "brian/the-1", baseRefName: "main", ...over.pr })),
	detail: detail(over.detail),
	landing: over.landing === null ? null : landingFacts(over.landing),
});
const tonesOf = (facts: BoardRowFacts, hasLane = false) => Object.fromEntries(stepsOf(facts, landingStateOf(facts, hasLane), {}, NOW).map((step) => [step.id, step.tone]));
const factsOf = (facts: BoardRowFacts, id: "ci" | "review" | "rebase" | "land") => stepsOf(facts, landingStateOf(facts, false), {}, NOW).find((step) => step.id === id)!.facts.map((fact) => fact.text);

describe("the step ledger's tones (PR-05)", () => {
	test("Brian's #3260: red CI, three approvals, a conflict and auto merge on are four different marks, not four hollow circles", () => {
		const facts = mine(3260, {
			detail: { checks: { state: "failing", failing: ["ADR Approval Gate"] }, approvalsAtHead: 3, hasConflict: true },
			landing: { mergeable: "CONFLICTING", mergeStateStatus: "DIRTY", autoMerge: true },
		});
		expect(tonesOf(facts)).toEqual({ ci: "bad", review: "ok", rebase: "bad", land: "ok" });
	});

	test.each([
		["failing", "bad"],
		["running", "warn"],
		["passing", "ok"],
	] as const)("CI %s is %s", (state, tone) => {
		expect(tonesOf(mine(1, { detail: { checks: { state, failing: state === "failing" ? ["lint"] : [] } } })).ci).toBe(tone);
	});

	test("beside the failing check the step says how much of CI is green, when the read counted every check", () => {
		const counted = mine(3075, { detail: { checks: { state: "failing", failing: ["ADR Approval Gate"] } }, landing: { checks: { state: "failing", failing: ["ADR Approval Gate"], total: 13, passed: 12 }, readAt: "2026-09-11T11:59:30Z" } });
		expect(factsOf(counted, "ci")).toEqual(["✕ ADR Approval Gate", "12 of 13 green"]);
		/* The digest's rolled-up state names no counts; the step says none. */
		expect(factsOf(mine(1, { detail: { checks: { state: "failing", failing: ["lint"] } } }), "ci")).toEqual(["✕ lint"]);
	});

	test("CI GitHub said nothing about is none", () => {
		const facts = { ...row(digest(2, { author: DEV })), detail: null, landing: null };
		expect(tonesOf(facts)).toEqual({ ci: "none", review: "none", rebase: "none", land: "none" });
	});

	test("Review: a change request is bad even beside approvals; an open ask or a pending CodeRabbit pass is warn; approvals alone are ok", () => {
		expect(tonesOf(mine(1, { detail: { changesRequestedAtHead: ["alanpog"], approvalsAtHead: 2 } })).review).toBe("bad");
		expect(tonesOf(mine(1, { pr: { workRules: [{ id: "coderabbit-changes", label: "CR requested changes", disposition: "worker" }] } })).review).toBe("bad");
		expect(tonesOf(mine(1, { pr: { requestedReviewers: ["tiago"] }, detail: { approvalsAtHead: 1 } })).review).toBe("warn");
		expect(tonesOf(mine(1, { pr: { workRules: [{ id: "coderabbit-pending", label: "CR pending", disposition: "waiting" }] } })).review).toBe("warn");
		expect(tonesOf(mine(1, { detail: { approvalsAtHead: 1 } })).review).toBe("ok");
		expect(tonesOf(mine(1)).review).toBe("none");
	});

	test("Rebase: a conflict is bad, behind the base is warn with its own word, mergeable is ok", () => {
		expect(tonesOf(mine(1, { detail: { hasConflict: true } })).rebase).toBe("bad");
		const behind = mine(1, { landing: { mergeStateStatus: "BEHIND" } });
		expect(tonesOf(behind).rebase).toBe("warn");
		expect(factsOf(behind, "rebase")).toEqual(["brian/the-1 → main", "behind main"]);
		expect(tonesOf(mine(1)).rebase).toBe("ok");
		expect(tonesOf(mine(1, { landing: { mergeable: "UNKNOWN" } })).rebase).toBe("none");
	});

	test("Land: dropped from the queue is bad; queued, armed and ready are ok; nothing set is none", () => {
		expect(tonesOf(mine(1, { landing: { mergeStateStatus: "BLOCKED", sawQueuedAt: "2026-09-11T11:30:00Z" } }), true).land).toBe("bad");
		/* A lane alone is not an ejection (B2.c): the queue never held this one. */
		expect(tonesOf(mine(1, { landing: { mergeStateStatus: "BLOCKED" } }), true).land).toBe("none");
		expect(tonesOf(mine(1, { landing: { queue: { position: 2, enqueuedAt: null } } })).land).toBe("ok");
		expect(tonesOf(mine(1, { landing: { autoMerge: true } })).land).toBe("ok");
		expect(tonesOf(mine(1, { detail: { approvalsAtHead: 1 } })).land).toBe("ok");
		expect(tonesOf(mine(1, { landing: { mergeStateStatus: "BLOCKED" } })).land).toBe("none");
	});
});

describe("the Next line (PR-05): the first failing predicate, as the action", () => {
	const nextOf = (facts: BoardRowFacts, hasLane = false) => nextStepOf(facts, landingStateOf(facts, hasLane), NOW);
	test.each([
		["a draft", mine(1, { pr: { isDraft: true } }), "mark it ready for review — draft"],
		["a conflict, before anything else", mine(1, { detail: { hasConflict: true, checks: { state: "failing", failing: ["lint"] }, changesRequestedAtHead: ["alanpog"] } }), "rebase onto main — conflict"],
		["behind the base", mine(1, { landing: { mergeStateStatus: "BEHIND" } }), "rebase onto main — behind"],
		["CI failing, the first check named and the rest counted", mine(1, { detail: { checks: { state: "failing", failing: ["ADR Approval Gate", "typecheck", "unit"] } } }), "fix CI — ADR Approval Gate +2"],
		["CI running", mine(1, { detail: { checks: { state: "running", failing: [] } } }), "wait for CI — running"],
		["a change request", mine(1, { detail: { changesRequestedAtHead: ["alanpog"] } }), "answer @alanpog's change request"],
		["two change requests", mine(1, { detail: { changesRequestedAtHead: ["alanpog", "tiago"] } }), "answer @alanpog, @tiago's change requests"],
		["CodeRabbit's change request", mine(1, { pr: { workRules: [{ id: "coderabbit-changes", label: "CR requested changes", disposition: "worker" }] }, landing: { mergeStateStatus: "BLOCKED" } }), "answer CodeRabbit's change request"],
		["blocked with no approval", mine(1, { landing: { mergeStateStatus: "BLOCKED" } }), "needs an approval"],
		["blocked with one approval", mine(1, { detail: { approvalsAtHead: 1 }, landing: { mergeStateStatus: "BLOCKED" } }), "needs another approval — approved ×1"],
		["ready, auto merge off — the press beside it is Auto merge, never 'press On' (ruling 17)", mine(1, { detail: { approvalsAtHead: 1 } }), "ready to merge"],
		["armed", mine(1, { landing: { autoMerge: true } }), "auto merge on — lands when the gates pass"],
		["queued", mine(1, { landing: { queue: { position: 3, enqueuedAt: null } } }), "in the merge queue · 3"],
	])("%s", (_name, facts, line) => {
		expect(nextOf(facts)).toBe(line);
	});

	test("a lane on a PR that could land now says so without offering a press it does not have; nothing judged says nothing", () => {
		expect(nextOf(mine(1, { detail: { approvalsAtHead: 1 } }), true)).toBe("ready to merge");
		expect(nextOf(mine(1, { landing: null }))).toBeNull();
		expect(nextOf(mine(1, { landing: { state: "MERGED" } }))).toBeNull();
	});

	test("the board draws it on Brian's rows only: a market row has no Next", () => {
		const board = computeBoard(region([mine(3260, { detail: { checks: { state: "failing", failing: ["ADR Approval Gate"] }, approvalsAtHead: 3, hasConflict: true }, landing: { autoMerge: true } }), row(asked3473)]), NOW);
		/* Red and conflicting, #3260 is Needs you now (ruling 2) — still a
		   `yours` row, still with its Next. */
		expect(board.yours.map((entry) => [entry.pr, entry.plate, entry.next])).toEqual([[3260, "needsYou", "rebase onto main — conflict"]]);
		expect("next" in marketRow(board, 3473)).toBe(false);
	});

	test("nextStepsOf is every failing gate in order (ruling 18): Next is the first, nextThen the rest; a landing word stands alone; nothing judged is nothing", () => {
		const red = mine(3075, { detail: { hasConflict: true, checks: { state: "failing", failing: ["ADR Approval Gate"] }, changesRequestedAtHead: ["alanpog"] }, landing: { mergeable: "CONFLICTING", mergeStateStatus: "DIRTY" } });
		expect(nextStepsOf(red, landingStateOf(red, false), NOW)).toEqual([
			"rebase onto main — conflict",
			"fix CI — ADR Approval Gate",
			"answer @alanpog's change request",
		]);
		expect(nextStepsOf(mine(1, { detail: { approvalsAtHead: 1 } }), { kind: "ready" }, NOW)).toEqual(["ready to merge"]);
		expect(nextStepsOf(mine(1, { landing: null }), { kind: "plain" }, NOW)).toEqual([]);
		const board = computeBoard(region([red]), NOW);
		const row3075 = [...board.yourCall, ...board.yours].find((entry) => entry.pr === 3075) as YoursRow;
		expect(row3075.next).toBe("rebase onto main — conflict");
		expect(row3075.nextThen).toEqual(["fix CI — ADR Approval Gate", "answer @alanpog's change request"]);
		expect(row3075.glance.word).toBe("rebase onto main — conflict");
	});
});

/* ————— Needs you: membership, order, the visible press (rulings 2, 3, 9) ————— */

describe("Needs you holds Brian's own PR when its Next is his press", () => {
	const red3075 = () => mine(3075, { detail: { hasConflict: true, checks: { state: "failing", failing: ["ADR Approval Gate"] } }, landing: { mergeable: "CONFLICTING", mergeStateStatus: "DIRTY" } });
	const lane = (over: Partial<FixLane>): FixLane => ({ pr: 3075, title: "PR 3075", branch: "brian/the-1", listed: true, live: false, region: "yours", state: "queued", folds: [], ...over });
	const rowOf = (board: ReturnType<typeof computeBoard>, pr: number) => [...board.yourCall, ...board.yours, ...board.fixing].find((entry) => entry.pr === pr)!;

	test("a red #3075 with no lane files under Needs you with Fix on the row; the same PR with a live lane is Working", () => {
		const idle = rowOf(computeBoard(region([red3075()]), NOW), 3075) as YoursRow;
		expect(idle.plate).toBe("needsYou");
		/* The press says what it does (ruling 9): Fix where work is owed, the
		   same `watch` action a green row calls Watch. */
		expect(idle.glance.verb).toMatchObject({ kind: "fix", label: "Fix", action: "watch" });
		expect(idle.glance.verbVisible).toBe(true);
		const working = rowOf(computeBoard(region([red3075()], { fixing: { lanes: [lane({ live: true, region: "fixing", state: "running" })], listed: [3075] } }), NOW), 3075);
		expect([working.region, working.plate]).toEqual(["fixing", "working"]);
		expect(working.glance.verbVisible).toBe(false);
		/* A parked lane — queued behind the switch — does not move the PR off
		   his plate: nothing runs, the press is still his. */
		const queued = rowOf(computeBoard(region([red3075()], { fixing: { lanes: [lane({})], listed: [3075] } }), NOW), 3075) as YoursRow;
		expect(queued.plate).toBe("needsYou");
	});

	test.each([
		["red CI", mine(1, { detail: { checks: { state: "failing", failing: ["lint"] } } }), "needsYou"],
		["a change request", mine(1, { detail: { changesRequestedAtHead: ["alanpog"] } }), "needsYou"],
		["a conflict", mine(1, { detail: { hasConflict: true } }), "needsYou"],
		["CodeRabbit's change request", mine(1, { pr: { workRules: [{ id: "coderabbit-changes", label: "CR requested changes", disposition: "worker" }] } }), "needsYou"],
		["CodeRabbit pending — a wait, not his press", mine(1, { pr: { workRules: [{ id: "coderabbit-pending", label: "CR pending", disposition: "waiting" }] } }), "yours"],
		["green and waiting on nothing", mine(1, { detail: { approvalsAtHead: 1 } }), "yours"],
		["behind the base", mine(1, { landing: { mergeStateStatus: "BEHIND" } }), "yours"],
	] as const)("%s files under %s", (_name, facts, plate) => {
		expect((rowOf(computeBoard(region([facts]), NOW), 1) as YoursRow).plate).toBe(plate);
	});

	test("a green, ready PR is Yours with Auto merge as its visible press (rulings 9, 17); an idle watch offers Unwatch under the pointer", () => {
		const ready = rowOf(computeBoard(region([mine(3080, { detail: { approvalsAtHead: 1 } })]), NOW), 3080) as YoursRow;
		expect(ready.plate).toBe("yours");
		expect(ready.landing).toEqual({ kind: "ready" });
		expect(ready.glance.verb).toMatchObject({ kind: "merge", label: "Auto merge", action: "merge" });
		expect(ready.glance.verbVisible).toBe(true);
		expect(ready.ctas.map((cta) => cta.label)).toEqual(["Auto merge", "Watch"]);
		const watched = rowOf(computeBoard(region([mine(3307, { landing: null })], { fixing: { lanes: [], listed: [3307] } }), NOW), 3307) as YoursRow;
		expect(watched.glance.verb).toMatchObject({ kind: "unwatch" });
		expect(watched.glance.verbVisible).toBe(false);
	});

	test("the draft of his is Later, in the drafts fold, with no visible press", () => {
		const board = computeBoard(region([mine(3600, { pr: { isDraft: true } })]), NOW);
		expect(board.draftPrs.map((entry) => [entry.pr, entry.plate, "laterGroup" in entry ? entry.laterGroup : null, entry.glance.verbVisible])).toEqual([[3600, "later", "drafts", false]]);
	});

	test("every Your-call row is Needs you with its press on the row — Post, Answer, Watch again — and a stop still answering offers nothing", () => {
		const stops = (state: FixLane["state"]) => rowOf(computeBoard(region([mine(3075)], { fixing: { lanes: [lane({ region: "your-call", state, reason: "which policy wins?" })], listed: [3075] } }), NOW), 3075);
		expect([stops("needs-brian").plate, stops("needs-brian").glance.verb, stops("needs-brian").glance.verbVisible]).toEqual(["needsYou", { kind: "open", label: "Answer" }, true]);
		expect([stops("stop-unanswered").glance.verb?.kind, stops("stop-unanswered").glance.verbVisible]).toEqual(["fix-again", true]);
		expect([stops("stopped").glance.verb, stops("stopped").glance.verbVisible]).toEqual([null, false]);
	});

	test("a stack child whose base is another open PR says where it lands (ruling 13)", () => {
		const root = mine(3075, { pr: { headRefName: "brian/registry", baseRefName: "main", isCrossRepository: false }, detail: { headRefName: "brian/registry", hasConflict: true } });
		const child = mine(3131, { pr: { headRefName: "brian/migrations", baseRefName: "brian/registry", isCrossRepository: false }, detail: { headRefName: "brian/migrations", baseRefName: "brian/registry", approvalsAtHead: 1 } });
		const board = computeBoard(region([root, child]), NOW);
		const row3131 = rowOf(board, 3131) as YoursRow;
		expect(row3131.stack?.parentPr).toBe(3075);
		expect(row3131.glance.word).toBe("ready to merge · lands after #3075");
		expect((rowOf(board, 3075) as YoursRow).glance.word).toBe("rebase onto main — conflict");
	});
});

describe("the report card's facts (PR-06)", () => {
	const report: FixLastReport = {
		report: { pr: 3467, verdict: "already-fixed", summary: "PR #3467 CI is fully green (44/44).", questions: ["Keep the fallback?"], observedAt: "2026-09-11T10:00:00Z", headSha: SHA, ciStatus: "passing", threadsAnswered: [], followUps: [] },
		fold: "CI · 2 failing suites",
		sessionId: "worker:3467",
		verifiedSha: "a".repeat(40),
	};
	const yoursOf = (board: ReturnType<typeof computeBoard>, pr: number): YoursRow => board.yours.find((entry) => entry.pr === pr)!;

	test("a kept report rides Brian's row keyed by PR — with no lane left, and while a lane runs", () => {
		const fixing = { lanes: [], listed: [], reports: { "3467": report } };
		const kept = yoursOf(computeBoard(region([mine(3467)], { fixing }), NOW), 3467).fixReport;
		expect(kept).toEqual({
			verdict: "already-fixed",
			summary: "PR #3467 CI is fully green (44/44).",
			questions: ["Keep the fallback?"],
			fold: "CI · 2 failing suites",
			sha: "a".repeat(40),
			verified: true,
			at: "2026-09-11T10:00:00Z",
			sessionId: "worker:3467",
		});
		const lane: FixLane = { pr: 3467, title: "PR 3467", branch: "brian/the-1", listed: true, live: true, region: "fixing", state: "running", sessionId: "worker:next", folds: [] };
		const live = computeBoard(region([mine(3467)], { fixing: { lanes: [lane], listed: [3467], reports: { "3467": report } } }), NOW);
		expect(live.fixing[0]?.fixReport?.fold).toBe("CI · 2 failing suites");
	});

	test("an unverified report wears the worker's own head; no report, no card; a draw from before PR-06 has none", () => {
		const { verifiedSha, ...unverified } = report;
		void verifiedSha;
		const board = computeBoard(region([mine(3467), mine(3468)], { fixing: { lanes: [], listed: [], reports: { "3467": unverified } } }), NOW);
		expect(yoursOf(board, 3467).fixReport).toMatchObject({ sha: SHA, verified: false });
		expect(yoursOf(board, 3468).fixReport).toBeNull();
		expect(yoursOf(computeBoard(region([mine(3467)], { fixing: { lanes: [], listed: [] } }), NOW), 3467).fixReport).toBeNull();
	});
});

/* ————— the board tells the truth about GitHub (B2.b, B2.c) ————— */

describe("landingStateOf: ejected is observed, never assumed (B2.c)", () => {
	test("a fix lane on a PR the queue never held reads plain — 3402 and 3439 said \"dropped from the queue\" with auto merge never armed", () => {
		const never = mine(3439, { landing: { mergeStateStatus: "BLOCKED" } });
		expect(landingStateOf(never, true)).toEqual({ kind: "plain" });
		expect(factsOf(never, "land")).toEqual(["auto merge off"]);
		expect(nextStepOf(never, landingStateOf(never, true), NOW)).toBe("needs an approval");
	});

	test("a PR the queue was seen holding, now neither queued nor armed, is dropped from the queue; queued or armed again, it is not", () => {
		const seen = { sawQueuedAt: "2026-09-11T11:30:00Z" };
		expect(landingStateOf(mine(3394, { landing: { mergeStateStatus: "BLOCKED", ...seen } }), true)).toEqual({ kind: "ejected", reason: "BLOCKED" });
		expect(landingStateOf(mine(3394, { landing: { autoMerge: true, ...seen } }), true).kind).toBe("armed");
		expect(landingStateOf(mine(3394, { landing: { queue: { position: 1, enqueuedAt: null }, ...seen } }), true).kind).toBe("queued");
		/* Without a lane the memory changes nothing: ready is ready. */
		expect(landingStateOf(mine(3394, { detail: { approvalsAtHead: 2 }, landing: seen }), false).kind).toBe("ready");
	});
});

describe("a lane's facts wear their diagnosis age beside a fresher row read (B2.b)", () => {
	const lane = (diagnosedAt?: string) => ({
		lanes: [{
			pr: 3075, title: "PR 3075", branch: "brian/the-1", listed: true, live: false, region: "yours" as const, state: "failed" as const,
			reason: "returned without reporting after one relaunch",
			folds: [{ id: "f1", kind: "review" as const, label: "Review · @alanpog, @chatgpt-codex-connector · 22 threads", threadIndexes: [], state: "failed" as const, attempt: 2 }],
			...(diagnosedAt === undefined ? {} : { diagnosedAt }),
		}],
		listed: [3075],
	});
	const reviewFacts = (diagnosedAt?: string) => {
		const board = computeBoard(region([mine(3075)], { fixing: lane(diagnosedAt) }), NOW);
		const yours = board.yours.find((entry) => entry.pr === 3075) as YoursRow;
		return yours.steps.find((step) => step.id === "review")!.facts.map((fact) => fact.text);
	};

	test("the 22 threads diagnosed on 09-01 beside a row read two minutes ago say how old they are", () => {
		expect(reviewFacts("2026-09-01T21:01:37Z")).toEqual(["@alanpog, @chatgpt-codex-connector · 22 threads", "attempt 2", "failed", "10d ago"]);
	});

	test("a diagnosis inside the feed's window, or one no read has bettered, wears no age; an undated lane never does", () => {
		expect(reviewFacts("2026-09-11T11:55:00Z")).not.toContain("10d ago");
		expect(reviewFacts("2026-09-11T11:55:00Z").at(-1)).toBe("failed");
		expect(reviewFacts("2026-09-11T11:59:30Z").at(-1)).toBe("failed");
		expect(reviewFacts().at(-1)).toBe("failed");
	});

	test("staleFactAgeHours is the CI rule generalised: a fresher read beside a fact past the window ages it; nothing else does", () => {
		const read = "2026-09-11T11:59:00Z";
		expect(staleFactAgeHours("2026-09-11T09:59:00Z", read, NOW)).toBeCloseTo(2.02, 1);
		expect(staleFactAgeHours("2026-09-11T11:52:00Z", read, NOW)).toBeUndefined();
		expect(staleFactAgeHours("2026-09-11T11:59:30Z", read, NOW)).toBeUndefined();
		expect(staleFactAgeHours(undefined, read, NOW)).toBeUndefined();
	});

	test("a lane fifteen minutes past its diagnosis says so in minutes, never \"0h ago\"", () => {
		expect(reviewFacts("2026-09-11T11:45:00Z").at(-1)).toBe("15m ago");
		expect(ageWord(0.25)).toBe("15m ago");
		expect(ageWord(1.4)).toBe("1h ago");
		expect(ageWord(60)).toBe("3d ago");
	});
});
