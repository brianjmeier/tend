/**
 * The Worker desk's shapes — declared once in the shared lib, imported
 * type-only by both halves (a context draws them, a view renders them), so
 * the compiler checks the contract Tend refuses to know (§5, §8).
 *
 * Positions follow the file-authoring precedent: lines 1-based, columns
 * 0-based UTF-16 code units excluding the terminator, ranges start-inclusive
 * and end-exclusive. See backend-contract.md for every action's shape.
 */

export type DeskPosition = { readonly line: number; readonly column: number }
export type DeskRange = { readonly start: DeskPosition; readonly end: DeskPosition }

/** A configured root as the draw labels it: `name` is the key every action
 *  takes, `label` the word people see. */
export type DeskRoot = { readonly name: string; readonly label: string }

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
  readonly by: "agent" | "context"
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

export type DeskDraw = {
  readonly roots: readonly DeskRoot[]
  readonly lsp: DeskLsp
  /** Per-session reveal cue, keyed by session id. */
  readonly reveal: Readonly<Record<string, DeskReveal>>
  /** When an agent last said it moved that Worker's working tree (DK-12),
   *  keyed by session id. A value that CHANGES is the whole signal; what
   *  moved is not said, because the desk has nothing to do with the answer.
   *  Absent until an agent says so. */
  readonly treeMoved?: Readonly<Record<string, string>>
}

/** The default card shape (`tend/kit`'s default card reads this subset). */
export type DeskCard = {
  readonly title?: string
  readonly chips?: readonly string[]
  readonly tone?: "neutral" | "active" | "warning" | "critical"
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

/** The header line of the block Ask / Edit attach to the next message —
 *  the file counterpart of the board delta's `[tend board]`. */
export const TEND_FILE_HEADER = "[tend file]"

/** What the desk treats an undrawn region as. */
export const EMPTY_DESK_DRAW: DeskDraw = {
  roots: [],
  lsp: { kind: "off", reason: "The context has not drawn yet." },
  reveal: {},
}

/* ————— what a session's Files surface stands on (pairing on Workers) ————— */

/** One session's file root as the draw labels it, and whether completion is
 *  served there: the per-session entry `draw.files[sessionId]` carries. A
 *  session without an entry has no Files — a Worker with no workspace yet,
 *  or one in a foreign checkout Tend never provisioned. */
export type DeskFiles = { readonly root: string; readonly label: string; readonly lsp: DeskLsp }

const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1)

/** `line 12` · `lines 127–130` — the words a range is printed as everywhere. */
export const rangeWords = (range: DeskRange): string =>
  range.start.line === range.end.line ? `line ${range.start.line}` : `lines ${range.start.line}–${range.end.line}`

/** `focus.ts · lines 127–130` — the cue row's words. */
export const revealWords = (cue: DeskReveal): string =>
  `${baseName(cue.path)}${cue.range === undefined ? "" : ` · ${rangeWords(cue.range)}`}`

/** `reveal · focus.ts · lines 127–130` — the cue as a session's row wears it. */
export const cueChip = (cue: DeskReveal): string => `reveal · ${revealWords(cue)}`
