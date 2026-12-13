import { decodedOr, ResultId, struct, TendyId as TendyIdCodec, union, whole, words, type Json, type ResultId as Result, type TendyId } from "../../../../packages/protocol/src/index"
import { partKey } from "../runtime/stores"
import type { Doc, PartKey } from "../state/index"

export type Round = { readonly n: number; readonly state: "open" | "reminded" | "closed" }

export type Told = { readonly kind: "none" } | { readonly kind: "result"; readonly id: Result }

export type Finishing = { readonly starter: TendyId; readonly round: Round; readonly told: Told }

const finishingCodec = struct<Finishing>({
  starter: TendyIdCodec,
  round: struct<Round>({ n: whole, state: words<Round["state"]>(["open", "reminded", "closed"]) }),
  told: union<Told>({ none: {}, result: { id: ResultId } }),
})

export const finishingKey = (tendy: TendyId): PartKey => partKey(["finishing", tendy])

export const finishingIn = (doc: Doc, tendy: TendyId): Finishing | "none" => decodedOr<Finishing | "none">(finishingCodec, doc.part(finishingKey(tendy)), "none")

export const firstRound = (starter: TendyId): Finishing => ({ starter, round: { n: 1, state: "open" }, told: { kind: "none" } })

export const finishingPart = (tendy: TendyId, finishing: Finishing): readonly [PartKey, Json] => [finishingKey(tendy), finishing as unknown as Json]
