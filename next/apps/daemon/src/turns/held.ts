import { decodeWith, flag, hand, list, nullable, struct, text, words } from "../../../../packages/protocol/src/index"
import { FileError, type Files } from "../../../../packages/world/src/index"
import type { Delivery } from "./conversation"

export type Held = { readonly stopped: boolean; readonly words: readonly Delivery[]; readonly notice: string | null }

export const NOTHING_HELD: Held = { stopped: false, words: [], notice: null }

const delivery = struct<Delivery>({ by: hand, words: text, kind: words<Delivery["kind"]>(["words", "mail", "hand-off", "wake"]) })

const held = struct<Held>({ stopped: flag, words: list(delivery), notice: nullable(text) })

export type ReadHeld = { readonly kind: "read"; readonly held: Held } | { readonly kind: "unreadable"; readonly why: string }

export const heldText = (kept: Held): string => JSON.stringify(kept)

export const readHeld = async (files: Files, path: string): Promise<ReadHeld> => {
  let bytes: Uint8Array
  try {
    bytes = await files.read(path)
  } catch (error) {
    if (error instanceof FileError && error.kind === "missing") return { kind: "read", held: NOTHING_HELD }
    throw error
  }
  try {
    const read = decodeWith(held, JSON.parse(new TextDecoder().decode(bytes)))
    return read.kind === "decoded" ? { kind: "read", held: read.value } : { kind: "unreadable", why: read.why }
  } catch (error) {
    if (error instanceof SyntaxError) return { kind: "unreadable", why: error.message }
    throw error
  }
}

export const writeHeld = (files: Files, path: string, kept: Held): Promise<void> => files.writePrivate(path, new TextEncoder().encode(heldText(kept)))
