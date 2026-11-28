import type { Call } from "../../../../packages/client/src/index"
import type { Json } from "../../../../packages/protocol/src/index"

export type StoredRead = { readonly kind: "read"; readonly value: Json | null } | { readonly kind: "refused"; readonly why: string }

export type Stored = {
  readonly read: (key: string) => Promise<StoredRead>
  readonly write: (key: string, value: Json | null) => Promise<string | null>
  readonly follow: (key: string, heard: (read: StoredRead) => void) => () => void
}

const UNBUILT = "Stored facts are not built yet."

export const storedOver = (_call: Call): Stored => ({
  read: async () => ({ kind: "refused", why: UNBUILT }),
  write: async () => UNBUILT,
  follow: () => () => {},
})
