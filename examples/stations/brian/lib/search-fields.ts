/** Stations supply field labels and values; matching has no domain vocabulary. */
export type SearchField = { readonly label: string; readonly value: string };

export const searchText = (value: string): string => value.normalize("NFKD").replace(/\p{Diacritic}/gu, "").replace(/[@#]/g, "").toLowerCase();
export const searchTerms = (query: string): readonly string[] => searchText(query).trim().split(/\s+/).filter(Boolean);

/** Every term must match; labels describe only the values that contributed. */
export function matchSearchFields(fields: readonly SearchField[], query: string): readonly string[] | null {
  const terms = searchTerms(query);
  const indexed = fields.map(field => ({ ...field, text: searchText(field.value) }));
  if (!terms.every(term => indexed.some(field => field.text.includes(term)))) return null;
  return [...new Set(indexed.filter(field => terms.some(term => field.text.includes(term))).map(field => field.label))];
}
