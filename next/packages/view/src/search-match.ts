const searchText = (text: string): string => text.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[@#]/g, "")

export type SearchMatch = { readonly rank: number; readonly score: number }

const WHOLE_WORD = 1
const WORD_START = 2
const MID_WORD = 3
const ONE_TYPO = 4
const LONG_WORD = 4

type Indexed = { readonly text: string; readonly starts: ReadonlySet<number> }

const isWordChar = (char: string | undefined): boolean => char !== undefined && /[\p{L}\p{N}]/u.test(char)
const isUpper = (char: string): boolean => char !== char.toLowerCase() && char === char.toUpperCase()
const isLower = (char: string): boolean => char !== char.toUpperCase() && char === char.toLowerCase()

const indexed = (original: string): Indexed => {
  const units = [...original].flatMap((char) => {
    const pieces = searchText(char)
    return [...Array(pieces.length).keys()].map((at) => ({ unit: pieces[at]!, cased: char }))
  })
  const text = units.map(({ unit }) => unit).join("")
  const starts = new Set<number>()
  units.forEach(({ unit, cased }, index) => {
    const before = units[index - 1]
    const hump = before !== undefined && isUpper(cased) && isLower(before.cased)
    if (isWordChar(unit) && (!isWordChar(before?.unit) || hump)) starts.add(index)
  })
  return { text, starts }
}

const withinOneEdit = (a: string, b: string): boolean => {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  let j = 0
  let edits = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1
      j += 1
    } else {
      edits += 1
      if (edits > 1) return false
      if (a.length >= b.length) i += 1
      if (b.length >= a.length) j += 1
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1
}

const startKind = (field: Indexed, end: number): number => (field.starts.has(end) || !isWordChar(field.text[end]) ? WHOLE_WORD : WORD_START)

const wordHit = (field: Indexed, word: string): number | null => {
  let best: number | null = null
  for (let at = field.text.indexOf(word); at !== -1; at = field.text.indexOf(word, at + 1)) {
    const kind = field.starts.has(at) ? startKind(field, at + word.length) : MID_WORD
    const counts = kind !== MID_WORD || word.length >= LONG_WORD
    if (counts && (best === null || kind < best)) best = kind
  }
  return best
}

const wordEnd = (field: Indexed, start: number): number => {
  let end = start + 1
  while (isWordChar(field.text[end]) && !field.starts.has(end)) end += 1
  return end
}

const typoHit = (field: Indexed, word: string): number | null => {
  if (word.length < LONG_WORD) return null
  return [...field.starts].some((at) => withinOneEdit(word, field.text.slice(at, wordEnd(field, at)))) ? ONE_TYPO : null
}

const phraseScore = (name: string, needle: string): number => {
  if (name === needle) return 100
  if (name.startsWith(needle)) return 50
  return name.includes(needle) ? 25 : 0
}

const tieScore = (name: string, needle: string, terms: readonly string[]): number =>
  phraseScore(name, needle) + terms.reduce((score, term) => score + (name.includes(term) ? 4 : 1), 0)

const termRank = (sources: readonly { readonly field: Indexed; readonly weight: number }[], term: string): number | null => {
  const hits = sources.flatMap(({ field, weight }) => {
    const kind = wordHit(field, term)
    return kind === null ? [] : [kind * 2 + weight]
  })
  const found =
    hits.length > 0
      ? hits
      : sources.flatMap(({ field, weight }) => {
          const kind = typoHit(field, term)
          return kind === null ? [] : [kind * 2 + weight]
        })
  return found.length === 0 ? null : Math.min(...found)
}

export const searchScorer = (query: string) => {
  const needle = searchText(query).trim()
  const terms = needle.split(/\s+/)
  return (title: string, subtitle: string, keywords: readonly string[]): SearchMatch | null => {
    if (needle.length === 0) return { rank: 0, score: 0 }
    const name = indexed(title)
    if (name.text === needle) return { rank: 0, score: tieScore(name.text, needle, terms) }
    const sources = [
      { field: name, weight: 0 },
      { field: indexed(subtitle), weight: 1 },
      { field: indexed(keywords.join("\n")), weight: 1 },
    ]
    const ranks = terms.map((term) => termRank(sources, term))
    if (ranks.some((rank) => rank === null)) return null
    return { rank: Math.max(...(ranks as number[])), score: tieScore(name.text, needle, terms) }
  }
}

export const compareMatches = (a: SearchMatch, b: SearchMatch): number => a.rank - b.rank || b.score - a.score

export const exactIdentity = (query: string) => {
  const needle = searchText(query).trim()
  return (identity: readonly string[]): boolean => needle.length > 0 && identity.some((name) => searchText(name) === needle)
}
