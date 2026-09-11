/**
 * The board as data. The Needs-you plate and the app's Inbox count the same
 * rows (PR-02): every Your-call row this context publishes says `unresolved`
 * out loud, because the daemon reads attention off that fact and never off
 * `kind` (CFG-04) — a silent `pr` row is news, and the Inbox would print
 * "0 need you" under a plate that says otherwise. The market files by
 * obligation (PR-01) — group, verb and the prior review's word per row — and
 * the switch facts ride a strip the switches explain (PR-04). The glance
 * prints three facts by rank, never every fact it knows, and a muted market
 * row says so and un-mutes itself when its head moves (PR-07).
 */

import { describe, expect, test } from "bun:test";

import type { FixLane, FixLastReport } from "./internal/fix-runtime";
import type { PrDetail } from "./internal/pr-detail";
import type { DigestPr } from "./internal/review-digest";
import type { LedgerEntry } from "./internal/review-ledger";
import { computeBoard, elapsedOf, glanceWord, inboxRowsOf, landingStateOf, lineFactsOf, marketVerbFor, nextStepOf, pilotLine, reviewedWord, stepsOf, stripFactsOf, type BoardRowFacts, type Glance, type GlanceFact, type Head, type LandingFacts, type MarketRow, type PrsRegion, type YourCallRow, type YoursRow } from "./view-model";

const head: Head = { author: "octocat", initials: "OC", waitingHours: null };
const glance = (word: string): Glance => ({ dot: "warn", word, tone: "warning", verb: null });

/** A stopped fix and an open question: the two Your-call shapes that carry no
 *  draft, so the row's `at` comes from the lane or the draw. */
const stopped: YourCallRow = {
	stack: null,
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
	fixReport: null,
	ctas: [],
};
const asked: YourCallRow = {
	stack: null,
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
		   word carries the history. */
		const board = computeBoard(region([row(digest(3500, { requestedReviewers: ["brian"], headSha: "c".repeat(40) }), ledger("a".repeat(40)))]), NOW);
		const askedAgain = marketRow(board, 3500);
		expect(askedAgain.group).toBe("asked");
		expect(askedAgain.glance.verb).toMatchObject({ kind: "review" });
		expect(askedAgain.glance.word).toBe("you reviewed aaaaaaa · head moved");
		expect(marketRow(marketBoard(), 3394).glance.word).toBe("you reviewed aaaaaaa · head moved");
	});

	test("the word never repeats the plate (review 1.2): under each group it is the next fact, or nothing", () => {
		const board = marketBoard();
		const wordOf = (pr: number) => marketRow(board, pr).glance.word;
		/* Asked you: the reviewable chip, not "asked you". */
		expect(wordOf(3473)).toBe("CI + CodeRabbit at head");
		/* Re-review due: the review it is due after, not "re-review due". */
		expect(wordOf(3394)).toBe("you reviewed aaaaaaa · head moved");
		/* Needs volunteers: the reviewable chip, not "needs volunteers". */
		expect(wordOf(3303)).toBe("CI + CodeRabbit at head");
		/* Waiting on others and With their author: nothing else to say, so
		   nothing — an empty line beats the plate's name read twice. */
		expect(wordOf(3220)).toBe("");
		expect(wordOf(3467)).toBe("");
		/* A draft under Drafts says no "draft" either. */
		const drafted = computeBoard(region([row(digest(3600, { isDraft: true }))]), NOW);
		expect(drafted.draftPrs.find((entry) => entry.pr === 3600)?.glance.word).toBe("");
		for (const label of ["asked you", "re-review due", "needs volunteers", "waiting on others", "with their author"]) {
			expect(board.market.some((entry) => entry.glance.word.includes(label))).toBe(false);
		}
	});

	test("'CI + CodeRabbit at head' is the PR's fact, whether or not a detail read is cached beside it", () => {
		const board = marketBoard();
		expect(marketRow(board, 3473).glance.word).toBe("CI + CodeRabbit at head");
		const detail = { ...row(volunteers3303), detail: { checks: { state: "passing", failing: [] }, changesRequestedAtHead: [], approvalsAtHead: 0, hasConflict: false, headSha: volunteers3303.headSha, headRefName: "feat/x", baseRefName: "main", isCrossRepository: false } as unknown as BoardRowFacts["detail"] };
		const withDetail = marketRow(computeBoard(region([detail]), NOW), 3303);
		expect(withDetail.glance.word).toContain("CI + CodeRabbit at head");
	});

	test("the pilot's plan is one line, a fact without the 'pilot:' prefix or the pass type (review 1.3), not a chip per row", () => {
		const board = computeBoard(region([row(asked3473), row(volunteers3303)], { wouldReview: [{ pr: 3473, type: "review" }, { pr: 3394, type: "re-review" }] }), NOW);
		expect(board.pilot).toBe("#3473 next, then #3394");
		expect(board.market.every((entry) => !entry.glance.word.includes("would"))).toBe(true);
		expect(pilotLine([{ pr: 3473, type: "review" }])).toBe("#3473 next");
		expect(pilotLine([{ pr: 1, type: "review" }, { pr: 2, type: "re-review" }, { pr: 3, type: "review" }])).toBe("#1 next, then #2, #3");
		expect(pilotLine([])).toBeNull();
	});

	test("a stack is filed by its most urgent member: a with-author root whose child asked Brian sits under Asked you", () => {
		const root = digest(10, { author: "tiago", headRefName: "feat/a", baseRefName: "main", isCrossRepository: false });
		const child = digest(11, { author: "tiago", headRefName: "feat/b", baseRefName: "feat/a", isCrossRepository: false, requestedReviewers: ["brian"] });
		const board = computeBoard(region([row(root), row(child)]), NOW);
		expect(marketRow(board, 10).group).toBe("with-author");
		expect(marketRow(board, 11).group).toBe("asked");
	});
});

