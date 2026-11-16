import { isRecord, type TendyId } from "../../../../packages/protocol/src/index"
import { ListenerId } from "../../../../packages/tend/src/ids"
import type { ListenerSource } from "../../../../packages/tend/src/work"
import type { Doc, PartKey } from "../state/index"
import { partKey, unsegment } from "./stores"

export const LISTENERS_AT_MOST = 16

export const LOOKS_AT_LEAST_MS = 1_000

export const writtenPart = (tendy: TendyId, id: ListenerId): PartKey => partKey(["listeners", "written", tendy, id])

export const lookPart = (tendy: TendyId, id: ListenerId): PartKey => partKey(["listeners", "looks", tendy, id])

export const tendyStoreScope = (tendy: TendyId): readonly string[] => ["listeners", "store", tendy]

const sourceOf = (id: string, kept: unknown): ListenerSource | null => {
  const parsed = ListenerId.parse(id)
  if (parsed.kind === "refused" || !isRecord(kept)) return null
  const { every, when, then } = kept
  if (typeof every !== "number" || typeof when !== "string" || typeof then !== "string") return null
  return { id: parsed.id, every, when, then }
}

export const writtenBy = (doc: Doc, tendy: TendyId): readonly ListenerSource[] => {
  const prefix = `${partKey(["listeners", "written", tendy])}/`
  return doc
    .keys()
    .filter((part) => part.startsWith(prefix) && !part.slice(prefix.length).includes("/"))
    .flatMap((part) => {
      const source = sourceOf(unsegment(part.slice(prefix.length)), doc.part(part))
      return source === null ? [] : [source]
    })
}
