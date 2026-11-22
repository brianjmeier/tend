import type { YourFolder, FolderNames } from "../../../../packages/protocol/src/index"
import { foldersOf } from "../registry/index"
import type { CodeState } from "./index"

const NOTHING: FolderNames = { roles: [], toolkits: [] }

export const yoursOf = (asked: readonly string[], state: CodeState): YourFolder => {
  const folder = foldersOf(asked).find((one) => one.kind === "yours")?.path
  if (folder === undefined) return { kind: "unnamed" }
  const line = state.folders.find((one) => one.folder.kind === "yours" && one.folder.path === folder)
  if (line === undefined || state.kind === "building") return { kind: "loading", folder }
  const shipped = state.folders.find((one) => one.folder.kind === "shipped")?.holds ?? NOTHING
  if (line.kind === "refused") return { kind: "refused", folder, why: line.why, ...line.holds, shipped }
  return { kind: "current", folder, ...line.holds }
}
