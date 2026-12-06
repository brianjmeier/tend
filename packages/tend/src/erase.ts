import { letterFromWords, type Answer, type Erased, type Hand } from "../../protocol/src/index"
import { getTendy, type Roster } from "./ports"

export type Erasing = { readonly kind: "erased" } | { readonly kind: "refused"; readonly answer: Answer }

export const nothingDrawnWords = (region: string): string => `nothing is drawn in ${region}, so nothing is erased: erase with kind region to take ${region} off the board`

export const drawnStaysWords = (region: string): string => `${region} holds a drawing, so it stays on the board: erase with kind drawn to erase what is drawn there`

const doneWords = (card: Erased): string => {
  if (card.kind === "note") return `erased the note ${card.name}`
  if (card.kind === "drawn") return `erased what was drawn in ${card.region}`
  return `took the region ${card.region} off the board`
}

export const erasedWords = (roster: Roster, by: Hand, card: Erased): string => `${letterFromWords(by, { person: "The person", tendy: (tendy) => getTendy(roster, tendy)?.name ?? tendy })} ${doneWords(card)}.`
