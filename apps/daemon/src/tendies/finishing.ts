import { decodedOr, filledSince, nullable, ResultId, struct, TendyId as TendyIdCodec, union, whole, words, type Json, type ResultId as Result, type TendyId, type WorkState } from "../../../../packages/protocol/src/index"
import type { RosterEntry } from "../../../../packages/tend/src/ports"
import { partKey } from "../runtime/stores"
import type { Doc, PartKey } from "../state/index"

export type Round = { readonly n: number; readonly state: "open" | "reminded" | "closed" | "missed" }

export type Told = { readonly kind: "none" } | { readonly kind: "result"; readonly id: Result }

export type Finishing = { readonly starter: TendyId | null; readonly starterRound: number | null; readonly round: Round; readonly told: Told }

const finishingCodec = filledSince({ starterRound: null }, struct<Finishing>({
  starter: nullable(TendyIdCodec),
  starterRound: nullable(whole),
  round: struct<Round>({ n: whole, state: words<Round["state"]>(["open", "reminded", "closed", "missed"]) }),
  told: union<Told>({ none: {}, result: { id: ResultId } }),
}))

export const finishingKey = (tendy: TendyId): PartKey => partKey(["finishing", tendy])

const decodedFinishing = new WeakMap<object, Finishing | "none">()

export const finishingIn = (doc: Doc, tendy: TendyId): Finishing | "none" => {
  const part = doc.part(finishingKey(tendy))
  if (part === null) return "none"
  if (typeof part === "object") {
    const kept = decodedFinishing.get(part)
    if (kept !== undefined) return kept
    const read = decodedOr<Finishing | "none">(finishingCodec, part, "none")
    decodedFinishing.set(part, read)
    return read
  }
  return decodedOr<Finishing | "none">(finishingCodec, part, "none")
}

export const firstRound = (starter: TendyId | null, starterRound: number | null): Finishing => ({ starter, starterRound, round: { n: 1, state: "open" }, told: { kind: "none" } })

export const finishingPart = (tendy: TendyId, finishing: Finishing): readonly [PartKey, Json] => [finishingKey(tendy), finishing as unknown as Json]

export const isOver = (round: Round): boolean => round.state === "closed" || round.state === "missed"

export const roundAhead = (finishing: Finishing | "none"): number | null => (finishing === "none" ? null : isOver(finishing.round) ? finishing.round.n + 1 : finishing.round.n)

export const owesFor = (child: Finishing | "none", starter: TendyId, kept: Finishing | "none"): boolean =>
  child !== "none" && child.starter === starter && !isOver(child.round) && (child.starterRound === null || child.starterRound === roundAhead(kept))

export const excuses = (child: Finishing | "none", state: WorkState, starter: TendyId, kept: Finishing | "none"): boolean => state.kind !== "stoppedByDaemon" && owesFor(child, starter, kept)

export const owingOf = (finishing: Finishing | "none"): RosterEntry["owing"] => (finishing === "none" || finishing.round.state === "closed" ? "nothing" : finishing.round.state)
