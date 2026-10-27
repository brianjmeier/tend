import type { FilterAdapter, Filter } from "./lib/filter-kit";
import { prSearchFields, type PrFilters, type PrSearchRecord } from "./pr-filters";

const choicesOf = (values: readonly string[], title: (value: string) => string) =>
	[...new Set(values)].sort((left, right) => left.localeCompare(right)).map((value) => ({ value, title: title(value) }));

export const prsFilter = (records: readonly PrSearchRecord[]): FilterAdapter<PrSearchRecord> => ({
	title: "Filter pull requests",
	placeholder: "Search pull requests…",
	facets: [
		{ id: "author", label: "Author", icon: "users", multi: true, any: "Anyone" },
		{ id: "status", label: "Status", icon: "list", multi: true, any: "Any" },
		{ id: "project", label: "Project", icon: "package", multi: true, any: "Any" },
		{ id: "pr", label: "Pull request", icon: "git", multi: true, any: "Any" },
	],
	choices: (facet) => {
		if (facet === "author") return choicesOf(records.flatMap((row) => (row.author ? [row.author] : [])), (author) => `@${author}`);
		if (facet === "status") return choicesOf(records.map((row) => row.status), (status) => status);
		if (facet === "project") return choicesOf(records.flatMap((row) => (row.project === undefined ? [] : [row.project])), (project) => project);
		return [...new Map(records.map((row) => [row.number, row])).values()].map((row) => ({ value: String(row.number), title: `#${row.number} ${row.title}` }));
	},
	word: (facet, value) => (facet === "author" ? `@${value}` : facet === "pr" ? `#${value}` : value),
	options: [],
	clauses: "one",
	matching: {
		kind: "items",
		values: (row, facet) => {
			if (facet === "author") return [row.author];
			if (facet === "status") return [row.status];
			if (facet === "project") return row.project === undefined ? [] : [row.project];
			return [String(row.number)];
		},
		text: (row) => prSearchFields(row).map((field) => field.value),
	},
});

export const filterOfPrFilters = (filters: PrFilters): Filter | null => {
	const clause = { author: filters.authors, status: filters.statuses, project: filters.projects ?? [], pr: (filters.prs ?? []).map(String) };
	return Object.values(clause).every((values) => values.length === 0) ? null : { clauses: [clause], text: "", options: {} };
};
