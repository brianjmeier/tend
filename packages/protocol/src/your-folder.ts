import { list, struct, text, union, words } from "./decode"
import { RoleId, ToolkitId } from "./ids"

export type YourFolderOn = { readonly machine: string }

export type FolderNames = { readonly roles: readonly RoleId[]; readonly toolkits: readonly ToolkitId[] }

export type YourFolderFrom = "here" | "handed"

export type YourFolder =
  | { readonly kind: "unnamed"; readonly from: YourFolderFrom }
  | { readonly kind: "loading"; readonly from: YourFolderFrom; readonly folder: string }
  | { readonly kind: "current"; readonly from: YourFolderFrom; readonly folder: string; readonly roles: readonly RoleId[]; readonly toolkits: readonly ToolkitId[] }
  | { readonly kind: "refused"; readonly from: YourFolderFrom; readonly folder: string; readonly why: string; readonly roles: readonly RoleId[]; readonly toolkits: readonly ToolkitId[]; readonly shipped: FolderNames }

export const yourFolderOn = struct<YourFolderOn>({ machine: text })

const folderNames = struct<FolderNames>({ roles: list(RoleId), toolkits: list(ToolkitId) })

const yourFolderFrom = words<YourFolderFrom>(["here", "handed"])

export const yourFolder = union<YourFolder>({
  unnamed: { from: yourFolderFrom },
  loading: { from: yourFolderFrom, folder: text },
  current: { from: yourFolderFrom, folder: text, roles: list(RoleId), toolkits: list(ToolkitId) },
  refused: { from: yourFolderFrom, folder: text, why: text, roles: list(RoleId), toolkits: list(ToolkitId), shipped: folderNames },
})
