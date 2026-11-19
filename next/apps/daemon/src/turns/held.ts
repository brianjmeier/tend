import { decodeWith, mailAbout, flag, goes, hand, keptFile, list, nullable, SayId, struct, text, words } from "../../../../packages/protocol/src/index"
import { FileError, type Files } from "../../../../packages/world/src/index"
import { NO_NOTICE, notice, type Notice } from "./hand-off"
import type { Delivery, LetterRow } from "./index"

export type Held = { readonly stopped: boolean; readonly words: readonly Delivery[]; readonly notice: Notice }

export const NOTHING_HELD: Held = { stopped: false, words: [], notice: NO_NOTICE }

const letterRow = struct<LetterRow>({ words: text, about: mailAbout })

const delivery = struct<Delivery>({ by: hand, words: text, kind: words<Delivery["kind"]>(["words", "mail", "wake"]), id: nullable(SayId), goes, files: list(keptFile), letter: nullable(letterRow) })

const held = struct<Held>({ stopped: flag, words: list(delivery), notice })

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
