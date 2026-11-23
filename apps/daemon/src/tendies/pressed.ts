import { decodeWith, list, pressKept, type PressKept, type TendyId } from "../../../../packages/protocol/src/index"
import { partKey } from "../runtime/stores"
import type { Doc, PartKey } from "../state/index"

export const PRESSES_KEPT = 200

const kept = list(pressKept)

export const pressedKey = (tendy: TendyId): PartKey => partKey(["pressed", tendy])

export const pressedIn = (doc: Doc, tendy: TendyId): readonly PressKept[] => {
  const part = doc.part(pressedKey(tendy))
  if (part === null) return []
  const read = decodeWith(kept, part)
  return read.kind === "decoded" ? read.value : []
}

export const pressedWith = (doc: Doc, tendy: TendyId, press: PressKept): ReadonlyMap<PartKey, readonly PressKept[]> => new Map([[pressedKey(tendy), [...pressedIn(doc, tendy), press].slice(-PRESSES_KEPT)]])
