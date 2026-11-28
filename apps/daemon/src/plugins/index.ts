import type { PluginLine } from "../../../../packages/protocol/src/index"
import type { Files } from "../../../../packages/world/src/index"

export type Hashing = { readonly files: Pick<Files, "read" | "kind">; readonly digest: (bytes: Uint8Array) => Promise<Uint8Array> }

export const placedSha256 = async (_hashing: Hashing, _folder: string, _files: readonly string[]): Promise<string | null> => null

export const linesIn = async (_hashing: Hashing, _folder: string): Promise<readonly PluginLine[]> => []
