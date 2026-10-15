
import { describe, expect, test } from "bun:test";

import { prFilterKey } from "./pr-filters";
import { presentPullRequests, readWord, prNavigationOf } from "./presentation";
import { drawOf } from "./testing/board";
import { departureWord } from "./view-presentation";
import { ME, type World, type WorldPull } from "./testing/world";

const BACKLOG = {
	source: "backlog", publishedAt: 0, items: [],
	index: {
		prefixes: ["THE"],
		projects: [{ id: "namer", name: "Worker namer" }, { id: "inbox", name: "Inbox" }],
		tickets: [{ key: "THE-4932", project: "namer" }, { key: "THE-4933", project: "namer" }, { key: "THE-80", project: "inbox" }],
	},
};
const asked = (number: number, over: Partial<WorldPull>): WorldPull => ({ number, requestedReviewers: [ME], waitingHours: 100 - number, ...over });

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
	const shown = (world: World) => prNavigationOf(drawOf(world))?.map((row) => [row.id, row.state, row.parent ?? null]);

	test("only what needs Brian or runs, in the page's order, each with its row's dot; his PR waiting on a reviewer stays on the page", () => {
		expect(prNavigationOf(draw)?.map((row) => [row.id, row.state])).toEqual([
			["7", "needs"],
			["1", "needs"],
			["10", "needs"],
			["6", "needs"],
			["3", "working"],
			["5", "working"],
		]);
	});

	test("a landed row leaves the sidebar for the page and ⌘K; a held one is amber under Needs you", () => {
		const landed = drawOf({ prs: [
			{ number: 2, author: ME, ci: "failing", remembered: { landing: { by: "fix", land: false, why: "touches the deadline migration" } } },
			{ number: 5, author: ME, ci: "failing", remembered: { fix: { state: "running" } } },
			{ number: 4, author: ME, ci: "running", remembered: { landing: { by: "fix", land: true, why: "one-line version bump, tests green" } } },
			{ number: 8, requestedReviewers: [ME], remembered: { landing: { by: "review", land: true, why: "one finding, already addressed" } } },
			{ number: 7, author: ME, ci: "green", isApproved: true },
		] });
		expect(prNavigationOf(landed)?.map((row) => [row.id, row.state])).toEqual([["7", "needs"], ["2", "needs"], ["5", "working"]]);
		const search = presentPullRequests({ draw: landed } as Parameters<typeof presentPullRequests>[0]).search?.flatMap((section) => section.rows) ?? [];
		expect(search.filter((row) => row.id === "pr:4" || row.id === "pr:8").map((row) => row.target)).toEqual([{ desk: "4" }, { desk: "8" }]);
	});

	test("a PR whose worker's report was refused rides the sidebar under Needs you, amber, though the worker is still on it", () => {
		const refused = drawOf({ prs: [
			{ number: 3, author: ME, ci: "failing", remembered: { refusal: "needs `land`", fix: { state: "running" } } },
			{ number: 5, author: ME, ci: "failing", remembered: { fix: { state: "running" } } },
		] });
		expect(prNavigationOf(refused)?.map((row) => [row.id, row.state])).toEqual([["3", "needs"], ["5", "working"]]);
	});

	test("two shown PRs of one project stand under its row, which opens the PRs filtered to it in its most urgent child's state; a lone one stands alone", () => {
		const filed: World = { backlog: BACKLOG, prs: [
			asked(1, { branch: "brian/the-4932-namer" }),
			{ number: 2, author: ME, branch: "brian/the-4933-stamp", ci: "failing", remembered: { fix: { state: "running" } } },
			asked(3, { branch: "brian/the-80-inbox" }),
			{ number: 4, author: ME, branch: "brian/the-4932-drafts", isDraft: true },
			asked(5, { branch: "fix-flake" }),
		] };
		expect(shown(filed)).toEqual([
			["project:namer", "needs", null],
			["1", "needs", "project:namer"],
			["3", "needs", null],
			["5", "needs", null],
			["2", "working", "project:namer"],
		]);
		const parent = prNavigationOf(drawOf(filed))?.find((row) => row.id === "project:namer");
		expect(parent).toMatchObject({ title: "Worker namer", target: { desk: prFilterKey({ authors: [], statuses: [], projects: ["Worker namer"] }) } });
	});

	test("an idle PR never makes a project row: its one shown sibling stands alone", () => {
		const split: World = { backlog: BACKLOG, prs: [asked(1, { branch: "brian/the-4932-a" }), { number: 2, branch: "brian/the-4933-b", isDraft: true, author: ME }] };
		expect(shown(split)).toEqual([["1", "needs", null]]);
	});

	test("a stack stands as its root; a member that needs Brian or runs nests under its nearest shown base, an idle one stays on the page", () => {
		const stacked: World = { prs: [
			{ number: 10, author: "reviewer-beta", branch: "feat/a", base: "main", ci: "failing" },
			{ number: 11, author: "reviewer-beta", branch: "feat/b", base: "feat/a", requestedReviewers: [ME] },
			{ number: 12, author: "reviewer-beta", branch: "feat/c", base: "feat/b", ci: "failing" },
			{ number: 13, author: "reviewer-beta", branch: "feat/d", base: "feat/c", requestedReviewers: [ME] },
		] };
		expect(shown(stacked)).toEqual([["10", "needs", null], ["11", "needs", "10"], ["13", "needs", "11"]]);
	});

	test("one of his PRs resting with red CI draws broken; with green CI it rests", () => {
		const resting = drawOf({ prs: [
			{ number: 2, author: ME, ci: "failing", isDraft: true },
			{ number: 4, author: ME, ci: "green", isDraft: true },
		] });
		expect(resting.rows.map((row) => [row.number, row.state])).toEqual([[2, "broken"], [4, "resting"]]);
	});

	test("the navigation rows the shell draws are these rows", () => {
		const presented = presentPullRequests({ draw } as Parameters<typeof presentPullRequests>[0]);
		expect(presented.navigation?.rows).toEqual(prNavigationOf(draw) ?? []);
	});
});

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

