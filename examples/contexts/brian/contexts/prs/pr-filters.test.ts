/**
 * ⌘K lists each pull request once (CK-02) and a category word does not
 * fan out across every row (CK-01). The catalog used to shadow every `pr:`
 * row with a `filter-pr:` twin and to stamp "PR" / "PRs" / "pull requests"
 * on every row's keywords, so "review" returned the board twice and
 * "pull requests" returned all twelve authors.
 */

import { describe, expect, test } from "bun:test";

import { prSearchCatalog, type PrSearchRecord } from "./pr-filters";
import { prAge, prSearchRecords, prStateWord } from "./presentation";
import { boardOf, seenPr } from "./testing/board";
import { ME, type World } from "./testing/world";

const records: readonly PrSearchRecord[] = [
	{ number: 3394, title: "feat(review-bot): summarize threads", author: "alan", status: "Review", keywords: ["review-bot"], fields: [{ label: "Branch", value: "feat/review-bot" }] },
	{ number: 3401, title: "fix(inbox): quiet the badge", author: "REDDITARUN", status: "Fixing" },
	{ number: 3402, title: "chore: bump deps", author: "alan", status: "Review" },
];

/** The palette's own rule (packages/renderer/src/shell/search-match.ts):
 *  every term must occur in the title, the subtitle, or a keyword. */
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
		// A title word reaches exactly the PRs that carry it, not a second copy.
		expect(allRows.filter((row) => matches("review", row)).map((row) => row.id)).toEqual(["pr:3394", "pr:3402", "status:Review"]);
	});

	test("generic words are not keywords", () => {
		for (const row of allRows) {
			const lowered = (row.keywords ?? []).map((keyword) => keyword.toLowerCase());
			expect(lowered).not.toContain("pr");
			expect(lowered).not.toContain("prs");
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

	/* CK-03: the row says its state and age where ⌘K prints them. */
	test("a row carries the author as its subtitle, its state word, dot, age and presses; a record without a word says its plate", () => {
		const [row] = prSearchCatalog([{
			number: 3467, title: "test(dashboard,gru): …", author: "brianjmeier", status: "Market",
			word: "needs volunteers", state: "resting", age: "3h",
			verbs: [{ id: "review", label: "Review", action: "review", input: { pr: 3467 } }],
		}])[0]!.rows;
		expect(row).toMatchObject({ subtitle: "@brianjmeier", word: "needs volunteers", state: "resting", age: "3h" });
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

/* The page's rows into search records (CK-03 / CK-04; redesign ruling 24):
   one fact for the state — the row's own word, `needs you` under Needs
   you, else the headline's first fact — the dot from the row's tone, the
   wait as an age, the presses as verbs, the plate as the status facet, and
   the fact card's Next · Landing · Stack as fields. */
describe("prSearchRecords", () => {
	const world: World = {
		prs: [
			{ number: 1, author: ME, ci: "green", waitingHours: 0.5, remembered: { fix: { state: "unanswered" } } },
			{ number: 2, author: "c", waitingHours: 3, remembered: { review: { sessionId: "sess-2" } } },
			{ number: 3, author: ME, ci: "green", reviewBot: "pending", waitingHours: 50, remembered: { fix: { state: "running" } } },
			{ number: 6, author: ME, ci: "failing", hasConflicts: true, changesRequestedBy: ["alanpog"], branch: "b/6", base: "main", waitingHours: 28 },
			{ number: 7, author: ME, ci: "green", approvals: 1, branch: "b/7", base: "b/6", waitingHours: 26 },
			{ number: 4, author: "d", needsVolunteer: true, isReviewable: true, waitingHours: 30 },
			{ number: 8, author: "d", requestedReviewers: [ME], isReviewable: true, waitingHours: 31 },
			{ number: 5, author: "e", isDraft: true },
		],
	};
	const records = prSearchRecords(boardOf(world));
	const of = (pr: number) => records.find((record) => record.number === pr)!;
	const headlineOf = (pr: number) => seenPr(world, pr).headline;

	test("the state is the row's own word (ruling 24): `needs you` under Needs you, the headline's first fact elsewhere, never the plate's label nor the compound", () => {
		expect(of(1).word).toBe("needs you");
		expect(of(8).word).toBe("needs you");
		expect(of(6).word).toBe("needs you");
		expect(of(2).word).toBe(headlineOf(2).split(" · ")[0]);
		expect(of(3).word).toBe("fixing");
		expect(of(7).word).toBe("ready to merge");
		/* Under Volunteers the word is the fact, never `needs volunteers`; a
		   row with nothing to say has no word — the catalog prints its plate. */
		expect(of(4).word).toBe("CI + CodeRabbit at head");
		expect(of(5).word).toBeUndefined();
		expect(prStateWord({ pr: 9, group: "asked" })).toBeUndefined();
		expect(prStateWord({ pr: 9, plate: "needsYou" })).toBe("needs you");
		expect(prSearchCatalog(records)[0]!.rows.find((row) => row.id === "pr:5")?.word).toBe("Later");
	});

	test("the status facet is the plate (the five of ruling 1), whatever list the row came on", () => {
		expect(records.map((record) => [record.number, record.status])).toEqual([
			[1, "Needs you"], [2, "Working"], [3, "Working"], [6, "Needs you"], [7, "Yours"], [8, "Needs you"], [4, "Volunteers"], [5, "Later"],
		]);
		expect(prSearchCatalog(records)[1]!.rows.filter((row) => row.id.startsWith("status:")).map((row) => row.id)).toEqual([
			"status:Later", "status:Needs you", "status:Volunteers", "status:Working", "status:Yours",
		]);
	});

	test("the fact card leads with Next, the landing bar as text and the stack, where the row carries them (ruling 24)", () => {
		const card = (pr: number) => prSearchCatalog(records, "acme/repo")[0]!.rows.find((row) => row.id === `pr:${pr}`)?.preview?.fields.map((field) => [field.label, field.value]);
		expect(card(6)).toEqual([
			["Next", "rebase onto main — conflict"],
			["Landing", "CI ✕ · Review ✕ · Rebase ✕ · Land ○"],
			["Stack", "#7 on top"],
			["Review", "rebase onto main — conflict"],
			["Author", "@brian"],
			["Status", "Needs you"],
			["Repository", "acme/repo"],
		]);
		expect(card(7)?.slice(0, 3)).toEqual([
			["Next", "ready to merge"],
			["Landing", "CI ✓ · Review ✓ · Rebase ✓ · Land ✓"],
			["Stack", "lands after #6"],
		]);
		/* A market row carries no Next and no bar (ruling 12). */
		expect(card(8)?.map(([label]) => label)).toEqual(["Review", "Author", "Status", "Repository"]);
	});

	test("the dot is the sidebar's (stateOf: the row's tone, else the plate's); the age the wait, in minutes, hours, then days", () => {
		expect(records.map((record) => [record.number, record.state])).toEqual([[1, "broken"], [2, "working"], [3, "working"], [6, "broken"], [7, "working"], [8, "needs"], [4, "resting"], [5, "resting"]]);
		/* Days from 24h (ruling 11): the 30-hour wait is '1d', not '30h'. */
		expect(records.map((record) => record.age)).toEqual(["30m", "3h", "2d", "1d", "1d", "1d", "1d", "1h"]);
		expect(prAge(null)).toBeUndefined();
		expect(prAge(0)).toBeUndefined();
	});

	test("the row's presses are its verbs, as the page decided them", () => {
		expect(of(3).verbs).toEqual([{ id: "stop-fixing", label: "Stop fixing", action: "stop-fixing", input: { pr: 3 } }]);
		expect(of(1).verbs).toEqual([{ id: "fix-again", label: "Watch again", action: "watch", input: { pr: 1 } }]);
		expect(of(2).verbs).toEqual([]);
	});
});
