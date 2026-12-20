type WithQuotes = {
  readonly draft: string;
  readonly quotes: readonly string[];
};

export const quoted = (quote: string): string =>
  quote
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

export const quotePrefix = (quotes: readonly string[]): string =>
  quotes.map((words) => `${quoted(words)}\n\n`).join("");

export const replyOf = (held: WithQuotes): string =>
  held.draft.slice(quotePrefix(held.quotes).length);

export const withQuotes = (
  before: WithQuotes,
  quotes: readonly string[],
): WithQuotes => ({ quotes, draft: quotePrefix(quotes) + replyOf(before) });

export type SavedDraft =
  string | { readonly quotes: readonly string[]; readonly reply: string };

export const savedDraft = (held: WithQuotes): SavedDraft =>
  held.quotes.length === 0
    ? held.draft
    : { quotes: held.quotes, reply: replyOf(held) };

export const restoredDraft = (saved: SavedDraft): WithQuotes => {
  if (typeof saved === "string") return { draft: saved, quotes: [] };
  return {
    draft: quotePrefix(saved.quotes) + saved.reply,
    quotes: saved.quotes,
  };
};
