import { at, decodeWith, dict, hand, list, struct, text, TendyId, type After, type At, type GardenSnooze, type Hand, type Json } from "../../../../packages/protocol/src/index"
import { partKey } from "../runtime/stores"
import type { Doc, PartKey } from "../state/index"

export type SnoozePlace = { readonly parent: TendyId; readonly earlier: readonly TendyId[]; readonly above: readonly TendyId[] }

export type Snoozed = { readonly id: string; readonly until: At; readonly at: At; readonly by: Hand; readonly why: string; readonly place: SnoozePlace }

export type Snoozes = ReadonlyMap<TendyId, Snoozed>

const place = struct<SnoozePlace>({ parent: TendyId, earlier: list(TendyId), above: list(TendyId) })

const snoozed = struct<Snoozed>({ id: text, until: at, at, by: hand, why: text, place })

const snoozesCodec = dict(TendyId, snoozed)

export const SNOOZES = partKey(["roster", "snoozes"])

export const BACKYARD = partKey(["roster", "backyard"])

export const BACKYARD_NAME = "Backyard"

export const snoozesIn = (doc: Doc): Map<TendyId, Snoozed> => {
  const raw = doc.part(SNOOZES)
  const read = raw === null ? null : decodeWith(snoozesCodec, raw)
  return new Map(read?.kind === "decoded" ? (Object.entries(read.value) as [TendyId, Snoozed][]) : [])
}

export const backyardIn = (doc: Doc): TendyId | null => {
  const read = decodeWith(TendyId, doc.part(BACKYARD))
  return read.kind === "decoded" ? read.value : null
}

export const snoozesShown = (snoozes: Snoozes): readonly GardenSnooze[] => [...snoozes].map(([garden, one]) => ({ garden, until: one.until }))

export const snoozesPart = (snoozes: Snoozes): Json => Object.fromEntries([...snoozes].map(([garden, one]) => [garden, one as unknown as Json]))

export const earlierOf = (order: readonly TendyId[], tendy: TendyId, parent: TendyId, parentOf: (id: TendyId) => TendyId | null): readonly TendyId[] =>
  order.slice(0, Math.max(0, order.indexOf(tendy))).filter((id) => parentOf(id) === parent).reverse()

export type Replanted = { readonly parent: TendyId; readonly after: After | "last" }

export type Grounds = { readonly living: (id: TendyId) => boolean; readonly backyard: (id: TendyId) => boolean; readonly parentOf: (id: TendyId) => TendyId | null; readonly home: TendyId }

export const placeBack = (where: SnoozePlace, grounds: Grounds): Replanted => {
  const parent = [where.parent, ...where.above].find((id) => grounds.living(id) && !grounds.backyard(id)) ?? grounds.home
  if (parent !== where.parent) return { parent, after: "last" }
  return { parent, after: where.earlier.find((id) => grounds.parentOf(id) === parent) ?? "first" }
}
