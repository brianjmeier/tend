
export type DeskPosition = { readonly line: number; readonly column: number }
export type DeskRange = { readonly start: DeskPosition; readonly end: DeskPosition }

export type DeskLsp = { readonly kind: "on" } | { readonly kind: "off"; readonly reason: string }

export type DeskReveal = {
  readonly root: string
  readonly path: string
  readonly range?: DeskRange
  readonly note?: string
  readonly revision?: string
  readonly at: string
  readonly by: "agent" | "station"
}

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
  readonly expectedRootPath?: string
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

export type FilesStatusInput = { readonly sessionId: string; readonly root: string }
export type FileChangeKind = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflict"
export type FileChange = {
  readonly path: string
  readonly kind: FileChangeKind
  readonly staged: boolean
  readonly from?: string
}
export type FilesStatusAnswer =
  | {
      readonly kind: "git"
      readonly branch: string | null
      readonly head: string
      readonly changes: readonly FileChange[]
      readonly truncated: boolean
      readonly fingerprint: string
    }
  | { readonly kind: "none"; readonly reason: string }

export type FilesIndexInput = { readonly sessionId: string; readonly root: string }
export type FilesIndexRow = { readonly path: string; readonly kind: "file" | "directory" }
export type FilesIndexPartialReason =
  | { readonly kind: "depth-limit"; readonly path: string }
  | { readonly kind: "directory-list-limit"; readonly path: string }
  | { readonly kind: "row-limit" }
  | { readonly kind: "byte-limit" }
export type FilesIndexAnswer = {
  readonly rows: readonly FilesIndexRow[]
  readonly paths: readonly string[]
  readonly truncated: boolean
  readonly partialReasons: readonly FilesIndexPartialReason[]
  readonly source: "git" | "walk"
}

export type FilesGrepInput = { readonly sessionId: string; readonly root: string; readonly query: string }
export type FilesGrepHit = {
  readonly path: string
  readonly line: number
  readonly column: number
  readonly text: string
}
export type FilesGrepAnswer = {
  readonly hits: readonly FilesGrepHit[]
  readonly truncated: boolean
}

export type FilesSymbolsInput = {
  readonly sessionId: string
  readonly root: string
  readonly query: string
  readonly anchorPath?: string
}
export type FileSymbolKind = "function" | "method" | "class" | "interface" | "type" | "enum" | "variable" | "constant" | "property" | "other"
export type FileSymbol = {
  readonly name: string
  readonly kind: FileSymbolKind
  readonly path: string
  readonly line: number
  readonly column: number
  readonly container?: string
}
export type FilesSymbolsAnswer = { readonly symbols: readonly FileSymbol[]; readonly truncated: boolean }

export const TEND_FILE_HEADER = "[tend file]"


export type DeskFiles = { readonly root: string; readonly label: string; readonly lsp: DeskLsp }

export const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1)

export const rangeWords = (range: DeskRange): string =>
  range.start.line === range.end.line ? `line ${range.start.line}` : `lines ${range.start.line}–${range.end.line}`

export const revealWords = (cue: DeskReveal): string =>
  `${baseName(cue.path)}${cue.range === undefined ? "" : ` · ${rangeWords(cue.range)}`}`

export const cueChip = (cue: DeskReveal): string => `reveal · ${revealWords(cue)}`
