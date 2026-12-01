import { decodeWith, described as describedCodec, NOT_DESCRIBED, TendyId as TendyIds, type Answer, type Described, type GardenDescription, type GardenPress, type Json, type TendyId } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import { describedBy, keptText, pressFoundIn, type DescribedBy, type Describer, type Describing, type KeptTendy, type TendyKept } from "../../../../packages/tend/src/describe"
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
  readonly template: (tendy: TendyId) => string | null
  readonly kept: () => readonly KeptTendy[]
}

export type Descriptions = {
  write(tendy: TendyId, describing: Describing): Promise<Answer>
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

type Placed = { readonly kind: "here"; readonly name: string } | { readonly kind: "refused"; readonly answer: Answer }

const placedOf = (place: Place, tendy: TendyId, doing: string): Placed => {
  if (place.kind === "here") return { kind: "here", name: place.name }
  if (place.kind === "ended") return { kind: "refused", answer: refused("gone", `${place.name} has ended, so its garden is not ${doing}: restore ${place.name} first`) }
  return { kind: "refused", answer: refused("unreachable", `no Tendy ${tendy} is kept on this machine, so its garden is not ${doing} here`) }
}

const shownOf = (doc: Doc, tendy: TendyId, describer: Describer, template: (tendy: TendyId) => string | null): Described => {
  const kept = describedIn(doc, tendy)
  if (kept.kind === "described") return kept
  const handed = template(tendy)
  return handed === null ? NOT_DESCRIBED : { kind: "described", text: handed, kit: describer.kit }
}

const standingIn = (id: string, place: (tendy: TendyId) => Place): TendyKept => {
  const parsed = TendyIds.parse(id)
  return parsed.kind === "id" ? place(parsed.id).kind : "unknown"
}

export const descriptions = ({ describer, writer, place, touched, tell, template, kept }: DescriptionsOptions): Descriptions => ({
  write: async (tendy, describing) => {
    const placed = placedOf(place(tendy), tendy, "described")
    if (placed.kind === "refused") return placed.answer
    const outcome: { written: DescribedBy | null } = { written: null }
    try {
      await writer.commit((doc) => {
        const written = describedBy(describer, keptText(shownOf(doc, tendy, describer, template)), describing, { standingOf: (id) => standingIn(id, place), kept })
        outcome.written = written
        return written.described === null ? new Map() : new Map([[descriptionKey(tendy), written.described as unknown as Json]])
      })
    } catch (error) {
      return refused("unreachable", `${placed.name}'s description could not be kept: ${thrownWords(error)}`)
    }
    if (outcome.written === null) return refused("unreachable", `${placed.name}'s description was not read`)
    if (outcome.written.described !== null) touched()
    return outcome.written.answer
  },
  read: (tendy) => shownOf(writer.doc(), tendy, describer, template),
  shown: (live) => {
    const doc = writer.doc()
    return live.flatMap((tendy) => {
      const shown = shownOf(doc, tendy, describer, template)
      return shown.kind === "described" ? [{ tendy, text: shown.text, kit: shown.kit }] : []
    })
  },
  press: async ({ tendy, ...pressing }) => {
    const placed = placedOf(place(tendy), tendy, "pressed")
    if (placed.kind === "refused") return placed.answer
    const found = pressFoundIn(describer, placed.name, shownOf(writer.doc(), tendy, describer, template), pressing)
    if (found.kind === "refused") return found.answer
    const told = await tell(tendy, found.words)
    return told.kind === "done" ? done("told", tendy) : told
  },
})
