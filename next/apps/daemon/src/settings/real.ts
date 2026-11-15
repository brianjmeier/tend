import type { SettingId } from "../../../../packages/protocol/src/index"
import type { Files } from "../../../../packages/world/src/index"
import type { SecretStore } from "./index"

const encoder = new TextEncoder()

const decoder = new TextDecoder()

const hex = (text: string): string => [...encoder.encode(text)].map((byte) => byte.toString(16).padStart(2, "0")).join("")

export const fileSecretStore = (files: Pick<Files, "read" | "writePrivate" | "remove" | "kind">, folder: string): SecretStore => {
  const pathOf = (id: SettingId): string => `${folder}/${hex(id)}`
  return {
    read: async (id) => ((await files.kind(pathOf(id))).kind === "file" ? decoder.decode(await files.read(pathOf(id))) : null),
    keep: (id, value) => files.writePrivate(pathOf(id), encoder.encode(value)),
    remove: (id) => files.remove(pathOf(id)),
  }
}
