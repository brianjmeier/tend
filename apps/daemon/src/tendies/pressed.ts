import { decodeWith, list, pressed as pressedCodec, type Pressed, type TendyId } from "../../../../packages/protocol/src/index"
import { partKey } from "../runtime/stores"
import type { Doc, PartKey } from "../state/index"

export const PRESSES_KEPT = 200

const kept = list(pressedCodec)

export const pressedKey = (tendy: TendyId): PartKey => partKey(["pressed", tendy])

export const pressedIn = (doc: Doc, tendy: TendyId): readonly Pressed[] => {
  const part = doc.part(pressedKey(tendy))
  if (part === null) return []
  const read = decodeWith(kept, part)
  return read.kind === "decoded" ? read.value : []
}

export const pressedWith = (doc: Doc, tendy: TendyId, pressed: Pressed): ReadonlyMap<PartKey, readonly Pressed[]> => new Map([[pressedKey(tendy), [...pressedIn(doc, tendy), pressed].slice(-PRESSES_KEPT)]])
