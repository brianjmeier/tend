import type { FolderNames, YourFolder } from "../../protocol/src/index"

export type YourFolderReading = { readonly kind: "reading" } | { readonly kind: "read"; readonly folder: YourFolder } | { readonly kind: "refused"; readonly why: string }

export type YourFolderTone = "quiet" | "working" | "refused"

export type YourFolderLine = { readonly label: string; readonly names: string }

export type YourFolderView = { readonly tone: YourFolderTone; readonly words: string; readonly lines: readonly YourFolderLine[] }

const namesOf = (ids: readonly string[]): string => (ids.length === 0 ? "none" : ids.join(", "))

const holdsNothing = (names: FolderNames): boolean => names.roles.length === 0 && names.toolkits.length === 0

const linesOf = (names: FolderNames, roles: string, toolkits: string): readonly YourFolderLine[] => [
  { label: roles, names: namesOf(names.roles) },
  { label: toolkits, names: namesOf(names.toolkits) },
]

const stillRunning = (names: FolderNames): readonly YourFolderLine[] => (holdsNothing(names) ? [] : linesOf(names, "Roles still running from your folder", "Toolkits still running from your folder"))

const folderView = (folder: YourFolder): YourFolderView => {
  if (folder.kind === "unnamed") return { tone: "quiet", words: "Name a folder that holds toolkits/, roles/ or both, and its toolkits and roles load beside Tend's own.", lines: [] }
  if (folder.kind === "loading") return { tone: "working", words: `Loading ${folder.folder}.`, lines: [] }
  if (folder.kind === "refused") return { tone: "refused", words: folder.why, lines: [...stillRunning(folder), ...linesOf(folder.shipped, "Tend's own roles", "Tend's own toolkits")] }
  if (holdsNothing(folder)) return { tone: "quiet", words: "Loaded, and it holds no toolkit or role yet.", lines: [] }
  return { tone: "quiet", words: "Loaded beside Tend's own.", lines: linesOf(folder, "Roles from your folder", "Toolkits from your folder") }
}

export const yourFolderView = (reading: YourFolderReading): YourFolderView => {
  if (reading.kind === "reading") return { tone: "working", words: "Asking what came from your folder.", lines: [] }
  if (reading.kind === "refused") return { tone: "refused", words: reading.why, lines: [] }
  return folderView(reading.folder)
}
