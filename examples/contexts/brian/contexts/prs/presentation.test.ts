/**
 * The sidebar's PR rows (PR-07): each wears its glance's dot — red where the
 * board's glance is red, amber where amber, green where something lives on
 * it, the plate's state where the glance says nothing — in the board's own
 * order, so a red PR is findable from the sidebar and "+6 more" hides the
 * least urgent, never the reddest.
 */

import { describe, expect, test } from "bun:test";

import { presentPullRequests, prRowsOf, stateOf } from "./presentation";

const line = (pr: number, dot: "live" | "warn" | "bad" | null, title = `PR ${pr}`) => ({ pr, title, glance: { word: "", dot } });
const board = {
	yourCall: [line(1, "warn"), line(2, "bad")],
	reviewing: [line(3, "live"), line(4, null)],
	fixing: [line(5, "live")],
	yours: [line(6, "bad"), line(7, null), line(8, "live"), line(9, "warn")],
	market: [line(10, "bad")],
	draftPrs: [],
};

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

	test("the rows come in the board's order, each with its glance's dot; the market stays on the page", () => {
		expect(prRowsOf(board)?.map((row) => [row.number, row.state])).toEqual([
			[1, "needs"],
			[2, "broken"],
			[3, "working"],
			[4, "working"],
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
			["1", "needs"], ["2", "broken"], ["3", "working"], ["4", "working"], ["5", "working"], ["6", "broken"], ["7", "resting"], ["8", "working"], ["9", "needs"],
		]);
	});
});

/* The subtitle's last clause is the GitHub read's age (redesign ruling 15):
   `acme/repo · 10 open · read 2m ago` — the strip that printed it is cut. */
describe("the subtitle", () => {
	const present = (draw: object) => presentPullRequests({ draw } as Parameters<typeof presentPullRequests>[0]);
	test("repository, the open count, then the read's age when the board has one", () => {
		expect(present({ ...board, repository: "acme/repo", readAge: "2m ago" }).subtitle).toBe("acme/repo · 10 open · read 2m ago");
		expect(present({ ...board, repository: "acme/repo", readAge: "42m ago · may be stale" }).subtitle).toBe("acme/repo · 10 open · read 42m ago · may be stale");
		expect(present({ ...board, repository: "acme/repo", readAge: null }).subtitle).toBe("acme/repo · 10 open");
	});
});
