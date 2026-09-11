/**
 * The Workers rows' second facet (WK-01, WK-04, PR-07): `work` says what a
 * row means to Brian where `life` only says what the process is doing; the
 * plates fold by it; the second line is the agent's own words in a fixed
 * order; the branch chip stops repeating a long prefix; and an age says
 * days from 36 hours. Every rule here is pure, so every rule is a table.
 */

import { describe, expect, test } from "bun:test";

import type { WorkerSummary } from "./controller";
import type { ScreenSession } from "./view-model";
import {
	ageOf,
	branchChip,
	IDLE_DAYS,
	lineOf,
	platesOf,
	topRowsOf,
	workOf,
	type RowLife,
	type RowWork,
	type WorkerRow,
	type WorkFacts,
} from "./view-model-rows";
import { workersScreen } from "./view-model";

const NOW = Date.parse("2026-09-11T12:00:00Z");
const ago = (hours: number): string => new Date(NOW - hours * 3_600_000).toISOString();

/* ————— the work facet ————— */

describe("workOf", () => {
	const facts = (life: RowLife, over: Partial<WorkFacts> = {}): WorkFacts => ({ life, lastActiveAt: ago(1), now: NOW, ...over });

	test.each<[string, WorkFacts, RowWork]>([
		["an open ask needs Brian", facts("needs"), "needs"],
		["a launch that failed needs Brian", facts("broken"), "needs"],
		["a running conversation is working", facts("working"), "working"],
		["a queued launch is working", facts("queued"), "working"],
		["a settled lane the assistant closed is done", facts("settled", { lastSpeaker: "assistant" }), "done"],
		["a settled lane with an unread instruction from the user needs Brian", facts("settled", { lastSpeaker: "user" }), "needs"],
		["a settled lane whose tail the wire does not carry is done", facts("settled"), "done"],
		["a returned Worker is done", facts("returned", { state: "returned" }), "done"],
		["a returned Worker is done whoever spoke last", facts("returned", { state: "returned", lastSpeaker: "user" }), "done"],
		["a departed session is done", facts("gone"), "done"],
		["an exited lane is done inside the idle window", facts("resting", { lastActiveAt: ago(24 * (IDLE_DAYS - 1)) }), "done"],
		[`a settled lane quiet for ${IDLE_DAYS} days is idle`, facts("settled", { lastActiveAt: ago(24 * IDLE_DAYS) }), "idle"],
		["an exited lane quiet for a week is idle", facts("resting", { lastActiveAt: ago(24 * 7) }), "idle"],
		["a returned Worker left for a week is idle", facts("returned", { state: "returned", lastActiveAt: ago(24 * 8) }), "idle"],
		["an ask left for a week still needs Brian", facts("needs", { lastActiveAt: ago(24 * 8) }), "needs"],
		["a run that started a week ago is still working", facts("working", { lastActiveAt: ago(24 * 8) }), "working"],
		["a lane with no clock is not idle", facts("settled", { lastActiveAt: null }), "done"],
	])("%s", (_case, input, expected) => {
		expect(workOf(input)).toBe(expected);
	});
});

/* ————— the second line ————— */

describe("lineOf", () => {
	const session = (conversation: ScreenSession["conversation"]): ScreenSession => ({ id: "s", conversation });
	const worker = (summary: string): WorkerSummary =>
		({ slot: "w", sessionId: "s", role: "background", origin: { kind: "user" }, supervisor: null, root: "w", depth: 0, goal: "g", state: "returned", outcome: { at: ago(1), summary } }) as WorkerSummary;

	test("the agent's hand comes first, as written", () => {
		expect(lineOf(session({ status: "waiting", pendingRequests: 1, statusLine: "reviewing PR #3457. Two findings so far", question: "Post the review?" }), worker("Done."))).toBe(
			"reviewing PR #3457. Two findings so far",
		);
	});
	test("without a hand, what the agent is asking", () => {
		expect(lineOf(session({ status: "waiting", pendingRequests: 1, statusLine: "  ", question: "Which schema should the migration target?" }), worker("Done."))).toBe(
			"Which schema should the migration target?",
		);
	});
	test("without either, the report's first sentence, capped", () => {
		expect(lineOf(session({ status: "idle", pendingRequests: 0 }), worker("Upgraded Bun to 1.4.2 across the monorepo. Two lockfile diffs are attached.\nDetails follow."))).toBe(
			"Upgraded Bun to 1.4.2 across the monorepo.",
		);
		const long = `${"A very long first sentence that keeps going ".repeat(4)}until it stops.`;
		const line = lineOf(undefined, worker(long))!;
		expect(line.length).toBeLessThanOrEqual(90);
		expect(line.endsWith("…")).toBe(true);
	});
	test("a version number is not a sentence end", () => {
		expect(lineOf(undefined, worker("Pinned bun 1.4.2 and reran the suite. All green."))).toBe("Pinned bun 1.4.2 and reran the suite.");
	});
	test("nothing said is null, never a line Tend wrote", () => {
		expect(lineOf(session({ status: "idle", pendingRequests: 0 }), undefined)).toBeNull();
		expect(lineOf(undefined, undefined)).toBeNull();
	});
});

/* ————— the branch chip ————— */

