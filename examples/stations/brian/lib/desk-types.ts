/**
 * The Worker desk's shapes — declared once in the shared lib, imported
 * type-only by both halves (a station draws them, a view renders them), so
 * the compiler checks the contract Tend refuses to know (§5, §8).
 *
 * Positions follow the file-authoring precedent: lines 1-based, columns
 * 0-based UTF-16 code units excluding the terminator, ranges start-inclusive
 * and end-exclusive. See backend-contract.md for every action's shape.
 */

export type DeskPosition = { readonly line: number; readonly column: number }
export type DeskRange = { readonly start: DeskPosition; readonly end: DeskPosition }

/** Whether `filesComplete` is served by a real configured language server.
 *  Explicit: an absent server is `off` with its reason, never pretended. */
export type DeskLsp = { readonly kind: "on" } | { readonly kind: "off"; readonly reason: string }

/** The agent's cue for one session: where it is pointing. A cue is shown
 *  with an explicit Reveal press; it never moves the human on its own. */
export type DeskReveal = {
  readonly root: string
  readonly path: string
  readonly range?: DeskRange
  readonly note?: string
  /** The saved revision the agent looked at, when it knows it. */
  readonly revision?: string
  /** ISO time — a new `at` is a new cue even for the same path. */
  readonly at: string
  readonly by: "agent" | "station"
}

/** A successful authored file cue, formed from the mapping and bytes the
 * backend actually admitted. An agent's optional historical claim remains
 * separate from the observed revision. */
export type FileCueReceipt = {
  readonly kind: "file-cue"
  readonly version: 1
  readonly sessionId: string
  readonly at: string
  readonly target: {
    readonly machine: string
    readonly root: string
    readonly rootPath: string
    readonly path: string
    readonly range?: DeskRange
  }
  readonly observedRevision: string
  readonly revision?: string
  readonly note?: string
}

/* ————— action inputs and answers (backend-contract.md) ————— */

export type FilesListInput = { readonly sessionId: string; readonly root: string; readonly path: string }
export type FilesListEntry = { readonly name: string; readonly kind: "file" | "directory" | "link" | "other"; readonly bytes?: number }
export type FilesListAnswer = {
  readonly root: string
  readonly path: string
  readonly entries: readonly FilesListEntry[]
  readonly truncated: boolean
  readonly limit: number
}

export type FilesReadInput = {
  readonly sessionId: string
  readonly machine: string
  readonly root: string
  readonly path: string
  /** Historical navigation guard: the root must still name this canonical path. */
  readonly expectedRootPath?: string
  /** Historical navigation guard: the bytes read must still have this revision. */
  readonly expectedRevision?: string
}
export type FilesReadAnswer = { readonly revision: string; readonly text: string }

export type FilesSaveInput = FilesReadInput & { readonly expectedRevision: string; readonly text: string }
export type FilesSaveAnswer =
  | { readonly kind: "saved"; readonly revision: string }
  | { readonly kind: "conflict"; readonly saved: FilesReadAnswer }

export type FilesCompleteInput = FilesReadInput & {
  readonly editorId: string
  readonly version: number
  readonly text: string
  readonly line: number
  readonly column: number
}
export type FilesCompleteItem = {
  readonly label: string
  readonly text: string
  readonly start: DeskPosition
  readonly end: DeskPosition
  readonly detail?: string
}
export type FilesCompleteAnswer = { readonly version: number; readonly items: readonly FilesCompleteItem[] }

/** `filesStatus`: what git says about a Worker's root right now — the
 *  branch, the head and every changed path — asked by the desk while
 *  something on it is looking. Tend watches no filesystem, so this is the
 *  desk's own way of noticing a checkout, a commit or an edit made in
 *  someone's terminal: an answer whose `fingerprint` differs from the last
 *  is the whole signal to list the folders again. */
export type FilesStatusInput = { readonly sessionId: string; readonly root: string }
export type FileChangeKind = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflict"
export type FileChange = {
  readonly path: string
  readonly kind: FileChangeKind
  /** Whether the index holds it — staged, in git's word. */
  readonly staged: boolean
  /** A rename's old path. */
  readonly from?: string
}
export type FilesStatusAnswer =
  | {
      readonly kind: "git"
      /** The branch name, or null when the head is detached. */
      readonly branch: string | null
      /** The commit the head names, in full; empty in a repository with no commit yet. */
      readonly head: string
      readonly changes: readonly FileChange[]
      /** More changes than the cap; the list is the first of them. */
      readonly truncated: boolean
      /** One value for one state of the tree: same value, nothing moved. */
      readonly fingerprint: string
    }
  | { readonly kind: "none"; readonly reason: string }

