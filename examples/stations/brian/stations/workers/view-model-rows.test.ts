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
	cloneName,
	doneWord,
	branchChip,
	bubbleOf,
	dotOf,
	IDLE_DAYS,
	askOf,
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
		["a turn told to stop stays on Working until it ends", facts("stopping"), "working"],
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
		["feature/brian/the-4932-review-bot", "brian/the-4932-review-b…"],
		["a/b/c/d", "c/d"],
		["trailing/slash/", "trailing/slash"],
	])("%s → %s", (branch, chip) => {
		expect(branchChip(branch)).toBe(chip);
	});

	/* R3: four lanes on `brian/the-4932-…` repeated the owner four times;
	   Brian's own login goes, anyone else's stays, and the ticket key at
	   the head survives the cap. */
	test.each([
		["brian/fix-wheel", "fix-wheel"],
		["feature/brian/the-4932-review-bot", "the-4932-review-bot"],
		["sam/fix-wheel", "sam/fix-wheel"],
		["brian", "brian"],
		["brian/the-4932-rework-the-pr-reason-lines-and-such", "the-4932-rework-the-pr-…"],
		["sam/the-4932-rework-the-pr-reason-lines", "sam/the-4932-rework-the…"],
	])("%s → %s for brian", (branch, chip) => {
		expect(branchChip(branch, "brian")).toBe(chip);
		expect(branchChip(branch, "brian").length).toBeLessThanOrEqual(24);
	});
});

/* ————— a retained clone's name ————— */

describe("cloneName", () => {
	test.each([
		["Rename the loader", "3f9a2c1e-0b1d-4c2e-9f00-000000000000", "Rename the loader"],
		["interactive", "3f9a2c1e-0b1d-4c2e-9f00-000000000000", "interactive · 3f9a2c1e"],
		["", "8b17d04a-0b1d-4c2e-9f00-000000000000", "interactive · 8b17d04a"],
		["  interactive  ", "c02e77b9-0b1d-4c2e-9f00-000000000000", "interactive · c02e77b9"],
		/* R6: one line — the first sentence, whatever ends it, without its stop. */
		["You are a Sol-xhigh reviewer doing a pre-undraft review. Work READ-ONLY and report.", "s", "You are a Sol-xhigh reviewer doing a pre-undraft review"],
		["Which loader is slow? Find out.", "s", "Which loader is slow"],
		["Load the pr-fix-agent skill\nand run it for PR #3075", "s", "Load the pr-fix-agent skill"],
		["Fix v1.2 of the loader without a stop", "s", "Fix v1.2 of the loader without a stop"],
		[`Replicate ${"and fix ".repeat(12)}the admin-panel delete-user bug`, "s", `${`Replicate ${"and fix ".repeat(12)}the admin-panel delete-user bug`.slice(0, 71).trimEnd()}…`],
	])("%s · %s → %s", (goal, slot, name) => {
		expect(cloneName(goal, slot)).toBe(name);
		expect(cloneName(goal, slot).length).toBeLessThanOrEqual(72);
	});
});

/* ————— the age ————— */