describe("branchChip", () => {
	test.each([
		["main", "main"],
		["brian/fix-wheel", "brian/fix-wheel"],
		["feature/brian/the-4932-review-bot", "brian/the-4932-review-bot"],
		["a/b/c/d", "c/d"],
		["trailing/slash/", "trailing/slash"],
	])("%s → %s", (branch, chip) => {
		expect(branchChip(branch)).toBe(chip);
	});
});

/* ————— the age ————— */

describe("ageOf", () => {
	test.each([
		[0, "0m"],
		[0.25, "15m"],
		[2, "2h"],
		[35, "35h"],
		[36, "2d"],
		[37, "2d"],
		[47, "2d"],
		[24 * 8, "8d"],
	])("%s hours ago prints %s", (hours, printed) => {
		expect(ageOf(ago(hours), NOW)).toBe(printed);
	});
	test("no stamp, no age", () => {
		expect(ageOf(null, NOW)).toBe("");
		expect(ageOf("not a date", NOW)).toBe("");
	});
});

/* ————— the plates ————— */

const row = (slot: string, work: RowWork, over: Partial<WorkerRow> = {}): WorkerRow => ({
	slot,
	sessionId: slot,
	name: slot,
	life: "settled",
	work,
	word: "settled",
	hand: null,
	chips: [],
	branch: null,
	cue: null,
	monitors: [],
	at: null,
	machine: null,
	children: [],
	...over,
});

describe("platesOf by state", () => {
	test("folds by work in the fixed order and omits an empty plate", () => {
		const plates = platesOf([row("d1", "done"), row("i1", "idle"), row("w1", "working"), row("d2", "done"), row("n1", "needs")], "state");
		expect(plates.map((plate) => [plate.label, plate.work, plate.rows.map((each) => each.slot)])).toEqual([
			["Needs you", "needs", ["n1"]],
			["Working", "working", ["w1"]],
			["Done", "done", ["d1", "d2"]],
			["Idle", "idle", ["i1"]],
		]);
	});
	test("By branch folds on the whole branch, not the chip", () => {
		const plates = platesOf(
			[
				row("a", "done", { branch: "feature/brian/x", chips: ["tend", "brian/x"] }),
				row("b", "done", { branch: "hotfix/brian/x", chips: ["tend", "brian/x"] }),
				row("c", "done"),
			],
			"branch",
		);
		expect(plates.map((plate) => [plate.label, plate.rows.map((each) => each.slot)])).toEqual([
			["feature/brian/x", ["a"]],
			["hotfix/brian/x", ["b"]],
			["No branch", ["c"]],
		]);
	});
});

/* ————— the rows, end to end over a screen ————— */

describe("topRowsOf", () => {
	const session = (id: string, over: Partial<ScreenSession> = {}): ScreenSession => ({
		id,
		displayName: `Goal ${id}`,
		alive: true,
		machine: "local",
		createdAt: ago(24 * 9),
		conversation: { status: "idle", pendingRequests: 0 },
		...over,
	});
	const worker = (slot: string, sessionId: string, over: Partial<WorkerSummary> = {}): WorkerSummary => ({
		slot,
		workerId: slot,
		sessionId,
		role: "frontline",
		origin: { kind: "user" },
		supervisor: null,
		root: slot,
		depth: 0,
		goal: `Goal ${sessionId}`,
		state: "running",
		createdAt: ago(24 * 9),
		workspace: { mode: "isolated", cwd: "/clones/x", repository: "tend", branch: "brian/the-4932-review-bot-v0-run-review-prompt" },
		...over,
	});
	const screenOf = (workers: WorkerSummary[], sessions: ScreenSession[]) => {
		const projection = {
			summary: { live: 0, resting: 0, returned: 0, pending: 0, failed: 0, departed: 0, archived: 0, migratedConversations: 0 },
			groups: workers.map((each) => ({
				head: { kind: "frontline" as const, sessionId: each.sessionId, slot: each.slot, goal: each.goal },
				members: [{ slot: each.slot, sessionId: each.sessionId, role: each.role, depth: 0, status: each.state, goal: each.goal }],
			})),
			workers,
			ungrouped: [],
			cleanupFailures: [],
		};
		return workersScreen(projection, sessions);
	};

	test("the lane's own clock decides idle, not the delegation's age; the branch chip is the tail and the row keeps the whole branch", () => {
		const sessions = [session("spoke", { lastActiveAt: ago(2) }), session("quiet", { lastActiveAt: ago(24 * 6) })];
		const workers = [worker("w-spoke", "spoke"), worker("w-quiet", "quiet")];
		const rows = topRowsOf(screenOf(workers, sessions), workers, sessions, {}, {}, NOW);
		expect(rows.map((each) => [each.slot, each.life, each.work])).toEqual([
			["w-spoke", "settled", "done"],
			["w-quiet", "settled", "idle"],
		]);
		expect(rows[0]!.chips).toEqual(["tend", "brian/the-4932-review-bot-v0-run-review-prompt"]);
		expect(rows[0]!.branch).toBe("brian/the-4932-review-bot-v0-run-review-prompt");
	});
	test("a loose session reads its own clock and its own words", () => {
		const loose = session("loose", { lastActiveAt: ago(24 * 6), conversation: { status: "waiting", pendingRequests: 1, question: "Merge it?" } });
		const rows = topRowsOf(screenOf([], [loose]), [], [loose], {}, {}, NOW);
		expect(rows.map((each) => [each.slot, each.work, each.hand])).toEqual([["session:loose", "needs", "Merge it?"]]);
	});
});
