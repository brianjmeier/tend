import { decodeWith, struct, whole, type Json, type Tend } from "tend"

import { keptFacts, type PrFacts } from "../github/facts"
import type { PrRef } from "./reads"

export const SEEN_FRESH_MS = 5 * 60_000

const seenKey = (ref: PrRef): string => `seen:${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}#${ref.number}`

const seen = struct<{ readonly at: number; readonly facts: PrFacts }>({ at: whole, facts: keptFacts })

export const keepSeen = async (tend: Pick<Tend, "store" | "world">, ref: PrRef, facts: PrFacts): Promise<void> => {
  await tend.store.put(seenKey(ref), { at: tend.world.clock.now(), facts: facts as unknown as Json })
}

export const seenLately = async (tend: Pick<Tend, "store" | "world">, ref: PrRef): Promise<PrFacts | null> => {
  const read = decodeWith(seen, await tend.store.get(seenKey(ref)))
  if (read.kind === "refused") return null
  return tend.world.clock.now() - read.value.at < SEEN_FRESH_MS ? read.value.facts : null
}
