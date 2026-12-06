import type { Answer, CardPlace, Described, TendyId } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import { keptText, noNoteWords, notesIn } from "../../../../packages/tend/src/describe"
import type { Boards } from "./index"

export type PlacerOptions = {
  readonly boards: Pick<Boards, "place">
  readonly described: (tendy: TendyId) => Described
}

export type Placer = (tendy: TendyId, place: CardPlace) => Promise<Answer>

export const placer =
  ({ boards, described }: PlacerOptions): Placer =>
  async (tendy, place) => {
    const { card } = place
    const notes = card.kind === "note" ? notesIn(keptText(described(tendy))) : []
    if (card.kind === "note" && !notes.includes(card.name)) return refused("invalid", noNoteWords(card.name, notes, "placed"))
    const changed = await boards.place(tendy, place)
    return changed.kind === "changed" ? done("placed", tendy) : refused("invalid", changed.reasons.join(" "))
  }
