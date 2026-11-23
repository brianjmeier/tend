import { decodeWith, list, struct, TendyId as TendyIdCodec, ToolkitId, whole, type TendyId } from "../../../../packages/protocol/src/index"
import type { Handed } from "../../../../packages/tend/src/holding"
import { CallName, PartName } from "../../../../packages/tend/src/ids"
import type { Missed } from "../../../../packages/tend/src/owing"
import { partKey } from "../runtime/stores"
import type { Doc, PartKey } from "../state/index"

const handedCodec = list(struct<Handed>({ toolkit: ToolkitId, part: PartName, by: TendyIdCodec }))

export const handedKey = (tendy: TendyId): PartKey => partKey(["handed", tendy])

export const handedIn = (doc: Doc, tendy: TendyId): readonly Handed[] => {
  const kept = doc.part(handedKey(tendy))
  if (kept === null) return []
  const decoded = decodeWith(handedCodec, kept)
  return decoded.kind === "decoded" ? decoded.value : []
}

export const handedWith = (doc: Doc, tendy: TendyId, handed: Handed): ReadonlyMap<PartKey, readonly Handed[]> => new Map([[handedKey(tendy), [...handedIn(doc, tendy), handed]]])

export const handedWithout = (doc: Doc, tendy: TendyId, gone: Pick<Handed, "toolkit" | "part">): ReadonlyMap<PartKey, readonly Handed[] | null> => {
  const left = handedIn(doc, tendy).filter((one) => one.toolkit !== gone.toolkit || one.part !== gone.part)
  return new Map([[handedKey(tendy), left.length === 0 ? null : left]])
}

const missedCodec = list(struct<Missed>({ call: CallName, missed: whole }))

export const missedKey = (tendy: TendyId): PartKey => partKey(["missed", tendy])

export const missedIn = (doc: Doc, tendy: TendyId): readonly Missed[] => {
  const kept = doc.part(missedKey(tendy))
  if (kept === null) return []
  const decoded = decodeWith(missedCodec, kept)
  return decoded.kind === "decoded" ? decoded.value : []
}

export const missedStillOwed = (doc: Doc, tendy: TendyId, owed: readonly CallName[]): ReadonlyMap<PartKey, readonly Missed[] | null> => missedWith(tendy, missedIn(doc, tendy).filter((one) => owed.includes(one.call)))

export const missedWith = (tendy: TendyId, missed: readonly Missed[]): ReadonlyMap<PartKey, readonly Missed[] | null> => new Map([[missedKey(tendy), missed.length === 0 ? null : missed]])