describe("the status strip (PR-04)", () => {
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

	test("with Fixing off the queue says 'switch off' and the live lane is yours, as facts not sentences (review 1.4); with it on the queue is queued; the GitHub read keeps its age", () => {
		const off = stripFactsOf({ switches: { reviewing: false, fixing: false }, fixing, feed: { generatedAt: "", fromCache: false, stale: false, ageMinutes: 1 }, budgetNote: null, pilotRefusal: null });
		expect(off).toEqual(["3 queued · switch off", "1 running (yours)", "GitHub read 1m ago"]);
		const on = stripFactsOf({ switches: { reviewing: false, fixing: true }, fixing, feed: { generatedAt: "", fromCache: true, stale: true, ageMinutes: 42 }, budgetNote: "budget: 2 of 6 reviews today", pilotRefusal: "pilot: cron not parked" });
		expect(on).toEqual(["3 queued", "1 running", "GitHub read 42m ago · may be stale", "budget: 2 of 6 reviews today", "pilot: cron not parked"]);
		/* Two presses count, and the PR numbers stay on their Working rows. */
		const two = stripFactsOf({ switches: { reviewing: false, fixing: false }, fixing: { ...fixing, lanes: [...fixing.lanes, lane(3468, "running", "fixing")] }, feed: null, budgetNote: null, pilotRefusal: null });
		expect(two).toEqual(["3 queued · switch off", "2 running (yours)"]);
		expect(two.join(" ")).not.toContain("#");
	});

	test("the board carries the strip and leaves the footer to the cron", () => {
		const board = computeBoard(region([row(author3467)], { fixing, cronParked: true }), NOW);
		expect(board.strip).toEqual(["3 queued · switch off", "1 running (yours)", "GitHub read 1m ago"]);
		expect(board.status).toEqual(["legacy cron parked"]);
		expect(board.status.join(" ")).not.toContain("Fixing");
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

	test("Brian's own row says its three most urgent facts; the desk's steps keep the rest", () => {
		const own = digest(3467, { author: DEV, authorReasons: ["CR pending"] });
		const ejected: BoardRowFacts = {
			...row(own),
			landing: { state: "OPEN", isDraft: false, mergeable: "MERGEABLE", mergeStateStatus: "BLOCKED", autoMerge: false, queue: null, headSha: own.headSha, checks: { state: "passing", failing: [] }, readAt: "2026-09-11T11:59:30Z" },
		};
		const fixing = { lanes: [{ pr: 3467, title: "PR 3467", branch: "fix/3467", listed: true, live: false, region: "yours" as const, state: "failed" as const, reason: "returned without reporting after one relaunch", folds: [] }], listed: [3467] };
		const board = computeBoard(region([ejected], { fixing }), NOW);
		const yours = board.yours.find((entry) => entry.pr === 3467) as YoursRow;
		expect(yours.glance.word).toBe("dropped from the queue · BLOCKED · failed · CR pending");
		expect(yours.glance.word.split(" · ").length).toBeLessThanOrEqual(4);
		expect(yours.steps.find((step) => step.id === "land")?.facts.map((fact) => fact.text)).toEqual(["dropped from the queue · BLOCKED"]);
		expect(yours.steps.find((step) => step.id === "ci")?.facts.map((fact) => fact.text)).toEqual(["✓ green at head"]);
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
		   the chip (review 1.2); back under Asked you it drops it. */
		expect(muted.glance.word).toBe("muted · asked you · CI + CodeRabbit at head");
		expect(muted.glance.verb).toMatchObject({ kind: "review" });
		const moved = marketRow(computeBoard(region([row(asked3473)], { muted: { "3473": "f".repeat(40) } }), NOW), 3473);
		expect(moved.muted).toBe(false);
		expect(moved.glance.word).toBe("CI + CodeRabbit at head");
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
		expect(tonesOf(mine(1, { landing: { mergeStateStatus: "BLOCKED" } }), true).land).toBe("bad");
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
		["ready, auto merge off", mine(1, { detail: { approvalsAtHead: 1 } }), "ready — press On"],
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
		expect(board.yours.map((entry) => [entry.pr, entry.next])).toEqual([[3260, "rebase onto main — conflict"]]);
		expect("next" in marketRow(board, 3473)).toBe(false);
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
