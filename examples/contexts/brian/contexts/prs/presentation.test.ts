/**
 * The sidebar's PR rows (PR-07): each wears its glance's dot — red where the
 * board's glance is red, amber where amber, green where something lives on
 * it, the plate's state where the glance says nothing — in the board's own
 * order, so a red PR is findable from the sidebar and "+6 more" hides the
 * least urgent, never the reddest.
 */

import { describe, expect, test } from "bun:test";

import { presentPullRequests, prRowsOf, stateOf } from "./presentation";
import { boardOf } from "./testing/board";
import { ME, type World } from "./testing/world";

/* A worker's question, a stop without a report, a review and a fix under
   way, a red PR of Brian's, one GitHub has said nothing about, one he is
   talking to, one waiting on the review bot, and a market ask. */
const world: World = {
	prs: [
		{ number: 1, author: ME, ci: "green", remembered: { fix: { state: "question", question: "which?" } } },
		{ number: 2, author: ME, ci: "green", remembered: { fix: { state: "unanswered" } } },
		{ number: 3, remembered: { review: { sessionId: "sess-3" } } },
		{ number: 5, author: ME, ci: "green", remembered: { fix: { state: "running" } } },
		{ number: 6, author: ME, ci: "failing" },
		{ number: 7, author: ME, ci: "unknown" },
		{ number: 8, author: ME, ci: "green", remembered: { hand: "hand-8" } },
		{ number: 9, author: ME, ci: "green", reviewBot: "pending" },
		{ number: 10, requestedReviewers: [ME] },
	],
};
const board = boardOf(world);

describe("the sidebar's PR rows", () => {
	test.each<[Parameters<typeof stateOf>[0], Parameters<typeof stateOf>[1], ReturnType<typeof stateOf>]>([
		["bad", "resting", "broken"],
		["warn", "resting", "needs"],
		["live", "resting", "working"],
		[null, "resting", "resting"],
		[undefined, "working", "working"],
		[null, "needs", "needs"],
	])("a %s glance on a %s plate is %s", (dot, plate, state) => {
		expect(stateOf(dot, plate)).toBe(state);
	});

	test("the rows come in the page's order, each with its row's dot; the market stays on the page", () => {
		expect(prRowsOf(board)?.map((row) => [row.number, row.state])).toEqual([
			[1, "needs"],
			[2, "broken"],
			[3, "working"],
			[5, "working"],
			[6, "broken"],
			[7, "resting"],
			[8, "working"],
			[9, "needs"],
		]);
	});

	test("the navigation rows the shell draws carry the same state", () => {
		const presented = presentPullRequests({ draw: board } as Parameters<typeof presentPullRequests>[0]);
		expect(presented.navigation?.rows.map((row) => [row.id, row.state])).toEqual([
			["1", "needs"], ["2", "broken"], ["3", "working"], ["5", "working"], ["6", "broken"], ["7", "resting"], ["8", "working"], ["9", "needs"],
		]);
	});
});

/* The subtitle's last clause is the GitHub read's age (redesign ruling 15):
   `acme/repo · 10 open · read 2m ago` — the strip that printed it is cut. */
describe("the subtitle", () => {
	const present = (draw: object) => presentPullRequests({ draw } as Parameters<typeof presentPullRequests>[0]);
	test("repository, the open count, then the read's age when the board has one", () => {
		expect(present({ ...board, repository: "acme/repo", readAge: "2m ago" }).subtitle).toBe("acme/repo · 9 open · read 2m ago");
		expect(present({ ...board, repository: "acme/repo", readAge: "42m ago · may be stale" }).subtitle).toBe("acme/repo · 9 open · read 42m ago · may be stale");
		expect(present({ ...board, repository: "acme/repo", readAge: null }).subtitle).toBe("acme/repo · 9 open");
	});
});