describe("the search records' status", () => {
	test("keeps the row's plate name while its dot follows its tier: a ready PR of his is Ready to merge, and needs him", () => {
		const presented = presentPullRequests({ draw } as Parameters<typeof presentPullRequests>[0]);
		const pulls = presented.search?.find((section) => section.label === "Pull requests")?.rows ?? [];
		const statusOf = (id: string) => pulls.find((row) => row.id === `pr:${id}`)?.preview?.fields.find((field) => field.label === "Status")?.value;
		expect([statusOf("7"), pulls.find((row) => row.id === "pr:7")?.state]).toEqual(["Ready to merge", "needs"]);
		expect(statusOf("3")).toBe("Working");
		expect(statusOf("10")).toBe("Needs you");
	});
});

describe("the subtitle", () => {
	const present = (over: object) => presentPullRequests({ draw: { ...draw, ...over } } as Parameters<typeof presentPullRequests>[0]);
	test("repository, the open count, then the read's age when the page has one", () => {
		expect(present({ readAge: 2 * 60_000 }).subtitle).toBe("acme/repo · 7 open · read 2m ago");
		expect(present({ readAge: 10_000 }).subtitle).toBe("acme/repo · 7 open · read just now");
		expect(present({ readAge: null }).subtitle).toBe("acme/repo · 7 open");
	});
	test("while reading is paused, the clause names the next read without claiming GitHub is spent", () => {
		const resting = Date.UTC(2026, 8, 14, 19, 14);
		expect(readWord({ readAge: 40 * 60_000, restingUntil: resting }, resting - 60_000)).toEqual(["read 40m ago", "read paused · next read 19:14 UTC"]);
		expect(readWord({ readAge: 40 * 60_000, restingUntil: resting }, resting)).toEqual(["read 40m ago"]);
		expect(readWord({ readAge: 40 * 60_000 }, resting)).toEqual(["read 40m ago"]);
	});
});

describe("where the PR's fixer went", () => {
	test("a move in flight says it moves once its turn ends; one that landed says On worker; a fixer's own reason rides either", () => {
		expect(departureWord({ by: "person", reason: null })).toBe("Sent to Workers — it moves once its turn ends");
		expect(departureWord({ by: "fixer", reason: "the retry loop needs a design call" })).toBe("The fixer sent itself to Workers — it moves once its turn ends · the retry loop needs a design call");
		expect(departureWord({ by: "person", reason: null, left: true })).toBe("On worker");
		expect(departureWord({ by: "fixer", reason: "the retry loop needs a design call", left: true })).toBe("On worker · the retry loop needs a design call");
	});
});
