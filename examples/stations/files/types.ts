
export type FilesPosition = { readonly line: number; readonly column: number }
export type FilesRange = { readonly start: FilesPosition; readonly end: FilesPosition }

export type FilesRoot = { readonly name: string; readonly label: string }

export type FilesLsp = { readonly kind: "on" } | { readonly kind: "off"; readonly reason: string }

export type FilesReveal = {
  readonly root: string
  readonly path: string
  readonly range?: FilesRange
  readonly note?: string
  readonly revision?: string
  readonly at: string
  readonly by: "agent" | "station"
}

export type FilesDraw = {
  readonly roots: readonly FilesRoot[]
  readonly lsp: FilesLsp
  readonly reveal: Readonly<Record<string, FilesReveal>>
}

export type FilesCard = {
  readonly title?: string
  readonly chips?: readonly string[]
  readonly tone?: "neutral" | "active" | "warning" | "critical"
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

export type FilesReadInput = { readonly sessionId: string; readonly machine: string; readonly root: string; readonly path: string }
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
  readonly start: FilesPosition
  readonly end: FilesPosition
  readonly detail?: string
}
export type FilesCompleteAnswer = { readonly version: number; readonly items: readonly FilesCompleteItem[] }
