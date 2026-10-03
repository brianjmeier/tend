
export type FuzzyMatch = {
  readonly score: number
  readonly positions: readonly number[]
}

const BOUNDARY = 8
const CONSECUTIVE = 6
const BASENAME = 3
const GAP_OPEN = 3
const GAP_EXTEND = 1

const isBoundaryBefore = (text: string, index: number): boolean => {
  if (index === 0) return true
  const before = text.charCodeAt(index - 1)
  const here = text.charCodeAt(index)
  if (before === 47 || before === 46 || before === 45 || before === 95 || before === 32) return true
  return before >= 97 && before <= 122 && here >= 65 && here <= 90
}

export function fuzzyMatch(query: string, path: string): FuzzyMatch | null {
  if (query.length === 0) return { score: 0, positions: [] }
  const haystack = path.toLowerCase()
  const needle = query.toLowerCase()

  let at = 0
  let end = -1
  for (let index = 0; index < haystack.length && at < needle.length; index++) {
    if (haystack[index] === needle[at]) {
      at++
      end = index
    }
  }
  if (at < needle.length) return null

  const positions: number[] = new Array(needle.length)
  let queryIndex = needle.length - 1
  for (let index = end; index >= 0 && queryIndex >= 0; index--) {
    if (haystack[index] === needle[queryIndex]) {
      positions[queryIndex] = index
      queryIndex--
    }
  }

  const slash = path.lastIndexOf("/")
  let score = 0
  for (let step = 0; step < positions.length; step++) {
    const index = positions[step]!
    if (isBoundaryBefore(path, index)) score += BOUNDARY
    if (step > 0) {
      const gap = index - positions[step - 1]! - 1
      if (gap === 0) score += CONSECUTIVE
      else score -= GAP_OPEN + gap * GAP_EXTEND
    }
    if (index > slash) score += BASENAME
  }
  score -= path.length / 100
  return { score, positions }
}

export type FuzzyHit<T> = { readonly item: T; readonly path: string; readonly match: FuzzyMatch }

export function fuzzyRank<T>(query: string, items: readonly T[], pathOf: (item: T) => string, limit: number): FuzzyHit<T>[] {
  const hits: FuzzyHit<T>[] = []
  for (const item of items) {
    const path = pathOf(item)
    const match = fuzzyMatch(query, path)
    if (match !== null) hits.push({ item, path, match })
  }
  if (query.length > 0) hits.sort((a, b) => b.match.score - a.match.score || a.path.length - b.path.length || (a.path < b.path ? -1 : 1))
  return hits.slice(0, limit)
}
