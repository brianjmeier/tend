import type { SettingId } from "../../../../packages/protocol/src/index"
import { hexOf, type Files } from "../../../../packages/world/src/index"
import type { SecretStore } from "./index"

const encoder = new TextEncoder()

const decoder = new TextDecoder()

export const fileSecretStore = (files: Pick<Files, "read" | "writePrivate" | "remove" | "kind">, folder: string): SecretStore => {
  const pathOf = (id: SettingId): string => `${folder}/${hexOf(encoder.encode(id))}`
  return {
    read: async (id) => ((await files.kind(pathOf(id))).kind === "file" ? decoder.decode(await files.read(pathOf(id))) : null),
    keep: (id, value) => files.writePrivate(pathOf(id), encoder.encode(value)),
    remove: (id) => files.remove(pathOf(id)),
  }
}
