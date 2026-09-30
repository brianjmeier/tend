/**
 * The sidebar's PR rows (PR-07): each wears its row's dot — amber where the
 * PR needs Brian, green where something works on it or it is ready to arm,
 * red where a gate of his is broken, hollow otherwise — in the page's own
 * order, so a red PR is findable from the sidebar and "+6 more" hides the
 * least urgent, never the reddest.
 */

import { describe, expect, test } from "bun:test";

import { presentPullRequests, readWord, prRowsOf } from "./presentation";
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
		{ number: 9, author: ME, ci: "green", requestedReviewers: ["reviewer-beta"] },
		{ number: 10, requestedReviewers: [ME] },
	],
};
const draw = drawOf(world);

describe("the sidebar's PR rows", () => {
	test("the rows come in the page's order, each with its row's dot; the volunteers and Later stay on the page", () => {
		expect(prRowsOf(draw)?.map((row) => [row.number, row.state])).toEqual([
			[1, "needs"],
			[10, "needs"],
			[6, "needs"],
			[3, "working"],
			[5, "working"],
			[7, "working"],
			[9, "resting"],
		]);
	});

	test("a landed row rides the sidebar after Working, hollow — what the worker just pushed or posted is findable; a held one is amber under Needs you", () => {
		const landed = drawOf({ prs: [
			{ number: 2, author: ME, ci: "failing", remembered: { landing: { by: "fix", land: false, why: "touches the deadline migration" } } },
			{ number: 5, author: ME, ci: "failing", remembered: { fix: { state: "running" } } },
			{ number: 4, author: ME, ci: "running", remembered: { landing: { by: "fix", land: true, why: "one-line version bump, tests green" } } },
			{ number: 8, requestedReviewers: [ME], remembered: { landing: { by: "review", land: true, why: "one finding, already addressed" } } },
			{ number: 7, author: ME, ci: "green", isApproved: true },
		] });
		expect(prRowsOf(landed)?.map((row) => [row.number, row.state])).toEqual([[2, "needs"], [5, "working"], [4, "resting"], [8, "resting"], [7, "working"]]);
	});

	test("a PR whose worker's report was refused rides the sidebar under Needs you, amber, though the worker is still on it", () => {
		const refused = drawOf({ prs: [
			{ number: 3, author: ME, ci: "failing", remembered: { refusal: "needs `land`", fix: { state: "running" } } },
			{ number: 5, author: ME, ci: "failing", remembered: { fix: { state: "running" } } },
		] });
		expect(prRowsOf(refused)?.map((row) => [row.number, row.state])).toEqual([[3, "needs"], [5, "working"]]);
	});

	test("the navigation rows the shell draws carry the same state", () => {
		const presented = presentPullRequests({ draw } as Parameters<typeof presentPullRequests>[0]);
		expect(presented.navigation?.rows.map((row) => [row.id, row.state])).toEqual([
			["1", "needs"], ["10", "needs"], ["6", "needs"], ["3", "working"], ["5", "working"], ["7", "working"], ["9", "resting"],
		]);
	});
});

/* ⌘K's verbs are the presses the row dispatches. Answer is not one: its
   action wants the words, which are typed on the desk the row's own target
   opens (ui-smells, found in the code). */
describe("the search records' verbs", () => {
	test("a red PR of his offers Fix, a market ask Review, a worker's question no verb — the row itself opens the desk", () => {
		const presented = presentPullRequests({ draw } as Parameters<typeof presentPullRequests>[0]);
		const rows = presented.search?.flatMap((section) => section.rows) ?? [];
		const verbsOf = (id: string) => rows.find((row) => row.id === `pr:${id}`)?.verbs?.map((verb) => [verb.label, verb.action]) ?? [];
		expect(verbsOf("6")).toEqual([["Fix", "fix"]]);
		expect(verbsOf("10")).toEqual([["Review", "review"]]);
		expect(verbsOf("1")).toEqual([]);
		expect(rows.find((row) => row.id === "pr:1")?.target).toEqual({ desk: "1" });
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
	test("while GitHub's budget is spent, the clause says so and names the next read in UTC", () => {
		const resting = Date.UTC(2026, 8, 14, 19, 14);
		expect(readWord({ readAge: 40 * 60_000, restingUntil: resting }, resting - 60_000)).toEqual(["read 40m ago", "GitHub budget spent · next read 19:14 UTC"]);
		expect(readWord({ readAge: 40 * 60_000, restingUntil: resting }, resting)).toEqual(["read 40m ago"]);
		expect(readWord({ readAge: 40 * 60_000 }, resting)).toEqual(["read 40m ago"]);
	});
});
