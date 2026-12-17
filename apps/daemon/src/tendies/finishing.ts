import { at, decodedOr, filledSince, hand, list, nullable, ResultId, struct, text, TendyId as TendyIdCodec, union, whole, words, type At, type Json, type ResultId as Result, type TendyId, type WorkState } from "../../../../packages/protocol/src/index"
import { CallName } from "../../../../packages/tend/src/ids"
import type { Cause, RosterEntry, Stall } from "../../../../packages/tend/src/ports"
import { partKey } from "../runtime/stores"
import type { Doc, PartKey } from "../state/index"

export type Miss = { readonly at: At; readonly owes: readonly CallName[]; readonly failure: string }

export type Round = { readonly n: number; readonly state: "open" | "reminded" | "closed" | "missed"; readonly cause: Cause | null; readonly miss: Miss | null }

export type Told = { readonly kind: "none" } | { readonly kind: "result"; readonly id: Result }

export type Sending = { readonly to: TendyId; readonly words: string; readonly key: string; readonly kind: "reminder" | "told" }

export type Finishing = { readonly starter: TendyId | null; readonly starterRound: number | null; readonly round: Round; readonly told: Told; readonly sending: readonly Sending[] }

const causeCodec = struct<Cause>({ kind: words<Cause["kind"]>(["start", "assign", "followUp"]), by: hand })

const missCodec = struct<Miss>({ at, owes: list(CallName), failure: text })

const sendingCodec = struct<Sending>({ to: TendyIdCodec, words: text, key: text, kind: words<Sending["kind"]>(["reminder", "told"]) })

const finishingCodec = filledSince({ starterRound: null, sending: [] }, struct<Finishing>({
  starter: nullable(TendyIdCodec),
  starterRound: nullable(whole),
  round: filledSince({ cause: null, miss: null }, struct<Round>({ n: whole, state: words<Round["state"]>(["open", "reminded", "closed", "missed"]), cause: nullable(causeCodec), miss: nullable(missCodec) })),
  told: union<Told>({ none: {}, result: { id: ResultId } }),
  sending: list(sendingCodec),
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

export const openRound = (n: number, cause: Cause): Round => ({ n, state: "open", cause, miss: null })

export const firstRound = (starter: TendyId | null, starterRound: number | null, cause: Cause): Finishing => ({ starter, starterRound, round: openRound(1, cause), told: { kind: "none" }, sending: [] })

export const finishingPart = (tendy: TendyId, finishing: Finishing): readonly [PartKey, Json] => [finishingKey(tendy), finishing as unknown as Json]

export const isOver = (round: Round): boolean => round.state === "closed" || round.state === "missed"

export const roundAhead = (finishing: Finishing | "none"): number | null => (finishing === "none" ? null : isOver(finishing.round) ? finishing.round.n + 1 : finishing.round.n)

export const owesFor = (child: Finishing | "none", starter: TendyId, kept: Finishing | "none"): boolean =>
  child !== "none" && child.starter === starter && !isOver(child.round) && (child.starterRound === null || child.starterRound === roundAhead(kept))

export const unrevived = (state: WorkState): boolean => state.kind === "stoppedByDaemon" && state.revival.kind === "refused"

export const excuses = (child: Finishing | "none", state: WorkState, starter: TendyId, kept: Finishing | "none"): boolean => !unrevived(state) && owesFor(child, starter, kept)

const owingOf = (finishing: Finishing | "none"): RosterEntry["owing"] => (finishing === "none" || finishing.round.state === "closed" ? "nothing" : finishing.round.state)

const stallOf = (finishing: Finishing | "none"): Stall | null =>
  finishing === "none" || finishing.round.state !== "missed" || finishing.round.miss === null ? null : { ...finishing.round.miss, cause: finishing.round.cause }

export const finishedOf = (finishing: Finishing | "none"): Pick<RosterEntry, "owing" | "generation" | "stall"> => ({ owing: owingOf(finishing), generation: finishing === "none" ? 0 : finishing.round.n, stall: stallOf(finishing) })
