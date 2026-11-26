import { KIT_LANGUAGE } from "./kit"
import { placedIn, saidIn, type Placed } from "./language"
import { Press } from "./parts/press/press"

export type Pressable = { readonly word: string; readonly what: string }

const placedDeepIn = (value: unknown): readonly Placed[] => {
  if (Array.isArray(value)) return value.flatMap(placedDeepIn)
  const placed = placedIn(value)
  return placed === null ? [] : [placed, ...Object.values(placed.props).flatMap(placedDeepIn)]
}

const doesOf = (value: unknown): string | null => {
  const said = saidIn(value)
  return said !== null && said.kind === "call" ? said.does : null
}

export const pressesIn = (text: string): readonly Pressable[] =>
  placedDeepIn(KIT_LANGUAGE.parse(text).root).flatMap((placed): readonly Pressable[] => {
    if (placed.part !== Press.name) return []
    const word = placed.props.word
    const what = doesOf(placed.props.does)
    return typeof word === "string" && what !== null ? [{ word, what }] : []
  })
