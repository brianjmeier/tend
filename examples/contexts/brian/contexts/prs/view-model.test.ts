/**
 * The board's own helpers: the switches' facts, the read age, the ranked
 * glance, the report card, the diagnosis age and the step facts — what the
 * page says beside the rows. The rows themselves — which plate, which
 * headline, which press, what next — are `page.test.ts`, phrased over the
 * world.
 */

import { describe, expect, test } from "bun:test";

import type { FixLane, FixLastReport } from "./internal/fix-runtime";
import type { PrDetail } from "./internal/pr-detail";
import type { DigestPr } from "./internal/review-digest";
import type { LedgerEntry } from "./internal/review-ledger";
import { ageWord, computeBoard, elapsedOf, glanceWord, landingStateOf, lineFactsOf, marketVerbFor, nextStepOf, readAgeOf, reviewedWord, staleFactAgeHours, stepsOf, switchFactsOf, type BoardRowFacts, type GlanceFact, type LandingFacts, type MarketRow, type PrsRegion, type YoursRow } from "./view-model";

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

describe("the market's words", () => {
	test("a prior review is said on the row, not folded into the verb: the SHA it covered, and whether the head moved", () => {
		const moved = "a".repeat(40);
		expect(reviewedWord(ledger(moved), "b".repeat(40))).toBe("you reviewed aaaaaaa · head moved");
		expect(reviewedWord(ledger(moved), moved)).toBe("you reviewed aaaaaaa");
		expect(reviewedWord(ledger(null), moved)).toBeNull();
		expect(reviewedWord(null, moved)).toBeNull();
		expect(marketVerbFor("with-author", 1)).toEqual({ kind: "open", label: "Open" });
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

	test("the line drops the CI glyph and a bare colour word wherever they stand once the mark says it", () => {
		expect(lineFactsOf("changes requested · @tiago · conflict · ✕ lint", true)).toEqual(["changes requested", "@tiago", "conflict"]);
		expect(lineFactsOf("watched · ✕ lint · queue 2", true)).toEqual(["watched", "lint", "queue 2"]);
		expect(lineFactsOf("watched · ✓ green", true)).toEqual(["watched"]);
		expect(lineFactsOf("◐ running · watched", false)).toEqual(["◐ running", "watched"]);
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

describe("the step ledger's facts (PR-05)", () => {
	test("beside the failing check the step says how much of CI is green, when the read counted every check", () => {
		const counted = mine(3075, { detail: { checks: { state: "failing", failing: ["ADR Approval Gate"] } }, landing: { checks: { state: "failing", failing: ["ADR Approval Gate"], total: 13, passed: 12 }, readAt: "2026-09-11T11:59:30Z" } });
		expect(factsOf(counted, "ci")).toEqual(["✕ ADR Approval Gate", "12 of 13 green"]);
		/* The digest's rolled-up state names no counts; the step says none. */
		expect(factsOf(mine(1, { detail: { checks: { state: "failing", failing: ["lint"] } } }), "ci")).toEqual(["✕ lint"]);
	});

	test("a lane on a PR that could land now says so without offering a press it does not have; nothing judged says nothing", () => {
		const nextOf = (facts: BoardRowFacts, hasLane = false) => nextStepOf(facts, landingStateOf(facts, hasLane), NOW);
		expect(nextOf(mine(1, { detail: { approvalsAtHead: 1 } }), true)).toBe("ready to merge");
		expect(nextOf(mine(1, { landing: null }))).toBeNull();
		expect(nextOf(mine(1, { landing: { state: "MERGED" } }))).toBeNull();
	});

	test("a fix lane on a PR the queue never held says auto merge is off — never \"dropped from the queue\" (B2.c)", () => {
		expect(factsOf(mine(3439, { landing: { mergeStateStatus: "BLOCKED" } }), "land")).toEqual(["auto merge off"]);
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
