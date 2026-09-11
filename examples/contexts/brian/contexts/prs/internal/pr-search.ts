import type { MarketRow, YoursRow } from "../view-model";

type SearchablePrRow = YoursRow | MarketRow;

import { searchText as prSearchText, searchTerms as prSearchTerms } from "../lib/search-fields";
export { prSearchText, prSearchTerms };

const searchableText = (row: SearchablePrRow): string =>
	prSearchText(
		[
			String(row.pr),
			`#${row.pr}`,
			row.title,
			row.url,
			row.head.author,
			row.project ?? "No project",
			row.target.kind === "branch" ? row.target.branch : row.target.sha,
			row.glance.word,
		].join("\n"),
	);

export const matchesPrRowSearch = (row: SearchablePrRow, terms: readonly string[]): boolean => {
	if (terms.length === 0) return true;
	const text = searchableText(row);
	return terms.every((term) => text.includes(term));
};

/** Search the two ambient PR lists with one query. Every whitespace-separated
 * term must appear somewhere on the row, so an author and project can be used
 * together without requiring their words to be adjacent. */
export const filterPrRows = <Row extends SearchablePrRow>(
	rows: readonly Row[],
	query: string,
): readonly Row[] => {
	const terms = prSearchTerms(query);
	if (terms.length === 0) return rows;
	return rows.filter((row) => matchesPrRowSearch(row, terms));
};
