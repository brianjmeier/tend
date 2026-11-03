
import { describe, expect, test } from "bun:test";

import { EMPTY_FILTER, type Filter, matchFilter } from "tend/kit";

import { prFilterKey, prFiltersFromKey, prSearchCatalog, type PrFilters, type PrSearchRecord } from "./pr-filters";
import { filterOfPrFilters, prsFilter } from "./pr-filter-adapter";
import { prAge, prSearchRecords, prStateWord } from "./presentation";
import { rowsOf as worldRowsOf } from "./testing/board";
import { ME, type World } from "./testing/world";

const records: readonly PrSearchRecord[] = [
	{ number: 3394, title: "feat(review-bot): summarize threads", author: "alan", status: "Review", keywords: ["review-bot"], fields: [{ label: "Branch", value: "feat/review-bot" }] },
	{ number: 3401, title: "fix(inbox): quiet the badge", author: "REDDITARUN", status: "Fixing" },
	{ number: 3402, title: "chore: bump deps", author: "alan", status: "Review" },
];

const clean = (text: string): string => text.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[@#]/g, "");
const matches = (query: string, row: { title: string; subtitle?: string; keywords?: readonly string[] }): boolean => {
	const haystack = clean([row.title, row.subtitle ?? "", ...(row.keywords ?? [])].join("\n"));
	return clean(query).trim().split(/\s+/).every((term) => haystack.includes(term));
};

const sections = prSearchCatalog(records, "acme/repo");
const allRows = sections.flatMap((section) => section.rows);
const rowsOf = (label: string) => sections.find((section) => section.label === label)?.rows ?? [];

describe("prSearchCatalog", () => {
	test("each pull request appears once — no filter-pr twin", () => {
		expect(allRows.filter((row) => row.id.startsWith("filter-pr:"))).toEqual([]);
		expect(rowsOf("Pull requests").map((row) => row.id)).toEqual(["pr:3394", "pr:3401", "pr:3402"]);
		expect(allRows.filter((row) => matches("review", row)).map((row) => row.id)).toEqual(["pr:3394", "pr:3402", "status:Review"]);
	});

	test("generic words are not keywords", () => {
		for (const row of allRows) {
			const lowered = (row.keywords ?? []).map((keyword) => keyword.toLowerCase());
			expect(lowered).not.toContain("pr");
			expect(lowered).not.toContain("fixers");
			expect(lowered).not.toContain("pull requests");
		}
	});

	test("'pull requests' reaches the filter row alone, never an author", () => {
		expect(allRows.filter((row) => matches("pull requests", row)).map((row) => row.id)).toEqual(["filters"]);
		const authorRows = rowsOf("PR filters").filter((row) => row.id.startsWith("author:"));
		expect(authorRows.length).toBe(2);
		expect(authorRows.some((row) => matches("pull requests", row))).toBe(false);
	});

	test("PR rows keep what names them: author, repository, own details — and the plate, now that it left the subtitle", () => {
		const row = rowsOf("Pull requests").find((candidate) => candidate.id === "pr:3394")!;
		for (const word of ["alan", "acme/repo", "review-bot", "feat/review-bot", "review"]) expect(matches(word, row)).toBe(true);
	});

	test("a row carries the author as its subtitle, its state word, dot, age and presses; a record without a word says its plate", () => {
		const [row] = prSearchCatalog([{
			number: 3467, title: "test(dashboard,gru): …", author: "example-user", status: "Market",
			word: "needs volunteers", state: "resting", age: "3h",
			verbs: [{ id: "review", label: "Review", action: "review", input: { pr: 3467 } }],
		}])[0]!.rows;
		expect(row).toMatchObject({ subtitle: "@example-user", word: "needs volunteers", state: "resting", age: "3h" });
		expect(row?.verbs).toEqual([{ id: "review", label: "Review", action: "review", input: { pr: 3467 } }]);
		const plain = rowsOf("Pull requests").find((candidate) => candidate.id === "pr:3401");
		expect(plain).toMatchObject({ subtitle: "@REDDITARUN", word: "Fixing" });
		expect(plain?.verbs).toBeUndefined();
		expect(plain?.age).toBeUndefined();
	});

	test("author and status filter rows survive with their own words", () => {
		const filterRows = rowsOf("PR filters");
		expect(filterRows.map((row) => row.id)).toEqual(["filters", "author:REDDITARUN", "author:alan", "status:Fixing", "status:Review"]);
		expect(filterRows.find((row) => row.id === "author:alan")).toMatchObject({ title: "PRs by @alan", subtitle: "Filter by author · 2 PRs", keywords: ["alan", "author"] });
		expect(filterRows.find((row) => row.id === "author:REDDITARUN")?.subtitle).toBe("Filter by author · 1 PR");
		expect(allRows.filter((row) => matches("redditarun", row)).map((row) => row.id)).toEqual(["pr:3401", "author:REDDITARUN"]);
	});
});

describe("prSearchRecords", () => {
	const world: World = {
		prs: [
			{ number: 1, author: ME, ci: "green", waitingHours: 0.5, remembered: { fix: { state: "question", question: "keep both?" } } },
			{ number: 2, author: "c", waitingHours: 3, remembered: { review: { sessionId: "sess-2" } } },
			{ number: 3, author: ME, ci: "failing", waitingHours: 50, remembered: { fix: { state: "running" } } },
			{ number: 6, author: ME, ci: "failing", hasConflicts: true, changesRequestedBy: ["reviewer-alpha"], branch: "b/6", base: "main", waitingHours: 28 },
			{ number: 7, author: ME, ci: "green", isApproved: true, branch: "b/7", base: "b/6", waitingHours: 26 },
			{ number: 4, author: "d", isApprovalShort: true, waitingHours: 30 },
			{ number: 8, author: "d", requestedReviewers: [ME], waitingHours: 31 },
			{ number: 5, author: "e", isDraft: true },
		],
	};
	const records = prSearchRecords(worldRowsOf(world));
	const of = (pr: number) => records.find((record) => record.number === pr)!;

	test("the state is the row's own word (ruling 24): `needs you` under Needs you, the headline's first fact elsewhere, never the plate's label nor the compound", () => {
		expect(of(1).word).toBe("needs you");
		expect(of(8).word).toBe("needs you");
		expect(of(6).word).toBe("needs you");
		expect(of(2).word).toBe("reviewing");
		expect(of(3).word).toBe("fixing");
		expect(of(7).word).toBe("lands after #6");
		expect(of(4).word).toBeUndefined();
		expect(of(5).word).toBe("draft");
		expect(prStateWord({ plate: "volunteers", headline: "" })).toBeUndefined();
		expect(prStateWord({ plate: "needsYou", headline: "asked you" })).toBe("needs you");
		expect(prSearchCatalog(records)[0]!.rows.find((row) => row.id === "pr:4")?.word).toBe("Volunteers");
	});

	test("the status facet is the plate (the five of ruling 1), in the page's order — a stack's child right after its root", () => {
		expect(records.map((record) => [record.number, record.status])).toEqual([
			[1, "Needs you"], [8, "Needs you"], [6, "Needs you"], [7, "Yours"], [2, "Working"], [3, "Working"], [4, "Volunteers"], [5, "Later"],
		]);
		expect(prSearchCatalog(records)[1]!.rows.filter((row) => row.id.startsWith("status:")).map((row) => row.id)).toEqual([
			"status:Later", "status:Needs you", "status:Volunteers", "status:Working", "status:Yours",
		]);
	});

	test("the fact card leads with Next, the landing bar as text and the stack, where the row carries them (ruling 24)", () => {
		const card = (pr: number) => prSearchCatalog(records, "acme/repo")[0]!.rows.find((row) => row.id === `pr:${pr}`)?.preview?.fields.map((field) => [field.label, field.value]);
		expect(card(6)).toEqual([
			["Next", "Rebase · conflict with main"],
			["Landing", "CI ✕ · Review ✕ · Rebase ✕ · Merge ○"],
			["Stack", "#7 on top"],
			["Review", "conflict with main"],
			["Author", "@brian"],
			["Status", "Needs you"],
			["Repository", "acme/repo"],
		]);
		expect(card(7)?.slice(0, 3)).toEqual([
			["Next", "Merge · lands after #6"],
			["Landing", "CI ✓ · Review ✓ · Rebase ✓ · Merge ○"],
			["Stack", "lands after #6"],
		]);
		expect(card(8)?.map(([label]) => label)).toEqual(["Review", "Author", "Status", "Repository"]);
	});

	test("the dot is the sidebar's; the age the wait, in minutes, hours, then days", () => {
		expect(records.map((record) => [record.number, record.state])).toEqual([[1, "needs"], [8, "needs"], [6, "needs"], [7, "resting"], [2, "working"], [3, "working"], [4, "resting"], [5, "resting"]]);
		expect(records.map((record) => record.age)).toEqual(["30m", "1d", "1d", "1d", "3h", "2d", "1d", "1h"]);
		expect(prAge(null)).toBeUndefined();
		expect(prAge(0)).toBeUndefined();
	});

	test("the row's press is its verb, as the page decided it", () => {
		expect(of(3).verbs).toEqual([{ id: "stop", label: "Stop", action: "stop", input: { pr: 3 } }]);
		expect(of(6).verbs).toEqual([{ id: "fix", label: "Fix", action: "fix", input: { pr: 6 } }]);
		expect(of(7).verbs).toEqual([]);
		expect(of(4).verbs).toEqual([]);
	});
});

const NO_FILTERS: PrFilters = { authors: [], statuses: [] };

const keptBy = (rows: readonly PrSearchRecord[], filters: PrFilters, text = ""): number[] => {
	const filter: Filter = { ...(filterOfPrFilters(filters) ?? EMPTY_FILTER), text };
	return rows.filter((row) => matchFilter(prsFilter(rows), filter, row)).map((row) => row.number);
};

describe("PR matching through the library adapter", () => {
	test("an author matches whatever its case, a status and a PR number exactly, and facets narrow together", () => {
		expect(keptBy(records, { authors: ["redditarun"], statuses: [] })).toEqual([3401]);
		expect(keptBy(records, { authors: ["alan"], statuses: [] })).toEqual([3394, 3402]);
		expect(keptBy(records, { authors: [], statuses: ["Review"] })).toEqual([3394, 3402]);
		expect(keptBy(records, { authors: ["alan"], statuses: ["Fixing"] })).toEqual([]);
		expect(keptBy(records, { authors: [], statuses: [], prs: [3401, 3402] })).toEqual([3401, 3402]);
		expect(keptBy(records, NO_FILTERS)).toEqual([3394, 3401, 3402]);
	});

	test("the text query searches every PR field, folding case, accents, @ and #", () => {
		expect(keptBy(records, NO_FILTERS, "feat/review-bot")).toEqual([3394]);
		expect(keptBy(records, NO_FILTERS, "#3401")).toEqual([3401]);
		expect(keptBy(records, NO_FILTERS, "@Alan bump")).toEqual([3402]);
		expect(keptBy(records, NO_FILTERS, "QUIËT badge")).toEqual([3401]);
		expect(keptBy(records, { authors: ["alan"], statuses: [] }, "review")).toEqual([3394, 3402]);
		expect(keptBy(records, NO_FILTERS, "nowhere")).toEqual([]);
	});
});

describe("the project facet", () => {
	const inProjects: readonly PrSearchRecord[] = [
		{ number: 1, title: "Namer finds the ticket", author: "alan", status: "Needs you", project: "Worker namer" },
		{ number: 2, title: "Namer: stamp the key", author: "brian", status: "Working", project: "Worker namer" },
		{ number: 3, title: "Shared inbox lib", author: "alan", status: "Needs you", project: "Inbox" },
		{ number: 4, title: "Bump bun", author: "alan", status: "Yours" },
	];

	test("a project round-trips through the filter desk's key, beside author and status", () => {
		const key = prFilterKey({ authors: ["alan"], statuses: [], projects: ["Worker namer"] });
		expect(key).toBe("filters?author=alan&project=Worker+namer");
		expect(prFiltersFromKey(key)).toEqual({ authors: ["alan"], statuses: [], projects: ["Worker namer"] });
		expect(prFiltersFromKey("filters?project=")).toEqual({ authors: [], statuses: [] });
	});

	test("it keeps only the PRs in the chosen projects; a PR with no project never matches one", () => {
		const kept = (projects: string[]) => keptBy(inProjects, { authors: [], statuses: [], projects });
		expect(kept(["Worker namer"])).toEqual([1, 2]);
		expect(kept(["Worker namer", "Inbox"])).toEqual([1, 2, 3]);
		expect(kept([])).toEqual([1, 2, 3, 4]);
		expect(keptBy(inProjects, NO_FILTERS, "inbox")).toEqual([3]);
	});

	test("⌘K offers each project as a filter, and finds a PR by its project", () => {
		const catalog = prSearchCatalog(inProjects);
		const filterRows = catalog[1]!.rows;
		expect(filterRows.find((row) => row.id === "project:Worker namer")).toMatchObject({ title: "PRs in Worker namer", subtitle: "Filter by project · 2 PRs", target: { desk: "filters?project=Worker+namer" } });
		const shown = catalog[0]!.rows;
		expect(shown.filter((row) => matches("inbox", row)).map((row) => row.id)).toEqual(["pr:3"]);
		expect(shown.find((row) => row.id === "pr:3")?.preview?.fields).toContainEqual({ label: "Project", value: "Inbox" });
	});

	test("a record carries its row's resolved project", () => {
		const records = prSearchRecords(worldRowsOf({
			backlog: { source: "backlog", publishedAt: 0, items: [], index: { prefixes: ["THE"], projects: [{ id: "inbox", name: "Inbox" }], tickets: [{ key: "THE-80", project: "inbox" }] } },
			prs: [{ number: 1, branch: "brian/the-80-shared-inbox" }, { number: 2, branch: "fix-flake" }],
		}));
		expect(records.map((record) => [record.number, record.project])).toEqual([[1, "Inbox"], [2, undefined]]);
	});
});
