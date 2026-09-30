/**
 * `git status --porcelain=v2 --branch -z`, read into the desk's words. Pure:
 * the backend runs git and hands the bytes here, so what the desk believes
 * about a tree can be tested without one.
 *
 * The v2 format, NUL-terminated: `# branch.oid <sha>` and `# branch.head
 * <name>` headers; `1 XY …path` for an ordinary change, `2 XY …score path
 * NUL from` for a rename or copy, `u XY …path` for an unmerged path, `? path`
 * for an untracked one. X is the index's letter, Y the working tree's; `.`
 * is no change on that side.
 */

import { createHash } from "node:crypto"

import type { FileChange, FileChangeKind, FilesStatusAnswer } from "./desk-types"

/** More changes than this and the answer says so rather than growing. */
export const CHANGE_LIMIT = 2000

const kindOfLetter = (letter: string): FileChangeKind | null => {
  switch (letter) {
    case "M":
    case "T":
      return "modified"
    case "A":
    case "C":
      return "added"
    case "D":
      return "deleted"
    case "R":
      return "renamed"
    default:
      return null
  }
}

/** One change from its two letters: the working tree's word wins over the
 *  index's — the tree is what the desk lists — and staged says whether the
 *  index holds anything at all. */
const changeOf = (xy: string, path: string, from?: string): FileChange | null => {
  const staged = xy[0] !== "."
  const kind = kindOfLetter(xy[1] ?? ".") ?? kindOfLetter(xy[0] ?? ".")
  if (kind === null) return null
  return { path, kind, staged, ...(from === undefined ? {} : { from }) }
}

export function parseGitStatus(output: string): Extract<FilesStatusAnswer, { kind: "git" }> {
  const fields = output.split("\0")
  let branch: string | null = null
  let head = ""
  const changes: FileChange[] = []
  let truncated = false
  const add = (change: FileChange | null) => {
    if (change === null) return
    if (changes.length >= CHANGE_LIMIT) {
      truncated = true
      return
    }
    changes.push(change)
  }
  for (let index = 0; index < fields.length; index++) {
    const record = fields[index]!
    if (record.length === 0) continue
    if (record.startsWith("# branch.oid ")) {
      const oid = record.slice("# branch.oid ".length)
      head = oid === "(initial)" ? "" : oid
      continue
    }
    if (record.startsWith("# branch.head ")) {
      const name = record.slice("# branch.head ".length)
      branch = name === "(detached)" ? null : name
      continue
    }
    if (record.startsWith("# ")) continue
    if (record.startsWith("? ")) {
      add({ path: record.slice(2), kind: "untracked", staged: false })
      continue
    }
    if (record.startsWith("! ")) continue
    const parts = record.split(" ")
    const line = parts[0]
    const xy = parts[1] ?? ".."
    if (line === "1") {
      add(changeOf(xy, parts.slice(8).join(" ")))
    } else if (line === "2") {
      /* The old path is the next NUL-terminated field, not part of this one. */
      const from = fields[++index]
      add(changeOf(xy, parts.slice(9).join(" "), from))
    } else if (line === "u") {
      add({ path: parts.slice(10).join(" "), kind: "conflict", staged: false })
    }
  }
  return { kind: "git", branch, head, changes, truncated, fingerprint: createHash("sha256").update(output).digest("hex") }
}
