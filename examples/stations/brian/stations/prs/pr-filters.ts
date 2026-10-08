import type { StationSearchSection, StationSearchVerb, LifeState } from "tend/kit";
import { matchSearchFields, type SearchField } from "./lib/search-fields";
import { searchText as prSearchText } from "./lib/search-fields";
import { countWord } from "./lib/text";

export type PrFilters = { readonly authors: readonly string[]; readonly statuses: readonly string[]; readonly prs?: readonly number[]; readonly projects?: readonly string[] };
export const NO_PR_FILTERS: PrFilters = { authors: [], statuses: [] };

export type PrSearchRecord = {
	readonly number: number;
	readonly title: string;
	readonly author: string;
	readonly status: string;
	readonly project?: string;
	readonly summary?: string;
	readonly keywords?: readonly string[];
	readonly fields?: readonly SearchField[];
	readonly word?: string;
	readonly state?: LifeState;
	readonly age?: string;
	readonly verbs?: readonly StationSearchVerb[];
};

export const prSearchFields = (row: PrSearchRecord): readonly SearchField[] => [
	{ label: "PR number", value: String(row.number) },
	{ label: "Title", value: row.title },
	{ label: "Author", value: row.author },
	{ label: "Status", value: row.status },
	...(row.project ? [{ label: "Project", value: row.project }] : []),
	...(row.summary ? [{ label: "Review", value: row.summary }] : []),
	...(row.fields ?? []),
	...(row.keywords ?? []).map(value => ({ label: "Details", value })),
];

const unique = (values: readonly string[]): string[] => [...new Set(values)].sort();

export const prFilterKey = (filters: PrFilters): string => {
	const params = new URLSearchParams();
	for (const author of unique(filters.authors)) params.append("author", author);
	for (const status of unique(filters.statuses)) params.append("status", status);
	for (const project of unique(filters.projects ?? [])) params.append("project", project);
	for (const number of [...new Set(filters.prs ?? [])].sort((a, b) => a - b)) params.append("pr", String(number));
	return params.size === 0 ? "filters" : `filters?${params}`;
};

export const prFiltersFromKey = (key: string): PrFilters | null => {
	if (key !== "filters" && !key.startsWith("filters?")) return null;
	const params = new URLSearchParams(key.slice("filters?".length));
	const prs = [...new Set(params.getAll("pr").filter(value => /^[1-9]\d*$/.test(value)).map(Number).filter(Number.isSafeInteger))].sort((a, b) => a - b);
	const projects = unique(params.getAll("project").filter(Boolean));
	return { ...(prs.length ? { prs } : {}), ...(projects.length ? { projects } : {}), authors: unique(params.getAll("author").filter(Boolean)), statuses: unique(params.getAll("status").filter(Boolean)) };
};

export const matchesPrFilters = (row: PrSearchRecord, filters: PrFilters, query = ""): boolean => {
	if (filters.prs?.length && !filters.prs.includes(row.number)) return false;
	if (filters.authors.length > 0 && !filters.authors.some((author) => prSearchText(author) === prSearchText(row.author))) return false;
	if (filters.statuses.length > 0 && !filters.statuses.includes(row.status)) return false;
	if (filters.projects?.length && (row.project === undefined || !filters.projects.includes(row.project))) return false;
	return matchSearchFields(prSearchFields(row), query) !== null;
};

export const prSearchCatalog = (records: readonly PrSearchRecord[], repository?: string): readonly StationSearchSection[] => {
	const rows = [...new Map(records.map((row) => [row.number, row])).values()];
	const authorCounts = new Map<string, number>();
	for (const row of rows) {
		if (row.author) authorCounts.set(row.author, (authorCounts.get(row.author) ?? 0) + 1);
	}
	const authors = [...authorCounts.keys()].sort();
	const statuses = unique(rows.map((row) => row.status));
	const projectCounts = new Map<string, number>();
	for (const row of rows) {
		if (row.project) projectCounts.set(row.project, (projectCounts.get(row.project) ?? 0) + 1);
	}
	const prKeywords = (row: PrSearchRecord): string[] =>
		[row.author, repository ?? "", row.project ?? "", ...(row.keywords ?? []), ...(row.fields ?? []).map(field => field.value)].filter(Boolean);
	return [
		{ label: "Pull requests", rows: rows.map((row) => ({
			id: `pr:${row.number}`, title: `#${row.number} ${row.title}`,
			subtitle: row.author ? `@${row.author}` : "Unknown author",
			word: row.word ?? row.status,
			...(row.state === undefined ? {} : { state: row.state }),
			...(row.age === undefined ? {} : { age: row.age }),
			...(row.verbs === undefined || row.verbs.length === 0 ? {} : { verbs: row.verbs }),
			keywords: [...prKeywords(row), row.status],
			target: { desk: String(row.number) },
			preview: { fields: [
				...(row.fields ?? []).filter((field) => field.label === "Next" || field.label === "Landing" || field.label === "Stack"),
				...(row.summary ? [{ label: "Review", value: row.summary }] : []),
				...(row.project ? [{ label: "Project", value: row.project }] : []),
				{ label: "Author", value: row.author ? `@${row.author}` : "Unknown author" },
				{ label: "Status", value: row.status },
				...(repository ? [{ label: "Repository", value: repository }] : []),
			] },
		})) },
		{ label: "PR filters", rows: [
			{ id: "filters", title: "Filter pull requests…", keywords: ["author", "status", "number", "title", "URL", "branch", "project"], target: { desk: "filters" } },
			...authors.map((author) => ({
				id: `author:${author}`, title: `PRs by @${author}`, subtitle: `Filter by author · ${countWord(authorCounts.get(author)!, "PR")}`,
				keywords: [author, "author"], target: { desk: prFilterKey({ authors: [author], statuses: [] }) },
			})),
			...[...projectCounts.keys()].map((project) => ({
				id: `project:${project}`, title: `PRs in ${project}`, subtitle: `Filter by project · ${countWord(projectCounts.get(project)!, "PR")}`,
				keywords: [project, "project"], target: { desk: prFilterKey({ authors: [], statuses: [], projects: [project] }) },
			})),
			...statuses.map((status) => ({ id: `status:${status}`, title: `${status} PRs`, subtitle: "Filter by status", keywords: [status, "status"], target: { desk: prFilterKey({ authors: [], statuses: [status] }) } })),
		] },
	];
};
