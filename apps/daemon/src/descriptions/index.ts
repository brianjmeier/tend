import { decodeWith, described as describedCodec, NOT_DESCRIBED, type Answer, type Described, type GardenDescription, type GardenPress, type Json, type TendyId } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import { describedAnswer, pressFoundIn, type Describer, type Merged } from "../../../../packages/tend/src/describe"
import { thrownWords } from "../../../../packages/world/src/index"
import type { Place } from "../boards/index"
import { partKey } from "../runtime/stores"
import type { Doc, PartKey, Writer } from "../state/index"

export type DescriptionsOptions = {
  readonly describer: Describer
  readonly writer: Writer
  readonly place: (tendy: TendyId) => Place
  readonly touched: () => void
  readonly tell: (tendy: TendyId, words: string) => Promise<Answer>
}

export type Descriptions = {
  write(tendy: TendyId, statements: string): Promise<Answer>
  read(tendy: TendyId): Described
  press(press: GardenPress): Promise<Answer>
  shown(live: readonly TendyId[]): readonly GardenDescription[]
}

const descriptionKey = (tendy: TendyId): PartKey => partKey(["descriptions", tendy])

const describedIn = (doc: Doc, tendy: TendyId): Described => {
  const part = doc.part(descriptionKey(tendy))
  if (part === null) return NOT_DESCRIBED
  const read = decodeWith(describedCodec, part)
  return read.kind === "decoded" ? read.value : NOT_DESCRIBED
}

const keptText = (described: Described): string => (described.kind === "described" ? described.text : "")

type Placed = { readonly kind: "here"; readonly name: string } | { readonly kind: "refused"; readonly answer: Answer }

const placedOf = (place: Place, tendy: TendyId, doing: string): Placed => {
  if (place.kind === "here") return { kind: "here", name: place.name }
  if (place.kind === "ended") return { kind: "refused", answer: refused("gone", `${place.name} has ended, so its garden is not ${doing}: restore ${place.name} first`) }
  return { kind: "refused", answer: refused("unreachable", `no Tendy ${tendy} is kept on this machine, so its garden is not ${doing} here`) }
}

export const descriptions = ({ describer, writer, place, touched, tell }: DescriptionsOptions): Descriptions => ({
  write: async (tendy, statements) => {
    const placed = placedOf(place(tendy), tendy, "described")
    if (placed.kind === "refused") return placed.answer
    const outcome: { merged: Merged } = { merged: { kind: "refused", reasons: [] } }
    try {
      await writer.commit((doc) => {
        outcome.merged = describer.merged(keptText(describedIn(doc, tendy)), statements)
        if (outcome.merged.kind === "refused") return new Map()
        const kept: Described = { kind: "described", text: outcome.merged.text, kit: outcome.merged.kit }
        return new Map([[descriptionKey(tendy), kept as unknown as Json]])
      })
    } catch (error) {
      return refused("unreachable", `${placed.name}'s description could not be kept: ${thrownWords(error)}`)
    }
    if (outcome.merged.kind === "described") touched()
    return describedAnswer(outcome.merged)
  },
  read: (tendy) => describedIn(writer.doc(), tendy),
  shown: (live) => {
    const doc = writer.doc()
    return live.flatMap((tendy) => {
      const kept = describedIn(doc, tendy)
      return kept.kind === "described" ? [{ tendy, text: kept.text, kit: kept.kit }] : []
    })
  },
  press: async ({ tendy, ...pressing }) => {
    const placed = placedOf(place(tendy), tendy, "pressed")
    if (placed.kind === "refused") return placed.answer
    const found = pressFoundIn(describer, placed.name, describedIn(writer.doc(), tendy), pressing)
    if (found.kind === "refused") return found.answer
    const told = await tell(tendy, found.words)
    return told.kind === "done" ? done("told", tendy) : told
  },
})
