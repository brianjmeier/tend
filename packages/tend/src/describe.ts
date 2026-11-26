import { merged, pressesIn, type Merged, type Pressable } from "../../kit/src/index"
import type { Answer, Described } from "../../protocol/src/index"
import { done, doneAll, refused } from "./answers"

export type Describing = Merged

export const describedWith = merged

export const DESCRIBED_BY_ITS_TENDY = "a garden's description is written and read by its own Tendy, in its own call: the person, a supervisor and a toolkit's own hand write none"

export const NO_DESCRIPTION = "your garden has no description yet: write one with board.describe"

export const describedAnswer = (describing: Describing): Answer =>
  describing.kind === "described"
    ? doneAll({ statements: [...describing.statements], dropped: [...describing.dropped] })
    : refused("invalid", `the description was refused, so nothing was kept and your garden still shows what it did: ${describing.reasons.join("; ")}`)

export const descriptionAnswer = (described: Described): Answer => (described.kind === "described" ? doneAll({ description: described.text, kit: described.kit }) : done("none", NO_DESCRIPTION))

export const pressedWords = (press: Pressable): string => `The person pressed ${JSON.stringify(press.word)} in your garden, which does ${JSON.stringify(press.what)}.`

export type PressFound = { readonly kind: "press"; readonly press: Pressable } | { readonly kind: "refused"; readonly answer: Answer }

export const pressFoundIn = (name: string, described: Described, what: string): PressFound => {
  if (described.kind === "none") return { kind: "refused", answer: refused("denied", `${name}'s garden has no description, so it holds no press: nothing was told`) }
  const press = pressesIn(described.text).find((one) => one.what === what)
  return press === undefined ? { kind: "refused", answer: refused("denied", `${name}'s garden holds no press that does ${JSON.stringify(what)}, so nothing was told`) } : { kind: "press", press }
}