/** `filesIndex`: bounded, root-bound file and folder rows for finding a
 *  destination anywhere in the tree (⌘P). The source union retains `git`
 *  while older replies are decoded; the current producer always walks. */
export type FilesIndexInput = { readonly sessionId: string; readonly root: string }
export type FilesIndexRow = { readonly path: string; readonly kind: "file" | "directory" }
export type FilesIndexPartialReason =
  | { readonly kind: "depth-limit"; readonly path: string }
  | { readonly kind: "directory-list-limit"; readonly path: string }
  | { readonly kind: "row-limit" }
  | { readonly kind: "byte-limit" }
export type FilesIndexAnswer = {
  /** Every observed file and directory, including empty and ignored directories. */
  readonly rows: readonly FilesIndexRow[]
  /** Compatibility projection retained for existing file-open callers. */
  readonly paths: readonly string[]
  /** Kept during migration; equivalent to `partialReasons.length > 0`. */
  readonly truncated: boolean
  readonly partialReasons: readonly FilesIndexPartialReason[]
  readonly source: "git" | "walk"
}

/** `filesGrep`: the lines under a Worker's root that hold `query` as plain
 *  text — `git grep` (tracked and untracked, ignored left out) in a
 *  repository, `grep -r` outside one. Case matters only when the query has
 *  a capital. */
export type FilesGrepInput = { readonly sessionId: string; readonly root: string; readonly query: string }
export type FilesGrepHit = {
  readonly path: string
  /** 1-based. */
  readonly line: number
  /** 0-based UTF-16 units into `text`. */
  readonly column: number
  /** The line, trimmed to a bounded length. */
  readonly text: string
}
export type FilesGrepAnswer = {
  readonly hits: readonly FilesGrepHit[]
  readonly truncated: boolean
}

/** `filesSymbols`: what the language server knows by that name across the
 *  workspace (`workspace/symbol`). Refused with the LSP's own reason where
 *  none is served. */
export type FilesSymbolsInput = {
  readonly sessionId: string
  readonly root: string
  readonly query: string
  /** A file to open in the server first when it holds none: the server
   *  finds symbols in the project of an open file, and knows no project
   *  until one is. The desk hands it the file it is showing. */
  readonly anchorPath?: string
}
export type FileSymbolKind = "function" | "method" | "class" | "interface" | "type" | "enum" | "variable" | "constant" | "property" | "other"
export type FileSymbol = {
  readonly name: string
  readonly kind: FileSymbolKind
  readonly path: string
  readonly line: number
  readonly column: number
  /** The class or module it sits in, when the server says. */
  readonly container?: string
}
export type FilesSymbolsAnswer = { readonly symbols: readonly FileSymbol[]; readonly truncated: boolean }

/** The header line of the block Ask / Edit attach to the next message —
 *  the file counterpart of the board delta's `[tend board]`. */
export const TEND_FILE_HEADER = "[tend file]"

/* ————— what a session's Files surface stands on (pairing on Workers) ————— */

/** One session's file root as the draw labels it, and whether completion is
 *  served there: the per-session entry `draw.files[sessionId]` carries. A
 *  session without an entry has no Files — a Worker with no workspace yet,
 *  or one in a foreign checkout Tend never provisioned. */
export type DeskFiles = { readonly root: string; readonly label: string; readonly lsp: DeskLsp }

/** `focus.ts` — the last segment of a root-relative path. */
export const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1)

/** `line 12` · `lines 127–130` — the words a range is printed as everywhere. */
export const rangeWords = (range: DeskRange): string =>
  range.start.line === range.end.line ? `line ${range.start.line}` : `lines ${range.start.line}–${range.end.line}`

/** `focus.ts · lines 127–130` — the cue row's words. */
export const revealWords = (cue: DeskReveal): string =>
  `${baseName(cue.path)}${cue.range === undefined ? "" : ` · ${rangeWords(cue.range)}`}`

/** `reveal · focus.ts · lines 127–130` — the cue as a session's row wears it. */
export const cueChip = (cue: DeskReveal): string => `reveal · ${revealWords(cue)}`
