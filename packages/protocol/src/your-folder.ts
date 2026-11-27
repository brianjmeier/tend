import { list, struct, text, union, words } from "./decode"
import { RoleId } from "./ids"

export type YourFolderOn = { readonly machine: string }

export type FolderNames = { readonly roles: readonly RoleId[]; readonly toolkits: readonly string[] }

export type YourFolderFrom = "here" | "handed"

export type FolderRefusal = { readonly name: string; readonly why: string }

export type YourFolder =
  | { readonly kind: "unnamed"; readonly from: YourFolderFrom }
  | { readonly kind: "loading"; readonly from: YourFolderFrom; readonly folder: string }
  | { readonly kind: "current"; readonly from: YourFolderFrom; readonly notes: readonly string[]; readonly refused: readonly FolderRefusal[]; readonly folder: string; readonly roles: readonly RoleId[]; readonly toolkits: readonly string[] }
  | { readonly kind: "refused"; readonly from: YourFolderFrom; readonly folder: string; readonly why: string; readonly roles: readonly RoleId[]; readonly toolkits: readonly string[]; readonly shipped: FolderNames }

export const yourFolderOn = struct<YourFolderOn>({ machine: text })

const folderNames = struct<FolderNames>({ roles: list(RoleId), toolkits: list(text) })

const folderRefusal = struct<FolderRefusal>({ name: text, why: text })

const yourFolderFrom = words<YourFolderFrom>(["here", "handed"])

export const yourFolder = union<YourFolder>({
  unnamed: { from: yourFolderFrom },
  loading: { from: yourFolderFrom, folder: text },
  current: { from: yourFolderFrom, notes: list(text), refused: list(folderRefusal), folder: text, roles: list(RoleId), toolkits: list(text) },
  refused: { from: yourFolderFrom, folder: text, why: text, roles: list(RoleId), toolkits: list(text), shipped: folderNames },
})
