import type { FilesIndexPartialReason, FilesIndexRow, FilesListEntry } from "../desk-types"

export const TREE_INDEX_LIMITS = { depth: 64, rows: 20_000, bytes: 600 * 1024 } as const
export type TreeIndexLimits = { readonly depth?: number; readonly rows?: number; readonly bytes?: number }
const encoder = new TextEncoder()

export type TreeIndexAnswer = {
  readonly rows: readonly FilesIndexRow[]
  /** File-only compatibility projection, included in the byte accounting. */
  readonly paths: readonly string[]
  readonly partialReasons: readonly FilesIndexPartialReason[]
  readonly truncated: boolean
  readonly source: "walk"
}

/** Walk only through the supplied root-bound lister. It never follows links;
 *  every supported traversal bound is represented in the answer. */
export function indexRootTree(
  list: (path: string) => { readonly entries: readonly FilesListEntry[]; readonly truncated: boolean },
  options: { readonly limits?: TreeIndexLimits } = {},
): TreeIndexAnswer {
  const limits = { ...TREE_INDEX_LIMITS, ...options.limits }
  const rows: FilesIndexRow[] = []
  const paths: string[] = []
  const reasons: FilesIndexPartialReason[] = []
  const reasonKeys = new Set<string>()
  const answerBaseBytes = encoder.encode(JSON.stringify({ rows: [], paths: [], partialReasons: [], truncated: false, source: "walk" })).byteLength
  let rowsBytes = 0
  let pathsBytes = 0
  let reasonsBytes = 0
  let stopped = false
  const outputBytes = () => answerBaseBytes + rowsBytes + pathsBytes + reasonsBytes
  const addReason = (reason: FilesIndexPartialReason) => {
    const key = `${reason.kind}:${"path" in reason ? reason.path : ""}`
    if (reasonKeys.has(key)) return
    const encoded = encoder.encode(JSON.stringify(reason)).byteLength + (reasons.length > 0 ? 1 : 0)
    if (outputBytes() + encoded > limits.bytes) {
      const summary = { kind: "byte-limit" as const }
      reasons.splice(0, reasons.length, summary)
      reasonKeys.clear()
      reasonKeys.add("byte-limit:")
      reasonsBytes = encoder.encode(JSON.stringify(summary)).byteLength
      stopped = true
      return
    }
    reasonKeys.add(key)
    reasons.push(reason)
    reasonsBytes += encoded
  }
  const visit = (path: string, depth: number) => {
    if (stopped) return
    const listing = list(path)
    if (listing.truncated) addReason({ kind: "directory-list-limit", path })
    for (const entry of listing.entries) {
      // Git metadata is implementation detail rather than searchable source.
      // Skipping it is intentional and does not make the user tree partial.
      if (entry.name === ".git") continue
      if (entry.kind !== "file" && entry.kind !== "directory") continue
      const child = path === "" ? entry.name : `${path}/${entry.name}`
      const row: FilesIndexRow = { path: child, kind: entry.kind }
      const rowCost = encoder.encode(JSON.stringify(row)).byteLength + (rows.length > 0 ? 1 : 0)
      const pathCost = entry.kind === "file" ? encoder.encode(JSON.stringify(child)).byteLength + (paths.length > 0 ? 1 : 0) : 0
      if (rows.length >= limits.rows) { addReason({ kind: "row-limit" }); stopped = true; return }
      if (outputBytes() + rowCost + pathCost + 128 > limits.bytes) { addReason({ kind: "byte-limit" }); stopped = true; return }
      rows.push(row)
      rowsBytes += rowCost
      if (entry.kind === "file") {
        paths.push(child)
        pathsBytes += pathCost
      }
      if (entry.kind === "directory") {
        if (depth >= limits.depth) addReason({ kind: "depth-limit", path: child })
        else visit(child, depth + 1)
      }
      if (stopped) return
    }
  }
  visit("", 0)
  rows.sort((a, b) => a.path.localeCompare(b.path) || a.kind.localeCompare(b.kind))
  paths.sort()
  return { rows, paths, partialReasons: reasons, truncated: reasons.length > 0, source: "walk" }
}
