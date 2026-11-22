import { list, struct, text, union } from "./decode"
import { RoleId, ToolkitId } from "./ids"

export type YourFolderOn = { readonly machine: string }

export type FolderNames = { readonly roles: readonly RoleId[]; readonly toolkits: readonly ToolkitId[] }

export type YourFolder =
  | { readonly kind: "unnamed" }
  | { readonly kind: "loading"; readonly folder: string }
  | { readonly kind: "current"; readonly folder: string; readonly roles: readonly RoleId[]; readonly toolkits: readonly ToolkitId[] }
  | { readonly kind: "refused"; readonly folder: string; readonly why: string; readonly roles: readonly RoleId[]; readonly toolkits: readonly ToolkitId[]; readonly shipped: FolderNames }

export const yourFolderOn = struct<YourFolderOn>({ machine: text })

const folderNames = struct<FolderNames>({ roles: list(RoleId), toolkits: list(ToolkitId) })

export const yourFolder = union<YourFolder>({
  unnamed: {},
  loading: { folder: text },
  current: { folder: text, roles: list(RoleId), toolkits: list(ToolkitId) },
  refused: { folder: text, why: text, roles: list(RoleId), toolkits: list(ToolkitId), shipped: folderNames },
})
