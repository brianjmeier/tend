/**
 * What `git grep -z -n --column` and `grep -rn` print, read into the desk's
 * hits. Pure, so the backend's word about a tree can be tested without one.
 * git with `-z`: `path NUL line NUL column NUL text LF`, the column 1-based.
 * grep: `path:line:text LF`, no column — found here by looking for the
 * query in the line, case as the search had it.
 */

import type { FilesGrepAnswer, FilesGrepHit } from "./desk-types"

/** More hits than this and the answer says so rather than growing. */
export const HIT_LIMIT = 200
/** A line longer than this is cut around the hit. */
export const LINE_LIMIT = 200

/** Case matters only when the query has a capital. */
export const caselessQuery = (query: string): boolean => !/\p{Lu}/u.test(query)

/** The records of `output` up to the cap, without splitting what lies
 *  past it: a grep over a monorepo can print megabytes for three letters. */
function* records(output: string): Generator<string> {
  let at = 0
  while (at < output.length) {
    const end = output.indexOf("\n", at)
    const record = end === -1 ? output.slice(at) : output.slice(at, end)
    if (record.length > 0) yield record
    if (end === -1) return
    at = end + 1
  }
}

const bounded = (text: string, column: number): { text: string; column: number } => {
  const line = text.replace(/\r$/, "")
  if (line.length <= LINE_LIMIT) return { text: line, column }
  const start = Math.max(0, Math.min(column - 40, line.length - LINE_LIMIT))
  return { text: `${start > 0 ? "…" : ""}${line.slice(start, start + LINE_LIMIT)}`, column: column - start + (start > 0 ? 1 : 0) }
}

export function parseGitGrep(output: string): FilesGrepAnswer {
  const hits: FilesGrepHit[] = []
  let truncated = false
  for (const record of records(output)) {
    const [path, line, column, ...rest] = record.split("\0")
    if (path === undefined || line === undefined || column === undefined) continue
    const at = Number(line)
    const col = Number(column)
    if (!Number.isSafeInteger(at) || !Number.isSafeInteger(col)) continue
    if (hits.length >= HIT_LIMIT) {
      truncated = true
      break
    }
    hits.push({ path, line: at, ...bounded(rest.join("\0"), Math.max(0, col - 1)) })
  }
  return { hits, truncated }
}

export function parseGrep(output: string, query: string, caseless: boolean): FilesGrepAnswer {
  const hits: FilesGrepHit[] = []
  let truncated = false
  const needle = caseless ? query.toLowerCase() : query
  for (const record of records(output)) {
    const found = /^(?:\.\/)?(.+?):(\d+):(.*)$/.exec(record)
    if (found === null) continue
    if (hits.length >= HIT_LIMIT) {
      truncated = true
      break
    }
    const text = found[3]!
    const column = Math.max(0, (caseless ? text.toLowerCase() : text).indexOf(needle))
    hits.push({ path: found[1]!, line: Number(found[2]), ...bounded(text, column) })
  }
  return { hits, truncated }
}

/** A grep over files held in memory — the harness's and the desk test's
 *  stand-in for git's, answering the same shape by the same rules. */
export function grepFiles(files: Iterable<readonly [string, string]>, query: string): FilesGrepAnswer {
  const hits: FilesGrepHit[] = []
  if (query.length === 0) return { hits, truncated: false }
  const caseless = caselessQuery(query)
  const needle = caseless ? query.toLowerCase() : query
  for (const [path, text] of files) {
    text.split("\n").forEach((line, index) => {
      const column = (caseless ? line.toLowerCase() : line).indexOf(needle)
      if (column >= 0) hits.push({ path, line: index + 1, column, text: line })
    })
  }
  return { hits: hits.slice(0, HIT_LIMIT), truncated: hits.length > HIT_LIMIT }
}
