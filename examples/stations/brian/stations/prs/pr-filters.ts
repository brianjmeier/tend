import type { StationSearchSection, StationSearchVerb, LifeState } from "tend/kit";
import { matchSearchFields, type SearchField } from "./lib/search-fields";
import { searchText as prSearchText } from "./lib/search-fields";
import { countWord } from "./lib/text";

export type PrFilters = { readonly authors: readonly string[]; readonly statuses: readonly string[]; readonly prs?: readonly number[] };
export const NO_PR_FILTERS: PrFilters = { authors: [], statuses: [] };

export type PrSearchRecord = {
	readonly number: number;
	readonly title: string;
	readonly author: string;
	/** The plate the row files under (Needs you · Working · Yours · Market · Drafts). */
	readonly status: string;
	readonly summary?: string;
	readonly keywords?: readonly string[];
	readonly fields?: readonly SearchField[];
	/** The row's state in one fact (CK-03): a market row's obligation
	 *  ('needs volunteers'), otherwise the glance's first fact. Absent, the
	 *  plate stands in. */
	readonly word?: string;
	/** The dot's state, from the glance's tone. */
	readonly state?: LifeState;
	/** How long the PR has waited, as rows print ages ('3h' · '2d'). */
	readonly age?: string;
	/** The presses the board row offers now (CK-04), for ⌘K's Verbs over
	 *  this PR's desk. */
	readonly verbs?: readonly StationSearchVerb[];
};

/** The station names the fields; matching and category discovery stay generic. */
export const prSearchFields = (row: PrSearchRecord): readonly SearchField[] => [
	{ label: "PR number", value: String(row.number) },
	{ label: "Title", value: row.title },
	{ label: "Author", value: row.author },
	{ label: "Status", value: row.status },
	...(row.summary ? [{ label: "Review", value: row.summary }] : []),
	...(row.fields ?? []),
	...(row.keywords ?? []).map(value => ({ label: "Details", value })),
];

const unique = (values: readonly string[]): string[] => [...new Set(values)].sort();

/** These destinations belong to the PR view. Core treats the key as opaque. */
export const prFilterKey = (filters: PrFilters): string => {
	const params = new URLSearchParams();
	for (const author of unique(filters.authors)) params.append("author", author);
	for (const status of unique(filters.statuses)) params.append("status", status);
	for (const number of [...new Set(filters.prs ?? [])].sort((a, b) => a - b)) params.append("pr", String(number));
	return params.size === 0 ? "filters" : `filters?${params}`;
};

export const prFiltersFromKey = (key: string): PrFilters | null => {
	if (key !== "filters" && !key.startsWith("filters?")) return null;
	const params = new URLSearchParams(key.slice("filters?".length));
	const prs = [...new Set(params.getAll("pr").filter(value => /^[1-9]\d*$/.test(value)).map(Number).filter(Number.isSafeInteger))].sort((a, b) => a - b);
	return { ...(prs.length ? { prs } : {}), authors: unique(params.getAll("author").filter(Boolean)), statuses: unique(params.getAll("status").filter(Boolean)) };
};

/** OR within a facet, AND between facets; names are compared exactly. */
export const matchesPrFilters = (row: PrSearchRecord, filters: PrFilters, query = ""): boolean => {
	if (filters.prs?.length && !filters.prs.includes(row.number)) return false;
	if (filters.authors.length > 0 && !filters.authors.some((author) => prSearchText(author) === prSearchText(row.author))) return false;
	if (filters.statuses.length > 0 && !filters.statuses.includes(row.status)) return false;
	return matchSearchFields(prSearchFields(row), query) !== null;
};

/** Complete search inventory, separate from the intentionally short sidebar.
 *
 * Each pull request appears once (CK-02): filtering the board to a single PR is
 * the same act as opening it, so no `filter-pr:` row shadows the `pr:` row. The
 * in-board filter mode (pr-command-center.ts) still offers the `prs` facet.
 * Keywords carry only what names the row — author, repository, the PR's own
 * details. Generic words ("PR", "PRs", "pull requests") matched every row and
 * turned a category word into a wall of results (CK-01); a row's own title
 * already says what kind of thing it is. */
export const prSearchCatalog = (records: readonly PrSearchRecord[], repository?: string): readonly StationSearchSection[] => {
	const rows = [...new Map(records.map((row) => [row.number, row])).values()];
	const authorCounts = new Map<string, number>();
	for (const row of rows) {
		if (row.author) authorCounts.set(row.author, (authorCounts.get(row.author) ?? 0) + 1);
	}
	const authors = [...authorCounts.keys()].sort();
	const statuses = unique(rows.map((row) => row.status));
	const prKeywords = (row: PrSearchRecord): string[] =>
		[row.author, repository ?? "", ...(row.keywords ?? []), ...(row.fields ?? []).map(field => field.value)].filter(Boolean);
	return [
		/* A row's sub reads `@author · state word · age` in ⌘K (CK-03): the
		   author is the subtitle, the word its own fact (the plate when it
		   has none), the age its own. The plate stays a keyword, so 'market'
		   and 'yours' still reach their rows. */
		{ label: "Pull requests", rows: rows.map((row) => ({
			id: `pr:${row.number}`, title: `#${row.number} ${row.title}`,
			subtitle: row.author ? `@${row.author}` : "Unknown author",
			word: row.word ?? row.status,
			...(row.state === undefined ? {} : { state: row.state }),
			...(row.age === undefined ? {} : { age: row.age }),
			...(row.verbs === undefined || row.verbs.length === 0 ? {} : { verbs: row.verbs }),
			keywords: [...prKeywords(row), row.status],
			target: { desk: String(row.number) },
			/* The fact card (CK-03; redesign ruling 24): the Next, the landing
			   bar as text and the stack lead where the row carries them, then
			   the glance, the author, the status and the repository. */
			preview: { fields: [
				...(row.fields ?? []).filter((field) => field.label === "Next" || field.label === "Landing" || field.label === "Stack"),
				...(row.summary ? [{ label: "Review", value: row.summary }] : []),
				{ label: "Author", value: row.author ? `@${row.author}` : "Unknown author" },
				{ label: "Status", value: row.status },
				...(repository ? [{ label: "Repository", value: repository }] : []),
			] },
		})) },
		{ label: "PR filters", rows: [
			{ id: "filters", title: "Filter pull requests…", keywords: ["author", "status", "number", "title", "URL", "branch", "project"], target: { desk: "filters" } },
			// The subtitle counts in "PRs", not "pull requests": the palette matches
			// subtitles too, and "pull requests" must reach the filter row alone.
			...authors.map((author) => ({
				id: `author:${author}`, title: `PRs by @${author}`, subtitle: `Filter by author · ${countWord(authorCounts.get(author)!, "PR")}`,
				keywords: [author, "author"], target: { desk: prFilterKey({ authors: [author], statuses: [] }) },
			})),
			...statuses.map((status) => ({ id: `status:${status}`, title: `${status} PRs`, subtitle: "Filter by status", keywords: [status, "status"], target: { desk: prFilterKey({ authors: [], statuses: [status] }) } })),
		] },
	];
};
