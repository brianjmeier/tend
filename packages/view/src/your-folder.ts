import type { FolderNames, YourFolder } from "../../protocol/src/index"

export type YourFolderReading = { readonly kind: "reading" } | { readonly kind: "read"; readonly folder: YourFolder } | { readonly kind: "refused"; readonly why: string }

export type YourFolderTone = "quiet" | "noted" | "working" | "refused"

export type YourFolderLine = { readonly label: string; readonly names: string }

export type YourFolderView = { readonly tone: YourFolderTone; readonly words: string | null; readonly lines: readonly YourFolderLine[] }

const namesOf = (ids: readonly string[]): string => (ids.length === 0 ? "none" : ids.join(", "))

const holdsNothing = (names: FolderNames): boolean => names.roles.length === 0 && names.toolkits.length === 0

const linesOf = (names: FolderNames, roles: string, toolkits: string): readonly YourFolderLine[] => [
  { label: roles, names: namesOf(names.roles) },
  { label: toolkits, names: namesOf(names.toolkits) },
]

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`

const ownStillRunning = (shipped: FolderNames): YourFolderLine => ({ label: "Still running of Tend's own", names: `${counted(shipped.roles.length, "role")} and ${counted(shipped.toolkits.length, "toolkit")}` })

const stillRunning = (names: FolderNames): readonly YourFolderLine[] => (holdsNothing(names) ? [] : linesOf(names, "Roles still running from your folder", "Toolkits still running from your folder"))

const namedView = (folder: Exclude<YourFolder, { readonly kind: "unnamed" }>, loading: string): YourFolderView => {
  if (folder.kind === "loading") return { tone: "working", words: loading, lines: [] }
  if (folder.kind === "refused") return { tone: "refused", words: `Refused: ${folder.why}`, lines: [...stillRunning(folder), ownStillRunning(folder.shipped)] }
  if (folder.notes.length > 0) return { tone: "noted", words: `Loaded, but ${folder.notes.join("; and ")}.`, lines: holdsNothing(folder) ? [] : linesOf(folder, "Roles from your folder", "Toolkits from your folder") }
  if (holdsNothing(folder)) return { tone: "quiet", words: "Loaded, and it holds no toolkit or role yet.", lines: [] }
  return { tone: "quiet", words: "Loaded.", lines: linesOf(folder, "Roles from your folder", "Toolkits from your folder") }
}

const handedView = (folder: YourFolder): YourFolderView => {
  if (folder.kind === "unnamed") return { tone: "quiet", words: "Nothing is handed from the machine you sit at.", lines: [] }
  const view = namedView(folder, "Loading.")
  return { ...view, lines: [{ label: "Handed from the machine you sit at", names: folder.folder }, ...view.lines] }
}

const folderView = (folder: YourFolder): YourFolderView => {
  if (folder.from === "handed") return handedView(folder)
  if (folder.kind === "unnamed") return { tone: "quiet", words: null, lines: [] }
  return namedView(folder, `Loading ${folder.folder}.`)
}

export const yourFolderView = (reading: YourFolderReading): YourFolderView => {
  if (reading.kind === "reading") return { tone: "working", words: "Asking about your folder.", lines: [] }
  if (reading.kind === "refused") return { tone: "refused", words: reading.why, lines: [] }
  return folderView(reading.folder)
}
