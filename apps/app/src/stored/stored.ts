import type { Call, Called } from "../../../../packages/client/src/index"
import type { Json } from "../../../../packages/protocol/src/index"
import { noticeOf, outcomeOf } from "../outcome"

export type StoredRead = { readonly kind: "read"; readonly value: Json | null } | { readonly kind: "refused"; readonly why: string }

export type Stored = {
  readonly read: (key: string) => Promise<StoredRead>
  readonly write: (key: string, value: Json | null) => Promise<string | null>
  readonly follow: (key: string, heard: (read: StoredRead) => void) => () => void
}

const readOf = (called: Called<"stored.read" | "stored.next">): StoredRead => {
  const outcome = outcomeOf(called)
  return outcome.kind === "answer" ? { kind: "read", value: outcome.answer.value } : { kind: "refused", why: outcome.why }
}

const same = (one: Json | null, other: Json | null): boolean => JSON.stringify(one) === JSON.stringify(other)

export const storedOver = (call: Call): Stored => {
  const read = async (key: string): Promise<StoredRead> => readOf(await call("stored.read", { key }))

  const followed = async (key: string, heard: (read: StoredRead) => void, following: () => boolean): Promise<void> => {
    const first = await read(key)
    if (!following()) return
    heard(first)
    if (first.kind === "refused") return
    let held = first.value
    while (following()) {
      const next = readOf(await call("stored.next", { key, held }))
      if (following() && (next.kind === "refused" || !same(next.value, held))) heard(next)
      if (next.kind === "refused") return
      held = next.value
    }
  }

  return {
    read,
    write: async (key, value) => noticeOf(await call("stored.write", { key, value })),
    follow: (key, heard) => {
      let following = true
      void followed(key, heard, () => following)
      return () => {
        following = false
      }
    },
  }
}
