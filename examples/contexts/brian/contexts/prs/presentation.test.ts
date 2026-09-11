/**
 * The sidebar's PR rows (PR-07): each wears its row's dot — amber where the
 * PR needs Brian, green where something works on it or it is ready to arm,
 * red where a gate of his is broken, hollow otherwise — in the page's own
 * order, so a red PR is findable from the sidebar and "+6 more" hides the
 * least urgent, never the reddest.
 */

import { describe, expect, test } from "bun:test";

import { presentPullRequests, prRowsOf } from "./presentation";
import { drawOf } from "./testing/board";
import { ME, type World } from "./testing/world";

/* A worker's question, a review and a fix under way, a red PR of Brian's,
   one ready to arm, one still waiting for a review, and a market ask. */
const world: World = {
	prs: [
		{ number: 1, author: ME, ci: "green", waitingHours: 2, remembered: { fix: { state: "question", question: "which?" } } },
		{ number: 3, remembered: { review: { sessionId: "sess-3" } } },
		{ number: 5, author: ME, ci: "failing", remembered: { fix: { state: "running" } } },
		{ number: 6, author: ME, ci: "failing", waitingHours: 5 },
		{ number: 7, author: ME, ci: "green", isApproved: true },
		{ number: 9, author: ME, ci: "green", requestedReviewers: ["tiago"] },
		{ number: 10, requestedReviewers: [ME] },
	],
};
const draw = drawOf(world);

describe("the sidebar's PR rows", () => {
	test("the rows come in the page's order, each with its row's dot; the volunteers and Later stay on the page", () => {
		expect(prRowsOf(draw)?.map((row) => [row.number, row.state])).toEqual([
			[10, "needs"],
			[6, "needs"],
			[1, "needs"],
			[3, "working"],
			[5, "working"],
			[7, "working"],
			[9, "resting"],
		]);
	});

	test("the navigation rows the shell draws carry the same state", () => {
		const presented = presentPullRequests({ draw } as Parameters<typeof presentPullRequests>[0]);
		expect(presented.navigation?.rows.map((row) => [row.id, row.state])).toEqual([
			["10", "needs"], ["6", "needs"], ["1", "needs"], ["3", "working"], ["5", "working"], ["7", "working"], ["9", "resting"],
		]);
	});
});

/* The subtitle's last clause is the GitHub read's age (redesign ruling 15):
   `acme/repo · 7 open · read 2m ago`. */
describe("the subtitle", () => {
	const present = (over: object) => presentPullRequests({ draw: { ...draw, ...over } } as Parameters<typeof presentPullRequests>[0]);
	test("repository, the open count, then the read's age when the page has one", () => {
		expect(present({ readAge: 2 * 60_000 }).subtitle).toBe("acme/repo · 7 open · read 2m ago");
		expect(present({ readAge: 10_000 }).subtitle).toBe("acme/repo · 7 open · read just now");
		expect(present({ readAge: null }).subtitle).toBe("acme/repo · 7 open");
	});
});
