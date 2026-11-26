import { KIT_LANGUAGE, partNamed } from "./kit"
import { placedIn, saidIn, type Placed } from "./language"
import { actionsOf } from "./part"

export type Pressable = { readonly word: string; readonly what: string }

const placedDeepIn = (value: unknown): readonly Placed[] => {
  if (Array.isArray(value)) return value.flatMap(placedDeepIn)
  const placed = placedIn(value)
  return placed === null ? [] : [placed, ...Object.values(placed.props).flatMap(placedDeepIn)]
}

const doesOf = (value: unknown): readonly string[] => {
  const said = saidIn(value)
  return said !== null && said.kind === "call" && said.does !== null ? [said.does] : []
}

const pressesOf = (placed: Placed): readonly Pressable[] => {
  const part = partNamed(placed.part)
  const word = Object.values(placed.props).find((value) => typeof value === "string")
  if (part === undefined || typeof word !== "string") return []
  return actionsOf(part).flatMap((key) => doesOf(placed.props[key]).map((what) => ({ word, what })))
}

export const pressesIn = (text: string): readonly Pressable[] => placedDeepIn(KIT_LANGUAGE.parse(text).root).flatMap(pressesOf)
