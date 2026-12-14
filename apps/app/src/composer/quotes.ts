type WithQuotes = { readonly draft: string; readonly quotes: readonly string[] }

export const quoted = (quote: string): string => quote.split("\n").map((line) => `> ${line}`).join("\n")

export const quotePrefix = (quotes: readonly string[]): string => quotes.map((words) => `${quoted(words)}\n\n`).join("")

export const withQuotes = (before: WithQuotes, quotes: readonly string[]): WithQuotes => {
  const reply = before.draft.slice(quotePrefix(before.quotes).length)
  return { quotes, draft: quotePrefix(quotes) + reply }
}

export const restoredDraft = (draft: string): WithQuotes => {
  const quotes: string[] = []
  if (draft.startsWith("> ")) {
    for (const block of draft.split("\n\n")) {
      const lines = block.split("\n")
      if (!lines.every((line) => line.startsWith("> "))) break
      quotes.push(lines.map((line) => line.slice(2)).join("\n"))
    }
  }
  return { draft, quotes }
}
