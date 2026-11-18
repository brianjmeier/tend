import type { LabelPart } from "../../../kit/src/index"

const searchText = (text: string): string => text.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[@#]/g, "")

export type MatchRange = readonly [number, number]

export type SearchMatch = {
  readonly rank: number
  readonly score: number
  readonly ranges: readonly MatchRange[]
  readonly fields: readonly string[]
}

const WHOLE_WORD = 1
const WORD_START = 2
const MID_WORD = 3
const ONE_TYPO = 4
const LONG_WORD = 4

type Indexed = {
  readonly text: string
  readonly from: readonly number[]
  readonly to: readonly number[]
  readonly starts: ReadonlySet<number>
}

const isWordChar = (char: string | undefined): boolean => char !== undefined && /[\p{L}\p{N}]/u.test(char)
const isUpper = (char: string): boolean => char !== char.toLowerCase() && char === char.toUpperCase()
const isLower = (char: string): boolean => char !== char.toUpperCase() && char === char.toLowerCase()

const indexed = (original: string): Indexed => {
  let text = ""
  const from: number[] = []
  const to: number[] = []
  const cased: string[] = []
  let at = 0
  for (const char of original) {
    // Per UTF-16 unit, not per code point: `text` is indexed by units, and from/to/cased must stay in step with it.
    const pieces = searchText(char)
    for (let unit = 0; unit < pieces.length; unit += 1) {
      text += pieces[unit]
      from.push(at)
      to.push(at + char.length)
      cased.push(char)
    }
    at += char.length
  }
  const starts = new Set<number>()
  for (let index = 0; index < text.length; index += 1) {
    if (!isWordChar(text[index])) continue
    const hump = index > 0 && isUpper(cased[index]!) && isLower(cased[index - 1]!)
    if (!isWordChar(text[index - 1]) || hump) starts.add(index)
  }
  return { text, from, to, starts }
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
      continue
    }
    edits += 1
    if (edits > 1) return false
    if (a.length > b.length) i += 1
    else if (b.length > a.length) j += 1
    else {
      i += 1
      j += 1
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1
}

const startKind = (field: Indexed, end: number): number =>
  field.starts.has(end) || !isWordChar(field.text[end]) ? WHOLE_WORD : WORD_START

type WordHit = { readonly kind: number; readonly range: MatchRange }

const isNumber = (word: string): boolean => /^\p{N}+$/u.test(word)

const wordHit = (field: Indexed, word: string): WordHit | null => {
  let best: WordHit | null = null
  const midWordFits = word.length >= LONG_WORD && !isNumber(word)
  for (let at = field.text.indexOf(word); at !== -1; at = field.text.indexOf(word, at + 1)) {
    const end = at + word.length
    const kind = field.starts.has(at) ? startKind(field, end) : MID_WORD
    if (kind === MID_WORD && !midWordFits) continue
    if (best === null || kind < best.kind) best = { kind, range: [at, end] }
  }
  return best
}

const wordEnd = (field: Indexed, start: number): number => {
  let end = start + 1
  while (isWordChar(field.text[end]) && !field.starts.has(end)) end += 1
  return end
}

const typoHit = (field: Indexed, word: string): WordHit | null => {
  if (word.length < LONG_WORD || isNumber(word)) return null
  for (const at of field.starts) {
    const end = wordEnd(field, at)
    if (withinOneEdit(word, field.text.slice(at, end))) return { kind: ONE_TYPO, range: [at, end] }
  }
  return null
}

const originalRanges = (field: Indexed, ranges: readonly MatchRange[]): MatchRange[] => {
  const merged: [number, number][] = []
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const range: [number, number] = [field.from[start]!, field.to[end - 1]!]
    const last = merged.at(-1)
    if (last !== undefined && range[0] <= last[1]) last[1] = Math.max(last[1], range[1])
    else merged.push(range)
  }
  return merged
}

const phraseScore = (name: string, needle: string): number => {
  if (name === needle) return 100
  if (name.startsWith(needle)) return 50
  return name.includes(needle) ? 25 : 0
}

const tieScore = (name: string, needle: string, terms: readonly string[]): number =>
  phraseScore(name, needle) + terms.reduce((score, term) => score + (name.includes(term) ? 4 : 1), 0)

export const searchScorer = (query: string) => {
  const needle = searchText(query).trim()
  const terms = needle.split(/\s+/)
  return (title: string, subtitle?: string, keywords: readonly string[] = []): SearchMatch | null => {
    if (needle.length === 0) return { rank: 0, score: 0, ranges: [], fields: [] }
    const name = indexed(title)
    if (name.text === needle) return { rank: 0, score: tieScore(name.text, needle, terms), ranges: [[0, title.length]], fields: [] }
    const metadata = [
      { label: "subtitle", field: indexed(subtitle ?? "") },
      { label: "keywords", field: indexed(keywords.join("\n")) },
    ]
    const titleRanges: MatchRange[] = []
    const fields = new Set<string>()
    let rank = 0
    for (const term of terms) {
      const sources = [{ label: "title", field: name, weight: 0 }, ...metadata.map((source) => ({ ...source, weight: 1 }))]
      const hits = sources.flatMap((source) => {
        const hit = wordHit(source.field, term)
        return hit === null ? [] : [{ ...source, hit }]
      })
      const found = hits.length > 0 ? hits : sources.flatMap((source) => {
        const hit = typoHit(source.field, term)
        return hit === null ? [] : [{ ...source, hit }]
      })
      const best = found.reduce<(typeof found)[number] | undefined>(
        (chosen, candidate) => chosen === undefined || candidate.hit.kind * 2 + candidate.weight < chosen.hit.kind * 2 + chosen.weight ? candidate : chosen,
        undefined,
      )
      if (best === undefined) return null
      rank = Math.max(rank, best.hit.kind * 2 + best.weight)
      if (best.weight === 0) titleRanges.push(best.hit.range)
      else fields.add(best.label)
    }
    return {
      rank,
      score: tieScore(name.text, needle, terms),
      ranges: originalRanges(name, titleRanges),
      fields: titleRanges.length > 0 ? [] : [...fields],
    }
  }
}

export const compareMatches = (a: SearchMatch, b: SearchMatch): number => a.rank - b.rank || b.score - a.score

export const labelParts = (label: string, ranges: readonly MatchRange[]): LabelPart[] => {
  const parts: LabelPart[] = []
  let at = 0
  for (const [start, end] of ranges) {
    if (start > at) parts.push({ text: label.slice(at, start), matched: false })
    parts.push({ text: label.slice(start, end), matched: true })
    at = end
  }
  if (at < label.length) parts.push({ text: label.slice(at), matched: false })
  return parts
}

export const exactIdentity = (query: string) => {
  const needle = searchText(query).trim()
  return (identity: readonly string[]): boolean => needle.length > 0 && identity.some((name) => searchText(name) === needle)
}
