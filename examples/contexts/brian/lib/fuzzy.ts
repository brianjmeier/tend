/**
 * Finding a path by a few of its letters, the way fzf does: every letter of
 * the query must appear in the path in order, and the match that reads best
 * wins — letters that start a word or a path segment, letters that run
 * together, letters in the file's own name. Browser-safe, no dependencies:
 * a view bundle cannot reach node_modules on the installed app. Case never
 * matters: `readme` and `README` find the same file.
 */

export type FuzzyMatch = {
  readonly score: number
  /** The indices of the path's letters the query landed on, for a highlight. */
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
  /* After a separator, or a small letter before a capital. */
  if (before === 47 || before === 46 || before === 45 || before === 95 || before === 32) return true
  return before >= 97 && before <= 122 && here >= 65 && here <= 90
}

/**
 * The best-reading alignment of `query` in `path`, or null when the letters
 * are not all there in order. A forward pass finds where the match can end
 * soonest; a backward pass from there finds where it starts latest, so the
 * match is the tightest one — then it is scored letter by letter.
 */
export function fuzzyMatch(query: string, path: string): FuzzyMatch | null {
  if (query.length === 0) return { score: 0, positions: [] }
  const haystack = path.toLowerCase()
  const needle = query.toLowerCase()

  /* Forward: the earliest end. */
  let at = 0
  let end = -1
  for (let index = 0; index < haystack.length && at < needle.length; index++) {
    if (haystack[index] === needle[at]) {
      at++
      end = index
    }
  }
  if (at < needle.length) return null

  /* Backward from that end: the latest start. */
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
  /* A shorter path with the same letters is the closer answer. */
  score -= path.length / 100
  return { score, positions }
}

export type FuzzyHit<T> = { readonly item: T; readonly path: string; readonly match: FuzzyMatch }

/** The `limit` best of `items` for `query`, best first — and, at equal
 *  scores, the shorter path first. An empty query is the items as they
 *  came, up to the limit. */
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
