import { folderPathOf, type FolderListing, type ListedSetting, type TendyId } from "../../../../packages/protocol/src/index"
import type { RosterEntry } from "../../../../packages/tend/src/ports"
import { nameOf, thrownWords, type Files, type MachineId } from "../../../../packages/world/src/index"

export type FolderReading = {
  readonly files: Pick<Files, "list" | "kind" | "canonicalize">
  readonly home: string | null
  readonly known: () => readonly string[]
}

export type FolderRead = { readonly kind: "listed"; readonly listing: FolderListing } | { readonly kind: "refused"; readonly why: string }

const NO_HOME = "this machine's daemon was started with no HOME, so a folder is named from the root, like /Users/you"

const refusedWith = (why: string): FolderRead => ({ kind: "refused", why })

const leadsToFolder = async (files: FolderReading["files"], path: string): Promise<boolean> => {
  const found = await files.kind(path).catch(() => ({ kind: "missing" }) as const)
  if (found.kind !== "symlink") return found.kind === "folder"
  const to = await files.canonicalize(path).catch(() => null)
  return to !== null && (await files.kind(to).catch(() => ({ kind: "missing" }) as const)).kind === "folder"
}

const namesIn = async (files: FolderReading["files"], at: string): Promise<readonly string[] | string> => {
  const listed = await files.list(at).catch((error: unknown) => `the folders in ${at} could not be read (${thrownWords(error)})`)
  if (typeof listed === "string") return listed
  const folders = await Promise.all(listed.map(async (path) => ((await leadsToFolder(files, path)) ? [nameOf(path)] : [])))
  return folders.flat().sort()
}

export const foldersUnder = async (reading: FolderReading, asked: string | null): Promise<FolderRead> => {
  const named = asked ?? reading.home
  if (named === null) return refusedWith(NO_HOME)
  const at = folderPathOf(named)
  if (at === null) return refusedWith(`a folder is read from the root, like /Users/you, and ${named} does not start at /`)
  if (!(await leadsToFolder(reading.files, at))) {
    const found = await reading.files.kind(at).catch(() => ({ kind: "missing" }) as const)
    return refusedWith(found.kind === "missing" ? `${at} is not there` : `${at} is a file, not a folder`)
  }
  const folders = await namesIn(reading.files, at)
  if (typeof folders === "string") return refusedWith(folders)
  const git = await reading.files.kind(`${at === "/" ? "" : at}/.git`).catch(() => ({ kind: "missing" }) as const)
  return { kind: "listed", listing: { at, folders, known: reading.known(), repository: git.kind !== "missing" } }
}

const namedFolder = (listed: ListedSetting): readonly string[] => {
  const { control, value } = listed.setting
  return (control.kind === "folder" || control.kind === "repository") && typeof value === "string" && value.startsWith("/") ? [value] : []
}

export type Knowing = {
  readonly machine: MachineId
  readonly worktrees: string
  readonly entries: readonly Pick<RosterEntry, "id" | "machine" | "worktree">[]
  readonly here: readonly ListedSetting[]
  readonly listed: (garden: TendyId) => readonly ListedSetting[]
}

const underWorktrees = (path: string, worktrees: string): boolean => {
  const clean = folderPathOf(path)
  const root = folderPathOf(worktrees)
  return clean !== null && root !== null && (clean === root || clean.startsWith(`${root}/`))
}

export const knownFoldersOf = ({ machine, worktrees, entries, here, listed }: Knowing): readonly string[] => {
  const kept = entries.filter((entry) => entry.machine === machine)
  const known = [...[...here, ...kept.flatMap((entry) => listed(entry.id))].flatMap(namedFolder), ...kept.flatMap((entry) => (entry.worktree === null ? [] : [entry.worktree]))]
  return [...new Set(known)].filter((path) => !underWorktrees(path, worktrees)).sort()
}
