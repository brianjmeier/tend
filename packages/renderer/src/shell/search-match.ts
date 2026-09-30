/** Generic local matching: all terms must occur, including across fields.
 * Authoring owns aliases and metadata; matching never reads a station draw. */
const searchText = (text: string): string => text.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[@#]/g, "")

export const searchScorer = (query: string) => {
  const needle = searchText(query).trim()
  const terms = needle.split(/\s+/)
  return (title: string, subtitle?: string, keywords: readonly string[] = []): number | null => {
    if (needle.length === 0) return 0
    const name = searchText(title)
    const metadata = searchText([subtitle ?? "", ...keywords].join("\n"))
    if (!terms.every((term) => name.includes(term) || metadata.includes(term))) return null
    return (name === needle ? 100 : name.startsWith(needle) ? 50 : name.includes(needle) ? 25 : 0) +
      terms.reduce((score, term) => score + (name.includes(term) ? 4 : 1), 0)
  }
}
