import type { MarketRow, YoursRow } from "../view-model";

type SearchablePrRow = YoursRow | MarketRow;

const fold = (value: string): string =>
	value
		.normalize("NFKD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase();

const searchableText = (row: SearchablePrRow): string =>
	fold(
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

/** Search the two ambient PR lists with one query. Every whitespace-separated
 * term must appear somewhere on the row, so an author and project can be used
 * together without requiring their words to be adjacent. */
export const filterPrRows = <Row extends SearchablePrRow>(
	rows: readonly Row[],
	query: string,
): readonly Row[] => {
	const terms = fold(query).trim().split(/\s+/).filter(Boolean);
	if (terms.length === 0) return rows;
	return rows.filter((row) => {
		const text = searchableText(row);
		return terms.every((term) => text.includes(term));
	});
};
