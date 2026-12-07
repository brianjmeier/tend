import type { Answer, CardPlace, Described, TendyId } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import { keptText, notesIn } from "../../../../packages/tend/src/describe"
import type { Boards } from "./index"

export type PlacerOptions = {
  readonly boards: Pick<Boards, "place">
  readonly described: (tendy: TendyId) => Described
}

export type Placer = (tendy: TendyId, place: CardPlace) => Promise<Answer>

export const placer =
  ({ boards, described }: PlacerOptions): Placer =>
  async (tendy, place) => {
    const changed = await boards.place(tendy, place, notesIn(keptText(described(tendy))))
    return changed.kind === "changed" ? done("placed", tendy) : refused("invalid", changed.reasons.join(" "))
  }