describe("ageOf", () => {
	test.each([
		[0, "0m"],
		[0.25, "15m"],
		[2, "2h"],
		[23, "23h"],
		[24, "1d"],
		[31, "1d"],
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

const row = (slot: string, work: RowWork, over: Partial<WorkerRow> = {}): WorkerRow => {
	const built = {
		slot,
		sessionId: slot,
		name: slot,
		life: "settled" as const,
		work,
		word: "settled",
		lastActiveAt: null,
		hand: null,
		ask: null,
		chips: [],
		branch: null,
		cue: null,
		monitors: null,
		at: null,
		machine: null,
		children: [],
		...over,
	};
	return { ...built, own: built.own ?? { work: built.work, word: built.word } };
};

describe("a Worker that said it is done", () => {
	test("needs Brian, whatever it was doing: the word says done, the PR when it named one, and that the call is his", () => {
		expect(workOf({ life: "settled", state: "returned", lastActiveAt: new Date(NOW).toISOString(), now: NOW, done: { at: "", summary: "Pushed.", pr: 42 } })).toBe("needs");
		expect(workOf({ life: "working", lastActiveAt: new Date(NOW).toISOString(), now: NOW, done: { at: "", summary: "Pushed.", pr: null } })).toBe("needs");
		expect(doneWord({ at: "", summary: "Pushed.", pr: 42 })).toBe("done · PR #42 · your call");
		expect(doneWord({ at: "", summary: "Pushed.", pr: null })).toBe("done · your call");
	});
});

describe("platesOf by folder", () => {
	const filing = (folder: string, place: number) => ({ folder, place, lastSeen: new Date(NOW).toISOString() });
	const child = (slot: string, work: RowWork): WorkerRow => row(slot, work, { life: work === "needs" ? "needs" : "settled", word: work === "needs" ? "needs you" : "settled" });

	test("a filed child is lifted out of its parent's fold into its folder, and the parent speaks for the rest", () => {
		const parent = bubbleOf(row("p", "done", { children: [child("c1", "needs"), child("c2", "needs"), child("c3", "done")] }));
		expect(parent.word).toBe("needs you · 2 of 3");
		const plates = platesOf([parent, row("solo", "done")], "folder", {
			folders: [{ id: "f", label: "Reviews" }],
			filed: { c1: filing("f", 0), solo: filing("f", 1) },
			sort: {},
		});
		expect(plates.map((plate) => [plate.label, plate.rows.map((each) => each.slot)])).toEqual([
			["Reviews", ["c1", "solo"]],
			["Unfiled", ["p"]],
		]);
		const lifted = plates[1]!.rows[0]!;
		expect(lifted.children.map((each) => each.slot)).toEqual(["c2", "c3"]);
		expect(lifted.word).toBe("needs you · 1 of 2");
	});

	test("lifting the only asking child gives the parent its own word back; a grandchild is lifted from wherever it hangs", () => {
		const middle = bubbleOf(row("m", "done", { children: [child("g", "needs")] }));
		const parent = bubbleOf(row("p", "done", { children: [middle] }));
		expect(parent.word).toBe("needs you · 1 of 1");
		const plates = platesOf([parent], "folder", { folders: [{ id: "f", label: "Reviews" }], filed: { g: filing("f", 0) }, sort: {} });
		expect(plates.map((plate) => [plate.label, plate.rows.map((each) => each.slot)])).toEqual([["Reviews", ["g"]], ["Unfiled", ["p"]]]);
		const unfiled = plates[1]!.rows[0]!;
		expect([unfiled.work, unfiled.word]).toEqual(["done", "settled"]);
		expect(unfiled.children[0]!.children).toEqual([]);
	});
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
				row("a", "done", { branch: "feature/brian/x", chips: [{ text: "tend" }, { text: "brian/x", title: "feature/brian/x" }] }),
				row("b", "done", { branch: "hotfix/brian/x", chips: [{ text: "tend" }, { text: "brian/x", title: "hotfix/brian/x" }] }),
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

/* ————— a parent speaks for its children (review 2.4) ————— */

describe("bubbleOf", () => {
	const child = (slot: string, work: RowWork, life: RowLife = "settled"): WorkerRow => row(slot, work, { life, word: life === "needs" ? "needs you" : life });
	/* A middle row built the way `rowOf` builds it: bubbled over its own children first. */
	const middle = bubbleOf(row("c1", "done", { children: [child("g1", "needs", "needs")] }));
	test.each<[string, WorkerRow, RowWork, string]>([
		["a childless row is itself", row("p", "done"), "done", "settled"],
		["settled children leave the parent alone", row("p", "done", { children: [child("c1", "done"), child("c2", "done")] }), "done", "settled"],
		["one asking child bubbles: the parent needs Brian and says the count", row("p", "done", { children: [child("c1", "needs", "needs"), child("c2", "done"), child("c3", "working", "working")] }), "needs", "needs you · 1 of 3"],
		["an idle parent is not idle while a child asks", row("p", "idle", { children: [child("c1", "needs", "needs")] }), "needs", "needs you · 1 of 1"],
		["two asking children count as two", row("p", "done", { children: [child("c1", "needs", "needs"), child("c2", "needs", "needs")] }), "needs", "needs you · 2 of 2"],
		["a working child only annotates: the parent keeps its work and plate", row("p", "done", { children: [child("c1", "working", "working"), child("c2", "done")] }), "done", "settled · 1 working"],
		["a returned parent with two working children", row("p", "done", { life: "returned", word: "returned", children: [child("c1", "working", "working"), child("c2", "working", "working")] }), "done", "returned · 2 working"],
		["a parent that asks itself keeps its own word — its ask comes first", row("p", "needs", { life: "needs", word: "needs you", children: [child("c1", "needs", "needs")] }), "needs", "needs you"],
		["a grandchild's ask climbs one level at a time and is counted once", row("p", "done", { children: [middle, child("c2", "done")] }), "needs", "needs you · 1 of 2"],
	])("%s", (_case, input, work, word) => {
		const out = bubbleOf(input);
		expect([out.work, out.word]).toEqual([work, word]);
		/* The parent's own process is not rewritten (WK-02); the dot is `dotOf`'s. */
		expect(out.life).toBe(input.life);
	});
});

describe("dotOf", () => {
	test.each<[string, RowLife, RowWork, RowLife]>([
		["a settled row filed under Needs you wears amber", "settled", "needs", "needs"],
		["a returned parent with an asking child wears amber", "returned", "needs", "needs"],
		["an ask is amber by its own life", "needs", "needs", "needs"],
		["a broken row keeps its red", "broken", "needs", "broken"],
		["a settled row that is done stays green", "settled", "done", "settled"],
		["a resting row that is idle stays hollow", "resting", "idle", "resting"],
		["a working row is working", "working", "working", "working"],
	])("%s", (_case, life, work, dot) => {
		expect(dotOf({ life, work })).toBe(dot);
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

	test("the lane's own clock decides idle, not the delegation's age; the branch chip is the tail less Brian's login, capped, and the row keeps the whole branch", () => {
		const sessions = [session("spoke", { lastActiveAt: ago(2) }), session("quiet", { lastActiveAt: ago(24 * 6) })];
		const workers = [worker("w-spoke", "spoke"), worker("w-quiet", "quiet")];
		const rows = topRowsOf(screenOf(workers, sessions), workers, sessions, {}, {}, NOW, "brian");
		expect(rows.map((each) => [each.slot, each.life, each.work])).toEqual([
			["w-spoke", "settled", "done"],
			["w-quiet", "settled", "idle"],
		]);
		expect(rows[0]!.chips).toEqual([{ text: "tend" }, { text: "the-4932-review-bot-v0-…", title: "brian/the-4932-review-bot-v0-run-review-prompt" }]);
		expect(rows[0]!.branch).toBe("brian/the-4932-review-bot-v0-run-review-prompt");
	});
	test("a lane whose turn ended in an error is filed under Needs you, red, saying failed — never Done and settled", () => {
		const sessions = [session("failed", { lastActiveAt: ago(1), conversation: { status: "failed", pendingRequests: 0 } })];
		const workers = [worker("w-failed", "failed")];
		const rows = topRowsOf(screenOf(workers, sessions), workers, sessions, {}, {}, NOW, "brian");
		expect(rows.map((each) => [each.life, each.work, each.word, dotOf(each)])).toEqual([["broken", "needs", "failed", "broken"]]);
	});
	test("a background child's ask bubbles to its parent's row: the parent is filed under Needs you and says the count, its own life untouched", () => {
		const parent = session("parent", { lastActiveAt: ago(2) });
		const asks = session("asks", { lastActiveAt: ago(1), conversation: { status: "waiting", pendingRequests: 1, question: "Ship it?" } });
		const quiet = session("quiet", { lastActiveAt: ago(1) });
		const head = worker("w-parent", "parent");
		const children = [
			worker("w-asks", "asks", { role: "background", supervisor: "parent", root: "w-parent", depth: 1 }),
			worker("w-quiet", "quiet", { role: "background", supervisor: "parent", root: "w-parent", depth: 1 }),
		];
		const projection = {
			summary: { live: 0, resting: 0, returned: 0, pending: 0, failed: 0, departed: 0, archived: 0, migratedConversations: 0 },
			groups: [
				{
					head: { kind: "frontline" as const, sessionId: "parent", slot: "w-parent", goal: head.goal },
					members: [head, ...children].map((each) => ({ slot: each.slot, sessionId: each.sessionId, role: each.role, depth: each.depth, status: each.state, goal: each.goal })),
				},
			],
			workers: [head, ...children],
			ungrouped: [],
			cleanupFailures: [],
		};
		const rows = topRowsOf(workersScreen(projection, [parent, asks, quiet]), [head, ...children], [parent, asks, quiet], {}, {}, NOW);
		expect(rows.map((each) => [each.slot, each.life, each.work, each.word])).toEqual([["w-parent", "settled", "needs", "needs you · 1 of 2"]]);
		expect(rows[0]!.children.map((each) => [each.slot, each.work, each.word])).toEqual([
			["w-asks", "needs", "needs you"],
			["w-quiet", "done", "settled"],
		]);
		expect(platesOf(rows, "state").map((plate) => plate.label)).toEqual(["Needs you"]);
	});
	test("the ask is the row's own (R10): the asking child carries it, the parent it bubbled to does not, and a needs row without a dialog has none", () => {
		const parent = session("parent", { lastActiveAt: ago(2) });
		const asks = session("asks", { lastActiveAt: ago(1), conversation: { status: "waiting", pendingRequests: 1, statusLine: "weighing the two", question: "Ship it?", ask: { requestId: "r1", kind: "select", options: [{ value: "ship", label: "ship" }, { value: "hold", label: "hold" }] } } });
		const head = worker("w-parent", "parent");
		const child = worker("w-asks", "asks", { role: "background", supervisor: "parent", root: "w-parent", depth: 1 });
		const projection = {
			summary: { live: 0, resting: 0, returned: 0, pending: 0, failed: 0, departed: 0, archived: 0, migratedConversations: 0 },
			groups: [
				{
					head: { kind: "frontline" as const, sessionId: "parent", slot: "w-parent", goal: head.goal },
					members: [head, child].map((each) => ({ slot: each.slot, sessionId: each.sessionId, role: each.role, depth: each.depth, status: each.state, goal: each.goal })),
				},
			],
			workers: [head, child],
			ungrouped: [],
			cleanupFailures: [],
		};
		const rows = topRowsOf(workersScreen(projection, [parent, asks]), [head, child], [parent, asks], {}, {}, NOW);
		expect(rows[0]!.work).toBe("needs");
		expect(rows[0]!.ask).toBeNull();
		expect(rows[0]!.children[0]!.ask).toEqual({ kind: "select", options: [{ value: "ship", label: "ship" }, { value: "hold", label: "hold" }], requestId: "r1" });
		/* While an ask stands the row's line is the question, ahead of the
		   agent's own hand (R10): the words to answer, where the answer is. */
		expect(rows[0]!.children[0]!.hand).toBe("Ship it?");
		/* A permission and free text name no options; the question alone, or
		   the shape alone, is no ask the row can take. */
		expect(askOf(session("p", { conversation: { status: "waiting", pendingRequests: 1, question: "Run bun install?", ask: { requestId: "r2", kind: "permission" } } }))).toEqual({ kind: "permission", requestId: "r2" });
		expect(askOf(session("q", { conversation: { status: "waiting", pendingRequests: 1, question: "Which voice?" } }))).toBeNull();
		expect(askOf(session("w", { conversation: { status: "waiting", pendingRequests: 1, ask: { requestId: "r3", kind: "permission" } } }))).toBeNull();
		/* A Worker that said it is done needs Brian with no dialog to answer. */
		const done = worker("w-done", "done", { done: { at: ago(1), summary: "Pushed.", pr: 42 } });
		const doneSession = session("done", { lastActiveAt: ago(1) });
		const doneRows = topRowsOf(screenOf([done], [doneSession]), [done], [doneSession], {}, {}, NOW);
		expect([doneRows[0]!.work, doneRows[0]!.ask]).toEqual(["needs", null]);
	});
	test("an ask on the record (lib/asks) is the row's second line: to Brian it is amber `Asks you` with the question and a Yes/No select, whatever the process says; on a ticket or a thread it is a wait with the place in the word and a reply the row still takes", () => {
		const resting = session("resting", { alive: false, lastActiveAt: ago(1), conversation: { status: "exited", pendingRequests: 0, statusLine: "waiting on Brian" } });
		const waiting = session("waiting", { lastActiveAt: ago(1), conversation: { status: "idle", pendingRequests: 0 } });
		const quiet = session("quiet", { lastActiveAt: ago(1) });
		const workers = [worker("w-resting", "resting"), worker("w-waiting", "waiting"), worker("w-quiet", "quiet")];
		const asks = [
			{ id: "ask:1", from: { kind: "session" as const, id: "resting" }, about: { kind: "ticket", id: "THE-1" }, to: { kind: "you" as const }, question: "Split the migration into two PRs?", kind: "confirm" as const, options: [], askedAt: ago(1), answer: null },
			{ id: "ask:2", from: { kind: "session" as const, id: "waiting" }, about: { kind: "ticket", id: "THE-2" }, to: { kind: "ticket" as const, id: "THE-2" }, question: "CSV or JSON?", kind: "text" as const, options: [], askedAt: ago(1), answer: null },
			{ id: "ask:0", from: { kind: "session" as const, id: "quiet" }, about: null, to: { kind: "you" as const }, question: "Already answered?", kind: "text" as const, options: [], askedAt: ago(2), answer: { by: { kind: "you" as const }, at: ago(1), value: "Yes", confirmed: null, deliveredAt: ago(1), deliveryError: null } },
		];
		const rows = topRowsOf(screenOf(workers, [resting, waiting, quiet]), workers, [resting, waiting, quiet], {}, {}, NOW, null, asks);
		expect(rows.map((each) => [each.slot, each.life, each.work, each.word, each.hand])).toEqual([
			["w-resting", "resting", "needs", "Asks you", "Split the migration into two PRs?"],
			["w-waiting", "settled", "done", "Asked on THE-2", "CSV or JSON?"],
			["w-quiet", "settled", "done", "settled", null],
		]);
		expect(rows[0]!.ask).toEqual({ requestId: "ask:1", kind: "select", options: [{ value: "Yes", label: "Yes" }, { value: "No", label: "No" }] });
		expect(rows[1]!.ask).toEqual({ requestId: "ask:2", kind: "text" });
		expect(rows[2]!.ask).toBeNull();
		expect(dotOf(rows[0]!)).toBe("needs");
		expect(dotOf(rows[1]!)).toBe("settled");
		expect(platesOf(rows, "state").map((plate) => [plate.label, plate.rows.map((row) => row.slot)])).toEqual([["Needs you", ["w-resting"]], ["Done", ["w-waiting", "w-quiet"]]]);
	});
	test("a loose session reads its own clock and its own words", () => {
		const loose = session("loose", { lastActiveAt: ago(24 * 6), conversation: { status: "waiting", pendingRequests: 1, question: "Merge it?" } });
		const rows = topRowsOf(screenOf([], [loose]), [], [loose], {}, {}, NOW);
		expect(rows.map((each) => [each.slot, each.work, each.hand])).toEqual([["session:loose", "needs", "Merge it?"]]);
	});
});
