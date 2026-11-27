import type { Pressable } from "../../tend/src/describe"
import { KIT_LANGUAGE, partNamed } from "./kit"
import { placedIn, saidIn, type Placed } from "./language"
import { actionsOf, actOf, wordOf } from "./part"

export const placedDeepIn = (value: unknown): readonly Placed[] => {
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
  if (part === undefined) return []
  return actionsOf(part).flatMap((key) => {
    const word = wordOf(part, placed.props, key)
    return word === null ? [] : doesOf(placed.props[key]).map((what) => ({ word, what, act: actOf(part, placed.props, key) }))
  })
}

export const pressesIn = (text: string): readonly Pressable[] => placedDeepIn(KIT_LANGUAGE.parse(text).root).flatMap(pressesOf)

export const partsIn = (text: string): readonly Placed[] => placedDeepIn(KIT_LANGUAGE.parse(text).root)
