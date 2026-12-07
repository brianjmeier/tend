import { letterFromWords, type Answer, type BoardChanged, type Erased, type Hand, type RegionId, type TendyId } from "../../protocol/src/index"
import { done, refused } from "./answers"
import type { Describing } from "./describe"
import { getTendy, type Roster } from "./ports"

export type Erasing = { readonly kind: "erased" } | { readonly kind: "refused"; readonly answer: Answer }

export const nothingDrawnWords = (region: string): string => `nothing is drawn in ${region}, so nothing is erased: erase with kind region to take ${region} off the board`

export const drawnStaysWords = (region: string): string => `${region} holds a drawing, so it stays on the board: erase with kind drawn to erase what is drawn there`

const doneWords = (card: Erased): string => {
  if (card.kind === "note") return `erased the note ${card.name}`
  if (card.kind === "drawn") return `erased what was drawn in ${card.region}`
  return `took the region ${card.region} off the board`
}

const erasedWords = (roster: Roster, by: Hand, card: Erased): string => `${letterFromWords(by, { person: "The person", tendy: (tendy) => getTendy(roster, tendy)?.name ?? tendy })} ${doneWords(card)}.`

export type EraserOptions = {
  readonly describe: (tendy: TendyId, describing: Describing) => Promise<Answer>
  readonly boards: { readonly remove: (tendy: TendyId, region: RegionId) => Promise<BoardChanged> }
  readonly draws: { readonly erase: (tendy: TendyId, region: RegionId) => Promise<Erasing> }
  readonly roster: () => Roster
  readonly note: (tendy: TendyId, words: string) => Promise<void>
}

export type Eraser = (tendy: TendyId, card: Erased, by: Hand) => Promise<Answer>

export const eraser = ({ describe, boards, draws, roster, note }: EraserOptions): Eraser => {
  const erasing = async (tendy: TendyId, card: Erased): Promise<Erasing> => {
    if (card.kind === "note") {
      const answer = await describe(tendy, { kind: "unnote", name: card.name })
      return answer.kind === "done" ? { kind: "erased" } : { kind: "refused", answer }
    }
    if (card.kind === "drawn") return draws.erase(tendy, card.region)
    const removed = await boards.remove(tendy, card.region)
    return removed.kind === "changed" ? { kind: "erased" } : { kind: "refused", answer: refused("invalid", removed.reasons.join(" ")) }
  }
  return async (tendy, card, by) => {
    const erased = await erasing(tendy, card)
    if (erased.kind === "refused") return erased.answer
    await note(tendy, erasedWords(roster(), by, card))
    return done("erased", tendy)
  }
}
