import type { Answer, Hand, Region } from "../../protocol/src/index"
import { getTendy, type Roster } from "./ports"

export type ErasedWhat = { readonly kind: "note"; readonly name: string } | { readonly kind: "drawn"; readonly region: string } | { readonly kind: "region"; readonly region: string }

export type Erasing = { readonly kind: "erased"; readonly what: ErasedWhat } | { readonly kind: "refused"; readonly answer: Answer }

const whoOf = (roster: Roster, by: Hand): string => {
  if (by.kind === "person") return "The person"
  if (by.kind === "tend") return "Tend"
  return getTendy(roster, by.tendy)?.name ?? by.tendy
}

const doneWords = (what: ErasedWhat): string => {
  if (what.kind === "note") return `erased the note ${what.name}`
  if (what.kind === "drawn") return `erased what was drawn in ${what.region}`
  return `took the region ${what.region} off the board`
}

export const erasedWords = (roster: Roster, by: Hand, what: ErasedWhat): string => `${whoOf(roster, by)} ${doneWords(what)}.`

export const notARegionWords = (region: string, regions: readonly Region[]): string => `${region} is not a region of your board: its regions are ${regions.map((one) => one.id).join(", ")}`
